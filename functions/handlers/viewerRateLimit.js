const crypto = require("crypto");
const { db, FieldValue } = require("../config");
const { Timestamp } = require("firebase-admin/firestore");

/**
 * Brute-force protection for `viewerLogin`.
 *
 * The login endpoint is reachable from the public internet, so this is the
 * control that actually protects the credentials. Two buckets are tracked:
 *
 *   - per username+IP, at a tight limit, to slow a targeted guess at one account
 *   - per IP, at a looser limit, to stop spraying many usernames from one host
 *
 * The per-IP limit is deliberately higher than the per-username limit so a
 * shared/NAT'd office IP with several legitimate viewers is not locked out.
 *
 * Document IDs are hashed: the raw IP and username are stored as fields, but
 * keeping them out of the path also keeps the ID space bounded.
 */

const COLLECTION = "authRateLimits";
const WINDOW_MS = 15 * 60 * 1000;
const USERNAME_ATTEMPT_LIMIT = 5; // per username + IP
const IP_ATTEMPT_LIMIT = 20; // per IP, across all usernames

function hashKey(value) {
  return crypto
    .createHash("sha256")
    .update(String(value))
    .digest("hex")
    .slice(0, 32);
}

function ipBucketRef(ip) {
  return db.collection(COLLECTION).doc(`ip_${hashKey(ip)}`);
}

function usernameBucketRef(formId, username, ip) {
  return db
    .collection(COLLECTION)
    .doc(`usr_${hashKey(`${formId}|${username}|${ip}`)}`);
}

function windowExpiry(now) {
  return Timestamp.fromMillis(now + WINDOW_MS);
}

/**
 * Atomically check the buckets and record the attempt. Check and increment must
 * be one transaction, otherwise parallel requests could all read a stale count
 * and sail past the limit.
 *
 * @returns {Promise<{allowed: boolean, retryAfterSeconds: number}>}
 */
async function beginLoginAttempt({ formId, username, ip }) {
  const ipRef = ipBucketRef(ip);
  const usernameRef = usernameBucketRef(formId, username, ip);

  return db.runTransaction(async (tx) => {
    const [ipSnap, usernameSnap] = await Promise.all([
      tx.get(ipRef),
      tx.get(usernameRef),
    ]);

    const now = Date.now();

    const lockedFor = (snap, limit) => {
      if (!snap.exists) return 0;
      const data = snap.data();
      const expiresAt = data.expiresAt?.toMillis?.() ?? 0;
      if (expiresAt <= now) return 0; // window elapsed, counter is stale
      if ((data.attempts || 0) < limit) return 0;
      return expiresAt;
    };

    const usernameLockedUntil = lockedFor(usernameSnap, USERNAME_ATTEMPT_LIMIT);
    const ipLockedUntil = lockedFor(ipSnap, IP_ATTEMPT_LIMIT);
    const lockedUntil = Math.max(usernameLockedUntil, ipLockedUntil);

    if (lockedUntil > 0) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil((lockedUntil - now) / 1000),
      };
    }

    for (const [ref, snap] of [
      [usernameRef, usernameSnap],
      [ipRef, ipSnap],
    ]) {
      const data = snap.exists ? snap.data() : null;
      const expiresAt = data?.expiresAt?.toMillis?.() ?? 0;
      const windowElapsed = !data || expiresAt <= now;

      tx.set(
        ref,
        {
          attempts: windowElapsed ? 1 : (data.attempts || 0) + 1,
          windowStartedAt: windowElapsed
            ? FieldValue.serverTimestamp()
            : data.windowStartedAt,
          expiresAt: windowExpiry(now),
        },
        { merge: true }
      );
    }

    return { allowed: true, retryAfterSeconds: 0 };
  });
}

/**
 * Called after a successful login. Clears the username bucket so someone who
 * fumbled a couple of typos is not left locked out, but deliberately leaves the
 * per-IP bucket to decay on its own so a host that keeps guessing stays capped.
 */
async function clearUsernameAttempts({ formId, username, ip }) {
  try {
    await usernameBucketRef(formId, username, ip).delete();
  } catch {
    // A stale counter is harmless; it expires on its own.
  }
}

module.exports = {
  WINDOW_MS,
  USERNAME_ATTEMPT_LIMIT,
  IP_ATTEMPT_LIMIT,
  beginLoginAttempt,
  clearUsernameAttempts,
};
