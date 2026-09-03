import { FilesetResolver, PoseLandmarker, type PoseLandmarkerResult } from '@mediapipe/tasks-vision';
import type { ControlMode } from '@motion-game/shared-types';
import { PlayerLock, type Landmark, type PoseFrame } from '@motion-game/gesture-engine';

const WASM_ROOT = '/mediapipe/wasm';
const MODEL_URL = '/mediapipe/pose_landmarker_lite.task';

export interface PoseDetection {
  frame: PoseFrame | null;
  raw: PoseLandmarkerResult;
  selectedIndex: number;
  playerLocked: boolean;
  durationMs: number;
}

export class BrowserPoseDetector {
  private landmarker?: PoseLandmarker;
  private targetIntervalMs = 1000 / 30;
  private lastInferenceAt = -Infinity;
  private durationAverage = 0;
  private readonly playerLock = new PlayerLock();
  private lastFrames: PoseFrame[] = [];
  private trackingMode: ControlMode = 'full-body';

  async initialize(): Promise<void> {
    const vision = await FilesetResolver.forVisionTasks(WASM_ROOT);
    const baseOptions = { modelAssetPath: MODEL_URL };
    try {
      this.landmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: { ...baseOptions, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numPoses: 3,
        minPoseDetectionConfidence: 0.55,
        minPosePresenceConfidence: 0.55,
        minTrackingConfidence: 0.55,
        outputSegmentationMasks: false,
      });
    } catch {
      this.landmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: { ...baseOptions, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numPoses: 3,
        minPoseDetectionConfidence: 0.55,
        minPosePresenceConfidence: 0.55,
        minTrackingConfidence: 0.55,
        outputSegmentationMasks: false,
      });
    }
  }

  shouldDetect(now: number): boolean {
    return Boolean(this.landmarker) && now - this.lastInferenceAt >= this.targetIntervalMs;
  }

  detect(video: HTMLVideoElement, now: number): PoseDetection {
    if (!this.landmarker) throw new Error('Pose detector has not been initialized');
    const startedAt = performance.now();
    const raw = this.landmarker.detectForVideo(video, now);
    const durationMs = performance.now() - startedAt;
    this.lastInferenceAt = now;
    this.durationAverage = this.durationAverage === 0 ? durationMs : this.durationAverage * 0.9 + durationMs * 0.1;
    this.adaptRate();

    this.lastFrames = raw.landmarks.map(
      (landmarks): PoseFrame => ({
          timestamp: now,
          landmarks: landmarks.map(
            (point): Landmark => ({
              x: point.x,
              y: point.y,
              z: point.z,
              visibility: point.visibility ?? 0,
            }),
          ),
        }),
    );
    const selection = this.playerLock.select(this.lastFrames);
    return {
      frame: selection.frame,
      raw,
      selectedIndex: selection.index,
      playerLocked: selection.locked,
      durationMs,
    };
  }

  setTrackingMode(mode: ControlMode): void {
    this.trackingMode = mode;
    this.playerLock.setMode(mode);
  }

  lockCurrentPlayer(): boolean {
    this.playerLock.unlock();
    return Boolean(this.playerLock.lock(this.lastFrames, this.trackingMode).frame);
  }

  get playerLocked(): boolean {
    return this.playerLock.locked;
  }

  close(): void {
    this.landmarker?.close();
    this.landmarker = undefined;
    this.playerLock.unlock();
    this.lastFrames = [];
  }

  private adaptRate(): void {
    if (this.durationAverage > 52) this.targetIntervalMs = 1000 / 18;
    else if (this.durationAverage > 34) this.targetIntervalMs = 1000 / 24;
    else this.targetIntervalMs = 1000 / 30;
  }
}
