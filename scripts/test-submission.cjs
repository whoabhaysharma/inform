const http = require('http');

const formId = process.argv[2] || '2dFmEHkSVBkyNotDQHVY';
const data = JSON.stringify({
  name: "Test User",
  email: "test@example.com",
  message: "Automated test submission at " + new Date().toLocaleTimeString(),
  metadata: {
    browser: "Node.js Script",
    environment: "Development"
  }
});

const options = {
  hostname: 'localhost',
  port: 5001,
  path: `/demo-project-123/us-central1/webhookHandler?formId=${formId}`,
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': data.length
  }
};

console.log(`📡 Sending test submission for form: ${formId}...`);

const req = http.request(options, (res) => {
  let body = '';
  res.on('data', (chunk) => { body += chunk; });
  res.on('end', () => {
    if (res.statusCode === 200) {
      console.log('✅ Submission recorded successfully!');
    } else {
      console.error(`❌ Failed with status ${res.statusCode}:`, body);
    }
  });
});

req.on('error', (e) => {
  console.error(`❌ Connection error: ${e.message}. Is the emulator running?`);
});

req.write(data);
req.end();
