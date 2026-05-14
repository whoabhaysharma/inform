const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const { SESClient } = require("@aws-sdk/client-ses");

// Initialize Admin
initializeApp();
const db = getFirestore();
const auth = getAuth();

// Initialize SES
const sesClient = new SESClient({
  region: "us-east-1",
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  }
});

module.exports = { db, auth, FieldValue, sesClient };
