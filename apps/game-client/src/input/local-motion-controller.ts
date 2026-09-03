import {
  FilesetResolver,
  PoseLandmarker,
  DrawingUtils,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import {
  GestureEngine,
  HandTracker,
  PlayerLock,
  StandingCalibrator,
  UpperBodyCalibrator,
  assessPoseFraming,
  assessUpperBodyFraming,
  isRecalibrationPose,
  type CalibrationProfile,
  type Landmark,
  type PoseFrame,
} from '@motion-game/gesture-engine';
import {
  PROTOCOL_VERSION,
  type ActionEvent,
  type ActionType,
  type ControlMode,
  type HandLandmarkData,
  type MotionPointer,
  type PhoneTelemetry,
} from '@motion-game/shared-types';

const WASM_ROOT = '/mediapipe/wasm';
const MODEL_URL = '/mediapipe/pose_landmarker_lite.task';
const CALIBRATION_KEY = 'motion-game-calibration-v1';
const SEATED_CALIBRATION_KEY = 'motion-game-seated-calibration-v1';
const RECALIBRATION_HOLD_MS = 1600;

export interface LocalMotionControllerCallbacks {
  onAction: (event: ActionEvent) => void;
  onHandData: (data: HandLandmarkData) => void;
  onPointer: (pointer: MotionPointer) => void;
  onTelemetry: (telemetry: PhoneTelemetry) => void;
  onStatusChange: (status: {
    running: boolean;
    calibrated: boolean;
    message: string;
    cameraFps: number;
    poseFps: number;
  }) => void;
}

export class LocalMotionController {
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private overlayContainer: HTMLElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private drawing: DrawingUtils | null = null;

  // Background Web Worker for 0% main-thread inference overhead
  private worker: Worker | null = null;
  private workerReady = false;
  private isWorkerBusy = false;

  // Fallback direct landmarker if worker fails
  private directLandmarker: PoseLandmarker | null = null;
  private readonly downscaleCanvas = document.createElement('canvas');
  private readonly downscaleCtx: CanvasRenderingContext2D | null;

  private stream: MediaStream | null = null;
  private readonly playerLock = new PlayerLock();
  private readonly handTracker = new HandTracker();
  private readonly standingCalibrator = new StandingCalibrator();
  private readonly seatedCalibrator = new UpperBodyCalibrator();

  private profile: CalibrationProfile | null = null;
  private gestureEngine: GestureEngine | null = null;
  private controlMode: ControlMode = 'full-body';
  private seatedCalibrated = false;

  private isRunning = false;
  private isCalibrating = false;
  private animFrameId = 0;
  private inferenceTimer = 0;

  // Cached landmarks for smooth 60 FPS visual rendering
  private latestLandmarks: NormalizedLandmark[] | null = null;

  // FPS tracking
  private cameraFrames = 0;
  private cameraWindowStart = performance.now();
  private cameraFps = 30;

  private inferenceFrames = 0;
  private inferenceWindowStart = performance.now();
  private inferenceFps = 30;
  private lastInferenceAt = 0;

  private sequence = 0;
  private lastPointerAt = 0;
  private lastTelemetryAt = 0;
  private recalibrationPoseStartedAt = 0;
  private currentAction: ActionType | 'NONE' = 'NONE';
  private poseConfidence = 0;

  constructor(private readonly callbacks: LocalMotionControllerCallbacks) {
    this.downscaleCanvas.width = 256;
    this.downscaleCanvas.height = 256;
    this.downscaleCtx = this.downscaleCanvas.getContext('2d');

    this.profile = this.loadCalibration();
    this.seatedCalibrated = this.loadSeatedCalibration();
    if (this.profile) {
      this.gestureEngine = new GestureEngine(this.profile);
    }
  }

  async start(): Promise<void> {
    if (this.isRunning) return;

    this.createOverlayDom();
    this.callbacks.onStatusChange({
      running: true,
      calibrated: this.isCalibrated(),
      message: 'Accessing webcam…',
      cameraFps: 0,
      poseFps: 0,
    });

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640, max: 640 },
          height: { ideal: 480, max: 480 },
          frameRate: { ideal: 30, min: 24 },
        },
        audio: false,
      });

      if (!this.video) {
        this.video = document.createElement('video');
        this.video.autoplay = true;
        this.video.playsInline = true;
        this.video.muted = true;
      }
      this.video.srcObject = this.stream;
      await this.video.play();

      this.setupVideoFrameCallback();

      this.callbacks.onStatusChange({
        running: true,
        calibrated: this.isCalibrated(),
        message: 'Initializing background tracker…',
        cameraFps: 30,
        poseFps: 0,
      });

      await this.initWorker();

      this.isRunning = true;
      this.callbacks.onStatusChange({
        running: true,
        calibrated: this.isCalibrated(),
        message: this.isCalibrated() ? 'Ready' : 'Stand in frame and calibrate',
        cameraFps: 30,
        poseFps: 30,
      });

      // Start independent 60 FPS presentation loop and background inference timer
      this.renderLoop();
      this.scheduleInference();
    } catch (error) {
      this.stop();
      const msg = error instanceof Error ? error.message : 'Failed to start webcam';
      this.callbacks.onStatusChange({
        running: false,
        calibrated: false,
        message: msg,
        cameraFps: 0,
        poseFps: 0,
      });
      throw error;
    }
  }

  stop(): void {
    this.isRunning = false;
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = 0;
    }
    if (this.inferenceTimer) {
      clearTimeout(this.inferenceTimer);
      this.inferenceTimer = 0;
    }
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.workerReady = false;
    this.isWorkerBusy = false;

    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video = null;
    }
    if (this.overlayContainer) {
      this.overlayContainer.style.display = 'none';
    }
    this.latestLandmarks = null;
    this.callbacks.onStatusChange({
      running: false,
      calibrated: this.isCalibrated(),
      message: 'Stopped',
      cameraFps: 0,
      poseFps: 0,
    });
  }

  setControlMode(mode: ControlMode): void {
    this.controlMode = mode;
    this.playerLock.setMode(mode);
  }

  startCalibration(): void {
    if (!this.isRunning) return;
    this.playerLock.unlock();
    if (this.controlMode === 'seated') {
      this.seatedCalibrator.reset();
    } else {
      this.standingCalibrator.reset();
      this.gestureEngine?.reset();
    }
    this.recalibrationPoseStartedAt = 0;
    this.isCalibrating = true;
    this.updateOverlayStatus('Calibrating… Hold still');
  }

  isCalibrated(): boolean {
    return this.controlMode === 'seated' ? this.seatedCalibrated : Boolean(this.profile);
  }

  toggleOverlayVisibility(): boolean {
    if (!this.overlayContainer) return false;
    const isVisible = this.overlayContainer.style.display !== 'none';
    this.overlayContainer.style.display = isVisible ? 'none' : 'flex';
    return !isVisible;
  }

  private setupVideoFrameCallback(): void {
    if (!this.video) return;
    if ('requestVideoFrameCallback' in this.video) {
      const onFrame = () => {
        if (!this.isRunning || !this.video) return;
        this.cameraFrames++;
        const now = performance.now();
        const elapsed = now - this.cameraWindowStart;
        if (elapsed >= 1000) {
          this.cameraFps = Math.round((this.cameraFrames * 1000) / elapsed);
          this.cameraFrames = 0;
          this.cameraWindowStart = now;
        }
        this.video.requestVideoFrameCallback(onFrame);
      };
      this.video.requestVideoFrameCallback(onFrame);
    }
  }

  private async initWorker(): Promise<void> {
    return new Promise<void>((resolve) => {
      try {
        this.worker = new Worker(new URL('./pose.worker.ts', import.meta.url), { type: 'module' });

        const timeout = setTimeout(() => {
          console.warn('Worker initialization timeout, using main thread fallback');
          void this.initDirectFallback().then(resolve);
        }, 12000);

        this.worker.onmessage = (event) => {
          const { type, landmarks, timestamp } = event.data;
          if (type === 'init_done') {
            clearTimeout(timeout);
            this.workerReady = true;
            console.info('Pose Web Worker initialized successfully');
            resolve();
          } else if (type === 'init_error') {
            clearTimeout(timeout);
            console.warn('Pose Web Worker error, using fallback:', event.data.error);
            void this.initDirectFallback().then(resolve);
          } else if (type === 'detect_result') {
            this.isWorkerBusy = false;
            this.inferenceFrames++;
            const now = performance.now();
            const elapsed = now - this.inferenceWindowStart;
            if (elapsed >= 1000) {
              this.inferenceFps = Math.round((this.inferenceFrames * 1000) / elapsed);
              this.inferenceFrames = 0;
              this.inferenceWindowStart = now;
            }
            if (landmarks && landmarks[0]) {
              this.processLandmarks(landmarks[0], timestamp);
            } else {
              this.latestLandmarks = null;
              this.poseConfidence = 0;
              this.updateOverlayStatus('No pose detected');
            }
          } else if (type === 'detect_error' || type === 'detect_skipped') {
            this.isWorkerBusy = false;
          }
        };

        const wasmRoot = new URL(WASM_ROOT, window.location.origin).href;
        const modelUrl = new URL(MODEL_URL, window.location.origin).href;

        this.worker.postMessage({
          type: 'init',
          data: { wasmRoot, modelUrl },
        });
      } catch (err) {
        console.warn('Could not start worker, using direct fallback:', err);
        void this.initDirectFallback().then(resolve);
      }
    });
  }

  private async initDirectFallback(): Promise<void> {
    try {
      const vision = await FilesetResolver.forVisionTasks(WASM_ROOT);
      const baseOptions = { modelAssetPath: MODEL_URL };
      this.directLandmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: { ...baseOptions, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputSegmentationMasks: false,
      });
      console.info('Direct landmarker fallback ready');
    } catch (err) {
      console.error('Direct fallback landmarker failed:', err);
    }
  }

  // 60 FPS presentation loop: draws camera feed and skeleton overlay in < 0.5ms
  private renderLoop = (): void => {
    if (!this.isRunning || !this.video) return;

    if (this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      this.renderPreview();
    }

    const now = performance.now();
    if (now - this.lastTelemetryAt >= 500) {
      const activeCameraFps = this.cameraFps > 0 ? this.cameraFps : 30;
      this.callbacks.onTelemetry({
        protocolVersion: PROTOCOL_VERSION,
        cameraFps: activeCameraFps,
        inferenceFps: this.inferenceFps,
        poseConfidence: this.poseConfidence,
        detectedAction: this.currentAction,
        calibrated: this.isCalibrated(),
        clientTime: Date.now(),
      });
      this.lastTelemetryAt = now;
    }

    this.animFrameId = requestAnimationFrame(this.renderLoop);
  };

  // Off-thread inference trigger: takes < 0.2ms on main thread to post ImageBitmap to worker
  private scheduleInference = (): void => {
    if (!this.isRunning) return;

    const now = performance.now();
    if (
      this.worker &&
      this.workerReady &&
      !this.isWorkerBusy &&
      now - this.lastInferenceAt >= 33 &&
      this.video &&
      this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      this.video.videoWidth > 0
    ) {
      this.isWorkerBusy = true;
      this.lastInferenceAt = now;

      // Transfer zero-copy ImageBitmap to worker (takes < 0.2ms)
      createImageBitmap(this.video, {
        resizeWidth: 256,
        resizeHeight: 256,
        resizeQuality: 'low',
      })
        .then((bitmap) => {
          if (!this.isRunning || !this.worker) {
            bitmap.close();
            this.isWorkerBusy = false;
            return;
          }
          this.worker.postMessage({ type: 'detect', data: { bitmap, timestamp: now } }, [bitmap]);
        })
        .catch(() => {
          this.isWorkerBusy = false;
        });
    } else if (
      !this.workerReady &&
      this.directLandmarker &&
      !this.isWorkerBusy &&
      now - this.lastInferenceAt >= 100 && // Throttled fallback to prevent starving Three.js
      this.video &&
      this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      this.video.videoWidth > 0
    ) {
      this.isWorkerBusy = true;
      this.lastInferenceAt = now;
      try {
        if (this.downscaleCtx) {
          this.downscaleCtx.drawImage(this.video, 0, 0, 256, 256);
          const raw = this.directLandmarker.detectForVideo(this.downscaleCanvas, now);
          this.inferenceFrames++;
          const elapsed = now - this.inferenceWindowStart;
          if (elapsed >= 1000) {
            this.inferenceFps = Math.round((this.inferenceFrames * 1000) / elapsed);
            this.inferenceFrames = 0;
            this.inferenceWindowStart = now;
          }
          const firstPose = raw.landmarks?.[0];
          if (firstPose) {
            this.processLandmarks(firstPose, now);
          } else {
            this.latestLandmarks = null;
            this.poseConfidence = 0;
            this.updateOverlayStatus('No pose detected');
          }
        }
      } catch (err) {
        console.warn('Direct detection frame skipped:', err);
      } finally {
        this.isWorkerBusy = false;
      }
    }

    this.inferenceTimer = window.setTimeout(this.scheduleInference, 16);
  };

  private processLandmarks(rawLandmarks: NormalizedLandmark[], timestamp: number): void {
    this.latestLandmarks = rawLandmarks;

    const frame: PoseFrame = {
      timestamp,
      landmarks: rawLandmarks.map((p): Landmark => ({
        x: p.x,
        y: p.y,
        z: p.z,
        visibility: p.visibility ?? 0,
      })),
    };

    this.checkRecalibrationPose(frame);

    const handData = this.handTracker.process(frame);
    this.callbacks.onHandData(handData);

    const rightWrist = frame.landmarks[16];
    const leftWrist = frame.landmarks[15];
    const activeWrist =
      rightWrist && rightWrist.visibility >= 0.35
        ? rightWrist
        : leftWrist && leftWrist.visibility >= 0.35
          ? leftWrist
          : null;

    if (activeWrist && timestamp - this.lastPointerAt >= 30) {
      this.callbacks.onPointer({
        protocolVersion: PROTOCOL_VERSION,
        x: Math.max(0, Math.min(1, 1 - activeWrist.x)),
        y: Math.max(0, Math.min(1, activeWrist.y)),
        confidence: Math.max(0, Math.min(1, activeWrist.visibility)),
        menuPose: false,
        clientTime: Date.now(),
      });
      this.lastPointerAt = timestamp;
    }

    if (this.isCalibrating) {
      if (this.controlMode === 'seated') {
        const result = this.seatedCalibrator.add(frame);
        this.updateOverlayStatus(`${result.message} (${Math.round(result.progress * 100)}%)`);
        if (result.ready) {
          this.seatedCalibrated = true;
          localStorage.setItem(SEATED_CALIBRATION_KEY, 'true');
          this.isCalibrating = false;
          this.updateOverlayStatus('Calibrated! Ready to play');
        }
      } else {
        const result = this.standingCalibrator.add(frame);
        this.updateOverlayStatus(`${result.message} (${Math.round(result.progress * 100)}%)`);
        if (result.ready && result.profile) {
          this.profile = result.profile;
          localStorage.setItem(CALIBRATION_KEY, JSON.stringify(this.profile));
          this.gestureEngine = new GestureEngine(this.profile);
          this.isCalibrating = false;
          this.updateOverlayStatus('Calibrated! Ready to play');
        }
      }
      return;
    }

    if (this.controlMode === 'seated') {
      this.poseConfidence = Math.max(handData.left?.confidence ?? 0, handData.right?.confidence ?? 0);
      const framing = assessUpperBodyFraming(frame);
      this.updateOverlayStatus(framing.message);
      return;
    }

    if (!this.gestureEngine) {
      const framing = assessPoseFraming(frame);
      this.updateOverlayStatus(framing.message);
      return;
    }

    const result = this.gestureEngine.update(frame);
    this.poseConfidence = result.snapshot.confidence;

    for (const event of result.events) {
      this.currentAction = event.type;
      this.callbacks.onAction({
        protocolVersion: PROTOCOL_VERSION,
        type: event.type,
        sequence: this.sequence++,
        clientTime: Date.now(),
        confidence: event.confidence,
      });
      this.showActionPill(event.type);
    }
  }

  private checkRecalibrationPose(frame: PoseFrame): void {
    if (this.isCalibrating) return;
    if (isRecalibrationPose(frame)) {
      if (this.recalibrationPoseStartedAt === 0) {
        this.recalibrationPoseStartedAt = frame.timestamp;
      } else if (frame.timestamp - this.recalibrationPoseStartedAt >= RECALIBRATION_HOLD_MS) {
        this.recalibrationPoseStartedAt = 0;
        this.startCalibration();
      }
    } else {
      this.recalibrationPoseStartedAt = 0;
    }
  }

  private renderPreview(): void {
    if (!this.canvas || !this.ctx || !this.drawing || !this.video) return;

    const width = 320;
    const height = 240;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    this.ctx.clearRect(0, 0, width, height);

    this.ctx.save();
    this.ctx.translate(width, 0);
    this.ctx.scale(-1, 1);
    this.ctx.drawImage(this.video, 0, 0, width, height);
    this.ctx.fillStyle = 'rgba(5, 15, 28, 0.45)';
    this.ctx.fillRect(0, 0, width, height);

    if (this.latestLandmarks && this.latestLandmarks.length > 0) {
      this.drawing.drawConnectors(this.latestLandmarks, PoseLandmarker.POSE_CONNECTIONS, {
        color: '#4de7c8',
        lineWidth: 3,
      });
      this.drawing.drawLandmarks(this.latestLandmarks, {
        color: '#ffffff',
        fillColor: '#172b49',
        lineWidth: 1.5,
        radius: 3.5,
      });
    }
    this.ctx.restore();
  }

  private createOverlayDom(): void {
    if (this.overlayContainer) {
      this.overlayContainer.style.display = 'flex';
      return;
    }

    const container = document.createElement('div');
    container.id = 'local-camera-overlay';
    container.className = 'local-camera-overlay';
    container.innerHTML = `
      <div class="local-cam-header">
        <div class="local-cam-title">
          <span class="cam-dot"></span>
          <span>WEBCAM MOTION</span>
          <span id="local-cam-fps" class="cam-fps-tag">30 FPS</span>
        </div>
        <div class="local-cam-actions">
          <button id="local-cam-calibrate-btn" type="button" class="cam-btn" title="Calibrate motion tracking">Calibrate</button>
          <button id="local-cam-min-btn" type="button" class="cam-btn min-btn" title="Minimize preview">—</button>
        </div>
      </div>
      <div class="local-cam-canvas-wrap">
        <canvas id="local-cam-canvas" width="320" height="240"></canvas>
        <div id="local-cam-status" class="local-cam-status">Ready</div>
        <div id="local-cam-action-pill" class="local-cam-action-pill" style="display:none;"></div>
      </div>
    `;

    document.body.appendChild(container);
    this.overlayContainer = container;
    this.canvas = container.querySelector('#local-cam-canvas');
    if (this.canvas) {
      this.ctx = this.canvas.getContext('2d');
      if (this.ctx) {
        this.drawing = new DrawingUtils(this.ctx);
      }
    }

    const calibrateBtn = container.querySelector('#local-cam-calibrate-btn') as HTMLButtonElement;
    calibrateBtn?.addEventListener('click', () => this.startCalibration());

    const minBtn = container.querySelector('#local-cam-min-btn') as HTMLButtonElement;
    minBtn?.addEventListener('click', () => {
      container.classList.toggle('is-minimized');
      minBtn.textContent = container.classList.contains('is-minimized') ? '▢' : '—';
    });
  }

  private updateOverlayStatus(text: string): void {
    const el = document.getElementById('local-cam-status');
    if (el) el.textContent = text;
  }

  private showActionPill(action: ActionType): void {
    const pill = document.getElementById('local-cam-action-pill');
    if (!pill) return;
    pill.textContent = action.replaceAll('_', ' ');
    pill.style.display = 'block';
    setTimeout(() => {
      if (pill.textContent === action.replaceAll('_', ' ')) {
        pill.style.display = 'none';
      }
    }, 900);
  }

  private loadCalibration(): CalibrationProfile | null {
    try {
      const raw = localStorage.getItem(CALIBRATION_KEY);
      return raw ? (JSON.parse(raw) as CalibrationProfile) : null;
    } catch {
      return null;
    }
  }

  private loadSeatedCalibration(): boolean {
    return localStorage.getItem(SEATED_CALIBRATION_KEY) === 'true';
  }
}
