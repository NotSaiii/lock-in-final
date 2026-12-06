'use strict';
// Local server (your PC): runs the app and the daily-summary timer.
// On Vercel this file is not used; Vercel runs app.js directly.
const app = require('./app');
const scheduler = require('./src/scheduler');

const wantedPort = Number(process.env.PORT) || 3000;
// Locally we only listen on this computer (127.0.0.1). Other hosts can set HOST or NODE_ENV=production.
const host = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');

function listen(candidates) {
  const port = candidates[0];
  const server = app.listen(port, host);
  server.once('listening', () => {
    console.log(`\nLock-In Tracker is running.\nOpen this in your browser:  http://localhost:${port}\n`);
    if (port !== wantedPort) console.log(`(Port ${wantedPort} was not available, so port ${port} is being used.)\n`);
    if (!require('./src/email').provider()) console.warn('WARNING: email is not set up. Add GMAIL_USER and GMAIL_APP_PASSWORD to .env (see README).');
    scheduler.start();
  });
  server.once('error', (e) => {
    console.error(`Could not use port ${port}: ${e.code || ''} ${e.message}`);
    if (candidates.length > 1 && ['EADDRINUSE', 'EACCES', 'EADDRNOTAVAIL'].includes(e.code)) return listen(candidates.slice(1));
    console.error('\nThe server could not start. Please send this whole message to your helper.');
    process.exit(1);
  });
}

const fallbacks = [8080, 8787, 4000, 5000, 8000, 9090, 3456, 7777, 3001, 3002].filter((p) => p !== wantedPort);
listen([wantedPort, ...fallbacks]);
