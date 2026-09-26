import { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import { setViewerToken, getViewerToken } from '../viewerSession';
import { LABEL, HINT, INPUT, BTN_PRIMARY, BTN_GHOST } from './ui/styles';

const ViewerLogin = () => {
  const { formId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [error, setError] = useState(location.state?.message || '');
  const [busy, setBusy] = useState(false);

  // A still-present token means there is no reason to show the form again.
  useEffect(() => {
    if (getViewerToken(formId)) {
      navigate(`/viewer/${formId}/responses`, { replace: true });
    }
  }, [formId, navigate]);

  const submit = async (e) => {
    e.preventDefault();
    if (busy || !username || !password) return;

    setError('');
    setBusy(true);

    try {
      const login = httpsCallable(functions, 'viewerLogin');
      const { data } = await login({ formId, username, password });
      setViewerToken(formId, data.token);
      setPassword('');
      navigate(`/viewer/${formId}/responses`, { replace: true });
    } catch (err) {
      setError(err?.message || 'Sign in failed. Please try again.');
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-black text-white selection:bg-white selection:text-black font-sans antialiased flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-3 justify-center mb-12 sm:mb-16">
          <div className="w-5 h-5 border-2 border-white rotate-45 flex items-center justify-center">
            <div className="w-1.5 h-1.5 bg-white rounded-full" />
          </div>
          <div className="font-black tracking-[0.3em] text-sm uppercase italic">Inform</div>
        </div>

        <div className="text-center mb-10 sm:mb-12">
          <h1 className="text-3xl font-bold tracking-tighter">Viewer sign in</h1>
          <p className={`${LABEL} text-neutral-500 mt-3`}>Read-only access to submissions</p>
        </div>

        <form onSubmit={submit} className="bg-[#0a0a0a] border border-white/5 p-6 sm:p-10">
          <div className="mb-6">
            <label htmlFor="viewer-username" className={`${LABEL} block mb-3`}>
              Username
            </label>
            <input
              id="viewer-username"
              autoFocus
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck="false"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. reviewer"
              className={INPUT}
            />
          </div>

          <div className="mb-8">
            <label htmlFor="viewer-password" className={`${LABEL} block mb-3`}>
              Password
            </label>
            <div className="relative">
              <input
                id="viewer-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyUp={(e) => setCapsLock(e.getModifierState?.('CapsLock') ?? false)}
                onKeyDown={(e) => setCapsLock(e.getModifierState?.('CapsLock') ?? false)}
                placeholder="••••••••••••"
                aria-describedby={capsLock ? 'viewer-caps-warning' : undefined}
                className={`${INPUT} pr-24`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-pressed={showPassword}
                className={`${BTN_GHOST} absolute right-3 top-1/2 -translate-y-1/2 text-[11px] px-2 py-1`}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            {capsLock && (
              <p id="viewer-caps-warning" className={`${LABEL} text-yellow-500/90 mt-3`} role="status">
                ⚠ Caps Lock is on
              </p>
            )}
          </div>

          {error && (
            <div className="mb-6 border border-red-500/30 bg-red-500/5 p-4" role="alert">
              <p className={`${LABEL} text-red-400 leading-relaxed`}>{error}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={busy || !username || !password}
            className={`${BTN_PRIMARY} w-full py-5 text-[11px]`}
          >
            {busy ? 'Checking…' : 'Sign in'}
          </button>

          <p className={`${HINT} mt-6 text-center`}>
            Lost your password? Ask the person who shared this form with you.
          </p>
        </form>

        <p className="text-center mt-8">
          <Link to="/" className={`${BTN_GHOST} text-[11px] inline-block`}>
            ← Back
          </Link>
        </p>
      </div>
    </div>
  );
};

export default ViewerLogin;
