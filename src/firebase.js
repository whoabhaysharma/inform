import { initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";
import { getFunctions, connectFunctionsEmulator } from "firebase/functions";
import { getAnalytics, isSupported as analyticsSupported, logEvent } from "firebase/analytics";
import { getPerformance } from "firebase/performance";

const firebaseConfig = {
  apiKey: "AIzaSyAlqeVQkOy08EvptnmAf_oyERjR1cT4Pms",
  authDomain: "inform-326bd.firebaseapp.com",
  projectId: "inform-326bd",
  storageBucket: "inform-326bd.firebasestorage.app",
  messagingSenderId: "1039788986282",
  appId: "1:1039788986282:web:fbb66194ef03afb70925d3",
  measurementId: "G-MDDSTSP569"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Services
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app);
let analytics = null;
let performance = null;

// Connect to the local emulators only when explicitly asked for.
//
// This used to trigger on `hostname === "localhost"`, which made behaviour
// depend on how the URL was typed: `localhost` silently switched to the
// emulator, while `127.0.0.1` hit PRODUCTION. For a build that can create,
// edit and delete real forms that is a dangerous default. The emulator is now
// opt-in, and every hostname behaves the same otherwise.
const useEmulators = import.meta.env.VITE_USE_EMULATORS === "true";

if (useEmulators) {
  connectAuthEmulator(auth, `http://${window.location.hostname}:9099`);
  connectFirestoreEmulator(db, window.location.hostname, 8180);
  connectFunctionsEmulator(functions, window.location.hostname, 5101);
  console.info("[Firebase] Using local emulators.");
}

analyticsSupported()
  .then((supported) => {
    // Only report from the deployed build, so local dev sessions do not
    // pollute production analytics.
    if (supported && import.meta.env.PROD) {
      analytics = getAnalytics(app);
      performance = getPerformance(app);
      logEvent(analytics, "inform_app_loaded");
      console.info("[Firebase] Analytics and Performance Monitoring enabled.");
    }
  })
  .catch((err) => {
    console.warn("[Firebase] Analytics unsupported in this environment:", err);
  });

function trackEvent(eventName, eventParams = {}) {
  if (!analytics) return;
  logEvent(analytics, eventName, eventParams);
}

function trackClientError(source, message) {
  trackEvent("client_error", {
    source,
    message: String(message || "unknown"),
  });
}

export { auth, db, functions, analytics, performance, trackEvent, trackClientError };
