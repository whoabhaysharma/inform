const { onRequest, onCall, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { db, auth } = require("./config");

const { handleWebhook } = require("./handlers/webhook");
const { processSubmissions } = require("./handlers/processor");

// ⚡ WEBHOOK HANDLER
exports.webhookHandler = onRequest({ cors: true, invoker: 'public' }, handleWebhook);

// ⚙️ BACKGROUND PROCESSOR
exports.emailDispatcher = onSchedule("every 1 minutes", async (event) => {
  try {
    await processSubmissions();
  } catch (error) {
    console.error("Dispatcher Error:", error);
  }
});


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
