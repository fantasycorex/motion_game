import { extractPoseFeatures } from './features.js';
import { clamp01 } from './math.js';
import type { CalibrationProfile, GestureEvent, GestureResult, GestureSnapshot, PoseFrame } from './types.js';

export interface GestureEngineOptions {
  minimumConfidence: number;
  mirroredPlayer: boolean;
  smoothingTimeMs: number;
  leanEnterThreshold?: number;
  leanFastThreshold?: number;
}

const DEFAULT_OPTIONS: GestureEngineOptions = {
  minimumConfidence: 0.6,
  mirroredPlayer: true,
  smoothingTimeMs: 120,
};

// ──── Lean detection tuning ────
// Primary threshold: how far the lean signal must go to fire a gesture.
const LEAN_ENTER_THRESHOLD = 0.035;
// Exit threshold: lean must drop below this before the same direction can re-arm.
// Higher than ENTER to create hysteresis band that prevents oscillation re-firing.
const LEAN_EXIT_THRESHOLD = 0.022;
// Minimum time the lean signal must stay beyond threshold before firing.
const LEAN_HOLD_MS = 40;
// Universal cooldown for lean actions (prevents rapid double-firing).
const LEAN_COOLDOWN_MS = 400;
// Smoothing for lean signal: smaller = faster tracking of body movement.
const LEAN_SMOOTHING_TIME_MS = 50;
// Deep lean threshold: default 0.99 = OFF so normal leans strictly shift 1 lane at a time.
// Can be lowered in Dev Tools if explicit fast end-to-end lane skipping is desired.
const LEAN_FAST_THRESHOLD = 0.99;

// ──── Other gesture tuning ────
const JUMP_HOLD_MS = 35;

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
  private crouching = false;
  private crouchCandidateAt = 0;
  private standCandidateAt = 0;
  private jumpArmed = true;
  private jumpCandidateAt = 0;
  private lastJumpAt = -Infinity;
  // Lean state: uses a strict state machine to guarantee 1 lean = 1 lane step.
  // After firing, the body MUST return below EXIT threshold before same direction can fire again.
  private leanState: 'idle' | 'confirming' | 'fired' = 'idle';
  private leanCandidate: 'left' | 'right' | null = null;
  private leanCandidateAt = 0;
  private lastLeanAt = -Infinity;
  private lastFiredDirection: 'left' | 'right' | null = null;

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
    this.crouching = false;
    this.crouchCandidateAt = 0;
    this.standCandidateAt = 0;
    this.jumpArmed = true;
    this.jumpCandidateAt = 0;
    this.leanState = 'idle';
    this.leanCandidate = null;
    this.leanCandidateAt = 0;
    this.lastFiredDirection = null;
  }

  update(frame: PoseFrame): GestureResult {
    const features = extractPoseFeatures(frame);
    if (!features || features.confidence < this.options.minimumConfidence) {
      this.crouchCandidateAt = 0;
      this.standCandidateAt = 0;
      this.jumpCandidateAt = 0;
      this.leanCandidate = null;
      this.leanCandidateAt = 0;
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

    // Smooth for display, state tracking, AND threshold detection.
    // Using smoothed signal prevents noisy raw frames from causing false triggers.
    this.smoothLean += leanAlpha * (this.rawLean - this.smoothLean);

    this.smoothHipY = this.smoothHipY === undefined ? features.hip.y : this.smoothHipY + alpha * (features.hip.y - this.smoothHipY);

    const previousHipY = this.previousHipY ?? this.smoothHipY;
    const verticalVelocity = ((this.smoothHipY - previousHipY) / this.profile.bodyScale) / (dtMs / 1000);
    this.previousHipY = this.smoothHipY;
    this.lastTimestamp = frame.timestamp;

    let hipHeight = (this.smoothHipY - this.centerHipY) / this.profile.bodyScale;

    // Baseline zero point is set once during standing calibration.
    // Dynamic auto-recenter is disabled during gameplay to prevent baseline drift.
    const events: GestureEvent[] = [];

    this.detectSquat(frame.timestamp, hipHeight, features.kneeAngle, features.confidence, events);
    this.detectJump(frame.timestamp, hipHeight, verticalVelocity, features.kneeAngle, features.bothHandsUp, features.confidence, events);
    this.detectLean(frame.timestamp, features.confidence, events);

    let state: GestureSnapshot['state'] = 'neutral';
    if (!this.jumpArmed && hipHeight < -0.04) state = 'jumping';
    else if (this.crouching) state = 'crouching';
    else if (this.leanState === 'fired' && this.smoothLean > 0) state = 'leaning-left';
    else if (this.leanState === 'fired' && this.smoothLean < 0) state = 'leaning-right';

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

  private detectJump(now: number, hipHeight: number, velocity: number, kneeAngle: number, bothHandsUp: boolean, confidence: number, events: GestureEvent[]): void {
    const risingFast = velocity < -0.33;
    const clearlyAirborne = hipHeight < -0.075;
    const jumpStarted = (risingFast && clearlyAirborne) || bothHandsUp;
    const jumpCandidate =
      this.jumpArmed &&
      !this.crouching &&
      (bothHandsUp || (clearlyAirborne && kneeAngle > 135)) &&
      (jumpStarted || this.jumpCandidateAt > 0);
    if (jumpCandidate && now - this.lastJumpAt > 600) {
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
    if (!this.jumpArmed && !bothHandsUp && hipHeight > -0.025 && Math.abs(velocity) < 0.4) this.jumpArmed = true;
  }

  /**
   * Lean detection state machine:
   *
   *   IDLE ──(lean > ENTER_THRESHOLD for HOLD_MS)──> FIRED
   *     ^                                                │
   *     └──────(lean drops below EXIT_THRESHOLD)─────────┘
   *
   * Key guarantees:
   * 1. ONE lean gesture = ONE lane step. Holding a lean NEVER auto-repeats.
   * 2. After firing, the SAME direction cannot fire again until the lean signal
   *    drops below EXIT_THRESHOLD (hysteresis prevents oscillation at boundary).
   * 3. Switching to the OPPOSITE direction resets the state machine immediately
   *    (player can lean left then lean right without returning to center).
   * 4. Cooldown prevents rapid fire if body oscillates through center quickly.
   */
  private detectLean(now: number, confidence: number, events: GestureEvent[]): void {
    // Use smoothed lean for threshold decisions to reject noisy spikes.
    const lean = this.smoothLean;
    const enterThreshold = this.options.leanEnterThreshold ?? LEAN_ENTER_THRESHOLD;
    const fastThreshold = this.options.leanFastThreshold ?? LEAN_FAST_THRESHOLD;
    const absLean = Math.abs(lean);
    const direction: 'left' | 'right' | null = lean > enterThreshold ? 'left' : lean < -enterThreshold ? 'right' : null;

    // ── State: FIRED ── body has fired a lean and must return toward center to re-arm.
    if (this.leanState === 'fired') {
      // Same direction: only reset when lean drops below EXIT threshold (hysteresis).
      if (this.lastFiredDirection === 'left' && lean < LEAN_EXIT_THRESHOLD) {
        this.leanState = 'idle';
        this.leanCandidate = null;
        this.lastFiredDirection = null;
      } else if (this.lastFiredDirection === 'right' && lean > -LEAN_EXIT_THRESHOLD) {
        this.leanState = 'idle';
        this.leanCandidate = null;
        this.lastFiredDirection = null;
      }
      // Opposite direction: allow immediate transition to new lean.
      // e.g. player leans right (fires LANE_RIGHT), then leans left without centering.
      if (direction !== null && direction !== this.lastFiredDirection) {
        this.leanState = 'idle';
        this.leanCandidate = null;
        this.lastFiredDirection = null;
        // Fall through to IDLE processing below.
      } else {
        return;
      }
    }

    // ── State: IDLE ── waiting for lean signal to cross entry threshold.
    if (!direction) {
      // Not leaning enough: reset any confirmation candidate.
      this.leanCandidate = null;
      this.leanCandidateAt = 0;
      return;
    }

    // Cooldown: prevent rapid fire from body oscillating through center.
    if (now - this.lastLeanAt < LEAN_COOLDOWN_MS) return;

    // Start or continue confirmation hold.
    if (this.leanCandidate !== direction) {
      // Direction changed during confirmation: restart.
      this.leanCandidate = direction;
      this.leanCandidateAt = now;
      return;
    }

    // ── State: CONFIRMING ── lean held in same direction, waiting for HOLD_MS.
    if (now - this.leanCandidateAt >= LEAN_HOLD_MS) {
      // Fire the lean event.
      this.leanState = 'fired';
      this.lastLeanAt = now;
      this.lastFiredDirection = direction;
      this.leanCandidate = null;
      this.leanCandidateAt = 0;
      const strength = clamp01((absLean - 0.025) / 0.08);
      const fast = absLean >= fastThreshold;
      const baseType = direction === 'left' ? 'LANE_LEFT' : 'LANE_RIGHT';
      events.push({
        type: fast ? (`${baseType}_FAST` as 'LANE_LEFT_FAST' | 'LANE_RIGHT_FAST') : baseType,
        confidence: clamp01(confidence * 0.75 + strength * 0.25),
        timestamp: now,
      });
    }
  }

  private snapshot(confidence: number, hipHeight: number, kneeAngle: number, lean: number, state: GestureSnapshot['state']): GestureSnapshot {
    return { confidence, hipHeight, kneeAngle, lean, state };
  }
}

