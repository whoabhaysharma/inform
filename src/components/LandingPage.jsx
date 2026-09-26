import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth, trackEvent, trackClientError } from '../firebase';
import { signInWithPopup, GoogleAuthProvider } from 'firebase/auth';
import { LABEL, HINT, BTN_PRIMARY } from './ui/styles';

/** Turns a Firebase auth error code into something a person can act on. */
function friendlyAuthError(error) {
  const code = error?.code || '';
  if (code === 'auth/popup-closed-by-user') return null; // deliberate cancel
  if (code === 'auth/popup-blocked') {
    return 'Your browser blocked the sign-in popup. Allow popups for this site and try again.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Could not reach Google. Check your connection and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not authorised for sign-in. Contact the site owner.';
  }
  return 'Sign-in failed. Please try again.';
}

const LandingPage = () => {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async () => {
    if (busy) return;
    setError('');
    setBusy(true);

    try {
      trackEvent('login_attempt', { provider: 'google' });
      await signInWithPopup(auth, new GoogleAuthProvider());
      trackEvent('login_success', { provider: 'google' });
      navigate('/app');
    } catch (err) {
      console.error('Login failed', err);
      trackClientError('login_failed', err?.message);
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center font-sans antialiased p-6">
      <div className="text-center max-w-md w-full">
        <h1 className="text-5xl sm:text-6xl font-bold tracking-tighter mb-6 italic">Inform.</h1>
        <p className={`${LABEL} text-neutral-500 mb-10`}>Sign in to manage your forms</p>

        <button
          type="button"
          onClick={handleLogin}
          disabled={busy}
          aria-busy={busy}
          className={`${BTN_PRIMARY} px-10 py-4 text-[11px]`}
        >
          {busy ? 'Opening Google…' : 'Sign in with Google'}
        </button>

        {error && (
          <div className="mt-8 border border-red-500/30 bg-red-500/5 p-4 text-left" role="alert">
            <p className={`${LABEL} text-red-400 leading-relaxed`}>{error}</p>
          </div>
        )}

        <p className={`${HINT} mt-10`}>
          Collecting form submissions and forwarding them to your inbox.
        </p>
      </div>
    </div>
  );
};

export default LandingPage;
