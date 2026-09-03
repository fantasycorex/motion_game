import type { ActionType, HandLandmarkData } from '@motion-game/shared-types';
import { classifySwipe, type SwipeSample } from './touch-controls.js';

const MIN_SWIPE_DISTANCE = 0.14;
const MIN_SWIPE_SPEED = 0.45;
const MAX_SWIPE_DURATION_MS = 700;
const MAX_HAND_GAP_MS = 260;
const ACTION_COOLDOWN_MS = 360;

interface ActiveSwipe {
  startX: number;
  startY: number;
  startedAt: number;
  lastAt: number;
  peakSpeed: number;
}

/** Converts right-hand wrist motion into seated runner actions. */
export class SeatedRunnerHandControls {
  private active: ActiveSwipe | null = null;
  private cooldownUntil = 0;

  reset(): void {
    this.active = null;
    this.cooldownUntil = 0;
  }

  update(data: HandLandmarkData, onAction: (action: ActionType) => void): void {
    const point = data.right;
    const now = data.clientTime;
    if (!point || point.confidence < 0.45 || !Number.isFinite(now)) {
      this.active = null;
      return;
    }
    if (now < this.cooldownUntil) {
      this.active = null;
      return;
    }

    if (!this.active || now - this.active.lastAt > MAX_HAND_GAP_MS || now < this.active.lastAt) {
      this.active = {
        startX: point.x,
        startY: point.y,
        startedAt: now,
        lastAt: now,
        peakSpeed: 0,
      };
      return;
    }

    const active = this.active;
    active.lastAt = now;
    active.peakSpeed = Math.max(active.peakSpeed, Math.hypot(point.vx, point.vy));
    const sample: SwipeSample = {
      startX: active.startX,
      startY: active.startY,
      endX: point.x,
      endY: point.y,
      durationMs: now - active.startedAt,
    };

    if (sample.durationMs > MAX_SWIPE_DURATION_MS) {
      this.active = {
        startX: point.x,
        startY: point.y,
        startedAt: now,
        lastAt: now,
        peakSpeed: 0,
      };
      return;
    }

    const action = classifySwipe(sample, MIN_SWIPE_DISTANCE);
    if (!action || action === 'CROUCH_START' || active.peakSpeed < MIN_SWIPE_SPEED) return;

    onAction(action);
    this.active = null;
    this.cooldownUntil = now + ACTION_COOLDOWN_MS;
  }
}