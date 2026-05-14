# Inform | Webhook API Documentation

This document explains how to integrate your forms with the Inform platform.

## ⚡ Endpoint URL

Replace `<region>` and `<project-id>` with your Firebase project details.

**Production:**
`https://us-central1-inform-326bd.cloudfunctions.net/webhookHandler`

**Local Development (Emulator):**
`http://localhost:5001/inform-326bd/us-central1/webhookHandler`

---

## 🛡️ Authentication

All requests must include the `API_TOKEN` configured in your backend `.env`.

**Header (Recommended):**
`Authorization: Bearer inform_secret_token_123`

**Query Parameter:**
`?token=inform_secret_token_123`

---

## 📥 Usage

To send a form submission, make a **POST** request with the following details:

### 1. Query Parameters
| Parameter | Required | Description |
| :--- | :--- | :--- |
| `formId` | Yes | The unique ID of your form (found in the dashboard). |
| `token` | No* | Your API token (if not using the Authorization header). |

### 2. Request Body
The API accepts **any valid JSON object**. There is no fixed schema, allowing you to capture any fields you need.

**Example Payload:**
```json
{
  "name": "Jane Doe",
  "email": "jane@example.com",
  "subject": "Inquiry about services",
  "message": "I would like to know more about your monochromatic platform."
}
```

---

## 🚀 Example Integration (cURL)

```bash
curl -X POST "https://us-central1-inform-326bd.cloudfunctions.net/webhookHandler?formId=YOUR_FORM_ID" \
     -H "Authorization: Bearer inform_secret_token_123" \
     -H "Content-Type: application/json" \
     -d '{
       "name": "Alex",
       "message": "Testing the monochromatic mailer!"
     }'
```

## 📧 Processing
Once received, the submission will be queued. Our background processor runs every minute to validate your account limits and dispatch an email to the recipients configured in your dashboard.
