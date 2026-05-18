const { SendEmailCommand } = require("@aws-sdk/client-ses");
const { sesClient } = require("../config");

/**
 * Format camelCase, snake_case, kebab-case, or space-separated keys to beautiful Title Case.
 */
function formatKey(key) {
  if (!key) return "";
  // Insert space before capital letters (camelCase to space separation)
  let formatted = key.replace(/([A-Z])/g, " $1");
  // Replace underscores and hyphens with spaces
  formatted = formatted.replace(/[_-]+/g, " ");
  // Trim spaces and capitalize the first letter of each word
  return formatted
    .trim()
    .split(/\s+/)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

/**
 * Format any submission value into a simple, user-friendly string.
 */
function formatValue(value) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    return value.map(val => formatValue(val)).join(", ");
  }
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

async function sendSubmissionEmail(formData, submissionData) {
  if (!formData.recipientEmails?.length) return;

  const data = submissionData.data || {};
  const keys = Object.keys(data);
  let fieldsHtml = "";
  let textBody = `New Form Submission\n\n`;
  textBody += `You received a new submission on your form: ${formData.name || 'Unnamed Form'}\n\n`;

  if (keys.length === 0) {
    fieldsHtml = `
      <div style="padding: 24px; text-align: center; color: #64748b; font-style: italic; font-size: 14px; background-color: #f8fafc; border-radius: 8px; border: 1px solid #e2e8f0;">
        No submission data was provided.
      </div>
    `;
    textBody += "No submission data was provided.\n";
  } else {
    fieldsHtml = `
      <div style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
    `;
    keys.forEach((key, index) => {
      const label = formatKey(key);
      const val = formatValue(data[key]);
      const isLast = index === keys.length - 1;
      const borderStyle = isLast ? "" : "border-bottom: 1px solid #e2e8f0;";
      const bgStyle = index % 2 === 0 ? "background-color: #ffffff;" : "background-color: #f8fafc;";

      fieldsHtml += `
        <div style="padding: 16px 20px; ${bgStyle} ${borderStyle}">
          <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: #64748b; margin-bottom: 6px;">${label}</div>
          <div style="font-size: 14px; color: #1e293b; line-height: 1.5; white-space: pre-wrap; word-break: break-word; font-weight: 500;">${val}</div>
        </div>
      `;
      textBody += `${label}: ${val}\n`;
    });
    fieldsHtml += `
      </div>
    `;
  }

  textBody += `\n---\nThis email was automatically sent via Inform, a product of Bythub. View submissions at https://inform.bythub.in\n`;

  // Smart detection of submitter email for Reply-To header to avoid standard "no-reply" bounces
  let replyToAddresses = undefined;
  const emailKey = keys.find(k => {
    const l = k.toLowerCase().replace(/[^a-z]/g, '');
    return l === 'email' || l === 'emailaddress' || l === 'contactemail' || l === 'mail';
  });
  if (emailKey && data[emailKey] && typeof data[emailKey] === 'string' && data[emailKey].includes('@')) {
    replyToAddresses = [data[emailKey].trim()];
  }

  const htmlBody = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>New Form Submission</title>
      </head>
      <body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;">
        <!-- Hidden Preheader Text to prevent mail clients showing code snippet -->
        <div style="display: none; max-height: 0px; overflow: hidden; font-size: 1px; color: #f8fafc; line-height: 1px;">
          New submission received on your form ${formData.name || 'Unnamed Form'}.
        </div>

        <div style="background-color: #f8fafc; padding: 40px 16px; min-height: 100%;">
          <div style="max-width: 580px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05), 0 2px 4px -1px rgba(0, 0, 0, 0.02); overflow: hidden; border: 1px solid #e2e8f0;">
            <!-- Top Gradient Accent -->
            <div style="height: 6px; background: linear-gradient(90deg, #6366f1 0%, #a855f7 100%);"></div>
            
            <!-- Branding Header -->
            <div style="padding: 32px 32px 24px 32px; border-bottom: 1px solid #f1f5f9;">
              <span style="font-size: 10px; font-weight: 700; letter-spacing: 1.5px; color: #8a8f9c; text-transform: uppercase; display: block; margin-bottom: 4px;">BYTHUB PRODUCT</span>
              <span style="font-size: 26px; font-weight: 800; color: #0f172a; font-style: italic; letter-spacing: -0.5px;">Inform<span style="color: #6366f1; font-style: normal;">.</span></span>
            </div>
            
            <!-- Intro -->
            <div style="padding: 32px 32px 16px 32px;">
              <h2 style="margin: 0 0 12px 0; font-size: 20px; font-weight: 700; color: #0f172a; line-height: 1.3;">New Form Submission</h2>
              <p style="margin: 0; font-size: 15px; color: #475569; line-height: 1.5;">
                You received a new submission on your form <strong>${formData.name || 'Unnamed Form'}</strong>.
              </p>
            </div>
            
            <!-- Fields List -->
            <div style="padding: 8px 32px 32px 32px;">
              ${fieldsHtml}
            </div>
            
            <!-- Footer -->
            <div style="padding: 32px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; text-align: center;">
              <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.6;">
                This submission was sent via <span style="font-weight: 600; color: #0f172a;">Inform</span>, an automated form notification system.
              </p>
              <p style="margin: 8px 0 0 0; font-size: 12px; color: #94a3b8;">
                A product of <a href="https://bythub.in" style="color: #6366f1; text-decoration: none; font-weight: 600;">Bythub</a>.
              </p>
            </div>
          </div>
        </div>
      </body>
    </html>
  `;

  const params = {
    Destination: { ToAddresses: formData.recipientEmails },
    Message: {
      Body: {
        Html: {
          Data: htmlBody
        },
        Text: {
          Data: textBody
        }
      },
      Subject: { Data: formData.emailSubject || `[Inform] New Data: ${formData.name}` },
    },
    Source: process.env.SENDER_EMAIL || "notifications@inform.bythub.in",
    ...(replyToAddresses ? { ReplyToAddresses: replyToAddresses } : {})
  };

  return sesClient.send(new SendEmailCommand(params));
}

module.exports = { sendSubmissionEmail };
