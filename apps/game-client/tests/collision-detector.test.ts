import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { detectSlices } from '../src/fruit-ninja/collision-detector.js';
import type { ActiveFruit, LineSegment } from '../src/fruit-ninja/types.js';

function createMockFruit(id: number, x: number, y: number, radius = 1): ActiveFruit {
  const mesh = new THREE.Group();
  mesh.position.set(x, y, 0);
  return {
    id,
    config: { type: 'watermelon', radius, points: 10, mainColor: 0x0, innerColor: 0x0, name: 'Watermelon' },
    mesh,
    position: mesh.position,
    velocity: new THREE.Vector3(0, 0, 0),
    rotationSpeed: new THREE.Vector3(0, 0, 0),
    sliced: false,
    spawnTime: 0,
  };
}

describe('Collision Detector', () => {
  it('detects slash intersection with fruit bounding sphere', () => {
    const fruit = createMockFruit(1, 0, 0, 1);
    const segment: LineSegment = {
      p1: { x: -2, y: 0 },
      p2: { x: 2, y: 0 },
      hand: 'right',
      speed: 10,
    };

    const results = detectSlices([segment], [fruit]);
    expect(results).toHaveLength(1);
    expect(results[0].fruit.id).toBe(1);
  });

  it('ignores slashes that are too slow', () => {
    const fruit = createMockFruit(1, 0, 0, 1);
    const segment: LineSegment = {
      p1: { x: -2, y: 0 },
      p2: { x: 2, y: 0 },
      hand: 'right',
      speed: 0.1, // Slow hand movement, not a slash
    };

    const results = detectSlices([segment], [fruit]);
    expect(results).toHaveLength(0);
    expect(fruit.sliced).toBe(false);
  });

  it('ignores line segments far from fruit', () => {
    const fruit = createMockFruit(1, 0, 0, 1);
    const segment: LineSegment = {
      p1: { x: 5, y: 5 },
      p2: { x: 8, y: 5 },
      hand: 'left',
      speed: 10,
    };

    const results = detectSlices([segment], [fruit]);
    expect(results).toHaveLength(0);
    expect(fruit.sliced).toBe(false);
  });
});
