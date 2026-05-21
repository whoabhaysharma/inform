import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import LandingPage from './components/LandingPage';
import Dashboard from './components/Dashboard';
import { auth, trackClientError } from './firebase';
import { onAuthStateChanged } from 'firebase/auth';

// Helper to protect routes
const ProtectedRoute = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);
  
  if (loading) return (
    <div className="h-screen bg-black flex items-center justify-center">
      <div className="relative">
        <div className="w-10 h-10 border-2 border-white rotate-45 flex items-center justify-center animate-pulse">
          <div className="w-2.5 h-2.5 bg-white rounded-full"></div>
        </div>
      </div>
    </div>
  );
  
  if (!user) return <Navigate to="/" />;
  return children;
};

const App = () => {
  useEffect(() => {
    const onWindowError = (event) => {
      trackClientError('window_error', event?.message || event?.error?.message);
    };
    const onUnhandledRejection = (event) => {
      trackClientError('unhandled_rejection', event?.reason?.message || String(event?.reason));
    };

    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);

    return () => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, []);

  return (
    <Router>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route 
          path="/app" 
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          } 
        />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </Router>
  );
};

export default App;
