/**
 * Viewer session token storage.
 *
 * Viewers are not Firebase Auth users, so there is no SDK-managed credential to
 * lean on. The signed session token from `viewerLogin` is kept in
 * sessionStorage rather than localStorage so it disappears when the tab closes,
 * and never touches a Firebase Auth session for the owner.
 */

const tokenKey = (formId) => `inform.viewer.${formId}`;

export function getViewerToken(formId) {
  if (!formId) return null;
  try {
    return sessionStorage.getItem(tokenKey(formId));
  } catch {
    // Private browsing / disabled storage: treat as signed out.
    return null;
  }
}

export function setViewerToken(formId, token) {
  if (!formId || !token) return;
  try {
    sessionStorage.setItem(tokenKey(formId), token);
  } catch {
    // Non-fatal: the session simply will not survive a reload.
  }
}

export function clearViewerToken(formId) {
  if (!formId) return;
  try {
    sessionStorage.removeItem(tokenKey(formId));
  } catch {
    // Nothing to do.
  }
}

/**
 * A viewer hitting an auth error has an expired or revoked session, so the
 * token is worthless. Clear it before bouncing to the login screen.
 */
export function isSessionError(err) {
  const code = err?.code || "";
  return (
    code.includes("permission-denied") ||
    code.includes("unauthenticated") ||
    code.includes("resource-exhausted")
  );
}
