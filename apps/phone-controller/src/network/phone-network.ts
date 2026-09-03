import {
  PROTOCOL_VERSION,
  type ActionType,
  type ClientToServerEvents,
  type HandLandmarkData,
  type MotionPointer,
  type PhoneTelemetry,
  type RoomState,
  type ServerToClientEvents,
  normalizeRoomCode,
} from '@motion-game/shared-types';
import { io, type Socket } from 'socket.io-client';

export interface PhoneNetworkCallbacks {
  onConnecting: () => void;
  onReconnecting: () => void;
  onConnection: (connected: boolean) => void;
  onRoomState: (state: RoomState) => void;
  onLatency: (latencyMs: number) => void;
  onError: (message: string) => void;
}

export class PhoneNetwork {
  private readonly socket: Socket<ServerToClientEvents, ClientToServerEvents>;
  private sequence = 0;
  private pingId = 0;
  private latencyTimer?: number;
  private roomCode = '';

  constructor(private readonly callbacks: PhoneNetworkCallbacks) {
    const relayUrl = import.meta.env.VITE_RELAY_URL as string | undefined;
    this.socket = io(relayUrl ?? '/', {
      autoConnect: false,
      transports: ['websocket', 'polling'],
      timeout: 20000,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
    this.socket.on('connect', () => {
      callbacks.onConnection(true);
      if (this.roomCode) this.joinRoom();
    });
    this.socket.on('disconnect', () => callbacks.onConnection(false));
    this.socket.io.on('reconnect_attempt', callbacks.onReconnecting);
    this.socket.on('connect_error', (error) => callbacks.onError(error.message));
    this.socket.on('room:state', callbacks.onRoomState);
    this.socket.on('latency:pong', (message) => callbacks.onLatency(Math.max(0, performance.now() - message.sentAt)));
  }

  connect(roomCode: string): void {
    this.roomCode = normalizeRoomCode(roomCode);
    if (this.roomCode.length < 4) {
      this.callbacks.onError('Enter a 4–6 character room code');
      return;
    }
    this.callbacks.onConnecting();
    if (this.socket.connected) this.joinRoom();
    else this.socket.connect();
  }

  private joinRoom(): void {
    this.callbacks.onConnecting();
    this.socket.emit('room:join', { protocolVersion: PROTOCOL_VERSION, roomCode: this.roomCode, role: 'phone' }, (result) => {
      if (!result.ok) {
        this.callbacks.onError(result.error ?? 'Could not join room');
        return;
      }
      if (result.state) this.callbacks.onRoomState(result.state);
      this.startLatencyChecks();
    });
  }

  sendAction(type: ActionType, confidence: number): void {
    if (!this.socket.connected) return;
    this.socket.emit('action:send', {
      protocolVersion: PROTOCOL_VERSION,
      type,
      sequence: this.sequence++,
      clientTime: Date.now(),
      confidence,
    });
  }

  sendTelemetry(telemetry: Omit<PhoneTelemetry, 'protocolVersion' | 'clientTime'>): void {
    if (!this.socket.connected) return;
    this.socket.emit('telemetry:send', {
      ...telemetry,
      protocolVersion: PROTOCOL_VERSION,
      clientTime: Date.now(),
    });
  }

  sendPointer(pointer: Omit<MotionPointer, 'protocolVersion' | 'clientTime'>): void {
    if (!this.socket.connected) return;
    this.socket.emit('pointer:send', {
      ...pointer,
      protocolVersion: PROTOCOL_VERSION,
      clientTime: Date.now(),
    });
  }

  sendHandData(data: HandLandmarkData): void {
    if (!this.socket.connected) return;
    this.socket.emit('hand:send', data);
  }

  private startLatencyChecks(): void {
    window.clearInterval(this.latencyTimer);
    const ping = (): void => {
      this.socket.emit('latency:ping', { id: this.pingId++, sentAt: performance.now() });
    };
    ping();
    this.latencyTimer = window.setInterval(ping, 2000);
  }
}
