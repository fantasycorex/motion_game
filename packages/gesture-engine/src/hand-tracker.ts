import type { HandLandmarkData, HandPoint } from '@motion-game/shared-types';
import type { PoseFrame } from './types.js';

const LANDMARK_INDEX = {
  leftWrist: 15,
  rightWrist: 16,
} as const;

interface TrackedState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  lastTimestamp: number;
}

export class HandTracker {
  private sequence = 0;
  private leftState?: TrackedState;
  private rightState?: TrackedState;

  reset(): void {
    this.sequence = 0;
    this.leftState = undefined;
    this.rightState = undefined;
  }

  process(frame: PoseFrame): HandLandmarkData {
    const leftPoint = this.processHand(
      frame,
      LANDMARK_INDEX.leftWrist,
      this.leftState,
      (state) => (this.leftState = state),
    );
    const rightPoint = this.processHand(
      frame,
      LANDMARK_INDEX.rightWrist,
      this.rightState,
      (state) => (this.rightState = state),
    );

    return {
      protocolVersion: 1,
      clientTime: Date.now(),
      sequence: this.sequence++,
      left: leftPoint,
      right: rightPoint,
    };
  }

  private processHand(
    frame: PoseFrame,
    index: number,
    previousState: TrackedState | undefined,
    saveState: (state: TrackedState | undefined) => void,
  ): HandPoint | null {
    const lm = frame.landmarks[index];
    if (!lm || lm.visibility < 0.45) {
      saveState(undefined);
      return null;
    }

    // Mirror X for selfie camera view
    const rawX = Math.max(0, Math.min(1, 1 - lm.x));
    const rawY = Math.max(0, Math.min(1, lm.y));
    const now = frame.timestamp;

    // Range Expansion: Map camera hand range [0.22, 0.78] to full screen [0, 1]
    // Makes hand swings easily cover the entire page from end to end
    const scaledX = Math.max(0, Math.min(1, (rawX - 0.22) / 0.56));
    const scaledY = Math.max(0, Math.min(1, (rawY - 0.22) / 0.56));

    if (!previousState) {
      const newState: TrackedState = {
        x: scaledX,
        y: scaledY,
        vx: 0,
        vy: 0,
        lastTimestamp: now,
      };
      saveState(newState);
      return {
        x: scaledX,
        y: scaledY,
        vx: 0,
        vy: 0,
        confidence: Math.max(0, Math.min(1, lm.visibility)),
      };
    }

    const dt = Math.max(0.005, Math.min(0.1, (now - previousState.lastTimestamp) / 1000));

    // Instantaneous velocity check
    const rawDist = Math.hypot(scaledX - previousState.x, scaledY - previousState.y);
    const instSpeed = rawDist / dt;

    // Adaptive time constant: Fast speed = ~5ms tau (instant zero lag), Slow speed = ~45ms tau (smooths jitter)
    const tau = instSpeed > 0.8 ? 0.005 : instSpeed > 0.3 ? 0.018 : 0.045;
    const alpha = 1 - Math.exp(-dt / tau);

    const smoothX = previousState.x + alpha * (scaledX - previousState.x);
    const smoothY = previousState.y + alpha * (scaledY - previousState.y);

    const instantVx = (smoothX - previousState.x) / dt;
    const instantVy = (smoothY - previousState.y) / dt;

    const vAlpha = 1 - Math.exp(-dt / 0.02);
    const vx = previousState.vx + vAlpha * (instantVx - previousState.vx);
    const vy = previousState.vy + vAlpha * (instantVy - previousState.vy);

    const newState: TrackedState = {
      x: smoothX,
      y: smoothY,
      vx,
      vy,
      lastTimestamp: now,
    };
    saveState(newState);

    return {
      x: smoothX,
      y: smoothY,
      vx,
      vy,
      confidence: Math.max(0, Math.min(1, lm.visibility)),
    };
  }
}
