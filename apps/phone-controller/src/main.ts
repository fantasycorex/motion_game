import {
  GestureEngine,
  HandTracker,
  StandingCalibrator,
  assessPoseFraming,
  isRecalibrationPose,
  type CalibrationProfile,
  type PoseFrame,
  type PoseFramingStatus,
} from '@motion-game/gesture-engine';
import type { ActionType } from '@motion-game/shared-types';
import { CameraController } from './camera/camera-controller.js';
import { PhoneNetwork } from './network/phone-network.js';
import type { BrowserPoseDetector } from './pose/pose-detector.js';
import type { PoseRenderer } from './pose/pose-renderer.js';
import { requireElement, setText } from './ui/dom.js';
import './styles.css';

const CALIBRATION_KEY = 'motion-game-calibration-v1';
const RECALIBRATION_HOLD_MS = 1600;

const video = requireElement<HTMLVideoElement>('camera');
const canvas = requireElement<HTMLCanvasElement>('pose-overlay');
const cameraButton = requireElement<HTMLButtonElement>('camera-button');
const calibrateButton = requireElement<HTMLButtonElement>('calibrate-button');
const connectButton = requireElement<HTMLButtonElement>('connect-button');
const roomInput = requireElement<HTMLInputElement>('room-code');
const placeholder = requireElement('camera-placeholder');
const progress = requireElement('calibration-progress');
const connectionBadge = requireElement('connection-badge');
const bodyGuide = requireElement('body-guide');
const trackingAlert = requireElement('tracking-alert');
const trackingAlertText = requireElement('tracking-alert-text');

const camera = new CameraController(video);
const calibrator = new StandingCalibrator();
const handTracker = new HandTracker();
let detector: BrowserPoseDetector | null = null;
let renderer: PoseRenderer | null = null;
let profile = loadCalibration();
let gestureEngine = profile ? new GestureEngine(profile) : null;
let isCameraRunning = false;
let isCalibrating = false;
let lastVideoTime = -1;
let inferenceFrames = 0;
let inferenceWindowStarted = performance.now();
let inferenceFps = 0;
let cameraFps = 0;
let poseConfidence = 0;
let currentAction: ActionType | 'NONE' = 'NONE';
let actionResetTimer = 0;
let lastTelemetryAt = 0;
let lastPointerAt = 0;
let lastPoseAt = 0;
let recalibrationPoseStartedAt = 0;
let trackingAlertTimer = 0;

const network = new PhoneNetwork({
  onConnecting: () => {
    connectionBadge.textContent = 'Connecting…';
    connectionBadge.className = 'badge waiting';
    connectButton.disabled = true;
    connectButton.textContent = 'Connecting…';
  },
  onReconnecting: () => {
    connectionBadge.textContent = 'Reconnecting…';
    connectionBadge.className = 'badge waiting';
    connectButton.disabled = true;
    connectButton.textContent = 'Reconnecting…';
  },
  onConnection: (connected) => {
    connectionBadge.textContent = connected ? 'Relay connected' : 'Reconnecting…';
    connectionBadge.className = `badge ${connected ? 'online' : 'waiting'}`;
    connectButton.disabled = !connected;
    connectButton.textContent = connected ? 'Reconnect' : 'Reconnecting…';
  },
  onRoomState: (state) => {
    connectionBadge.textContent = state.gameConnected ? 'Game paired' : 'Waiting for game';
    connectionBadge.className = `badge ${state.gameConnected ? 'online' : 'waiting'}`;
    connectButton.disabled = false;
    connectButton.textContent = state.gameConnected ? 'Paired' : 'Reconnect';
  },
  onLatency: (latency) => setText('network-latency', `${Math.round(latency)} ms`),
  onError: (message) => {
    connectionBadge.textContent = message;
    connectionBadge.className = 'badge offline';
    connectButton.disabled = false;
    connectButton.textContent = 'Retry';
  },
});

cameraButton.addEventListener('click', async () => {
  cameraButton.disabled = true;
  cameraButton.textContent = 'Starting camera…';
  try {
    const [{ BrowserPoseDetector }, { PoseRenderer }] = await Promise.all([
      import('./pose/pose-detector.js'),
      import('./pose/pose-renderer.js'),
    ]);
    detector ??= new BrowserPoseDetector();
    renderer ??= new PoseRenderer(canvas);
    await camera.start();
    isCameraRunning = true;
    placeholder.hidden = true;
    cameraButton.textContent = 'Loading pose model…';
    setText('calibration-message', 'Camera active. Loading pose tracking…');
    await detector.initialize();
    calibrateButton.disabled = false;
    cameraButton.textContent = 'Camera active';
    requestAnimationFrame(loop);
  } catch (error) {
    cameraButton.disabled = false;
    cameraButton.textContent = isCameraRunning ? 'Retry pose model' : 'Retry camera';
    setText('calibration-message', error instanceof Error ? error.message : 'Could not start camera');
  }
});

calibrateButton.addEventListener('click', () => startCalibration(true));

connectButton.addEventListener('click', () => {
  network.connect(roomInput.value);
});

// Pairing stays independent from camera and MediaPipe startup.
network.connect(roomInput.value);

function loop(now: number): void {
  if (!isCameraRunning) return;
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const stats = camera.markFrame(now);
    cameraFps = stats.fps;
    renderer?.resize(stats.width, stats.height);
    setText('camera-fps', `${cameraFps.toFixed(0)} FPS`);
  }

  if (detector?.shouldDetect(now) && renderer && video.videoWidth > 0) {
    const detection = detector.detect(video, now);
    renderer.draw(detection.raw, detection.selectedIndex);
    markInference(now);
    if (detection.frame) {
      // Saved calibration still needs a fresh player lock for this camera session.
      if (!detection.playerLocked && profile) detector.lockCurrentPlayer();
      handlePose(detection.frame);
    } else {
      poseConfidence = 0;
      setText('pose-confidence', '0%');
      setText('gesture-state', 'no pose');
      handleMissingPose(now, detection.playerLocked);
    }
  }

  if (now - lastTelemetryAt >= 500) {
    network.sendTelemetry({
      cameraFps,
      inferenceFps,
      poseConfidence,
      detectedAction: currentAction,
      calibrated: Boolean(profile),
    });
    lastTelemetryAt = now;
  }
  requestAnimationFrame(loop);
}

function handlePose(frame: PoseFrame): void {
  lastPoseAt = frame.timestamp;
  const framing = assessPoseFraming(frame);
  if (!isCalibrating) updateTrackingStatus(framing.status, framing.message);
  updateRecalibrationPose(frame);

  const handData = handTracker.process(frame);
  network.sendHandData(handData);

  const leftShoulder = frame.landmarks[11];
  const rightShoulder = frame.landmarks[12];
  const leftWrist = frame.landmarks[15];
  const rightWrist = frame.landmarks[16];
  const activeWrist =
    rightWrist && rightWrist.visibility >= 0.35
      ? rightWrist
      : leftWrist && leftWrist.visibility >= 0.35
        ? leftWrist
        : null;

  if (activeWrist && frame.timestamp - lastPointerAt >= 30) {
    const menuPose = Boolean(
      leftShoulder &&
      rightShoulder &&
      leftWrist &&
      rightWrist &&
      leftShoulder.visibility >= 0.45 &&
      rightShoulder.visibility >= 0.45 &&
      leftWrist.visibility >= 0.45 &&
      rightWrist.visibility >= 0.45 &&
      leftWrist.y < leftShoulder.y - 0.025 &&
      rightWrist.y < rightShoulder.y - 0.025,
    );
    network.sendPointer({
      // Phone preview is mirrored, so mirror X for direct hand-to-cursor movement.
      x: Math.max(0, Math.min(1, 1 - activeWrist.x)),
      y: Math.max(0, Math.min(1, activeWrist.y)),
      confidence: Math.max(0, Math.min(1, activeWrist.visibility)),
      menuPose,
    });
    lastPointerAt = frame.timestamp;
  }

  if (isCalibrating) {
    const result = calibrator.add(frame);
    progress.style.width = `${Math.round(result.progress * 100)}%`;
    setText('calibration-message', result.message);
    updateGuide(result.status);
    if (result.ready && result.profile) {
      profile = result.profile;
      localStorage.setItem(CALIBRATION_KEY, JSON.stringify(profile));
      gestureEngine = new GestureEngine(profile);
      isCalibrating = false;
      calibrateButton.disabled = false;
      setText('calibration-state', 'Ready');
      bodyGuide.hidden = true;
      showTrackingAlert('Player locked — ready to move', 'ready', 1800);
    }
  }

  if (!gestureEngine || isCalibrating) return;
  const result = gestureEngine.update(frame);
  poseConfidence = result.snapshot.confidence;
  setText('pose-confidence', `${Math.round(poseConfidence * 100)}%`);
  setText('gesture-state', result.snapshot.state);
  for (const event of result.events) {
    showAction(event.type);
    network.sendAction(event.type, event.confidence);
  }
}

function startCalibration(reselectPlayer: boolean): void {
  if (!detector || !isCameraRunning) return;
  if (reselectPlayer && !detector.lockCurrentPlayer()) {
    showTrackingAlert('Player lost — stand alone inside the body guide', 'player-lost');
    setText('calibration-message', 'No full body found. Stand inside the guide and try again.');
    return;
  }

  calibrator.reset();
  gestureEngine?.reset();
  recalibrationPoseStartedAt = 0;
  isCalibrating = true;
  calibrateButton.disabled = true;
  progress.style.width = '0%';
  setText('calibration-state', 'Calibrating');
  setText('calibration-message', 'Selected player locked. Stand naturally inside the guide.');
  bodyGuide.hidden = false;
  updateGuide('hold-still');
}

function updateRecalibrationPose(frame: PoseFrame): void {
  if (!profile || isCalibrating) {
    recalibrationPoseStartedAt = 0;
    return;
  }
  if (!isRecalibrationPose(frame)) {
    recalibrationPoseStartedAt = 0;
    return;
  }

  if (recalibrationPoseStartedAt === 0) recalibrationPoseStartedAt = frame.timestamp;
  const elapsed = frame.timestamp - recalibrationPoseStartedAt;
  const remaining = Math.max(0, RECALIBRATION_HOLD_MS - elapsed);
  showTrackingAlert(
    remaining > 0
      ? `Keep wrists crossed — recalibrating in ${(remaining / 1000).toFixed(1)}s`
      : 'Recalibrating…',
    'recalibrating',
  );
  if (elapsed >= RECALIBRATION_HOLD_MS) startCalibration(false);
}

function handleMissingPose(now: number, playerLocked: boolean): void {
  if (isCalibrating) {
    calibrator.reset();
    progress.style.width = '0%';
    updateGuide('player-lost');
    setText('calibration-message', 'Player lost — return your full body to the guide');
  }
  if (now - lastPoseAt > 250) {
    showTrackingAlert(
      playerLocked
        ? 'Player lost — tracking remains locked to you'
        : 'Player lost — stand alone inside the guide',
      'player-lost',
    );
  }
}

function updateTrackingStatus(status: PoseFramingStatus, message: string): void {
  if (status === 'ready') {
    if (trackingAlert.dataset.kind !== 'recalibrating') hideTrackingAlert();
    return;
  }
  showTrackingAlert(message, status);
}

function updateGuide(status: PoseFramingStatus): void {
  bodyGuide.dataset.status = status;
}

function showTrackingAlert(message: string, kind: string, hideAfterMs = 0): void {
  window.clearTimeout(trackingAlertTimer);
  trackingAlert.hidden = false;
  trackingAlert.dataset.kind = kind;
  trackingAlertText.textContent = message;
  if (hideAfterMs > 0) trackingAlertTimer = window.setTimeout(hideTrackingAlert, hideAfterMs);
}

function hideTrackingAlert(): void {
  window.clearTimeout(trackingAlertTimer);
  trackingAlert.hidden = true;
  trackingAlert.dataset.kind = '';
}

function showAction(action: ActionType): void {
  currentAction = action;
  const formatted =
    action === 'LANE_LEFT_FAST'
      ? 'LEAN LEFT FAST ⚡'
      : action === 'LANE_RIGHT_FAST'
        ? 'LEAN RIGHT FAST ⚡'
        : action === 'LANE_LEFT'
          ? 'LEAN LEFT'
          : action === 'LANE_RIGHT'
            ? 'LEAN RIGHT'
            : action.replaceAll('_', ' ');
  setText('detected-action', formatted);
  window.clearTimeout(actionResetTimer);
  actionResetTimer = window.setTimeout(() => {
    currentAction = 'NONE';
    setText('detected-action', 'NONE');
  }, 700);
}

function markInference(now: number): void {
  inferenceFrames += 1;
  const elapsed = now - inferenceWindowStarted;
  if (elapsed >= 1000) {
    inferenceFps = (inferenceFrames * 1000) / elapsed;
    inferenceFrames = 0;
    inferenceWindowStarted = now;
    setText('inference-fps', `${inferenceFps.toFixed(0)} FPS`);
  }
}

function loadCalibration(): CalibrationProfile | null {
  try {
    const stored = localStorage.getItem(CALIBRATION_KEY);
    if (!stored) return null;
    const parsed = JSON.parse(stored) as CalibrationProfile;
    if (typeof parsed.bodyScale !== 'number' || parsed.bodyScale <= 0) return null;
    setText('calibration-state', 'Saved');
    setText('calibration-message', 'Saved calibration loaded. Recalibrate if phone moved.');
    progress.style.width = '100%';
    return parsed;
  } catch {
    return null;
  }
}
