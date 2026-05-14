const { db, FieldValue } = require("../config");
const { sendSubmissionEmail } = require("../utils/ses");

async function processSubmissions() {
  console.log("Background job triggered");
  const snapshot = await db.collection("submissions")
    .where("status", "==", "queued")
    .limit(20)
    .get();
    
  if (snapshot.empty) return { processed: 0 };

  let count = 0;
  for (const docSnap of snapshot.docs) {
    try {
      let submissionData = null;
      let formData = null;

      // PHASE 1: Locking & Limit Check
      await db.runTransaction(async (tx) => {
        const freshDoc = await tx.get(docSnap.ref);
        submissionData = freshDoc.data();
        if (submissionData.status !== 'queued') return;

        const fDocRef = db.collection("forms").doc(submissionData.formId);
        const fDoc = await tx.get(fDocRef);
        if (!fDoc.exists) {
          tx.update(docSnap.ref, { status: 'error', error: 'form_not_found' });
          return;
        }

        formData = fDoc.data();
        
        // Fetch user document to check limits
        const userDocRef = db.collection("users").doc(formData.userId);
        const userDoc = await tx.get(userDocRef);
        const limit = userDoc.exists ? (userDoc.data().requestLimitPerForm || 0) : 0;

        if (formData.submissionCount >= limit) {
          tx.update(docSnap.ref, { status: 'limited' });
          return;
        }

        tx.update(fDoc.ref, {
          submissionCount: FieldValue.increment(1),
          lastSubmissionAt: FieldValue.serverTimestamp()
        });
        tx.update(docSnap.ref, { status: 'processing' });
      });

      // Confirm phase one succeeded
      const currentSub = (await docSnap.ref.get()).data();
      if (currentSub.status !== 'processing') continue;

      // PHASE 2: Email Dispatch
      try {
        await sendSubmissionEmail(formData, submissionData);
      } catch (sesError) {
        console.error("SES Error:", sesError);
        await docSnap.ref.update({ 
          status: 'error', 
          error: 'ses_failed', 
          errorMessage: sesError.message 
        });
        continue;
      }

      // PHASE 3: Complete
      await docSnap.ref.update({ 
        status: 'completed', 
        processedAt: FieldValue.serverTimestamp() 
      });
      count++;

    } catch (err) {
      console.error("Submission processing error:", err);
    }
  }
  return { processed: count };
}

module.exports = { processSubmissions };
