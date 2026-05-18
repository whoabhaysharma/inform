const { SendEmailCommand } = require("@aws-sdk/client-ses");
const { sesClient } = require("../config");

async function sendSubmissionEmail(formData, submissionData) {
  if (!formData.recipientEmails?.length) return;

  const params = {
    Destination: { ToAddresses: formData.recipientEmails },
    Message: {
      Body: {
        Html: {
          Data: `
            <div style="font-family: monospace; background: #000; color: #fff; padding: 30px; border: 1px solid #333;">
              <h2 style="border-bottom: 1px solid #333; padding-bottom: 15px;">New Submission: ${formData.name}</h2>
              <pre style="background: #0a0a0a; padding: 15px; border-left: 2px solid #fff;">${JSON.stringify(submissionData.data, null, 2)}</pre>
            </div>
          `
        }
      },
      Subject: { Data: formData.emailSubject || `[Inform] New Data: ${formData.name}` },
    },
    Source: process.env.SENDER_EMAIL || "notifications@inform.bythub.in",
  };

  return sesClient.send(new SendEmailCommand(params));
}

module.exports = { sendSubmissionEmail };
