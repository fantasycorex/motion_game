import type { ActionType } from '@motion-game/shared-types';

const MAX_SWIPE_DURATION_MS = 700;
const AXIS_DOMINANCE = 1.18;
const TOUCH_CROUCH_DURATION_MS = 600;

export interface SwipeSample {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  durationMs: number;
}

export function classifySwipe(
  sample: SwipeSample,
  minimumDistance: number,
): ActionType | null {
  if (sample.durationMs <= 0 || sample.durationMs > MAX_SWIPE_DURATION_MS) return null;
  const deltaX = sample.endX - sample.startX;
  const deltaY = sample.endY - sample.startY;
  const horizontal = Math.abs(deltaX);
  const vertical = Math.abs(deltaY);
  if (Math.max(horizontal, vertical) < minimumDistance) return null;

  if (horizontal > vertical * AXIS_DOMINANCE) {
    return deltaX < 0 ? 'LANE_LEFT' : 'LANE_RIGHT';
  }
  if (vertical > horizontal * AXIS_DOMINANCE) {
    return deltaY < 0 ? 'JUMP' : 'CROUCH_START';
  }
  return null;
}

export class TouchControls {
  private enabled = false;
  private activePointerId: number | null = null;
  private startX = 0;
  private startY = 0;
  private startedAt = 0;
  private crouchTimer = 0;

  constructor(
    private readonly target: HTMLElement,
    private readonly onAction: (action: ActionType) => void,
  ) {
    target.addEventListener('pointerdown', this.handlePointerDown);
    target.addEventListener('pointerup', this.handlePointerUp);
    target.addEventListener('pointercancel', this.handlePointerCancel);
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.resetPointer();
    if (!enabled) this.endTouchCrouch();
  }

  destroy(): void {
    this.setEnabled(false);
    this.target.removeEventListener('pointerdown', this.handlePointerDown);
    this.target.removeEventListener('pointerup', this.handlePointerUp);
    this.target.removeEventListener('pointercancel', this.handlePointerCancel);
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (!this.enabled || event.pointerType !== 'touch' || this.activePointerId !== null) return;
    this.activePointerId = event.pointerId;
    this.startX = event.clientX;
    this.startY = event.clientY;
    this.startedAt = event.timeStamp;
    this.target.setPointerCapture(event.pointerId);
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (!this.enabled || event.pointerId !== this.activePointerId) return;
    const bounds = this.target.getBoundingClientRect();
    const minimumDistance = Math.max(38, Math.min(72, Math.min(bounds.width, bounds.height) * 0.08));
    const action = classifySwipe({
      startX: this.startX,
      startY: this.startY,
      endX: event.clientX,
      endY: event.clientY,
      durationMs: event.timeStamp - this.startedAt,
    }, minimumDistance);
    this.resetPointer();
    if (!action) return;

    if (action === 'CROUCH_START') {
      this.startTouchCrouch();
      return;
    }
    this.onAction(action);
  };

  private readonly handlePointerCancel = (event: PointerEvent): void => {
    if (event.pointerId === this.activePointerId) this.resetPointer();
  };

  private startTouchCrouch(): void {
    this.endTouchCrouch();
    this.onAction('CROUCH_START');
    this.crouchTimer = window.setTimeout(() => {
      this.crouchTimer = 0;
      if (this.enabled) this.onAction('CROUCH_END');
    }, TOUCH_CROUCH_DURATION_MS);
  }

  private endTouchCrouch(): void {
    if (this.crouchTimer === 0) return;
    window.clearTimeout(this.crouchTimer);
    this.crouchTimer = 0;
    this.onAction('CROUCH_END');
  }

  private resetPointer(): void {
    if (this.activePointerId !== null && this.target.hasPointerCapture(this.activePointerId)) {
      this.target.releasePointerCapture(this.activePointerId);
    }
    this.activePointerId = null;
  }
}
