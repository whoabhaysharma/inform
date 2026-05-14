const { db, FieldValue } = require("../config");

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
    await db.collection("submissions").add({
      formId,
      data: req.body || {},
      timestamp: FieldValue.serverTimestamp(),
      status: 'queued'
    });
    res.status(200).send("OK");
  } catch (err) {
    console.error("Webhook Error:", err);
    res.status(500).send({ error: err.message });
  }
}

module.exports = { handleWebhook };
