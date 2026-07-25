import { describe, expect, it } from 'vitest';
import { HandTracker } from '../src/hand-tracker.js';
import type { Landmark, PoseFrame } from '../src/types.js';

function poseWithHands(
  timestamp: number,
  leftWristX = 0.3,
  leftWristY = 0.4,
  rightWristX = 0.7,
  rightWristY = 0.4,
): PoseFrame {
  const points = Array.from({ length: 33 }, (): Landmark => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.95 }));
  points[15] = { x: leftWristX, y: leftWristY, z: 0, visibility: 0.95 }; // Left wrist
  points[16] = { x: rightWristX, y: rightWristY, z: 0, visibility: 0.95 }; // Right wrist
  return { timestamp, landmarks: points };
}

describe('HandTracker', () => {
  it('mirrors and range-expands X coordinates for selfie camera view', () => {
    const tracker = new HandTracker();
    const result = tracker.process(poseWithHands(0, 0.2, 0.4, 0.8, 0.4));

    expect(result.left).not.toBeNull();
    expect(result.right).not.toBeNull();
    // 1 - 0.2 = 0.8 raw mirrored, range-scaled (0.8 - 0.22)/0.56 -> 1.0
    expect(result.left?.x).toBeCloseTo(1.0);
    // 1 - 0.8 = 0.2 raw mirrored, range-scaled (0.2 - 0.22)/0.56 -> 0.0
    expect(result.right?.x).toBeCloseTo(0.0);
  });

  it('computes velocity (vx, vy) for slash movement', () => {
    const tracker = new HandTracker();
    tracker.process(poseWithHands(0, 0.2, 0.4, 0.8, 0.4));
    const step2 = tracker.process(poseWithHands(33, 0.3, 0.4, 0.7, 0.4));

    expect(step2.left?.vx).toBeDefined();
    expect(step2.right?.vx).toBeDefined();
    expect(Math.abs(step2.left?.vx ?? 0)).toBeGreaterThan(0);
  });

  it('returns null when wrists are not visible', () => {
    const tracker = new HandTracker();
    const frame = poseWithHands(0);
    if (frame.landmarks[15]) frame.landmarks[15].visibility = 0.1;
    if (frame.landmarks[16]) frame.landmarks[16].visibility = 0.1;

    const result = tracker.process(frame);
    expect(result.left).toBeNull();
    expect(result.right).toBeNull();
  });
});
