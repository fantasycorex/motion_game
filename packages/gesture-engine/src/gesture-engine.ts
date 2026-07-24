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
  smoothingTimeMs: 120,
};

const LEAN_ENTER_THRESHOLD = 0.07;
const LEAN_REARM_THRESHOLD = 0.042;
const LEAN_HOLD_MS = 130;
const LEAN_COOLDOWN_MS = 420;
const LEAN_NEUTRAL_HOLD_MS = 120;
const JUMP_HOLD_MS = 35;
const RECENTER_DELAY_MS = 700;

export class GestureEngine {
  private readonly options: GestureEngineOptions;
  private lastTimestamp = 0;
  private smoothHipY?: number;
  private smoothLean = 0;
  private previousHipY?: number;
  private centerLeanOffset: number;
  private centerHipY: number;
  private recenterCandidateAt = 0;
  private crouching = false;
  private crouchCandidateAt = 0;
  private standCandidateAt = 0;
  private jumpArmed = true;
  private jumpCandidateAt = 0;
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
    this.centerLeanOffset = profile.baselineShoulderX - profile.baselineHipX;
    this.centerHipY = profile.baselineHipY;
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
    this.centerLeanOffset = this.profile.baselineShoulderX - this.profile.baselineHipX;
    this.centerHipY = this.profile.baselineHipY;
    this.recenterCandidateAt = 0;
    this.crouching = false;
    this.crouchCandidateAt = 0;
    this.standCandidateAt = 0;
    this.jumpArmed = true;
    this.jumpCandidateAt = 0;
    this.leanArmed = true;
    this.leanCandidate = null;
    this.leanCandidateAt = 0;
    this.leanNeutralCandidateAt = 0;
  }

  update(frame: PoseFrame): GestureResult {
    const features = extractPoseFeatures(frame);
    if (!features || features.confidence < this.options.minimumConfidence) {
      this.crouchCandidateAt = 0;
      this.standCandidateAt = 0;
      this.jumpCandidateAt = 0;
      this.leanCandidate = null;
      this.leanCandidateAt = 0;
      this.recenterCandidateAt = 0;
      this.lastTimestamp = frame.timestamp;
      return { events: [], snapshot: this.snapshot(features?.confidence ?? 0, 0, 180, 0, 'neutral') };
    }

    const dtMs = this.lastTimestamp > 0 ? Math.max(1, Math.min(100, frame.timestamp - this.lastTimestamp)) : 33;
    const alpha = 1 - Math.exp(-dtMs / this.options.smoothingTimeMs);
    const torsoOffset = features.shoulder.x - features.hip.x;
    const calibratedLean = (torsoOffset - this.centerLeanOffset) / this.profile.bodyScale;
    const rawLean = calibratedLean * (this.options.mirroredPlayer ? 1 : -1);
    this.smoothHipY = this.smoothHipY === undefined ? features.hip.y : this.smoothHipY + alpha * (features.hip.y - this.smoothHipY);
    this.smoothLean += alpha * (rawLean - this.smoothLean);

    const previousHipY = this.previousHipY ?? this.smoothHipY;
    const verticalVelocity = ((this.smoothHipY - previousHipY) / this.profile.bodyScale) / (dtMs / 1000);
    this.previousHipY = this.smoothHipY;
    this.lastTimestamp = frame.timestamp;

    let hipHeight = (this.smoothHipY - this.centerHipY) / this.profile.bodyScale;
    const stableNeutral =
      !this.crouching &&
      this.jumpArmed &&
      Math.abs(this.smoothLean) < 0.035 &&
      Math.abs(hipHeight) < 0.065 &&
      Math.abs(verticalVelocity) < 0.22 &&
      features.kneeAngle > 155;
    if (stableNeutral) {
      if (this.recenterCandidateAt === 0) this.recenterCandidateAt = frame.timestamp;
      if (frame.timestamp - this.recenterCandidateAt >= RECENTER_DELAY_MS) {
        const recenterAlpha = 1 - Math.exp(-dtMs / 5000);
        this.centerLeanOffset += recenterAlpha * (torsoOffset - this.centerLeanOffset);
        this.centerHipY += recenterAlpha * (features.hip.y - this.centerHipY);
        hipHeight = (this.smoothHipY - this.centerHipY) / this.profile.bodyScale;
      }
    } else {
      this.recenterCandidateAt = 0;
    }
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
      if (now - this.crouchCandidateAt >= 190) {
        this.crouching = true;
        this.crouchCandidateAt = 0;
        events.push({ type: 'CROUCH_START', confidence: clamp01(confidence), timestamp: now });
      }
    } else if (!enter) {
      this.crouchCandidateAt = 0;
    }

    if (this.crouching && exit) {
      if (this.standCandidateAt === 0) this.standCandidateAt = now;
      if (now - this.standCandidateAt >= 150) {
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
    const jumpStarted = risingFast && clearlyAirborne;
    const jumpCandidate =
      this.jumpArmed &&
      !this.crouching &&
      clearlyAirborne &&
      kneeAngle > 135 &&
      (jumpStarted || this.jumpCandidateAt > 0);
    if (jumpCandidate && now - this.lastJumpAt > 700) {
      if (this.jumpCandidateAt === 0) this.jumpCandidateAt = now;
      if (now - this.jumpCandidateAt >= JUMP_HOLD_MS) {
        this.jumpArmed = false;
        this.jumpCandidateAt = 0;
        this.lastJumpAt = now;
        const motionConfidence = clamp01((-velocity - 0.25) / 0.8);
        events.push({ type: 'JUMP', confidence: clamp01(confidence * 0.7 + motionConfidence * 0.3), timestamp: now });
      }
    } else {
      this.jumpCandidateAt = 0;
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
