import {
  PROTOCOL_VERSION,
  type ActionEvent,
  type ClientToServerEvents,
  type ControlMode,
  type HandLandmarkData,
  type MotionPointer,
  type PhoneTelemetry,
  type RoomState,
  type ServerToClientEvents,
} from '@motion-game/shared-types';
import { io, type Socket } from 'socket.io-client';

export interface GameNetworkCallbacks {
  onConnection: (connected: boolean) => void;
  onRoomState: (state: RoomState) => void;
  onAction: (event: ActionEvent) => void;
  onTelemetry: (telemetry: PhoneTelemetry) => void;
  onPointer: (pointer: MotionPointer) => void;
  onHandData?: (data: HandLandmarkData) => void;
  onLatency: (latencyMs: number) => void;
  onError: (message: string) => void;
}

export class GameNetwork {
  private readonly socket: Socket<ServerToClientEvents, ClientToServerEvents>;
  private pingId = 0;
  private timer?: number;
  private roomCode = '';
  private controlMode: ControlMode = 'full-body';

  constructor(private readonly callbacks: GameNetworkCallbacks) {
    const relayUrl = import.meta.env.VITE_RELAY_URL as string | undefined;
    this.socket = io(relayUrl ?? '/', {
      autoConnect: false,
      transports: ['websocket', 'polling'],
      timeout: 8000,
      reconnection: true,
      reconnectionDelay: 750,
      reconnectionDelayMax: 4000,
    });
    this.socket.on('connect', () => {
      callbacks.onConnection(true);
      if (this.roomCode) this.joinRoom();
    });
    this.socket.on('disconnect', () => callbacks.onConnection(false));
    this.socket.on('connect_error', (error) => callbacks.onError(error.message));
    this.socket.on('room:state', callbacks.onRoomState);
    this.socket.on('action:received', callbacks.onAction);
    this.socket.on('telemetry:received', callbacks.onTelemetry);
    this.socket.on('pointer:received', callbacks.onPointer);
    this.socket.on('hand:received', (data) => callbacks.onHandData?.(data));
    this.socket.on('latency:pong', (message) => callbacks.onLatency(Math.max(0, performance.now() - message.sentAt)));
  }

  setControlMode(mode: ControlMode): void {
    this.controlMode = mode;
    if (this.socket.connected) this.socket.emit('room:mode', mode);
  }

  connect(roomCode: string): void {
    this.roomCode = roomCode;
    if (this.socket.connected) this.joinRoom();
    else this.socket.connect();
  }

  private joinRoom(): void {
    this.socket.emit('room:join', { protocolVersion: PROTOCOL_VERSION, roomCode: this.roomCode, role: 'game', controlMode: this.controlMode }, (result) => {
      if (!result.ok) {
        this.callbacks.onError(result.error ?? 'Could not join room');
        return;
      }
      if (result.state) this.callbacks.onRoomState(result.state);
      this.startLatencyChecks();
    });
  }

  private startLatencyChecks(): void {
    window.clearInterval(this.timer);
    const ping = (): void => {
      this.socket.emit('latency:ping', { id: this.pingId++, sentAt: performance.now() });
    };
    ping();
    this.timer = window.setInterval(ping, 2000);
  }
}
