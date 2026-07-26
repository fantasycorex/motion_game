import { describe, expect, it } from 'vitest';
import { detectPunches } from '../src/boxing/punch-detector.js';
import { TARGET_CONFIGS, type ActiveTarget } from '../src/boxing/types.js';

describe('Punch Detector', () => {
  it('detects valid punch intersection with target of matching color', () => {
    const target: ActiveTarget = {
      id: 1,
      config: TARGET_CONFIGS.left,
      mesh: {} as any,
      position: { x: 0, y: 0, z: 0 } as any,
      velocity: { x: 0, y: 0, z: 9 } as any,
      rotSpeed: { x: 0, y: 0, z: 0 } as any,
      hit: false,
      spawnTime: 1000,
    };

    const leftFist = { position: { x: 0.1, y: 0.1, z: 0.5 }, speed: 2.5 };
    const rightFist = { position: { x: -99, y: -99, z: 0 }, speed: 0 };

    const results = detectPunches(leftFist, rightFist, [target]);
    expect(results).toHaveLength(1);
    expect(results[0]!.target.id).toBe(1);
    expect(results[0]!.hand).toBe('left');
    expect(results[0]!.accuracy).toBeGreaterThan(0.8);
  });

  it('ignores punches with wrong hand color', () => {
    const target: ActiveTarget = {
      id: 2,
      config: TARGET_CONFIGS.left, // Requires Left Fist (Blue)
      mesh: {} as any,
      position: { x: 0, y: 0, z: 0 } as any,
      velocity: { x: 0, y: 0, z: 9 } as any,
      rotSpeed: { x: 0, y: 0, z: 0 } as any,
      hit: false,
      spawnTime: 1000,
    };

    const leftFist = { position: { x: -99, y: -99, z: 0 }, speed: 0 };
    const rightFist = { position: { x: 0, y: 0, z: 0.5 }, speed: 3.0 }; // Punching with Right fist

    const results = detectPunches(leftFist, rightFist, [target]);
    expect(results).toHaveLength(0);
  });

  it('ignores punches that are too slow', () => {
    const target: ActiveTarget = {
      id: 3,
      config: TARGET_CONFIGS.right,
      mesh: {} as any,
      position: { x: 0, y: 0, z: 0 } as any,
      velocity: { x: 0, y: 0, z: 9 } as any,
      rotSpeed: { x: 0, y: 0, z: 0 } as any,
      hit: false,
      spawnTime: 1000,
    };

    const leftFist = { position: { x: -99, y: -99, z: 0 }, speed: 0 };
    const rightFist = { position: { x: 0, y: 0, z: 0.5 }, speed: 0.1 }; // Speed < 0.4 threshold

    const results = detectPunches(leftFist, rightFist, [target]);
    expect(results).toHaveLength(0);
  });
});
