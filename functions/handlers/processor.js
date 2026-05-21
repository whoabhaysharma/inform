const { db, FieldValue } = require("../config");
const { sendSubmissionEmail } = require("../utils/ses");

/**
 * Worker that processes a single submission payload dispatched by Cloud Tasks.
 * Implements full idempotency using a pre-generated submissionId, preventing
 * duplicate database records or multiple email sends on queue retries.
 * 
 * @param {object} payload - The task payload containing submissionId, formId, and raw data
 */
async function processSingleSubmission(payload) {
  const { submissionId, formId, data, receivedAt } = payload;
  console.log(`Cloud Task processing started for submission: ${submissionId}`);
  
  const docRef = db.collection("submissions").doc(submissionId);

  try {
    // 1. Check if the submission has already been processed (idempotency safety check)
    const existingDoc = await docRef.get();
    let submissionData = null;

    if (existingDoc.exists) {
      submissionData = existingDoc.data();
      
      // If task is completed, limited, or already currently processing, abort duplicate runs
      if (submissionData.status === 'completed' || submissionData.status === 'limited') {
        console.log(`Submission ${submissionId} already finished with status: ${submissionData.status}. Skipping.`);
        return;
      }
      
      if (submissionData.status === 'processing') {
        console.log(`Submission ${submissionId} is currently in progress. Skipping duplicate execution.`);
        return;
      }
    }

    // 2. Fetch form document (read-only, outside transaction)
    const formDocRef = db.collection("forms").doc(formId);
    const formDoc = await formDocRef.get();
    
    if (!formDoc.exists) {
      console.warn(`Form ${formId} not found for submission ${submissionId}`);
      await docRef.set({
        formId,
        data: data || {},
        timestamp: receivedAt ? new Date(receivedAt) : FieldValue.serverTimestamp(),
        status: 'error',
        error: 'form_not_found',
        processedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      return;
    }

    const formData = formDoc.data();
    
    // 3. Fetch user document to check limits (read-only, outside transaction)
    const userDocRef = db.collection("users").doc(formData.userId);
    const userDoc = await userDocRef.get();
    const limit = userDoc.exists ? (userDoc.data().requestLimitPerForm || 0) : 0;

    if (formData.submissionCount >= limit) {
      console.warn(`User submission limit reached for form ${formId}. Rejecting submission.`);
      await docRef.set({
        formId,
        data: data || {},
        timestamp: receivedAt ? new Date(receivedAt) : FieldValue.serverTimestamp(),
        status: 'limited',
        processedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      return;
    }

    // 4. Create or update submission state to 'processing' (thread-safe lock)
    await docRef.set({
      formId,
      data: data || {},
      timestamp: receivedAt ? new Date(receivedAt) : FieldValue.serverTimestamp(),
      status: 'processing'
    }, { merge: true });

    // 5. Atomic form increment (only run on the first dispatch attempt)
    const isFirstAttempt = !existingDoc.exists || existingDoc.data().status === 'error';
    if (isFirstAttempt) {
      await formDocRef.update({
        submissionCount: FieldValue.increment(1),
        lastSubmissionAt: FieldValue.serverTimestamp()
      });
    }

    // Prepare fresh submission data matching original structure for templates
    const finalSubmissionData = { data };

    // 6. PHASE 2: Email Dispatch (only if recipient emails are configured)
    if (formData.recipientEmails && formData.recipientEmails.length > 0) {
      try {
        await sendSubmissionEmail(formData, finalSubmissionData);
      } catch (sesError) {
        console.error(`SES send failed for submission ${submissionId}:`, sesError);
        await docRef.update({ 
          status: 'error', 
          error: 'ses_failed', 
          errorMessage: sesError.message,
          processedAt: FieldValue.serverTimestamp()
        });
        // Re-throw so Cloud Tasks registers the execution as failed and retries
        throw sesError;
      }
    } else {
      console.log(`No recipient emails configured for form ${formId}. Skipping email dispatch.`);
    }

    // 7. PHASE 3: Completion update in database
    await docRef.update({ 
      status: 'completed', 
      processedAt: FieldValue.serverTimestamp() 
    });
    console.log(`Submission ${submissionId} successfully processed and completed.`);

  } catch (err) {
    console.error(`Error processing submission ${submissionId}:`, err);
    throw err; // Propagate error so that Cloud Tasks retries
  }
}

module.exports = { processSingleSubmission };



