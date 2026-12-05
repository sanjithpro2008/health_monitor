import http from 'http';
import os from 'os';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { db, initDb } from './database/db';
import { seedDemoUsers } from './services/authService';
import { listDevices, sweepStaleDevices } from './services/deviceService';
import { startEcgWriter, stopEcgWriter } from './services/ecgService';
import { startSupabaseBridge, stopSupabaseBridge } from './services/supabaseBridge';
import { hub } from './websocket/hub';

initDb();
seedDemoUsers();
if (env.jwtSecretIsDefault) {
  logger.warn('JWT_SECRET is not set - using the built-in development secret. Set JWT_SECRET in .env before real use.');
}

const server = http.createServer(createApp());
hub.attach(server);

// A new WebSocket client immediately learns which devices are connected (filtered by role in the hub).
hub.setSnapshotProvider(() => listDevices().map((d) => ({ event: 'device_status' as const, payload: d })));

startEcgWriter();
startSupabaseBridge();
const sweeper = setInterval(sweepStaleDevices, 2000);

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') logger.error(`Port ${env.port} is already in use. Change PORT in .env`);
  else logger.error('Server error', err);
  process.exit(1);
});

server.listen(env.port, env.host, () => {
  logger.info(`RuralCare backend v${env.version} listening on ${env.host}:${env.port}`);
  logger.info(`REST      http://localhost:${env.port}/api/health`);
  logger.info(`WebSocket ws://localhost:${env.port}/ws?token=<login token>`);
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .filter((i): i is os.NetworkInterfaceInfo => !!i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
  if (lan.length) {
    logger.info(`Put one of these in esp32/config.h as BACKEND_HOST: ${lan.join(', ')}`);
  }
});

function shutdown(signal: string): void {
  logger.info(`${signal} received, shutting down`);
  clearInterval(sweeper);
  stopSupabaseBridge();
  stopEcgWriter();
  hub.close();
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
