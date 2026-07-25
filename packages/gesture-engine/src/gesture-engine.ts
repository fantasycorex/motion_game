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

// ──── Lean detection tuning ────
// Primary threshold: how far the lean signal must go to fire a gesture.
// Lower = more responsive, but more false positives from noise.
const LEAN_ENTER_THRESHOLD = 0.032;
// How close to center the raw lean must return before we can fire again.
const LEAN_REARM_THRESHOLD = 0.024;
// Minimum time the lean signal must stay beyond threshold before firing.
const LEAN_HOLD_MS = 25;
// After firing a lean event, minimum time before same-direction lean fires again.
const LEAN_COOLDOWN_MS = 180;
// When switching directions (left→right), allow immediate re-arm without
// waiting for neutral; the direction reversal itself is the intent signal.
const LEAN_DIRECTION_SWITCH_COOLDOWN_MS = 80;
// Smoothing for lean signal: smaller = faster tracking of body movement.
const LEAN_SMOOTHING_TIME_MS = 30;

// ──── Other gesture tuning ────
const JUMP_HOLD_MS = 35;
// Auto-recenter only after 3 seconds of confirmed neutral standing.
const RECENTER_DELAY_MS = 3000;

export class GestureEngine {
  private readonly options: GestureEngineOptions;
  private lastTimestamp = 0;
  private smoothHipY?: number;
  private smoothLean = 0;
  private rawLean = 0;
  private previousHipY?: number;
  private baselineTorsoOffset: number;
  private baselineUpperX: number;
  private centerHipY: number;
  private centerLeanShift = 0;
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
  private lastLeanAt = -Infinity;
  private lastLeanDirection: 'left' | 'right' | null = null;

  constructor(
    private profile: CalibrationProfile,
    options: Partial<GestureEngineOptions> = {},
  ) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.baselineTorsoOffset = profile.baselineShoulderX - profile.baselineHipX;
    this.baselineUpperX = profile.baselineShoulderX;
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
    this.rawLean = 0;
    this.baselineTorsoOffset = this.profile.baselineShoulderX - this.profile.baselineHipX;
    this.baselineUpperX = this.profile.baselineShoulderX;
    this.centerHipY = this.profile.baselineHipY;
    this.centerLeanShift = 0;
    this.recenterCandidateAt = 0;
    this.crouching = false;
    this.crouchCandidateAt = 0;
    this.standCandidateAt = 0;
    this.jumpArmed = true;
    this.jumpCandidateAt = 0;
    this.leanArmed = true;
    this.leanCandidate = null;
    this.leanCandidateAt = 0;
    this.lastLeanDirection = null;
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
    const leanAlpha = 1 - Math.exp(-dtMs / LEAN_SMOOTHING_TIME_MS);

    // ──── Lean computation ────
    // Torso tilt: how much shoulder-hip offset changed from calibrated baseline.
    const currentTorsoOffset = features.shoulder.x - features.hip.x;
    const torsoLean = (currentTorsoOffset - this.baselineTorsoOffset) / this.profile.bodyScale;

    // Upper body lateral shift: how far shoulders moved from calibrated center.
    const shoulderShift = (features.shoulder.x - this.baselineUpperX) / this.profile.bodyScale;

    // Combine both signals. Use max(abs) weighting so either signal alone
    // can trigger detection, but both reinforce when present.
    // torsoLean captures upper-body tilt; shoulderShift captures whole-body lateral movement.
    const combinedLean = torsoLean * 0.5 + shoulderShift * 0.7 - this.centerLeanShift;
    this.rawLean = combinedLean * (this.options.mirroredPlayer ? 1 : -1);

    // Smooth for display and state tracking, but use rawLean for threshold detection.
    this.smoothLean += leanAlpha * (this.rawLean - this.smoothLean);

    this.smoothHipY = this.smoothHipY === undefined ? features.hip.y : this.smoothHipY + alpha * (features.hip.y - this.smoothHipY);

    const previousHipY = this.previousHipY ?? this.smoothHipY;
    const verticalVelocity = ((this.smoothHipY - previousHipY) / this.profile.bodyScale) / (dtMs / 1000);
    this.previousHipY = this.smoothHipY;
    this.lastTimestamp = frame.timestamp;

    let hipHeight = (this.smoothHipY - this.centerHipY) / this.profile.bodyScale;

    // Auto-recenter: ONLY when player is clearly standing neutral for a long time.
    // Much stricter than before — requires leanArmed, small lean, small hip offset,
    // low velocity, straight knees, AND 3 full seconds of continuous stability.
    const stableNeutral =
      !this.crouching &&
      this.jumpArmed &&
      this.leanArmed &&
      Math.abs(this.rawLean) < 0.018 &&
      Math.abs(hipHeight) < 0.055 &&
      Math.abs(verticalVelocity) < 0.18 &&
      features.kneeAngle > 158;

    if (stableNeutral) {
      if (this.recenterCandidateAt === 0) this.recenterCandidateAt = frame.timestamp;
      if (frame.timestamp - this.recenterCandidateAt >= RECENTER_DELAY_MS) {
        // Very slow recenter: tau=6000ms so adjustments are glacial.
        const recenterAlpha = 1 - Math.exp(-dtMs / 6000);
        const uncenteredLean = torsoLean * 0.5 + shoulderShift * 0.7;
        const mirrored = uncenteredLean * (this.options.mirroredPlayer ? 1 : -1);
        this.centerLeanShift += recenterAlpha * (mirrored - this.centerLeanShift);
        this.centerHipY += recenterAlpha * (features.hip.y - this.centerHipY);
        hipHeight = (this.smoothHipY - this.centerHipY) / this.profile.bodyScale;
      }
    } else {
      this.recenterCandidateAt = 0;
    }
    const events: GestureEvent[] = [];

    this.detectSquat(frame.timestamp, hipHeight, features.kneeAngle, features.confidence, events);
    this.detectJump(frame.timestamp, hipHeight, verticalVelocity, features.kneeAngle, features.confidence, events);
    this.detectLean(frame.timestamp, features.confidence, events);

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

  private detectLean(now: number, confidence: number, events: GestureEvent[]): void {
    // Use rawLean (instantaneous, not smoothed) for threshold decisions.
    // This makes detection far more responsive — smoothing was eating the signal.
    const lean = this.rawLean;
    const direction = lean > LEAN_ENTER_THRESHOLD ? 'left' : lean < -LEAN_ENTER_THRESHOLD ? 'right' : null;
    const centered = Math.abs(lean) < LEAN_REARM_THRESHOLD;

    // Re-arm logic: two paths to re-arm.
    if (!this.leanArmed) {
      // Path 1: Return to center (normal re-arm).
      if (centered) {
        this.leanArmed = true;
        this.leanCandidate = null;
      }
      // Path 2: Direction switch — if lean signal has crossed center to the OTHER side
      // and exceeds the enter threshold in opposite direction, re-arm immediately.
      // This enables fast left→right→left without requiring a full neutral pause.
      else if (direction !== null && direction !== this.lastLeanDirection) {
        this.leanArmed = true;
        this.leanCandidate = null;
      }
    }

    // Cooldown check: use shorter cooldown for direction switches.
    const cooldown = direction !== null && direction !== this.lastLeanDirection
      ? LEAN_DIRECTION_SWITCH_COOLDOWN_MS
      : LEAN_COOLDOWN_MS;

    if (!this.leanArmed || !direction || now - this.lastLeanAt < cooldown) return;

    if (this.leanCandidate !== direction) {
      this.leanCandidate = direction;
      this.leanCandidateAt = now;
      return;
    }
    if (now - this.leanCandidateAt >= LEAN_HOLD_MS) {
      this.leanArmed = false;
      this.lastLeanAt = now;
      this.lastLeanDirection = direction;
      this.leanCandidate = null;
      const strength = clamp01((Math.abs(lean) - 0.025) / 0.08);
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
