const { db, FieldValue } = require("../config");
const { logger } = require("firebase-functions");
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
  logger.info("Submission processing started", { submissionId, formId });

  const docRef = db.collection("submissions").doc(submissionId);
  const formDocRef = db.collection("forms").doc(formId);

  try {
    const lockTtlMs = 5 * 60 * 1000;
    const txResult = await db.runTransaction(async (tx) => {
      const [existingDoc, formDoc] = await Promise.all([
        tx.get(docRef),
        tx.get(formDocRef),
      ]);

      const alreadyCounted = existingDoc.exists && existingDoc.data()?.quotaCounted === true;

      if (existingDoc.exists) {
        const submissionData = existingDoc.data();
        const processingStartedAtMs =
          submissionData.processingStartedAt?.toMillis?.() ||
          submissionData.processingStartedAt?._seconds * 1000 ||
          0;
        const isStaleProcessingLock =
          submissionData.status === "processing" &&
          processingStartedAtMs > 0 &&
          Date.now() - processingStartedAtMs > lockTtlMs;

        if (
          submissionData.status === "completed" ||
          submissionData.status === "limited"
        ) {
          logger.info("Submission skipped: already finalized", {
            submissionId,
            formId,
            status: submissionData.status,
          });
          return { action: "stop" };
        }

        if (submissionData.status === "processing" && !isStaleProcessingLock) {
          logger.info("Submission skipped: active lock", { submissionId, formId });
          return { action: "stop" };
        }

        if (isStaleProcessingLock) {
          logger.warn("Submission had stale lock; retrying", { submissionId, formId });
        }
      }

      if (!formDoc.exists) {
        logger.warn("Form not found while processing submission", { submissionId, formId });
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
          logger.warn("Submission rejected due to per-form limit", { submissionId, formId, limit, submissionCount });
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
        logger.error("SES send failed for submission", { submissionId, formId, message: sesError.message });
        await docRef.update({
          status: "error",
          error: "ses_failed",
          errorMessage: sesError.message,
          processedAt: FieldValue.serverTimestamp(),
        });
        throw sesError;
      }
    } else {
      logger.info("No recipients configured; submission completed without email", { submissionId, formId });
    }

    await docRef.update({
      status: "completed",
      processedAt: FieldValue.serverTimestamp(),
    });
    logger.info("Submission processed successfully", { submissionId, formId });
  } catch (err) {
    try {
      await docRef.set(
        {
          status: "error",
          error: "processing_failed",
          errorMessage: err?.message || "Unknown processor failure",
          processedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    } catch (writeErr) {
      logger.error("Failed to persist processor error state", { submissionId, formId, message: writeErr.message });
    }
    logger.error("Submission processing failed", { submissionId, formId, message: err.message });
    throw err;
  }
}

module.exports = { processSingleSubmission };
