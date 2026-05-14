const http = require('http');

const options = {
  hostname: 'localhost',
  port: 5001,
  path: '/demo-project-123/us-central1/triggerJob',
  method: 'GET'
};

console.log('🚀 Triggering background processor...');

const req = http.request(options, (res) => {
  let data = '';
  res.on('data', (chunk) => { data += chunk; });
  res.on('end', () => {
    if (res.statusCode === 200) {
      const result = JSON.parse(data);
      console.log(`✅ Success! Processed ${result.processed} submissions.`);
    } else {
      console.error(`❌ Failed with status ${res.statusCode}:`, data);
    }
  });
});

req.on('error', (e) => {
  console.error(`❌ Connection error: ${e.message}. Is the emulator running?`);
});

req.end();
