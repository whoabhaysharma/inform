const { getFunctions } = require("firebase-admin/functions");

/**
 * Enqueues a raw submission payload directly into the Cloud Tasks queue.
 * Handles production queueing and provides a fallback for local emulator execution.
 * 
 * @param {object} payload - The raw payload containing formId and data
 */
async function enqueueEmailTask(payload) {
  const region = process.env.FUNCTION_REGION || "us-central1";
  const queueName = `locations/${region}/functions/emailQueueWorker`;
  
  try {
    const queue = getFunctions().taskQueue(queueName);
    await queue.enqueue(payload);
    console.log(`[CloudTasks] Natively enqueued task for form ${payload.formId}`);
  } catch (error) {
    console.warn(`[CloudTasks] Native enqueue failed. Checking local emulator HTTP fallback...`, error.message);
    
    // Fallback for local development: trigger via direct HTTP request to the local emulator endpoint
    if (process.env.FUNCTIONS_EMULATOR === "true") {
      const projectId = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || "inform";
      const url = `http://127.0.0.1:5001/${projectId}/${region}/emailQueueWorker`;
      
      console.log(`[CloudTasks] Dispatching direct HTTP POST to emulator: ${url}`);
      
      try {
        const http = require("http");
        const data = JSON.stringify({ data: payload });
        
        const req = http.request(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(data)
          }
        }, (res) => {
          res.resume(); // Consume response data to free up memory
          res.on("end", () => {
            console.log(`[CloudTasks] Local fallback HTTP request ended with status: ${res.statusCode}`);
          });
        });
        
        req.on("error", (e) => {
          console.error(`[CloudTasks] Local fallback HTTP request failed:`, e);
        });
        
        req.write(data);
        req.end();
      } catch (fallbackErr) {
        console.error("[CloudTasks] Local HTTP fallback execution failed:", fallbackErr);
      }
    } else {
      // Re-throw in production to guarantee visibility of errors
      throw error;
    }
  }
}

module.exports = { enqueueEmailTask };
