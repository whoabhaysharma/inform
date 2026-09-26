const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { logger } = require("firebase-functions");
const { defineSecret } = require("firebase-functions/params");
const { Timestamp } = require("firebase-admin/firestore");
const { db, FieldValue } = require("../config");
const {
  signViewerToken,
  verifyViewerToken,
  tokenTtlSeconds,
} = require("./viewerToken");
const {
  DUMMY_HASH,
  normalizeUsername,
  isValidUsername,
  assessPassword,
  generatePassword,
  hashPassword,
  verifyPassword,
} = require("./viewerAuth");
const { beginLoginAttempt, clearUsernameAttempts } = require("./viewerRateLimit");

/**
 * Read-only viewer access, scoped to a single form.
 *
 * Firestore Security Rules cannot verify a password (no crypto, and no way to
 * do a credential lookup plus comparison), so every viewer read goes through
 * these callables using the Admin SDK, which bypasses rules. That is a
 * deliberate constraint rather than a shortcut, and it has two useful
 * consequences:
 *
 *   - `firestore.rules` needs no change; `formCredentials`, `authRateLimits` and
 *     `authAudit` are not matched by any rule and so stay default-deny to
 *     clients.
 *   - Responses are shaped by an explicit whitelist below, so owner-only fields
 *     such as `recipientEmails`, `userEmail` and `emailSubject` are never sent
 *     to a viewer and the form document does not need splitting.
 *
 * Existing forms, their IDs and their `?formId=` embed URLs are all untouched.
 */

const CREDENTIALS = "formCredentials";
const AUDIT = "authAudit";
const AUDIT_TTL_DAYS = 30;
const PAGE_SIZE = 50;

// One message for "no such username", "no such form" and "wrong password", so
// the response cannot be used to probe which usernames or forms exist.
const GENERIC_AUTH_ERROR = "Incorrect username or password.";
const SESSION_REVOKED_ERROR =
  "This login is no longer active. Please ask for a new login.";

/**
 * Firestore document IDs become path segments, so reject anything that could
 * escape the intended collection.
 */
function cleanDocId(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 1500 || trimmed.includes("/")) return null;
  return trimmed;
}

function clientIp(request) {
  return request.rawRequest?.ip || "unknown";
}

function credentialsRootRef(formId) {
  return db.collection(CREDENTIALS).doc(formId);
}

function credentialRef(formId, username) {
  return credentialsRootRef(formId).collection("creds").doc(username);
}

async function writeAudit({ formId, username, action, ip }) {
  try {
    await db.collection(AUDIT).add({
      formId,
      username,
      action,
      ip,
      at: FieldValue.serverTimestamp(),
      // Firestore TTL only reclaims these lazily (up to ~24h), so the lockout
      // logic must never depend on the document actually disappearing.
      expiresAt: Timestamp.fromMillis(
        Date.now() + AUDIT_TTL_DAYS * 24 * 60 * 60 * 1000
      ),
    });
  } catch (err) {
    logger.error("Failed to write auth audit record", {
      formId,
      username,
      action,
      message: err.message,
    });
  }
}

/**
 * Owner gate. Ownership is `forms/{formId}.userId`, the same identity the
 * dashboard already uses, so this introduces no new permission model.
 */
async function requireOwner(request, formId) {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError("unauthenticated", "You must be signed in.");
  }

  const formDoc = await db.collection("forms").doc(formId).get();
  if (!formDoc.exists) {
    throw new HttpsError("not-found", "Form not found.");
  }
  if (formDoc.data().userId !== uid) {
    throw new HttpsError("permission-denied", "You do not own this form.");
  }

  return formDoc;
}

/**
 * Resolves a viewer session and re-checks it against Firestore on every call.
 * The `cv` counter is what makes logout and revocation instant despite the
 * token itself being stateless.
 */
async function requireSession(request) {
  let claims;
  try {
    claims = verifyViewerToken(request.data?.token);
  } catch (err) {
    if (err.code === "EXPIRED") {
      throw new HttpsError(
        "unauthenticated",
        "Your session expired. Please sign in again."
      );
    }
    throw new HttpsError("permission-denied", "Invalid session.");
  }

  const credential = await credentialRef(
    claims.formId,
    claims.username
  ).get();
  if (!credential.exists) {
    throw new HttpsError("permission-denied", SESSION_REVOKED_ERROR);
  }

  const root = await credentialsRootRef(claims.formId).get();
  const currentVersion = root.exists
    ? root.data().credentialVersion || 0
    : 0;

  if (claims.credentialVersion !== currentVersion) {
    throw new HttpsError("permission-denied", SESSION_REVOKED_ERROR);
  }

  return { ...claims, credential: credential.data() };
}

/**
 * Bumping the version invalidates every token already issued for this form.
 * Only used for actions that should cut existing sessions (reset, delete).
 */
async function bumpCredentialVersion(formId) {
  await credentialsRootRef(formId).set(
    {
      credentialVersion: FieldValue.increment(1),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

async function ensureCredentialRoot(formId, formName, ownerUid) {
  await credentialsRootRef(formId).set(
    {
      ownerUid,
      formName: formName || "",
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

/**
 * Signing key for viewer session tokens.
 *
 * Cloud Functions v2 only mounts a secret into the function's environment when
 * the function declares it here. Without this declaration `process.env
 * .VIEWER_TOKEN_SECRET` is simply undefined in production (it works locally
 * because the emulator reads functions/.env), so every viewer endpoint would
 * throw. Set it once with:
 *   firebase functions:secrets:set VIEWER_TOKEN_SECRET
 */
const VIEWER_TOKEN_SECRET = defineSecret("VIEWER_TOKEN_SECRET");

/** Shared options for every callable in this module. */
const CALL_OPTS = { cors: true, secrets: [VIEWER_TOKEN_SECRET] };

// ───────────────────────────── viewer (public) ──────────────────────────────

const viewerLogin = onCall(CALL_OPTS, async (request) => {
  const formId = cleanDocId(request.data?.formId);
  const rawUsername = request.data?.username;
  const password = request.data?.password;
  const ip = clientIp(request);

  if (
    !formId ||
    typeof rawUsername !== "string" ||
    typeof password !== "string" ||
    !rawUsername ||
    !password
  ) {
    throw new HttpsError(
      "invalid-argument",
      "formId, username and password are required."
    );
  }

  const username = normalizeUsername(rawUsername);
  if (!isValidUsername(username)) {
    throw new HttpsError("permission-denied", GENERIC_AUTH_ERROR);
  }

  const gate = await beginLoginAttempt({ formId, username, ip });
  if (!gate.allowed) {
    await writeAudit({ formId, username, action: "rate_limited", ip });
    const minutes = Math.max(1, Math.ceil(gate.retryAfterSeconds / 60));
    throw new HttpsError(
      "resource-exhausted",
      `Too many failed attempts. Try again in ${minutes} minute${
        minutes === 1 ? "" : "s"
      }.`
    );
  }

  const [formDoc, credential] = await Promise.all([
    db.collection("forms").doc(formId).get(),
    credentialRef(formId, username).get(),
  ]);

  // Always pay for a full bcrypt comparison, even when the username or form
  // does not exist, so timing does not reveal which usernames are real.
  const hash = credential.exists
    ? credential.data().passwordHash
    : DUMMY_HASH;
  const passwordOk = await verifyPassword(password, hash);

  if (!formDoc.exists || !credential.exists || !passwordOk) {
    await writeAudit({ formId, username, action: "denied", ip });
    logger.warn("Viewer login denied", {
      formId,
      username,
      ip,
      formExists: formDoc.exists,
      credentialExists: credential.exists,
    });
    throw new HttpsError("permission-denied", GENERIC_AUTH_ERROR);
  }

  const root = await credentialsRootRef(formId).get();
  const credentialVersion = root.exists
    ? root.data().credentialVersion || 0
    : 0;

  await clearUsernameAttempts({ formId, username, ip });
  await credentialRef(formId, username).update({
    lastUsedAt: FieldValue.serverTimestamp(),
  });
  await writeAudit({ formId, username, action: "success", ip });

  return {
    token: signViewerToken({ formId, username, credentialVersion }),
    formId,
    formName: formDoc.data().name || "Untitled form",
    username,
    expiresInSeconds: tokenTtlSeconds(),
  };
});

const viewerGetFormMeta = onCall(CALL_OPTS, async (request) => {
  const session = await requireSession(request);

  const formDoc = await db.collection("forms").doc(session.formId).get();
  if (!formDoc.exists) {
    throw new HttpsError("not-found", "Form not found.");
  }

  const data = formDoc.data();

  // Explicit whitelist. recipientEmails, userEmail, emailSubject and the ingest
  // token stay on the server.
  return {
    formId: session.formId,
    formName: data.name || "Untitled form",
    submissionCount: data.submissionCount || 0,
    username: session.username,
    label: session.credential.label || "",
  };
});

const viewerGetResponses = onCall(CALL_OPTS, async (request) => {
  const session = await requireSession(request);

  const requestedLimit = Number(request.data?.limit);
  const cap = Number.isFinite(requestedLimit)
    ? Math.min(Math.max(requestedLimit, 1), PAGE_SIZE)
    : PAGE_SIZE;

  let query = db
    .collection("submissions")
    .where("formId", "==", session.formId)
    .orderBy("timestamp", "desc");

  const month = request.data?.month;
  if (typeof month === "string" && month && month !== "all") {
    const match = /^(\d{4})-(\d{2})$/.exec(month);
    if (match) {
      const year = Number(match[1]);
      const monthIndex = Number(match[2]);
      // Mirrors the owner dashboard's month filter so both views agree.
      const startDate = new Date(year, monthIndex - 1, 1);
      const endDate = new Date(year, monthIndex, 0, 23, 59, 59, 999);
      query = query
        .where("timestamp", ">=", startDate)
        .where("timestamp", "<=", endDate);
    }
  }

  const cursor = Number(request.data?.cursor);
  if (Number.isFinite(cursor) && cursor > 0) {
    query = query.startAfter(Timestamp.fromMillis(cursor));
  }

  const snapshot = await query.limit(cap).get();

  const rows = snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      timestamp: data.timestamp?.toMillis?.() ?? null,
      status: data.status || "queued",
      data: data.data || {},
    };
  });

  const lastRow = rows[rows.length - 1];

  return {
    rows,
    hasMore: rows.length === cap,
    nextCursor: lastRow ? lastRow.timestamp : null,
  };
});

// ───────────────────────────── owner-only ───────────────────────────────────

const ownerGeneratePassword = onCall(CALL_OPTS, async (request) => {
  if (!request.auth?.uid) {
    throw new HttpsError("unauthenticated", "You must be signed in.");
  }
  // Generation needs no form context, but still requires a signed-in owner.
  return { password: generatePassword() };
});

const ownerCreateCredential = onCall(CALL_OPTS, async (request) => {
  const formId = cleanDocId(request.data?.formId);
  if (!formId) {
    throw new HttpsError("invalid-argument", "formId is required.");
  }

  const formDoc = await requireOwner(request, formId);
  const formName = formDoc.data().name;

  const rawUsername = request.data?.username;
  const password = request.data?.password;
  const label =
    typeof request.data?.label === "string"
      ? request.data.label.trim().slice(0, 80)
      : "";

  if (
    typeof rawUsername !== "string" ||
    typeof password !== "string" ||
    !rawUsername ||
    !password
  ) {
    throw new HttpsError(
      "invalid-argument",
      "username and password are required."
    );
  }

  const username = normalizeUsername(rawUsername);
  if (!isValidUsername(username)) {
    throw new HttpsError(
      "invalid-argument",
      "Username must be 3-32 characters, using letters, numbers, dot, dash or underscore."
    );
  }

  const { acceptable, warnings } = assessPassword(password, {
    username,
    formName,
  });
  if (!acceptable) {
    throw new HttpsError("invalid-argument", warnings[0]);
  }

  const ref = credentialRef(formId, username);
  if ((await ref.get()).exists) {
    throw new HttpsError(
      "already-exists",
      `Username "${username}" already has access to this form.`
    );
  }

  await ref.set({
    username,
    displayName: String(rawUsername).trim().slice(0, 32),
    passwordHash: await hashPassword(password),
    label,
    createdAt: FieldValue.serverTimestamp(),
    createdBy: request.auth.uid,
    lastUsedAt: null,
  });

  // No version bump: adding a credential must not sign everyone else out.
  await ensureCredentialRoot(formId, formName, request.auth.uid);
  await writeAudit({
    formId,
    username,
    action: "credential_created",
    ip: clientIp(request),
  });

  return { username, label, warnings };
});

const ownerListCredentials = onCall(CALL_OPTS, async (request) => {
  const formId = cleanDocId(request.data?.formId);
  if (!formId) {
    throw new HttpsError("invalid-argument", "formId is required.");
  }
  await requireOwner(request, formId);

  const snapshot = await credentialsRootRef(formId)
    .collection("creds")
    .get();

  // Never return passwordHash.
  const credentials = snapshot.docs
    .map((doc) => {
      const data = doc.data();
      return {
        username: data.username || doc.id,
        label: data.label || "",
        createdAt: data.createdAt?.toMillis?.() ?? null,
        lastUsedAt: data.lastUsedAt?.toMillis?.() ?? null,
      };
    })
    .sort((a, b) => a.username.localeCompare(b.username));

  return { credentials };
});

const ownerResetCredential = onCall(CALL_OPTS, async (request) => {
  const formId = cleanDocId(request.data?.formId);
  if (!formId) {
    throw new HttpsError("invalid-argument", "formId is required.");
  }
  const formDoc = await requireOwner(request, formId);

  const username = normalizeUsername(request.data?.username || "");
  const password = request.data?.password;
  if (!isValidUsername(username) || typeof password !== "string" || !password) {
    throw new HttpsError(
      "invalid-argument",
      "username and password are required."
    );
  }

  const { acceptable, warnings } = assessPassword(password, {
    username,
    formName: formDoc.data().name,
  });
  if (!acceptable) {
    throw new HttpsError("invalid-argument", warnings[0]);
  }

  const ref = credentialRef(formId, username);
  if (!(await ref.get()).exists) {
    throw new HttpsError("not-found", `No credential "${username}" on this form.`);
  }

  await ref.update({
    passwordHash: await hashPassword(password),
    resetAt: FieldValue.serverTimestamp(),
  });
  // A reset must cut the holder's live session immediately.
  await bumpCredentialVersion(formId);
  await writeAudit({
    formId,
    username,
    action: "credential_reset",
    ip: clientIp(request),
  });

  return { username, warnings };
});

const ownerDeleteCredential = onCall(CALL_OPTS, async (request) => {
  const formId = cleanDocId(request.data?.formId);
  if (!formId) {
    throw new HttpsError("invalid-argument", "formId is required.");
  }
  await requireOwner(request, formId);

  const username = normalizeUsername(request.data?.username || "");
  if (!isValidUsername(username)) {
    throw new HttpsError("invalid-argument", "username is required.");
  }

  const ref = credentialRef(formId, username);
  if (!(await ref.get()).exists) {
    throw new HttpsError("not-found", `No credential "${username}" on this form.`);
  }

  await ref.delete();
  await bumpCredentialVersion(formId);
  await writeAudit({
    formId,
    username,
    action: "credential_deleted",
    ip: clientIp(request),
  });

  return { username };
});

module.exports = {
  viewerLogin,
  viewerGetFormMeta,
  viewerGetResponses,
  ownerGeneratePassword,
  ownerCreateCredential,
  ownerListCredentials,
  ownerResetCredential,
  ownerDeleteCredential,
};
