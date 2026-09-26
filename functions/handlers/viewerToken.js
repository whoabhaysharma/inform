const jwt = require("jsonwebtoken");

/**
 * Session tokens for read-only form viewers.
 *
 * Viewers are not Firebase Auth users, so there is no ID token to lean on. We
 * mint our own short-lived HMAC-signed token instead. The important design note
 * is that the token is *stateless*: to make a logout, a password reset or a
 * deleted credential take effect immediately we also embed a `cv`
 * (credentialVersion) counter, and every request re-checks that counter against
 * Firestore. Bumping the version on the form invalidates every token that was
 * already issued, without waiting out the expiry.
 */

const ALGORITHM = "HS256";
const TOKEN_VERSION = 1;
const TOKEN_TTL_SECONDS = 60 * 60; // 60 minutes
const MIN_SECRET_LENGTH = 32;

function getSecret() {
  const secret = process.env.VIEWER_TOKEN_SECRET;
  if (!secret) {
    throw new Error("VIEWER_TOKEN_SECRET is not set. Add it to functions/.env");
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `VIEWER_TOKEN_SECRET must be at least ${MIN_SECRET_LENGTH} characters`
    );
  }
  return secret;
}

/**
 * @param {{formId: string, username: string, credentialVersion: number}} claims
 * @returns {string} signed JWT
 */
function signViewerToken({ formId, username, credentialVersion }) {
  return jwt.sign(
    {
      v: TOKEN_VERSION,
      f: formId, // form this token is bound to; never honoured for another form
      u: username,
      cv: credentialVersion,
    },
    getSecret(),
    { algorithm: ALGORITHM, expiresIn: TOKEN_TTL_SECONDS }
  );
}

/**
 * @param {string} token
 * @returns {{formId: string, username: string, credentialVersion: number}}
 * @throws {Error} with `.code` set to MISSING | EXPIRED | INVALID
 */
function verifyViewerToken(token) {
  if (typeof token !== "string" || token.length === 0) {
    const err = new Error("Missing token");
    err.code = "MISSING";
    throw err;
  }

  let payload;
  try {
    payload = jwt.verify(token, getSecret(), { algorithms: [ALGORITHM] });
  } catch (err) {
    // Pin the algorithm on verify too, so an "alg: none" token cannot be forged.
    err.code = err.name === "TokenExpiredError" ? "EXPIRED" : "INVALID";
    throw err;
  }

  if (payload.v !== TOKEN_VERSION || !payload.f || !payload.u) {
    const err = new Error("Malformed token payload");
    err.code = "INVALID";
    throw err;
  }

  return {
    formId: payload.f,
    username: payload.u,
    credentialVersion: payload.cv,
  };
}

function tokenTtlSeconds() {
  return TOKEN_TTL_SECONDS;
}

module.exports = { signViewerToken, verifyViewerToken, tokenTtlSeconds };
