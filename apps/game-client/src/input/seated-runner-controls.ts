import type { ActionType, HandLandmarkData, HandPoint } from '@motion-game/shared-types';

const MIN_SWIPE_DISTANCE = 0.07;
const MIN_SWIPE_SPEED = 0.25;
const MAX_SWIPE_DURATION_MS = 650;
const MAX_HAND_GAP_MS = 320;
const ACTION_COOLDOWN_MS = 250;
const CROUCH_JUMP_LOCKOUT_MS = 800;

interface HandSwipeTracker {
  startX: number;
  startY: number;
  startedAt: number;
  lastAt: number;
  peakSpeed: number;
}

/**
 * Robust seated runner controls tracking BOTH hands/arms.
 * Horizontal flicks steer lanes with high priority.
 * Upward lifts trigger jump; downward strokes trigger crouch.
 * Jump is locked out during crouch recovery to prevent accidental jumping when raising hands back.
 */
export class SeatedRunnerHandControls {
  private leftTracker: HandSwipeTracker | null = null;
  private rightTracker: HandSwipeTracker | null = null;
  private cooldownUntil = 0;
  private crouchRecoverUntil = 0;
  private crouchEndTimer = 0;

  reset(): void {
    this.leftTracker = null;
    this.rightTracker = null;
    this.cooldownUntil = 0;
    this.crouchRecoverUntil = 0;
    if (this.crouchEndTimer) {
      globalThis.clearTimeout(this.crouchEndTimer);
      this.crouchEndTimer = 0;
    }
  }

  update(data: HandLandmarkData, onAction: (action: ActionType) => void): void {
    const now = data.clientTime;
    if (!Number.isFinite(now)) return;

    if (now < this.cooldownUntil) {
      return;
    }

    const canJump = now > this.crouchRecoverUntil;

    // Process right hand if visible
    if (data.right && data.right.confidence >= 0.20) {
      const action = this.processHand(data.right, now, canJump, this.rightTracker, (t) => (this.rightTracker = t));
      if (action) {
        this.triggerAction(action, now, onAction);
        return;
      }
    } else {
      this.rightTracker = null;
    }

    // Process left hand if visible
    if (data.left && data.left.confidence >= 0.20) {
      const action = this.processHand(data.left, now, canJump, this.leftTracker, (t) => (this.leftTracker = t));
      if (action) {
        this.triggerAction(action, now, onAction);
        return;
      }
    } else {
      this.leftTracker = null;
    }
  }

  private processHand(
    point: HandPoint,
    now: number,
    canJump: boolean,
    tracker: HandSwipeTracker | null,
    setTracker: (t: HandSwipeTracker | null) => void,
  ): ActionType | null {
    if (!tracker || now - tracker.lastAt > MAX_HAND_GAP_MS || now < tracker.lastAt) {
      setTracker({
        startX: point.x,
        startY: point.y,
        startedAt: now,
        lastAt: now,
        peakSpeed: Math.hypot(point.vx, point.vy),
      });
      return null;
    }

    tracker.lastAt = now;
    tracker.peakSpeed = Math.max(tracker.peakSpeed, Math.hypot(point.vx, point.vy));

    const durationMs = now - tracker.startedAt;
    if (durationMs > MAX_SWIPE_DURATION_MS) {
      setTracker({
        startX: point.x,
        startY: point.y,
        startedAt: now,
        lastAt: now,
        peakSpeed: Math.hypot(point.vx, point.vy),
      });
      return null;
    }

    const dx = point.x - tracker.startX;
    const dy = point.y - tracker.startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    // Speed floor check to filter slow hand drifts
    if (tracker.peakSpeed < MIN_SWIPE_SPEED && Math.hypot(dx, dy) < 0.15) {
      return null;
    }

    // 1. Primary: Horizontal Lane Change (flick left or right)
    if (absX >= MIN_SWIPE_DISTANCE && absX > absY * 0.75) {
      setTracker(null);
      return dx < 0 ? 'LANE_LEFT' : 'LANE_RIGHT';
    }

    // 2. Vertical Jump (unambiguous upward hand raise)
    if (canJump && dy <= -0.11 && absY > absX * 1.2) {
      setTracker(null);
      return 'JUMP';
    }

    // 3. Vertical Crouch (unambiguous downward hand stroke)
    if (dy >= 0.12 && absY > absX * 1.2) {
      setTracker(null);
      return 'CROUCH_START';
    }

    return null;
  }

  private triggerAction(action: ActionType, now: number, onAction: (action: ActionType) => void): void {
    onAction(action);
    this.cooldownUntil = now + ACTION_COOLDOWN_MS;
    this.leftTracker = null;
    this.rightTracker = null;

    if (action === 'CROUCH_START') {
      this.crouchRecoverUntil = now + CROUCH_JUMP_LOCKOUT_MS;
      if (this.crouchEndTimer) globalThis.clearTimeout(this.crouchEndTimer);
      this.crouchEndTimer = globalThis.setTimeout(() => {
        onAction('CROUCH_END');
      }, 450) as unknown as number;
    }
  }
}