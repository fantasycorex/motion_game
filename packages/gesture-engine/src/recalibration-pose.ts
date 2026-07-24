import { distance, midpoint } from './math.js';
import type { PoseFrame } from './types.js';

const MIN_VISIBILITY = 0.55;

/**
 * Child-friendly recalibration pose: cross wrists together between shoulders
 * and hips. Uses shoulder width, never absolute body size.
 */
export function isRecalibrationPose(frame: PoseFrame): boolean {
  const leftShoulder = frame.landmarks[11];
  const rightShoulder = frame.landmarks[12];
  const leftWrist = frame.landmarks[15];
  const rightWrist = frame.landmarks[16];
  const leftHip = frame.landmarks[23];
  const rightHip = frame.landmarks[24];
  if (!leftShoulder || !rightShoulder || !leftWrist || !rightWrist || !leftHip || !rightHip) return false;

  const required = [leftShoulder, rightShoulder, leftWrist, rightWrist, leftHip, rightHip];
  if (required.some((point) => point.visibility < MIN_VISIBILITY)) return false;

  const shoulder = midpoint(leftShoulder, rightShoulder);
  const hip = midpoint(leftHip, rightHip);
  const wrist = midpoint(leftWrist, rightWrist);
  const shoulderWidth = Math.max(0.04, distance(leftShoulder, rightShoulder));
  const torsoTop = shoulder.y + Math.abs(hip.y - shoulder.y) * 0.12;
  const torsoBottom = hip.y - Math.abs(hip.y - shoulder.y) * 0.12;

  return (
    distance(leftWrist, rightWrist) < shoulderWidth * 0.5 &&
    wrist.y > torsoTop &&
    wrist.y < torsoBottom &&
    Math.abs(wrist.x - shoulder.x) < shoulderWidth * 0.55
  );
}
