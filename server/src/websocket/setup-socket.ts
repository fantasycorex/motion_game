import {
  CONTROL_MODES,
  PROTOCOL_VERSION,
  isActionEvent,
  isHandLandmarkData,
  isMotionPointer,
  isPhoneTelemetry,
  normalizeRoomCode,
  type ClientToServerEvents,
  type PeerRole,
  type ServerToClientEvents,
} from '@motion-game/shared-types';
import type { Server, Socket } from 'socket.io';
import { RoomRegistry } from '../rooms/room-registry.js';
import { RateLimiter } from './rate-limiter.js';

interface SocketData {
  roomCode?: string;
  role?: PeerRole;
  lastSequence?: number;
}

type MotionServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type MotionSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

export function setupSocketServer(io: MotionServer): void {
  const rooms = new RoomRegistry();
  const limiter = new RateLimiter();

  io.on('connection', (socket: MotionSocket) => {
    socket.on('room:join', (request, callback) => {
      if (request.protocolVersion !== PROTOCOL_VERSION || (request.role !== 'phone' && request.role !== 'game')) {
        callback({ ok: false, error: 'Protocol mismatch or invalid role' });
        return;
      }
      const roomCode = normalizeRoomCode(request.roomCode);
      if (roomCode.length < 4) {
        callback({ ok: false, error: 'Room code must contain 4–6 letters or numbers' });
        return;
      }

      if (socket.data.roomCode && socket.data.role) {
        const previousRoom = socket.data.roomCode;
        socket.leave(previousRoom);
        rooms.leave(previousRoom, socket.data.role, socket.id);
        io.to(previousRoom).emit('room:state', rooms.state(previousRoom));
      }

      const controlMode = request.controlMode ?? 'full-body';
      if (!CONTROL_MODES.includes(controlMode)) {
        callback({ ok: false, error: 'Invalid control mode' });
        return;
      }

      const result = rooms.join(roomCode, request.role, socket.id, controlMode);
      if (!result.ok) {
        callback(result);
        return;
      }
      socket.data.roomCode = roomCode;
      socket.data.role = request.role;
      socket.data.lastSequence = -1;
      void socket.join(roomCode);
      callback({ ok: true, state: result.state });
      io.to(roomCode).emit('room:state', result.state);
    });

    socket.on('room:mode', (mode) => {
      const { roomCode, role } = socket.data;
      if (!roomCode || role !== 'game' || !CONTROL_MODES.includes(mode)) return;
      io.to(roomCode).emit('room:state', rooms.setMode(roomCode, mode));
    });

    socket.on('action:send', (event) => {
      const { roomCode, role } = socket.data;
      if (!roomCode || role !== 'phone' || !isActionEvent(event)) return;
      if (!limiter.allows(`${socket.id}:action`, 20)) return;
      if (event.sequence <= (socket.data.lastSequence ?? -1)) return;
      socket.data.lastSequence = event.sequence;
      socket.to(roomCode).emit('action:received', event);
    });

    socket.on('telemetry:send', (telemetry) => {
      const { roomCode, role } = socket.data;
      if (!roomCode || role !== 'phone' || !isPhoneTelemetry(telemetry)) return;
      if (!limiter.allows(`${socket.id}:telemetry`, 5)) return;
      socket.to(roomCode).emit('telemetry:received', telemetry);
    });

    socket.on('pointer:send', (pointer) => {
      const { roomCode, role } = socket.data;
      if (!roomCode || role !== 'phone' || !isMotionPointer(pointer)) return;
      if (!limiter.allows(`${socket.id}:pointer`, 30)) return;
      socket.to(roomCode).emit('pointer:received', pointer);
    });

    socket.on('hand:send', (data) => {
      const { roomCode, role } = socket.data;
      if (!roomCode || role !== 'phone' || !isHandLandmarkData(data)) return;
      if (!limiter.allows(`${socket.id}:hand`, 60)) return;
      socket.to(roomCode).emit('hand:received', data);
    });

    socket.on('latency:ping', (message) => {
      if (!Number.isSafeInteger(message.id) || typeof message.sentAt !== 'number') return;
      socket.emit('latency:pong', message);
    });

    socket.on('disconnect', () => {
      const { roomCode, role } = socket.data;
      limiter.clearPrefix(socket.id);
      if (!roomCode || !role) return;
      const state = rooms.leave(roomCode, role, socket.id);
      io.to(roomCode).emit('room:state', state);
    });
  });
}
