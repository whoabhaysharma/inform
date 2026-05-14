import { initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";
import { getStorage, connectStorageEmulator } from "firebase/storage";
import { getFunctions, connectFunctionsEmulator } from "firebase/functions";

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
const storage = getStorage(app);
const functions = getFunctions(app);

// Connect to Emulators if running locally
if (window.location.hostname === "localhost") {
  connectAuthEmulator(auth, "http://localhost:9099");
  connectFirestoreEmulator(db, "localhost", 8080);
  connectStorageEmulator(storage, "localhost", 9199);
  connectFunctionsEmulator(functions, "localhost", 5001);
}

export { auth, db, storage, functions };
