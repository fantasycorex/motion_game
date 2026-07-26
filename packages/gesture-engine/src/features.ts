import { angle, distance, mean, midpoint } from './math.js';
import type { Landmark, PoseFrame } from './types.js';

const INDEX = {
  leftShoulder: 11,
  rightShoulder: 12,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
} as const;

function get(landmarks: Landmark[], index: number): Landmark | undefined {
  return landmarks[index];
}

export interface PoseFeatures {
  shoulder: Landmark;
  hip: Landmark;
  ankle: Landmark;
  nose?: Landmark;
  kneeAngle: number;
  bothHandsUp: boolean;
  bodyScale: number;
  confidence: number;
}

export function extractPoseFeatures(frame: PoseFrame): PoseFeatures | null {
  const leftShoulder = get(frame.landmarks, INDEX.leftShoulder);
  const rightShoulder = get(frame.landmarks, INDEX.rightShoulder);
  const leftHip = get(frame.landmarks, INDEX.leftHip);
  const rightHip = get(frame.landmarks, INDEX.rightHip);
  const leftKnee = get(frame.landmarks, INDEX.leftKnee);
  const rightKnee = get(frame.landmarks, INDEX.rightKnee);
  const leftAnkle = get(frame.landmarks, INDEX.leftAnkle);
  const rightAnkle = get(frame.landmarks, INDEX.rightAnkle);
  const noseLandmark = get(frame.landmarks, 0);
  const nose = noseLandmark && noseLandmark.visibility >= 0.45 ? noseLandmark : undefined;
  const leftWrist = get(frame.landmarks, 15);
  const rightWrist = get(frame.landmarks, 16);

  if (!leftShoulder || !rightShoulder || !leftHip || !rightHip || !leftKnee || !rightKnee || !leftAnkle || !rightAnkle) {
    return null;
  }

  const required = [leftShoulder, rightShoulder, leftHip, rightHip, leftKnee, rightKnee, leftAnkle, rightAnkle];
  const confidence = mean(required.map((landmark) => landmark.visibility));
  const shoulder = midpoint(leftShoulder, rightShoulder);
  const hip = midpoint(leftHip, rightHip);
  const ankle = midpoint(leftAnkle, rightAnkle);
  const kneeAngle = mean([
    angle(leftHip, leftKnee, leftAnkle),
    angle(rightHip, rightKnee, rightAnkle),
  ]);

  const bothHandsUp = Boolean(
    leftShoulder &&
    rightShoulder &&
    leftWrist &&
    rightWrist &&
    leftWrist.visibility >= 0.35 &&
    rightWrist.visibility >= 0.35 &&
    leftWrist.y < leftShoulder.y - 0.02 &&
    rightWrist.y < rightShoulder.y - 0.02,
  );

  return {
    shoulder,
    hip,
    ankle,
    nose,
    kneeAngle,
    bothHandsUp,
    // Keep small, fully visible bodies usable. All gesture thresholds are
    // normalized, so a child does not need adult-sized screen coverage.
    bodyScale: Math.max(0.035, distance(shoulder, ankle)),
    confidence,
  };
}
