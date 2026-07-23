import cors from 'cors';
import express from 'express';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '@motion-game/shared-types';
import { setupSocketServer } from './websocket/setup-socket.js';

export function createMotionServer() {
  const app = express();
  app.use(cors());
  app.get('/health', (_request, response) => {
    response.json({ ok: true, service: 'motion-game-server' });
  });
  app.get('/api/controller-info', (_request, response) => {
    const addresses = Object.values(networkInterfaces())
      .flatMap((entries) => entries ?? [])
      .filter((entry) => entry.family === 'IPv4' && !entry.internal)
      .map((entry) => entry.address)
      .sort((left, right) => Number(right.startsWith('192.168.')) - Number(left.startsWith('192.168.')));
    response.json({
      controllerUrls: addresses.map((address) => `https://${address}:5184/`),
    });
  });

  const httpServer = createServer(app);
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: { origin: true, credentials: true },
    transports: ['websocket', 'polling'],
    maxHttpBufferSize: 32_000,
  });
  setupSocketServer(io);
  return { httpServer, io };
}
