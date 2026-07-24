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

function frame(timestamp: number, hipY = 0.5, lean = 0, bent = false): PoseFrame {
  const points = Array.from({ length: 33 }, (): Landmark => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.95 }));
  points[11] = { x: 0.42 + lean, y: 0.2, z: 0, visibility: 0.95 };
  points[12] = { x: 0.58 + lean, y: 0.2, z: 0, visibility: 0.95 };
  points[23] = { x: 0.45, y: hipY, z: 0, visibility: 0.95 };
  points[24] = { x: 0.55, y: hipY, z: 0, visibility: 0.95 };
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

  it('fires a lane action once until centered again', () => {
    const engine = new GestureEngine(profile, { smoothingTimeMs: 1 });
    engine.update(frame(0));
    engine.update(frame(50, 0.5, 0.09));
    const action = engine.update(frame(200, 0.5, 0.09));
    expect(action.events.map((event) => event.type)).toContain('LANE_LEFT');
    expect(engine.update(frame(300, 0.5, 0.09)).events).toHaveLength(0);
    engine.update(frame(650));
    engine.update(frame(780));
    engine.update(frame(820, 0.5, -0.09));
    const opposite = engine.update(frame(970, 0.5, -0.09));
    expect(opposite.events.map((event) => event.type)).toContain('LANE_RIGHT');
  });

  it('recognizes a small intentional lean', () => {
    const engine = new GestureEngine(profile, { smoothingTimeMs: 1 });
    engine.update(frame(0));
    engine.update(frame(40, 0.5, 0.045));
    const action = engine.update(frame(180, 0.5, 0.045));
    expect(action.events.map((event) => event.type)).toContain('LANE_LEFT');
  });

  it('subtracts calibrated posture bias and reliably rearms at neutral', () => {
    const biasedProfile: CalibrationProfile = {
      ...profile,
      baselineShoulderX: 0.53,
      baselineHipX: 0.5,
    };
    const engine = new GestureEngine(biasedProfile, { smoothingTimeMs: 1 });
    engine.update(frame(0, 0.5, 0.03));
    engine.update(frame(40, 0.5, 0.075));
    const left = engine.update(frame(180, 0.5, 0.075));
    expect(left.events.map((event) => event.type)).toContain('LANE_LEFT');

    engine.update(frame(620, 0.5, 0.03));
    engine.update(frame(750, 0.5, 0.03));
    engine.update(frame(800, 0.5, -0.02));
    const right = engine.update(frame(950, 0.5, -0.02));
    expect(right.events.map((event) => event.type)).toContain('LANE_RIGHT');
  });
});
