const { db, FieldValue } = require("../config");
const { sendSubmissionEmail } = require("../utils/ses");

/**
 * Worker that processes a single submission payload dispatched by Cloud Tasks.
 * Uses a Firestore transaction to atomically acquire a processing lock and apply
 * quota checks/increment, preventing race conditions under concurrent retries.
 *
 * @param {object} payload - The task payload containing submissionId, formId, and raw data
 */
async function processSingleSubmission(payload) {
  const { submissionId, formId, data, receivedAt } = payload;
  console.log(`Cloud Task processing started for submission: ${submissionId}`);

  const docRef = db.collection("submissions").doc(submissionId);
  const formDocRef = db.collection("forms").doc(formId);

  try {
    const txResult = await db.runTransaction(async (tx) => {
      const [existingDoc, formDoc] = await Promise.all([
        tx.get(docRef),
        tx.get(formDocRef),
      ]);

      const alreadyCounted = existingDoc.exists && existingDoc.data()?.quotaCounted === true;

      if (existingDoc.exists) {
        const submissionData = existingDoc.data();

        if (
          submissionData.status === "completed" ||
          submissionData.status === "limited" ||
          submissionData.status === "processing"
        ) {
          console.log(
            `Submission ${submissionId} already finalized/in-progress with status: ${submissionData.status}. Skipping.`
          );
          return { action: "stop" };
        }
      }

      if (!formDoc.exists) {
        console.warn(`Form ${formId} not found for submission ${submissionId}`);
        tx.set(
          docRef,
          {
            formId,
            data: data || {},
            timestamp: receivedAt ? new Date(receivedAt) : FieldValue.serverTimestamp(),
            status: "error",
            error: "form_not_found",
            processedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        return { action: "stop" };
      }

      const formData = formDoc.data();
      const userDocRef = db.collection("users").doc(formData.userId);
      const userDoc = await tx.get(userDocRef);

      if (!alreadyCounted) {
        const limit = userDoc.exists ? userDoc.data().requestLimitPerForm || 0 : 0;
        const submissionCount = formData.submissionCount || 0;

        if (submissionCount >= limit) {
          console.warn(`User submission limit reached for form ${formId}. Rejecting submission.`);
          tx.set(
            docRef,
            {
              formId,
              data: data || {},
              timestamp: receivedAt ? new Date(receivedAt) : FieldValue.serverTimestamp(),
              status: "limited",
              processedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
          return { action: "stop" };
        }
      }

      tx.set(
        docRef,
        {
          formId,
          data: data || {},
          timestamp: receivedAt ? new Date(receivedAt) : FieldValue.serverTimestamp(),
          status: "processing",
          processingStartedAt: FieldValue.serverTimestamp(),
          quotaCounted: true,
        },
        { merge: true }
      );

      if (!alreadyCounted) {
        tx.update(formDocRef, {
          submissionCount: FieldValue.increment(1),
          lastSubmissionAt: FieldValue.serverTimestamp(),
        });
      }

      return { action: "send_email", formData };
    });

    if (!txResult || txResult.action !== "send_email") {
      return;
    }

    const finalSubmissionData = { data };

    if (txResult.formData.recipientEmails && txResult.formData.recipientEmails.length > 0) {
      try {
        await sendSubmissionEmail(txResult.formData, finalSubmissionData);
      } catch (sesError) {
        console.error(`SES send failed for submission ${submissionId}:`, sesError);
        await docRef.update({
          status: "error",
          error: "ses_failed",
          errorMessage: sesError.message,
          processedAt: FieldValue.serverTimestamp(),
        });
        throw sesError;
      }
    } else {
      console.log(`No recipient emails configured for form ${formId}. Skipping email dispatch.`);
    }

    await docRef.update({
      status: "completed",
      processedAt: FieldValue.serverTimestamp(),
    });
    console.log(`Submission ${submissionId} successfully processed and completed.`);
  } catch (err) {
    console.error(`Error processing submission ${submissionId}:`, err);
    throw err;
  }
}

module.exports = { processSingleSubmission };
