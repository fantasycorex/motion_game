import cors from 'cors';
import express from 'express';
import { createServer } from 'node:http';
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';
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
    const addresses = selectControllerAddresses(networkInterfaces());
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

interface AddressCandidate {
  address: string;
  interfaceName: string;
}

const VIRTUAL_INTERFACE = /default switch|vethernet|virtual|hyper-v|vmware|wsl|docker|loopback/i;
const PHYSICAL_INTERFACE = /wi-?fi|wireless|ethernet/i;

export function selectControllerAddresses(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
): string[] {
  const candidates: AddressCandidate[] = Object.entries(interfaces)
    .flatMap(([interfaceName, entries]) =>
      (entries ?? [])
        .filter((entry) => entry.family === 'IPv4' && !entry.internal)
        .map((entry) => ({ address: entry.address, interfaceName })),
    );
  const physical = candidates.filter((candidate) => !VIRTUAL_INTERFACE.test(candidate.interfaceName));
  const usable = physical.length > 0 ? physical : candidates;

  return usable
    .sort((left, right) => addressPriority(right) - addressPriority(left))
    .map((candidate) => candidate.address);
}

function addressPriority(candidate: AddressCandidate): number {
  let score = PHYSICAL_INTERFACE.test(candidate.interfaceName) ? 100 : 0;
  if (candidate.address.startsWith('192.168.')) score += 30;
  else if (candidate.address.startsWith('10.')) score += 20;
  else if (candidate.address.startsWith('172.')) score += 10;
  return score;
}
