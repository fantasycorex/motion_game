import type { ActionType } from '@motion-game/shared-types';

export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

export interface PoseFrame {
  timestamp: number;
  landmarks: Landmark[];
}

export interface CalibrationProfile {
  createdAt: number;
  bodyScale: number;
  baselineHipY: number;
  baselineShoulderY: number;
  baselineShoulderX: number;
  baselineHipX: number;
  baselineAnkleX?: number;
  baselineNoseX?: number;
  baselineKneeAngle: number;
}

export interface GestureEvent {
  type: ActionType;
  confidence: number;
  timestamp: number;
}

export interface GestureSnapshot {
  confidence: number;
  hipHeight: number;
  kneeAngle: number;
  lean: number;
  state: 'neutral' | 'jumping' | 'crouching' | 'leaning-left' | 'leaning-right';
}

export interface GestureResult {
  events: GestureEvent[];
  snapshot: GestureSnapshot;
}
