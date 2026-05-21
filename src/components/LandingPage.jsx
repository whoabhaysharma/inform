import React from 'react';
import { useNavigate } from 'react-router-dom';
import { auth, trackEvent, trackClientError } from '../firebase';
import { signInWithPopup, GoogleAuthProvider } from 'firebase/auth';

const LandingPage = () => {
  const navigate = useNavigate();

  const handleLogin = async () => {
    try {
      trackEvent('login_attempt', { provider: 'google' });
      await signInWithPopup(auth, new GoogleAuthProvider());
      trackEvent('login_success', { provider: 'google' });
      navigate('/app');
    } catch (error) {
      console.error("Login failed", error);
      trackClientError('login_failed', error?.message);
    }
  };

  return (
    <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center font-sans">
      <div className="text-center">
        <h1 className="text-6xl font-bold tracking-tighter mb-8 italic">Inform.</h1>
        <p className="text-neutral-500 mb-12">Login to manage your forms.</p>
        <button 
          onClick={handleLogin}
          className="px-10 py-4 bg-white text-black text-xs font-black tracking-widest uppercase hover:bg-neutral-200 transition-all"
        >
          Login with Google
        </button>
      </div>
    </div>
  );
};

export default LandingPage;
