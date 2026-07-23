import { extractPoseFeatures } from './features.js';
import { clamp01 } from './math.js';
import type { CalibrationProfile, GestureEvent, GestureResult, GestureSnapshot, PoseFrame } from './types.js';

export interface GestureEngineOptions {
  minimumConfidence: number;
  mirroredPlayer: boolean;
  smoothingTimeMs: number;
}

const DEFAULT_OPTIONS: GestureEngineOptions = {
  minimumConfidence: 0.6,
  mirroredPlayer: true,
  smoothingTimeMs: 90,
};

const LEAN_ENTER_THRESHOLD = 0.065;
const LEAN_REARM_THRESHOLD = 0.048;
const LEAN_HOLD_MS = 90;
const LEAN_COOLDOWN_MS = 320;
const LEAN_NEUTRAL_HOLD_MS = 80;

export class GestureEngine {
  private readonly options: GestureEngineOptions;
  private lastTimestamp = 0;
  private smoothHipY?: number;
  private smoothLean = 0;
  private previousHipY?: number;
  private crouching = false;
  private crouchCandidateAt = 0;
  private standCandidateAt = 0;
  private jumpArmed = true;
  private lastJumpAt = -Infinity;
  private leanArmed = true;
  private leanCandidate: 'left' | 'right' | null = null;
  private leanCandidateAt = 0;
  private leanNeutralCandidateAt = 0;
  private lastLeanAt = -Infinity;

  constructor(
    private profile: CalibrationProfile,
    options: Partial<GestureEngineOptions> = {},
  ) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  setCalibration(profile: CalibrationProfile): void {
    this.profile = profile;
    this.reset();
  }

  reset(): void {
    this.lastTimestamp = 0;
    this.smoothHipY = undefined;
    this.previousHipY = undefined;
    this.smoothLean = 0;
    this.crouching = false;
    this.jumpArmed = true;
    this.leanArmed = true;
    this.leanCandidate = null;
    this.leanNeutralCandidateAt = 0;
  }

  update(frame: PoseFrame): GestureResult {
    const features = extractPoseFeatures(frame);
    if (!features || features.confidence < this.options.minimumConfidence) {
      return { events: [], snapshot: this.snapshot(features?.confidence ?? 0, 0, 180, 0, 'neutral') };
    }

    const dtMs = this.lastTimestamp > 0 ? Math.max(1, Math.min(100, frame.timestamp - this.lastTimestamp)) : 33;
    const alpha = 1 - Math.exp(-dtMs / this.options.smoothingTimeMs);
    const calibratedLean =
      (features.shoulder.x - features.hip.x -
        (this.profile.baselineShoulderX - this.profile.baselineHipX)) /
      this.profile.bodyScale;
    const rawLean = calibratedLean * (this.options.mirroredPlayer ? 1 : -1);
    this.smoothHipY = this.smoothHipY === undefined ? features.hip.y : this.smoothHipY + alpha * (features.hip.y - this.smoothHipY);
    this.smoothLean += alpha * (rawLean - this.smoothLean);

    const previousHipY = this.previousHipY ?? this.smoothHipY;
    const verticalVelocity = ((this.smoothHipY - previousHipY) / this.profile.bodyScale) / (dtMs / 1000);
    this.previousHipY = this.smoothHipY;
    this.lastTimestamp = frame.timestamp;

    const hipHeight = (this.smoothHipY - this.profile.baselineHipY) / this.profile.bodyScale;
    const events: GestureEvent[] = [];

    this.detectSquat(frame.timestamp, hipHeight, features.kneeAngle, features.confidence, events);
    this.detectJump(frame.timestamp, hipHeight, verticalVelocity, features.kneeAngle, features.confidence, events);
    this.detectLean(frame.timestamp, this.smoothLean, features.confidence, events);

    let state: GestureSnapshot['state'] = 'neutral';
    if (!this.jumpArmed && hipHeight < -0.04) state = 'jumping';
    else if (this.crouching) state = 'crouching';
    else if (!this.leanArmed && this.smoothLean > 0) state = 'leaning-left';
    else if (!this.leanArmed && this.smoothLean < 0) state = 'leaning-right';

    return {
      events,
      snapshot: this.snapshot(features.confidence, hipHeight, features.kneeAngle, this.smoothLean, state),
    };
  }

  private detectSquat(now: number, hipHeight: number, kneeAngle: number, confidence: number, events: GestureEvent[]): void {
    const enter = hipHeight > 0.115 && kneeAngle < 145;
    const exit = hipHeight < 0.07 || kneeAngle > 158;

    if (!this.crouching && enter) {
      if (this.crouchCandidateAt === 0) this.crouchCandidateAt = now;
      if (now - this.crouchCandidateAt >= 160) {
        this.crouching = true;
        this.crouchCandidateAt = 0;
        events.push({ type: 'CROUCH_START', confidence: clamp01(confidence), timestamp: now });
      }
    } else if (!enter) {
      this.crouchCandidateAt = 0;
    }

    if (this.crouching && exit) {
      if (this.standCandidateAt === 0) this.standCandidateAt = now;
      if (now - this.standCandidateAt >= 120) {
        this.crouching = false;
        this.standCandidateAt = 0;
        events.push({ type: 'CROUCH_END', confidence: clamp01(confidence), timestamp: now });
      }
    } else if (!exit) {
      this.standCandidateAt = 0;
    }
  }

  private detectJump(now: number, hipHeight: number, velocity: number, kneeAngle: number, confidence: number, events: GestureEvent[]): void {
    const risingFast = velocity < -0.33;
    const clearlyAirborne = hipHeight < -0.075;
    if (this.jumpArmed && !this.crouching && risingFast && clearlyAirborne && kneeAngle > 135 && now - this.lastJumpAt > 650) {
      this.jumpArmed = false;
      this.lastJumpAt = now;
      const motionConfidence = clamp01((-velocity - 0.25) / 0.8);
      events.push({ type: 'JUMP', confidence: clamp01(confidence * 0.7 + motionConfidence * 0.3), timestamp: now });
    }
    if (!this.jumpArmed && hipHeight > -0.025 && Math.abs(velocity) < 0.4) this.jumpArmed = true;
  }

  private detectLean(now: number, lean: number, confidence: number, events: GestureEvent[]): void {
    const direction = lean > LEAN_ENTER_THRESHOLD ? 'left' : lean < -LEAN_ENTER_THRESHOLD ? 'right' : null;
    const centered = Math.abs(lean) < LEAN_REARM_THRESHOLD;
    if (!this.leanArmed && centered && now - this.lastLeanAt > 180) {
      if (this.leanNeutralCandidateAt === 0) this.leanNeutralCandidateAt = now;
      if (now - this.leanNeutralCandidateAt >= LEAN_NEUTRAL_HOLD_MS) {
        this.leanArmed = true;
        this.leanCandidate = null;
        this.leanNeutralCandidateAt = 0;
      }
    } else if (!centered) {
      this.leanNeutralCandidateAt = 0;
    }

    if (!this.leanArmed || !direction || now - this.lastLeanAt < LEAN_COOLDOWN_MS) return;
    if (this.leanCandidate !== direction) {
      this.leanCandidate = direction;
      this.leanCandidateAt = now;
      return;
    }
    if (now - this.leanCandidateAt >= LEAN_HOLD_MS) {
      this.leanArmed = false;
      this.lastLeanAt = now;
      this.leanCandidate = null;
      this.leanNeutralCandidateAt = 0;
      const strength = clamp01((Math.abs(lean) - 0.045) / 0.12);
      events.push({
        type: direction === 'left' ? 'LANE_LEFT' : 'LANE_RIGHT',
        confidence: clamp01(confidence * 0.75 + strength * 0.25),
        timestamp: now,
      });
    }
  }

  private snapshot(confidence: number, hipHeight: number, kneeAngle: number, lean: number, state: GestureSnapshot['state']): GestureSnapshot {
    return { confidence, hipHeight, kneeAngle, lean, state };
  }
}
