import { extractPoseFeatures } from './features.js';
import { mean, standardDeviation } from './math.js';
import type { CalibrationProfile, PoseFrame } from './types.js';

export interface CalibrationProgress {
  ready: boolean;
  progress: number;
  message: string;
  status: PoseFramingStatus;
  profile?: CalibrationProfile;
}

export type PoseFramingStatus =
  | 'ready'
  | 'player-lost'
  | 'move-closer'
  | 'move-farther-back'
  | 'hold-still';

export interface PoseFraming {
  status: PoseFramingStatus;
  message: string;
}

export function assessPoseFraming(
  frame: PoseFrame,
  minimumConfidence = 0.55,
): PoseFraming {
  const features = extractPoseFeatures(frame);
  if (!features || features.confidence < minimumConfidence) {
    return { status: 'player-lost', message: 'Player lost — face the camera with your full body visible' };
  }

  const ankles = [frame.landmarks[27], frame.landmarks[28]];
  const shoulders = [frame.landmarks[11], frame.landmarks[12]];
  const nearEdge = ankles.some((point) => point && point.y > 0.96) ||
    shoulders.some((point) => point && point.y < 0.045);
  if (features.bodyScale > 0.76 || nearEdge) {
    return { status: 'move-farther-back', message: 'Move farther back — keep head and feet inside the guide' };
  }
  if (features.bodyScale < 0.16) {
    return { status: 'move-closer', message: 'Move a little closer — your whole body should fill the guide' };
  }
  return { status: 'ready', message: 'Good position — stand naturally and hold still' };
}

export class StandingCalibrator {
  private readonly samples: ReturnType<typeof extractPoseFeatures>[] = [];
  private startedAt = 0;

  constructor(
    private readonly durationMs = 1200,
    private readonly minimumConfidence = 0.55,
  ) {}

  reset(): void {
    this.samples.length = 0;
    this.startedAt = 0;
  }

  add(frame: PoseFrame): CalibrationProgress {
    const framing = assessPoseFraming(frame, this.minimumConfidence);
    const features = extractPoseFeatures(frame);
    if (framing.status !== 'ready' || !features) {
      this.reset();
      return { ready: false, progress: 0, message: framing.message, status: framing.status };
    }

    if (this.startedAt === 0) this.startedAt = frame.timestamp;
    this.samples.push(features);
    const hips = this.samples.map((sample) => sample?.hip.y ?? 0);
    const bodyScales = this.samples.map((sample) => sample?.bodyScale ?? 0.05);

    if (this.samples.length >= 8 && standardDeviation(hips.slice(-20)) > mean(bodyScales) * 0.035) {
      this.reset();
      return {
        ready: false,
        progress: 0,
        message: 'Hold still in a comfortable standing pose',
        status: 'hold-still',
      };
    }

    const elapsed = frame.timestamp - this.startedAt;
    const progress = Math.min(1, elapsed / this.durationMs);
    if (elapsed < this.durationMs || this.samples.length < 15) {
      return {
        ready: false,
        progress,
        message: 'Good position — stand naturally and hold still',
        status: 'ready',
      };
    }

    const valid = this.samples.filter((sample) => sample !== null);
    const noseSamples = valid.map((sample) => sample.nose?.x).filter((x): x is number => x !== undefined);
    const profile: CalibrationProfile = {
      createdAt: Date.now(),
      bodyScale: mean(valid.map((sample) => sample.bodyScale)),
      baselineHipY: mean(valid.map((sample) => sample.hip.y)),
      baselineShoulderY: mean(valid.map((sample) => sample.shoulder.y)),
      baselineShoulderX: mean(valid.map((sample) => sample.shoulder.x)),
      baselineHipX: mean(valid.map((sample) => sample.hip.x)),
      baselineAnkleX: mean(valid.map((sample) => sample.ankle.x)),
      baselineNoseX: noseSamples.length > 0 ? mean(noseSamples) : undefined,
      baselineKneeAngle: mean(valid.map((sample) => sample.kneeAngle)),
    };
    return {
      ready: true,
      progress: 1,
      message: 'Calibration complete — selected player is locked',
      status: 'ready',
      profile,
    };
  }
}
