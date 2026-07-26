import { describe, expect, it } from 'vitest';
import { GestureEngine } from '../src/gesture-engine.js';
import type { CalibrationProfile, Landmark, PoseFrame } from '../src/types.js';

const profile: CalibrationProfile = {
  createdAt: 0,
  bodyScale: 0.6,
  baselineHipY: 0.5,
  baselineShoulderY: 0.2,
  baselineShoulderX: 0.5,
  baselineHipX: 0.5,
  baselineKneeAngle: 175,
};

function frame(timestamp: number, hipY = 0.5, lean = 0, bent = false, bodyShift = 0): PoseFrame {
  const points = Array.from({ length: 33 }, (): Landmark => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.95 }));
  points[0] = { x: 0.5 + lean + bodyShift, y: 0.1, z: 0, visibility: 0.95 };
  points[11] = { x: 0.42 + lean + bodyShift, y: 0.2, z: 0, visibility: 0.95 };
  points[12] = { x: 0.58 + lean + bodyShift, y: 0.2, z: 0, visibility: 0.95 };
  points[23] = { x: 0.45 + bodyShift, y: hipY, z: 0, visibility: 0.95 };
  points[24] = { x: 0.55 + bodyShift, y: hipY, z: 0, visibility: 0.95 };
  const kneeY = bent ? hipY + 0.11 : 0.7;
  const kneeOffset = bent ? 0.12 : 0;
  points[25] = { x: 0.45 - kneeOffset, y: kneeY, z: 0, visibility: 0.95 };
  points[26] = { x: 0.55 + kneeOffset, y: kneeY, z: 0, visibility: 0.95 };
  points[27] = { x: 0.45, y: 0.8, z: 0, visibility: 0.95 };
  points[28] = { x: 0.55, y: 0.8, z: 0, visibility: 0.95 };
  return { timestamp, landmarks: points };
}

describe('GestureEngine', () => {
  it('emits one jump and rearms after landing', () => {
    const engine = new GestureEngine(profile, { smoothingTimeMs: 1 });
    engine.update(frame(0));
    const candidate = engine.update(frame(40, 0.43));
    const first = engine.update(frame(80, 0.42));
    const held = engine.update(frame(120, 0.42));
    expect(candidate.events).toHaveLength(0);
    expect(first.events.map((event) => event.type)).toContain('JUMP');
    expect(held.events).toHaveLength(0);
    engine.update(frame(800, 0.5));
    engine.update(frame(850, 0.5));
    const second = engine.update(frame(860, 0.42));
    const confirmed = engine.update(frame(900, 0.41));
    expect(second.events).toHaveLength(0);
    expect(confirmed.events.map((event) => event.type)).toContain('JUMP');
  });

  it('debounces crouch start and end', () => {
    const engine = new GestureEngine(profile, { smoothingTimeMs: 1 });
    engine.update(frame(0));
    engine.update(frame(50, 0.59, 0, true));
    engine.update(frame(140, 0.59, 0, true));
    const start = engine.update(frame(250, 0.59, 0, true));
    expect(start.events.map((event) => event.type)).toContain('CROUCH_START');
    engine.update(frame(300, 0.5));
    const end = engine.update(frame(470, 0.5));
    expect(end.events.map((event) => event.type)).toContain('CROUCH_END');
  });

  it('fires a lane action once until body returns to center', () => {
    const engine = new GestureEngine(profile, { smoothingTimeMs: 1 });
    engine.update(frame(0));
    // lean=0.09 is clearly above 0.035 enter threshold
    engine.update(frame(50, 0.5, 0.09));
    const action = engine.update(frame(100, 0.5, 0.09));
    expect(action.events.map((event) => event.type)).toContain('LANE_LEFT');
    // Same direction while in 'fired' state: no duplicate fire
    expect(engine.update(frame(200, 0.5, 0.09)).events).toHaveLength(0);
    expect(engine.update(frame(600, 0.5, 0.09)).events).toHaveLength(0);
    // Return to center (below EXIT_THRESHOLD=0.022)
    engine.update(frame(650));
    // After cooldown, switch direction
    engine.update(frame(1100, 0.5, -0.09));
    const opposite = engine.update(frame(1160, 0.5, -0.09));
    expect(opposite.events.map((event) => event.type)).toContain('LANE_RIGHT');
  });

  it('holding a lean never auto-repeats (prevents middle lane skip)', () => {
    const engine = new GestureEngine(profile, { smoothingTimeMs: 1 });
    engine.update(frame(0));
    // Lean right and fire
    engine.update(frame(50, 0.5, -0.08));
    const fire = engine.update(frame(100, 0.5, -0.08));
    expect(fire.events.map((e) => e.type)).toContain('LANE_RIGHT');
    // Hold that exact lean for 2 full seconds — should NEVER fire again
    for (let t = 200; t <= 2500; t += 100) {
      const result = engine.update(frame(t, 0.5, -0.08));
      expect(result.events).toHaveLength(0);
    }
  });

  it('recognizes a small intentional lean', () => {
    const engine = new GestureEngine(profile, { smoothingTimeMs: 1 });
    engine.update(frame(0));
    // lean=0.045 is above 0.035 threshold
    engine.update(frame(50, 0.5, 0.045));
    const action = engine.update(frame(100, 0.5, 0.045));
    expect(action.events.map((event) => event.type)).toContain('LANE_LEFT');
  });

  it('recognizes a whole-body lean when shoulders and hips move together', () => {
    const engine = new GestureEngine(profile);
    engine.update(frame(0));
    // bodyShift=0.07 moves shoulders 0.07 from baseline.
    // shoulderShift = 0.07/0.6 = 0.117 * 0.7 = 0.082 — well above 0.035 threshold.
    // With smoothing, need enough frames to build up signal.
    engine.update(frame(33, 0.5, 0, false, 0.07));
    engine.update(frame(66, 0.5, 0, false, 0.07));
    const action = engine.update(frame(99, 0.5, 0, false, 0.07));
    expect(action.events.map((event) => event.type)).toContain('LANE_LEFT');
  });

  it('ignores a single-frame sideways tracking wobble', () => {
    const engine = new GestureEngine(profile);
    engine.update(frame(0));
    // One frame with bodyShift, then immediately returns to center.
    engine.update(frame(33, 0.5, 0, false, 0.09));
    // Back to center — smoothed lean hasn't fully reached threshold, and candidate resets
    expect(engine.update(frame(66)).events).toHaveLength(0);
    expect(engine.update(frame(165)).events).toHaveLength(0);
  });

  it('subtracts calibrated posture bias and reliably rearms at neutral', () => {
    const biasedProfile: CalibrationProfile = {
      ...profile,
      baselineShoulderX: 0.53,
      baselineHipX: 0.5,
    };
    const engine = new GestureEngine(biasedProfile, { smoothingTimeMs: 1 });
    // Feed initial frame with the same bias as calibration (lean=0.03 matches the shoulder offset)
    engine.update(frame(0, 0.5, 0.03));
    // Now lean further — should trigger
    engine.update(frame(50, 0.5, 0.075));
    const left = engine.update(frame(200, 0.5, 0.075));
    expect(left.events.map((event) => event.type)).toContain('LANE_LEFT');

    // Return toward biased center (below EXIT threshold)
    engine.update(frame(300, 0.5, 0.03));
    // Go opposite after cooldown
    engine.update(frame(700, 0.5, -0.02));
    const right = engine.update(frame(800, 0.5, -0.02));
    expect(right.events.map((event) => event.type)).toContain('LANE_RIGHT');
  });

  it('detects fast direction switching (left-right-left)', () => {
    const engine = new GestureEngine(profile, { smoothingTimeMs: 1 });
    engine.update(frame(0));

    // Quick lean left
    engine.update(frame(50, 0.5, 0.06));
    const left1 = engine.update(frame(100, 0.5, 0.06));
    expect(left1.events.map((e) => e.type)).toContain('LANE_LEFT');

    // Return to neutral (below EXIT threshold)
    engine.update(frame(200, 0.5, 0.0));

    // Switch to right after cooldown (400ms from fire at t=100, so t>=500)
    engine.update(frame(520, 0.5, -0.06));
    const right1 = engine.update(frame(580, 0.5, -0.06));
    expect(right1.events.map((e) => e.type)).toContain('LANE_RIGHT');

    // Return to neutral
    engine.update(frame(700, 0.5, 0.0));

    // Switch back to left again after cooldown (400ms from fire at t=580, so t>=980)
    engine.update(frame(1000, 0.5, 0.06));
    const left2 = engine.update(frame(1060, 0.5, 0.06));
    expect(left2.events.map((e) => e.type)).toContain('LANE_LEFT');
  });

  it('continues detecting after many consecutive gestures without locking out', () => {
    const engine = new GestureEngine(profile, { smoothingTimeMs: 1 });
    engine.update(frame(0));
    const detected: string[] = [];

    // Simulate 10 alternating lean gestures with sufficient cooldown and neutral return
    let t = 50;
    for (let i = 0; i < 10; i++) {
      const lean = i % 2 === 0 ? 0.07 : -0.07;
      engine.update(frame(t, 0.5, lean));
      t += 50;
      const result = engine.update(frame(t, 0.5, lean));
      t += 50;
      for (const e of result.events) detected.push(e.type);

      // Return to neutral center (below EXIT threshold)
      engine.update(frame(t, 0.5, 0.0));
      t += 420;
    }

    // Should have detected at least 8 out of 10 gestures
    expect(detected.length).toBeGreaterThanOrEqual(8);
  });

  it('allows opposite direction without returning to center', () => {
    const engine = new GestureEngine(profile, { smoothingTimeMs: 1 });
    engine.update(frame(0));

    // Lean left and fire
    engine.update(frame(50, 0.5, 0.08));
    const left = engine.update(frame(100, 0.5, 0.08));
    expect(left.events.map((e) => e.type)).toContain('LANE_LEFT');

    // Without returning to center, lean directly to right (after cooldown)
    engine.update(frame(520, 0.5, -0.08));
    const right = engine.update(frame(580, 0.5, -0.08));
    expect(right.events.map((e) => e.type)).toContain('LANE_RIGHT');
  });
});
