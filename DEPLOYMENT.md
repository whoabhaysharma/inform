# 🚀 Production Deployment Guide

Your application is now fully locked down with strict security rules and is ready for production deployment. Follow these exact steps to push your project live to the internet.

---

## 1. Prepare Environment Variables
Firebase Functions will automatically use the `.env` file in your `functions` folder during deployment.

1. Ensure `functions/.env` contains your real AWS credentials, your admin email, and a secure API token:
```env
AWS_ACCESS_KEY_ID=your_real_access_key
AWS_SECRET_ACCESS_KEY=your_real_secret_key
ADMIN_EMAIL=info@compliancebridgeadvisory.com
API_TOKEN=your_secure_random_string
```

## 2. Build the Frontend
You need to compile the React frontend into static, optimized HTML/CSS/JS.
Open your terminal in the root directory (where `package.json` is) and run:
```bash
npm run build
```
*(This will generate a `dist` folder containing your production website).*

## 3. Deploy to Firebase
You will deploy three things: Hosting (the website), Functions (the backend), and Firestore Rules (security).

Run the following command:
```bash
npx firebase deploy
```

**What this command does:**
*   **Hosting:** Uploads your `dist` folder to your public `.web.app` URL.
*   **Functions:** Uploads your Node.js backend and automatically provisions them on Google Cloud.
*   **Firestore:** Applies the strict security rules we just wrote to protect your database.

---

## 🛡️ Security Measures Implemented
*   **Firestore Rules Locked Down:** Users can only read/edit their own forms. Submissions can only be viewed by the form owner. New users can only create a profile with limits set strictly to `0`.
*   **Dynamic Admin Check:** The backend mathematically proves admin status via Custom Claims signed into the JWT token.
*   **Emulator Isolation:** The frontend automatically detects `localhost` vs `production`. When deployed, it will natively ignore the emulators and connect to your live database.
*   **Webhook Protection:** The `/webhookHandler` now strictly requires the Bearer token defined in your `.env`.
