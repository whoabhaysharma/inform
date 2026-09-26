const { onRequest, onCall, HttpsError } = require("firebase-functions/v2/https");
const { onTaskDispatched } = require("firebase-functions/v2/tasks");
const { logger } = require("firebase-functions");
const { db, auth } = require("./config");

const { handleWebhook } = require("./handlers/webhook");
const { processSingleSubmission } = require("./handlers/processor");
const {
  viewerLogin,
  viewerGetFormMeta,
  viewerGetResponses,
  ownerGeneratePassword,
  ownerCreateCredential,
  ownerListCredentials,
  ownerResetCredential,
  ownerDeleteCredential,
} = require("./handlers/viewerApi");

// ⚡ WEBHOOK HANDLER
exports.webhookHandler = onRequest({ cors: true, invoker: 'public' }, handleWebhook);

// ⚙️ TASK QUEUE WORKER (Cloud Tasks triggered, rate-limited and auto-retrying)
exports.emailQueueWorker = onTaskDispatched(
  {
    retryConfig: {
      maxAttempts: 5,
      minBackoffSeconds: 10,
    },
    rateLimits: {
      maxConcurrentDispatches: 10, // Safeguards SES from sudden rate limit spikes
    },
  },
  async (request) => {
    const payload = request.data;
    if (!payload || !payload.formId) {
      logger.error("Task payload missing formId.", { hasPayload: !!payload });
      return;
    }
    
    logger.info("Task worker invoked", {
      formId: payload.formId,
      submissionId: payload.submissionId,
      hasData: !!payload.data,
    });

    // Process the submission payload instantly
    await processSingleSubmission(payload);
  }
);


// 🛡️ ADMIN FUNCTIONS
exports.syncAdminClaim = onCall({ cors: true }, async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "User must be logged in.");
  }

  const callerEmail = request.auth.token.email;
  const adminEmail = process.env.ADMIN_EMAIL;

  if (callerEmail === adminEmail && !!adminEmail) {
    await auth.setCustomUserClaims(request.auth.uid, { admin: true });
    return { adminClaimSet: true };
  }

  // Optional: clear claim if no longer admin
  await auth.setCustomUserClaims(request.auth.uid, { admin: false });
  return { adminClaimSet: false };
});

exports.updateUserLimits = onCall({ cors: true }, async (request) => {
  if (!request.auth?.token?.admin) {
    throw new HttpsError("permission-denied", "Unauthorized: Only admins can perform this action.");
  }

  const { targetUserId, formLimit, requestLimitPerForm } = request.data;
  if (!targetUserId) throw new HttpsError("invalid-argument", "Missing targetUserId");

  await db.collection("users").doc(targetUserId).update({
    formLimit: Number(formLimit) || 1,
    requestLimitPerForm: Number(requestLimitPerForm) || 25
  });

  return { success: true };
});

// 👁️ READ-ONLY VIEWER ACCESS
// Scoped to a single form, username + password only (no Firebase account, no
// email, no verification). All viewer reads go through these callables via the
// Admin SDK because Firestore rules cannot verify a password — so
// firestore.rules needs no change, and formCredentials/authRateLimits/authAudit
// stay default-deny to clients.
exports.viewerLogin = viewerLogin;
exports.viewerGetFormMeta = viewerGetFormMeta;
exports.viewerGetResponses = viewerGetResponses;

// 🔑 OWNER CREDENTIAL MANAGEMENT (owner-only, enforced inside viewerApi)
exports.ownerGeneratePassword = ownerGeneratePassword;
exports.ownerCreateCredential = ownerCreateCredential;
exports.ownerListCredentials = ownerListCredentials;
exports.ownerResetCredential = ownerResetCredential;
exports.ownerDeleteCredential = ownerDeleteCredential;
