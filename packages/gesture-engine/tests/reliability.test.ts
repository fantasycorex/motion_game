import { describe, expect, it } from 'vitest';
import {
  PlayerLock,
  StandingCalibrator,
  assessPoseFraming,
  isRecalibrationPose,
} from '../src/index.js';
import type { Landmark, PoseFrame } from '../src/types.js';

function pose(
  timestamp: number,
  centerX = 0.5,
  shoulderY = 0.3,
  ankleY = 0.7,
  visibility = 0.95,
): PoseFrame {
  const points = Array.from(
    { length: 33 },
    (): Landmark => ({ x: centerX, y: 0.5, z: 0, visibility }),
  );
  const bodyScale = ankleY - shoulderY;
  const shoulderWidth = Math.max(0.045, bodyScale * 0.25);
  const hipY = shoulderY + bodyScale * 0.48;
  const kneeY = shoulderY + bodyScale * 0.72;
  points[11] = { x: centerX - shoulderWidth / 2, y: shoulderY, z: 0, visibility };
  points[12] = { x: centerX + shoulderWidth / 2, y: shoulderY, z: 0, visibility };
  points[23] = { x: centerX - shoulderWidth * 0.32, y: hipY, z: 0, visibility };
  points[24] = { x: centerX + shoulderWidth * 0.32, y: hipY, z: 0, visibility };
  points[25] = { x: centerX - shoulderWidth * 0.3, y: kneeY, z: 0, visibility };
  points[26] = { x: centerX + shoulderWidth * 0.3, y: kneeY, z: 0, visibility };
  points[27] = { x: centerX - shoulderWidth * 0.28, y: ankleY, z: 0, visibility };
  points[28] = { x: centerX + shoulderWidth * 0.28, y: ankleY, z: 0, visibility };
  return { timestamp, landmarks: points };
}

describe('motion reliability', () => {
  it('calibrates a small child-scale pose without using absolute height', () => {
    const calibrator = new StandingCalibrator();
    let result = calibrator.add(pose(100, 0.5, 0.4, 0.565));
    for (let timestamp = 180; timestamp <= 1380; timestamp += 80) {
      result = calibrator.add(pose(timestamp, 0.5, 0.4, 0.565));
    }
    expect(result.ready).toBe(true);
    expect(result.profile?.bodyScale).toBeGreaterThanOrEqual(0.16);
  });

  it('reports framing problems clearly', () => {
    expect(assessPoseFraming(pose(0, 0.5, 0.08, 0.92)).status).toBe('move-farther-back');
    expect(assessPoseFraming(pose(0, 0.5, 0.45, 0.56)).status).toBe('move-closer');
    expect(assessPoseFraming(pose(0, 0.5, 0.3, 0.7, 0.2)).status).toBe('player-lost');
  });

  it('keeps selected player when pose ordering changes', () => {
    const tracker = new PlayerLock();
    const child = pose(0, 0.5, 0.35, 0.65);
    const background = pose(0, 0.79, 0.25, 0.78);
    expect(tracker.lock([child, background]).index).toBe(0);

    const selection = tracker.select([
      pose(40, 0.77, 0.25, 0.78),
      pose(40, 0.53, 0.35, 0.65),
    ]);
    expect(selection.index).toBe(1);
    expect(selection.locked).toBe(true);
  });

  it('does not hand control to a distant background player', () => {
    const tracker = new PlayerLock();
    tracker.lock([pose(0, 0.35, 0.33, 0.68)]);
    const selection = tracker.select([pose(40, 0.85, 0.15, 0.88)]);
    expect(selection.frame).toBeNull();
    expect(selection.locked).toBe(true);
  });

  it('recognizes crossed wrists at chest height as recalibration pose', () => {
    const frame = pose(0);
    frame.landmarks[15] = { x: 0.49, y: 0.44, z: 0, visibility: 0.95 };
    frame.landmarks[16] = { x: 0.51, y: 0.44, z: 0, visibility: 0.95 };
    expect(isRecalibrationPose(frame)).toBe(true);
    frame.landmarks[16] = { x: 0.7, y: 0.44, z: 0, visibility: 0.95 };
    expect(isRecalibrationPose(frame)).toBe(false);
  });
});
