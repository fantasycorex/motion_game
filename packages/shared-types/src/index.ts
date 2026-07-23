export const PROTOCOL_VERSION = 1 as const;

export const ACTION_TYPES = [
  'JUMP',
  'CROUCH_START',
  'CROUCH_END',
  'LANE_LEFT',
  'LANE_RIGHT',
] as const;

export type ActionType = (typeof ACTION_TYPES)[number];
export type PeerRole = 'phone' | 'game';

export interface ActionEvent {
  protocolVersion: typeof PROTOCOL_VERSION;
  type: ActionType;
  sequence: number;
  clientTime: number;
  confidence: number;
}

export interface PhoneTelemetry {
  protocolVersion: typeof PROTOCOL_VERSION;
  cameraFps: number;
  inferenceFps: number;
  poseConfidence: number;
  detectedAction: ActionType | 'NONE';
  calibrated: boolean;
  clientTime: number;
}

export interface RoomJoinRequest {
  protocolVersion: typeof PROTOCOL_VERSION;
  roomCode: string;
  role: PeerRole;
}

export interface RoomState {
  roomCode: string;
  phoneConnected: boolean;
  gameConnected: boolean;
}

export interface JoinResult {
  ok: boolean;
  state?: RoomState;
  error?: string;
}

export interface PingMessage {
  id: number;
  sentAt: number;
}

export interface ServerToClientEvents {
  'room:state': (state: RoomState) => void;
  'action:received': (event: ActionEvent) => void;
  'telemetry:received': (telemetry: PhoneTelemetry) => void;
  'latency:pong': (message: PingMessage) => void;
}

export interface ClientToServerEvents {
  'room:join': (request: RoomJoinRequest, callback: (result: JoinResult) => void) => void;
  'action:send': (event: ActionEvent) => void;
  'telemetry:send': (telemetry: PhoneTelemetry) => void;
  'latency:ping': (message: PingMessage) => void;
}

export function normalizeRoomCode(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function isActionEvent(value: unknown): value is ActionEvent {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<ActionEvent>;
  return (
    candidate.protocolVersion === PROTOCOL_VERSION &&
    typeof candidate.type === 'string' &&
    ACTION_TYPES.includes(candidate.type as ActionType) &&
    Number.isSafeInteger(candidate.sequence) &&
    typeof candidate.clientTime === 'number' &&
    typeof candidate.confidence === 'number' &&
    candidate.confidence >= 0 &&
    candidate.confidence <= 1
  );
}

export function isPhoneTelemetry(value: unknown): value is PhoneTelemetry {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<PhoneTelemetry>;
  return (
    candidate.protocolVersion === PROTOCOL_VERSION &&
    typeof candidate.cameraFps === 'number' &&
    typeof candidate.inferenceFps === 'number' &&
    typeof candidate.poseConfidence === 'number' &&
    typeof candidate.detectedAction === 'string' &&
    (candidate.detectedAction === 'NONE' || ACTION_TYPES.includes(candidate.detectedAction as ActionType)) &&
    typeof candidate.calibrated === 'boolean' &&
    typeof candidate.clientTime === 'number'
  );
}
