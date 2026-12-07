import http from 'node:http';
import { createApp } from './app.js';

const { config, store, handler } = createApp();

const hasExplicitPort = Boolean(process.env.PORT);
const MAX_PORT_ATTEMPTS = hasExplicitPort ? 1 : 20;

function listenOnce(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      reject(err);
    };

    const onListening = () => {
      server.removeListener('error', onError);
      resolve(server.address().port);
    };

    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

async function startServer() {
  await store.init();

  const server = http.createServer(handler);

  const shutdown = () => {
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  let boundPort = null;
  for (let attempt = 0; attempt < MAX_PORT_ATTEMPTS; attempt += 1) {
    const candidatePort = config.port + attempt;
    try {
      boundPort = await listenOnce(server, candidatePort, config.host);
      break;
    } catch (err) {
      if (err.code === 'EADDRINUSE' && attempt + 1 < MAX_PORT_ATTEMPTS) {
        console.warn(`Port ${candidatePort} is in use; trying port ${candidatePort + 1}...`);
        continue;
      }
      if (err.code === 'EADDRINUSE') {
        console.error(
          `Error: Port ${candidatePort} is already in use. Stop the process using port ${candidatePort} or set PORT=<port> to use a different port.`
        );
      } else {
        console.error('Failed to start server:', err);
      }
      process.exit(1);
    }
  }

  console.log(`Library Management System API running at http://${config.host}:${boundPort}`);
  console.log(`Using JSON store: ${config.dataFile}`);
  console.log(`API endpoints index: http://${config.host}:${boundPort}/api`);
}

startServer().catch((err) => {
  console.error('Failed to initialize server:', err);
  process.exit(1);
});
