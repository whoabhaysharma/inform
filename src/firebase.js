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

// Connect to Emulators if running locally
if (window.location.hostname === "localhost") {
  connectAuthEmulator(auth, "http://localhost:9099");
  connectFirestoreEmulator(db, "localhost", 8080);
  connectFunctionsEmulator(functions, "localhost", 5001);
}

analyticsSupported()
  .then((supported) => {
    if (supported && window.location.hostname !== "localhost") {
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
