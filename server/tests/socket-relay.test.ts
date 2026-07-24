import { PROTOCOL_VERSION, type ClientToServerEvents, type ServerToClientEvents } from '@motion-game/shared-types';
import type { AddressInfo } from 'node:net';
import { io as createClient, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { createMotionServer } from '../src/app.js';

type MotionClient = ClientSocket<ServerToClientEvents, ClientToServerEvents>;
const openClients: MotionClient[] = [];

afterEach(() => {
  for (const client of openClients.splice(0)) client.close();
});

describe('Socket.IO motion relay', () => {
  it('pairs a phone and game and relays actions plus right-hand pointer data', async () => {
    const { httpServer, io } = createMotionServer();
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const port = (httpServer.address() as AddressInfo).port;
    const phone = connect(`http://127.0.0.1:${port}`);
    const game = connect(`http://127.0.0.1:${port}`);

    try {
      await Promise.all([waitForConnect(phone), waitForConnect(game)]);
      const [phoneJoin, gameJoin] = await Promise.all([
        join(phone, 'phone'),
        join(game, 'game'),
      ]);
      expect(phoneJoin.ok).toBe(true);
      expect(gameJoin.ok).toBe(true);

      const received = new Promise<string>((resolve) => {
        game.once('action:received', (event) => resolve(event.type));
      });
      phone.emit('action:send', {
        protocolVersion: PROTOCOL_VERSION,
        type: 'JUMP',
        sequence: 1,
        clientTime: Date.now(),
        confidence: 0.94,
      });
      await expect(received).resolves.toBe('JUMP');

      const pointerReceived = new Promise<{ x: number; y: number; menuPose: boolean }>((resolve) => {
        game.once('pointer:received', (pointer) =>
          resolve({ x: pointer.x, y: pointer.y, menuPose: pointer.menuPose }),
        );
      });
      phone.emit('pointer:send', {
        protocolVersion: PROTOCOL_VERSION,
        x: 0.72,
        y: 0.34,
        confidence: 0.91,
        menuPose: true,
        clientTime: Date.now(),
      });
      await expect(pointerReceived).resolves.toEqual({ x: 0.72, y: 0.34, menuPose: true });
    } finally {
      phone.close();
      game.close();
      await io.close();
    }
  });
});

function connect(url: string): MotionClient {
  const socket: MotionClient = createClient(url, { autoConnect: true, transports: ['websocket'] });
  openClients.push(socket);
  return socket;
}

function waitForConnect(socket: MotionClient): Promise<void> {
  if (socket.connected) return Promise.resolve();
  return new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
}

function join(socket: MotionClient, role: 'phone' | 'game') {
  return new Promise<{ ok: boolean; error?: string }>((resolve) => {
    socket.emit('room:join', { protocolVersion: PROTOCOL_VERSION, roomCode: 'TEST01', role }, resolve);
  });
}
