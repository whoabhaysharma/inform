const { db } = require("../config");
const { enqueueEmailTask } = require("../utils/tasks");

async function handleWebhook(req, res) {
  const { formId, token: queryToken } = req.query;
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.split('Bearer ')[1] : null;
  const token = bearerToken || queryToken;

  if (!token || token !== process.env.API_TOKEN) {
    return res.status(401).send("Unauthorized: Missing or invalid API Token");
  }

  if (!formId) return res.status(400).send("No formId");

  try {
    // 1. Generate a unique submission ID locally in memory (0ms network latency!)
    const submissionId = db.collection("submissions").doc().id;

    // 2. Package the raw payload immediately
    const payload = {
      submissionId,
      formId,
      data: req.body || {},
      receivedAt: Date.now()
    };

    // 3. Queue the task in Cloud Tasks asynchronously (non-blocking, sub-10ms!)
    enqueueEmailTask(payload).catch(err => {
      console.error(`[Webhook] Asynchronous Cloud Tasks dispatch failed for form ${formId}:`, err);
    });

    // 4. Respond immediately to the client
    res.status(200).send("OK");
  } catch (err) {
    console.error("Webhook Error:", err);
    res.status(500).send({ error: err.message });
  }
}

module.exports = { handleWebhook };



