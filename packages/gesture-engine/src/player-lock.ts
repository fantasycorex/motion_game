import { distance, mean, midpoint } from './math.js';
import type { ControlMode } from '@motion-game/shared-types';
import type { PoseFrame } from './types.js';

const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;
const LEFT_HIP = 23;
const RIGHT_HIP = 24;
const LEFT_ANKLE = 27;
const RIGHT_ANKLE = 28;

interface PlayerDescriptor {
  x: number;
  y: number;
  bodyScale: number;
  shoulderRatio: number;
}

export interface PlayerSelection {
  frame: PoseFrame | null;
  index: number;
  locked: boolean;
}

function seatedDescriptor(frame: PoseFrame): PlayerDescriptor | null {
  const leftShoulder = frame.landmarks[LEFT_SHOULDER];
  const rightShoulder = frame.landmarks[RIGHT_SHOULDER];
  const leftWrist = frame.landmarks[15];
  const rightWrist = frame.landmarks[16];
  if (!leftShoulder || !rightShoulder || !leftWrist || !rightWrist) return null;
  const required = [leftShoulder, rightShoulder, leftWrist, rightWrist];
  if (mean(required.map((point) => point.visibility)) < 0.45) return null;
  const shoulder = midpoint(leftShoulder, rightShoulder);
  const wrist = midpoint(leftWrist, rightWrist);
  const bodyScale = distance(leftShoulder, rightShoulder);
  if (bodyScale < 0.08) return null;
  return {
    x: shoulder.x,
    y: (shoulder.y + wrist.y) / 2,
    bodyScale,
    shoulderRatio: distance(leftShoulder, rightShoulder) / Math.max(bodyScale, 0.08),
  };
}

function descriptor(frame: PoseFrame, mode: ControlMode): PlayerDescriptor | null {
  if (mode === 'seated') return seatedDescriptor(frame);
  const leftShoulder = frame.landmarks[LEFT_SHOULDER];
  const rightShoulder = frame.landmarks[RIGHT_SHOULDER];
  const leftHip = frame.landmarks[LEFT_HIP];
  const rightHip = frame.landmarks[RIGHT_HIP];
  const leftAnkle = frame.landmarks[LEFT_ANKLE];
  const rightAnkle = frame.landmarks[RIGHT_ANKLE];
  if (!leftShoulder || !rightShoulder || !leftHip || !rightHip || !leftAnkle || !rightAnkle) return null;

  const required = [leftShoulder, rightShoulder, leftHip, rightHip, leftAnkle, rightAnkle];
  if (mean(required.map((point) => point.visibility)) < 0.45) return null;

  const shoulder = midpoint(leftShoulder, rightShoulder);
  const hip = midpoint(leftHip, rightHip);
  const ankle = midpoint(leftAnkle, rightAnkle);
  const bodyScale = distance(shoulder, ankle);
  if (bodyScale < 0.08) return null;

  return {
    x: (shoulder.x + hip.x) / 2,
    y: (shoulder.y + ankle.y) / 2,
    bodyScale,
    shoulderRatio: distance(leftShoulder, rightShoulder) / bodyScale,
  };
}

function quality(candidate: PlayerDescriptor): number {
  const centerDistance = Math.hypot(candidate.x - 0.5, candidate.y - 0.5);
  // Calibration guide defines selection target; centered person wins over a
  // larger background adult, which is important when calibrating small kids.
  return candidate.bodyScale - centerDistance * 0.8;
}

function matchScore(locked: PlayerDescriptor, candidate: PlayerDescriptor): number {
  const scale = Math.max(0.12, locked.bodyScale);
  const positionDelta = Math.hypot(
    (candidate.x - locked.x) / scale,
    (candidate.y - locked.y) / scale,
  );
  const scaleDelta = Math.abs(Math.log(candidate.bodyScale / locked.bodyScale));
  const shapeDelta = Math.abs(candidate.shoulderRatio - locked.shoulderRatio);
  return positionDelta + scaleDelta * 0.8 + shapeDelta * 0.65;
}

function damp(current: number, next: number, alpha: number): number {
  return current + (next - current) * alpha;
}

/**
 * Selects one pose at calibration time and then follows only that pose.
 * A missing player returns null instead of silently switching to another body.
 */
export class PlayerLock {
  private lockedDescriptor: PlayerDescriptor | null = null;
  private mode: ControlMode = 'full-body';

  get locked(): boolean {
    return this.lockedDescriptor !== null;
  }

  unlock(): void {
    this.lockedDescriptor = null;
  }

  setMode(mode: ControlMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.unlock();
  }

  lock(frames: PoseFrame[], mode: ControlMode = this.mode): PlayerSelection {
    this.setMode(mode);
    const selection = this.selectBest(frames);
    this.lockedDescriptor = selection.frame ? descriptor(selection.frame, this.mode) : null;
    return { ...selection, locked: this.locked };
  }

  select(frames: PoseFrame[]): PlayerSelection {
    if (!this.lockedDescriptor) return { ...this.selectBest(frames), locked: false };

    let bestIndex = -1;
    let bestDescriptor: PlayerDescriptor | null = null;
    let bestScore = Infinity;
    for (const [index, frame] of frames.entries()) {
      const candidate = descriptor(frame, this.mode);
      if (!candidate) continue;
      const score = matchScore(this.lockedDescriptor as PlayerDescriptor, candidate);
      if (score < bestScore) {
        bestIndex = index;
        bestDescriptor = candidate;
        bestScore = score;
      }
    }

    if (bestIndex < 0 || !bestDescriptor || bestScore > 0.72) {
      return { frame: null, index: -1, locked: true };
    }

    this.lockedDescriptor = {
      x: damp(this.lockedDescriptor.x, bestDescriptor.x, 0.16),
      y: damp(this.lockedDescriptor.y, bestDescriptor.y, 0.12),
      bodyScale: damp(this.lockedDescriptor.bodyScale, bestDescriptor.bodyScale, 0.1),
      shoulderRatio: damp(this.lockedDescriptor.shoulderRatio, bestDescriptor.shoulderRatio, 0.08),
    };
    return { frame: frames[bestIndex] ?? null, index: bestIndex, locked: true };
  }

  private selectBest(frames: PoseFrame[]): PlayerSelection {
    let bestIndex = -1;
    let bestQuality = -Infinity;
    frames.forEach((frame, index) => {
      const candidate = descriptor(frame, this.mode);
      if (!candidate) return;
      const candidateQuality = quality(candidate);
      if (candidateQuality > bestQuality) {
        bestIndex = index;
        bestQuality = candidateQuality;
      }
    });
    return { frame: frames[bestIndex] ?? null, index: bestIndex, locked: false };
  }
}
