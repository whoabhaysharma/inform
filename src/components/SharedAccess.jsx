import { useState, useEffect, useCallback } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import { useToast } from './ui/Toast';
import { PlainField } from './ui/Field';
import {
  SECTION_TITLE,
  LABEL,
  LABEL_FAINT,
  HINT,
  INPUT,
  MONO,
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_GHOST,
  BTN_DANGER,
} from './ui/styles';
import { formatRelative } from '../lib/format';

/**
 * Owner-facing management of the read-only viewer credentials for one form.
 *
 * Each credential is a username + password scoped to this form only. There is
 * no viewer account, no email and no verification.
 */
const SharedAccess = ({ formId, formName }) => {
  const toast = useToast();

  const [credentials, setCredentials] = useState([]);
  const [loading, setLoading] = useState(true);
  const [username, setUsername] = useState('');
  const [label, setLabel] = useState('');
  const [password, setPassword] = useState('');
  const [warnings, setWarnings] = useState([]);
  const [busy, setBusy] = useState(false);
  const [resetTarget, setResetTarget] = useState(null);
  const [resetPassword, setResetPassword] = useState('');

  const fetchCredentials = useCallback(async () => {
    const call = httpsCallable(functions, 'ownerListCredentials');
    const { data } = await call({ formId });
    return data.credentials || [];
  }, [formId]);

  /** Refresh after a mutation. */
  const load = useCallback(async () => {
    if (!formId) return;
    setLoading(true);
    try {
      setCredentials(await fetchCredentials());
    } catch (err) {
      toast.error(err?.message || 'Could not load shared access.');
    } finally {
      setLoading(false);
    }
  }, [formId, fetchCredentials, toast]);

  // Initial load. `loading` already starts as true, so nothing is set
  // synchronously here and the state update lands in the async callback.
  useEffect(() => {
    if (!formId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const result = await fetchCredentials();
        if (!cancelled) setCredentials(result);
      } catch (err) {
        if (!cancelled) toast.error(err?.message || 'Could not load shared access.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [formId, fetchCredentials, toast]);

  // The form fields start empty and are never synced from props. SettingsModal
  // keys this component on formId, so opening a different form remounts it
  // with clean state rather than needing a reset effect.

  const viewerLink = `${window.location.origin}/viewer/${formId}/login`;

  const generate = async () => {
    try {
      const call = httpsCallable(functions, 'ownerGeneratePassword');
      const { data } = await call({});
      setPassword(data.password);
      setWarnings([]);
    } catch (err) {
      toast.error(err?.message || 'Could not generate a password.');
    }
  };

  const copy = async (text, what) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copied.`);
    } catch {
      toast.error('Could not copy. Select the text and copy manually.');
    }
  };

  const create = async (e) => {
    e.preventDefault();
    if (busy) return;
    setWarnings([]);
    setBusy(true);
    try {
      const call = httpsCallable(functions, 'ownerCreateCredential');
      const { data } = await call({ formId, username, password, label });
      setWarnings(data.warnings || []);
      toast.success(`Read-only access created for "${data.username}".`);
      setUsername('');
      setLabel('');
      setPassword('');
      load();
    } catch (err) {
      toast.error(err?.message || 'Could not create access.');
    } finally {
      setBusy(false);
    }
  };

  const reset = async (target) => {
    if (busy) return;
    setBusy(true);
    try {
      const call = httpsCallable(functions, 'ownerResetCredential');
      const { data } = await call({
        formId,
        username: target,
        password: resetPassword,
      });
      if (data.warnings?.length) setWarnings(data.warnings);
      toast.success(`Password reset for "${data.username}". They must sign in again.`);
      setResetTarget(null);
      setResetPassword('');
      load();
    } catch (err) {
      toast.error(err?.message || 'Could not reset the password.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (target) => {
    if (busy) return;
    if (
      !window.confirm(
        `Remove all access for "${target}"? Any active session ends immediately.`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const call = httpsCallable(functions, 'ownerDeleteCredential');
      await call({ formId, username: target });
      toast.success(`Access removed for "${target}".`);
      load();
    } catch (err) {
      toast.error(err?.message || 'Could not remove access.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="shared-access">
      <h3 className={`${SECTION_TITLE} mb-2`}>Shared access</h3>
      <p className={`${HINT} mb-6`}>
        Give someone read-only access to{' '}
        <span className="text-neutral-300">{formName || 'this form'}</span>&apos;s
        submissions. No account or email needed — they get a username and password and
        can never change anything.
      </p>

      <div className="flex flex-col sm:flex-row gap-1 bg-white/[0.02] border border-white/5 p-1 mb-6">
        <div className={`${MONO} flex-1 p-4 text-neutral-500 truncate self-center`}>
          {viewerLink}
        </div>
        <button
          type="button"
          onClick={() => copy(viewerLink, 'Viewer link')}
          className={`${BTN_PRIMARY} px-6 py-4 text-[11px]`}
        >
          Copy link
        </button>
      </div>

      <div className="space-y-3 mb-8">
        {loading && <p className={`${LABEL_FAINT} py-2`}>Loading…</p>}

        {!loading &&
          credentials.map((c) => (
            <div
              key={c.username}
              className="bg-white/[0.02] border border-white/5 p-5 flex flex-col gap-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-black break-all">{c.username}</div>
                  <div className={`${LABEL_FAINT} mt-1`}>
                    {c.label ? `${c.label} · ` : ''}
                    {c.lastUsedAt
                      ? `last signed in ${formatRelative(c.lastUsedAt)}`
                      : 'never signed in'}
                  </div>
                </div>
                <div className="flex items-center gap-5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setResetTarget(resetTarget === c.username ? null : c.username);
                      setResetPassword('');
                    }}
                    className={`${BTN_GHOST} text-[11px]`}
                  >
                    {resetTarget === c.username ? 'Cancel' : 'Reset password'}
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(c.username)}
                    disabled={busy}
                    className={`${BTN_DANGER} text-[11px]`}
                  >
                    Remove
                  </button>
                </div>
              </div>

              {resetTarget === c.username && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    reset(c.username);
                  }}
                  className="flex gap-1 bg-black/40 border border-white/5 p-1"
                >
                  <input
                    autoFocus
                    type="text"
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    placeholder="New password"
                    aria-label={`New password for ${c.username}`}
                    className={`${INPUT} font-mono`}
                  />
                  <button
                    type="submit"
                    disabled={busy || !resetPassword}
                    className={`${BTN_PRIMARY} px-6 text-[11px]`}
                  >
                    Set
                  </button>
                </form>
              )}
            </div>
          ))}

        {!loading && credentials.length === 0 && (
          <p className={`${LABEL_FAINT} py-4`}>No one has access yet</p>
        )}
      </div>

      <form onSubmit={create} className="bg-black/40 border border-white/5 p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <PlainField
            label="Username"
            value={username}
            onChange={setUsername}
            placeholder="e.g. reviewer"
            mono
            maxLength={32}
          />
          <PlainField
            label="Label (optional)"
            value={label}
            onChange={setLabel}
            placeholder="e.g. Finance team"
            maxLength={80}
          />
        </div>

        <div>
          <label htmlFor="shared-access-password" className={`${LABEL} block mb-2`}>
            Password
          </label>
          <div className="flex gap-1">
            <input
              id="shared-access-password"
              type="text"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Generate one, or type your own"
              className={`${INPUT} font-mono`}
            />
            <button
              type="button"
              onClick={generate}
              className={`${BTN_SECONDARY} px-6 text-[11px] shrink-0`}
            >
              Generate
            </button>
          </div>
          {password && (
            <button
              type="button"
              onClick={() => copy(password, 'Password')}
              className={`${BTN_GHOST} mt-2 text-[11px]`}
            >
              Copy password
            </button>
          )}
        </div>

        {warnings.length > 0 && (
          <div className="border border-yellow-500/30 bg-yellow-500/5 p-4 space-y-1">
            {warnings.map((w) => (
              <p key={w} className={`${LABEL_FAINT} text-yellow-500/90`}>
                ⚠ {w}
              </p>
            ))}
          </div>
        )}

        <button
          type="submit"
          disabled={busy || !username || !password}
          className={`${BTN_PRIMARY} w-full py-4 text-[11px]`}
        >
          {busy ? 'Working…' : 'Grant read-only access'}
        </button>
      </form>
    </section>
  );
};

export default SharedAccess;
