import { extractPoseFeatures } from './features.js';
import { mean, standardDeviation } from './math.js';
import type { CalibrationProfile, PoseFrame } from './types.js';

export interface CalibrationProgress {
  ready: boolean;
  progress: number;
  message: string;
  profile?: CalibrationProfile;
}

export class StandingCalibrator {
  private readonly samples: ReturnType<typeof extractPoseFeatures>[] = [];
  private startedAt = 0;

  constructor(
    private readonly durationMs = 1600,
    private readonly minimumConfidence = 0.65,
  ) {}

  reset(): void {
    this.samples.length = 0;
    this.startedAt = 0;
  }

  add(frame: PoseFrame): CalibrationProgress {
    const features = extractPoseFeatures(frame);
    if (!features || features.confidence < this.minimumConfidence) {
      this.reset();
      return { ready: false, progress: 0, message: 'Move back until your full body is visible' };
    }

    if (this.startedAt === 0) this.startedAt = frame.timestamp;
    this.samples.push(features);
    const hips = this.samples.map((sample) => sample?.hip.y ?? 0);
    const bodyScales = this.samples.map((sample) => sample?.bodyScale ?? 0.05);

    if (this.samples.length >= 8 && standardDeviation(hips.slice(-20)) > mean(bodyScales) * 0.025) {
      this.reset();
      return { ready: false, progress: 0, message: 'Hold still in a comfortable standing pose' };
    }

    const elapsed = frame.timestamp - this.startedAt;
    const progress = Math.min(1, elapsed / this.durationMs);
    if (elapsed < this.durationMs || this.samples.length < 20) {
      return { ready: false, progress, message: 'Stand straight and hold still' };
    }

    const valid = this.samples.filter((sample) => sample !== null);
    const profile: CalibrationProfile = {
      createdAt: Date.now(),
      bodyScale: mean(valid.map((sample) => sample.bodyScale)),
      baselineHipY: mean(valid.map((sample) => sample.hip.y)),
      baselineShoulderY: mean(valid.map((sample) => sample.shoulder.y)),
      baselineShoulderX: mean(valid.map((sample) => sample.shoulder.x)),
      baselineHipX: mean(valid.map((sample) => sample.hip.x)),
      baselineKneeAngle: mean(valid.map((sample) => sample.kneeAngle)),
    };
    return { ready: true, progress: 1, message: 'Calibration complete', profile };
  }
}
