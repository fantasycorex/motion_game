export const PROTOCOL_VERSION = 1 as const;

export const ACTION_TYPES = [
  'JUMP',
  'CROUCH_START',
  'CROUCH_END',
  'LANE_LEFT',
  'LANE_RIGHT',
  'LANE_LEFT_FAST',
  'LANE_RIGHT_FAST',
] as const;

export type ActionType = (typeof ACTION_TYPES)[number];
export type PeerRole = 'phone' | 'game';
export const CONTROL_MODES = ['full-body', 'seated'] as const;
export type ControlMode = (typeof CONTROL_MODES)[number];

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

export interface MotionPointer {
  protocolVersion: typeof PROTOCOL_VERSION;
  x: number;
  y: number;
  confidence: number;
  menuPose: boolean;
  clientTime: number;
}

export interface HandPoint {
  x: number;
  y: number;
  vx: number;
  vy: number;
  confidence: number;
}

export interface HandLandmarkData {
  protocolVersion: typeof PROTOCOL_VERSION;
  clientTime: number;
  sequence: number;
  left: HandPoint | null;
  right: HandPoint | null;
}

export interface RoomJoinRequest {
  protocolVersion: typeof PROTOCOL_VERSION;
  roomCode: string;
  role: PeerRole;
  controlMode?: ControlMode;
}

export interface RoomState {
  roomCode: string;
  phoneConnected: boolean;
  gameConnected: boolean;
  controlMode: ControlMode;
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
  'room:mode': (mode: ControlMode) => void;
  'action:received': (event: ActionEvent) => void;
  'telemetry:received': (telemetry: PhoneTelemetry) => void;
  'pointer:received': (pointer: MotionPointer) => void;
  'hand:received': (data: HandLandmarkData) => void;
  'latency:pong': (message: PingMessage) => void;
}

export interface ClientToServerEvents {
  'room:join': (request: RoomJoinRequest, callback: (result: JoinResult) => void) => void;
  'room:mode': (mode: ControlMode) => void;
  'action:send': (event: ActionEvent) => void;
  'telemetry:send': (telemetry: PhoneTelemetry) => void;
  'pointer:send': (pointer: MotionPointer) => void;
  'hand:send': (data: HandLandmarkData) => void;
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

export function isMotionPointer(value: unknown): value is MotionPointer {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<MotionPointer>;
  return (
    candidate.protocolVersion === PROTOCOL_VERSION &&
    typeof candidate.x === 'number' &&
    candidate.x >= 0 &&
    candidate.x <= 1 &&
    typeof candidate.y === 'number' &&
    candidate.y >= 0 &&
    candidate.y <= 1 &&
    typeof candidate.confidence === 'number' &&
    candidate.confidence >= 0 &&
    candidate.confidence <= 1 &&
    typeof candidate.menuPose === 'boolean' &&
    typeof candidate.clientTime === 'number'
  );
}

function isValidHandPoint(value: unknown): value is HandPoint {
  if (!value || typeof value !== 'object') return false;
  const hp = value as Partial<HandPoint>;
  return (
    typeof hp.x === 'number' &&
    typeof hp.y === 'number' &&
    typeof hp.vx === 'number' &&
    typeof hp.vy === 'number' &&
    typeof hp.confidence === 'number'
  );
}

export function isHandLandmarkData(value: unknown): value is HandLandmarkData {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<HandLandmarkData>;
  return (
    candidate.protocolVersion === PROTOCOL_VERSION &&
    typeof candidate.clientTime === 'number' &&
    Number.isSafeInteger(candidate.sequence) &&
    (candidate.left === null || isValidHandPoint(candidate.left)) &&
    (candidate.right === null || isValidHandPoint(candidate.right))
  );
}
