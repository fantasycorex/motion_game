import {
  GestureEngine,
  HandTracker,
  StandingCalibrator,
  UpperBodyCalibrator,
  assessPoseFraming,
  assessUpperBodyFraming,
  isRecalibrationPose,
  type CalibrationProfile,
  type PoseFrame,
  type PoseFramingStatus,
} from '@motion-game/gesture-engine';
import type { ActionType, ControlMode } from '@motion-game/shared-types';
import { CameraController } from './camera/camera-controller.js';
import { PhoneNetwork } from './network/phone-network.js';
import { BackgroundTicker, SilentAudioKeepAlive, WakeLockManager } from './camera/background-runner.js';
import type { BrowserPoseDetector } from './pose/pose-detector.js';
import type { PoseRenderer } from './pose/pose-renderer.js';
import { requireElement, setText } from './ui/dom.js';
import './styles.css';

const CALIBRATION_KEY = 'motion-game-calibration-v1';
const RECALIBRATION_HOLD_MS = 1600;
const SEATED_CALIBRATION_KEY = 'motion-game-seated-calibration-v1';

const video = requireElement<HTMLVideoElement>('camera');
const canvas = requireElement<HTMLCanvasElement>('pose-overlay');
const cameraButton = requireElement<HTMLButtonElement>('camera-button');
const calibrateButton = requireElement<HTMLButtonElement>('calibrate-button');
const pipButton = requireElement<HTMLButtonElement>('pip-button');
const connectButton = requireElement<HTMLButtonElement>('connect-button');
const roomInput = requireElement<HTMLInputElement>('room-code');
const placeholder = requireElement('camera-placeholder');
const progress = requireElement('calibration-progress');
const connectionBadge = requireElement('connection-badge');
const bodyGuide = requireElement('body-guide');
const trackingAlert = requireElement('tracking-alert');
const trackingAlertText = requireElement('tracking-alert-text');
const trackingMode = requireElement('tracking-mode');

const camera = new CameraController(video);
const calibrator = new StandingCalibrator();
const seatedCalibrator = new UpperBodyCalibrator();
const handTracker = new HandTracker();
const silentAudio = new SilentAudioKeepAlive();
const wakeLock = new WakeLockManager();
const ticker = new BackgroundTicker((now, isBackground) => {
  loop(now, isBackground);
});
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
let controlMode: ControlMode = 'full-body';
let seatedCalibrated = loadSeatedCalibration();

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
    setControlMode(state.controlMode ?? 'full-body');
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
  silentAudio.start();
  void wakeLock.request();
  cameraButton.disabled = true;
  cameraButton.textContent = 'Starting camera…';
  try {
    const [{ BrowserPoseDetector }, { PoseRenderer }] = await Promise.all([
      import('./pose/pose-detector.js'),
      import('./pose/pose-renderer.js'),
    ]);
    detector ??= new BrowserPoseDetector();
    detector.setTrackingMode(controlMode);
    renderer ??= new PoseRenderer(canvas);
    await camera.start();
    isCameraRunning = true;
    placeholder.hidden = true;
    cameraButton.textContent = 'Loading pose model…';
    setText('calibration-message', 'Camera active. Loading pose tracking…');
    await detector.initialize();
    calibrateButton.disabled = false;
    if ('pictureInPictureEnabled' in document && document.pictureInPictureEnabled) {
      pipButton.disabled = false;
    }
    cameraButton.textContent = 'Camera active';
    ticker.start();
    setText('background-status', document.hidden ? 'Active (bg)' : 'Active');
  } catch (error) {
    cameraButton.disabled = false;
    cameraButton.textContent = isCameraRunning ? 'Retry pose model' : 'Retry camera';
    setText('calibration-message', error instanceof Error ? error.message : 'Could not start camera');
  }
});

pipButton.addEventListener('click', async () => {
  try {
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture();
    } else if (document.pictureInPictureEnabled && video.readyState >= HTMLMediaElement.HAVE_METADATA) {
      await video.requestPictureInPicture();
    }
  } catch (error) {
    console.warn('Picture-in-Picture error:', error);
  }
});

video.addEventListener('enterpictureinpicture', () => {
  pipButton.textContent = 'Close pop-out';
  pipButton.classList.add('active');
});

video.addEventListener('leavepictureinpicture', () => {
  pipButton.textContent = 'Pop-out camera';
  pipButton.classList.remove('active');
});

document.addEventListener('visibilitychange', () => {
  const isHidden = document.hidden;
  if (isHidden) {
    document.title = '🟢 Motion Active (Background) — Kawan Ceria';
    setText('background-status', 'Active (bg)');
  } else {
    document.title = 'Kawan Ceria Sofea Controller';
    setText('background-status', isCameraRunning ? 'Active' : 'Ready');
    if (isCameraRunning) {
      void wakeLock.request();
    }
  }
});

calibrateButton.addEventListener('click', () => startCalibration(true));

connectButton.addEventListener('click', () => {
  network.connect(roomInput.value);
});

// Pairing stays independent from camera and MediaPipe startup.
network.connect(roomInput.value);

function loop(now: number, isBackground = false): void {
  if (!isCameraRunning) return;
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const stats = camera.markFrame(now);
    cameraFps = stats.fps;
    if (!isBackground) {
      renderer?.resize(stats.width, stats.height);
      setText('camera-fps', `${cameraFps.toFixed(0)} FPS`);
    }
  }

  if (
    detector?.shouldDetect(now) &&
    renderer &&
    video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
    video.videoWidth > 0
  ) {
    try {
      const detection = detector.detect(video, now);
      if (!isBackground) {
        renderer.draw(detection.raw, detection.selectedIndex);
      }
      markInference(now);
      if (detection.frame) {
        // Saved calibration still needs a fresh player lock for this camera session.
        if (!detection.playerLocked && (controlMode === 'seated' || profile)) detector.lockCurrentPlayer();
        handlePose(detection.frame, isBackground);
      } else {
        poseConfidence = 0;
        if (!isBackground) {
          setText('pose-confidence', '0%');
          setText('gesture-state', 'no pose');
        }
        handleMissingPose(now, detection.playerLocked);
      }
    } catch (err) {
      console.warn('Pose detection skipped in loop:', err);
    }
  }

  if (now - lastTelemetryAt >= 500) {
    network.sendTelemetry({
      cameraFps,
      inferenceFps,
      poseConfidence,
      detectedAction: currentAction,
      calibrated: controlMode === 'seated' ? seatedCalibrated : Boolean(profile),
    });
    lastTelemetryAt = now;
  }
}

function handlePose(frame: PoseFrame, isBackground = false): void {
  lastPoseAt = frame.timestamp;
  const framing = controlMode === 'seated' ? assessUpperBodyFraming(frame) : assessPoseFraming(frame);
  if (!isCalibrating && !isBackground) updateTrackingStatus(framing.status, framing.message);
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

  if (controlMode === 'seated') {
    poseConfidence = Math.max(handData.left?.confidence ?? 0, handData.right?.confidence ?? 0);
    if (!isBackground) setText('pose-confidence', `${Math.round(poseConfidence * 100)}%`);
    updateSeatedCalibration(frame);
    return;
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
  if (!isBackground) {
    setText('pose-confidence', `${Math.round(poseConfidence * 100)}%`);
    setText('gesture-state', result.snapshot.state);
  }
  for (const event of result.events) {
    if (!isBackground) showAction(event.type);
    network.sendAction(event.type, event.confidence);
  }
}

function startCalibration(reselectPlayer: boolean): void {
  if (!detector || !isCameraRunning) return;
  if (reselectPlayer && !detector.lockCurrentPlayer()) {
    const message = controlMode === 'seated'
      ? 'Hands lost — sit facing the camera with both hands visible'
      : 'Player lost — stand alone inside the body guide';
    showTrackingAlert(message, 'player-lost');
    setText('calibration-message', message);
    return;
  }

  if (controlMode === 'seated') {
    seatedCalibrator.reset();
  } else {
    calibrator.reset();
    gestureEngine?.reset();
  }
  recalibrationPoseStartedAt = 0;
  isCalibrating = true;
  calibrateButton.disabled = true;
  progress.style.width = '0%';
  setText('calibration-state', 'Calibrating');
  setText('calibration-message', controlMode === 'seated' ? 'Selected player locked. Keep both hands visible and hold still.' : 'Selected player locked. Stand naturally inside the guide.');
  bodyGuide.dataset.mode = controlMode;
  bodyGuide.hidden = false;
  updateGuide('hold-still');
}

function updateSeatedCalibration(frame: PoseFrame): void {
  if (!isCalibrating) return;
  const result = seatedCalibrator.add(frame);
  progress.style.width = `${Math.round(result.progress * 100)}%`;
  setText('calibration-message', result.message);
  updateGuide(result.status);
  if (!result.ready) return;
  seatedCalibrated = true;
  localStorage.setItem(SEATED_CALIBRATION_KEY, 'true');
  isCalibrating = false;
  calibrateButton.disabled = false;
  setText('calibration-state', 'Ready');
  bodyGuide.hidden = true;
  showTrackingAlert('Seated tracking ready — hands are free to move', 'ready', 1800);
}

function setControlMode(mode: ControlMode): void {
  if (controlMode === mode && trackingMode.textContent) return;
  controlMode = mode;
  detector?.setTrackingMode(mode);
  isCalibrating = false;
  seatedCalibrator.reset();
  calibrator.reset();
  gestureEngine?.reset();
  bodyGuide.dataset.mode = mode;
  bodyGuide.hidden = true;
  trackingMode.textContent = mode === 'seated' ? 'Seated upper-body' : 'Full body';
  setText('gesture-state', mode === 'seated' ? 'hands ready' : 'neutral');
  setText('calibration-state', mode === 'seated' ? (seatedCalibrated ? 'Saved' : 'Needed') : (profile ? 'Saved' : 'Needed'));
  setText('calibration-message', mode === 'seated'
    ? 'Sit facing the camera with both hands visible, then calibrate.'
    : 'Start the camera, then calibrate.');
}

function updateRecalibrationPose(frame: PoseFrame): void {
  if (controlMode === 'seated' || !profile || isCalibrating) {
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
    if (controlMode === 'seated') seatedCalibrator.reset();
    else calibrator.reset();
    progress.style.width = '0%';
    updateGuide('player-lost');
    setText('calibration-message', controlMode === 'seated' ? 'Hands lost — return both hands to the camera view' : 'Player lost — return your full body to the guide');
  }
  if (now - lastPoseAt > 250) {
    showTrackingAlert(
      playerLocked
        ? controlMode === 'seated'
          ? 'Hands lost - tracking remains locked to you'
          : 'Player lost - tracking remains locked to you'
        : controlMode === 'seated'
          ? 'Hands lost - keep both hands visible'
          : 'Player lost - stand alone inside the guide',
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
    if (!document.hidden) {
      setText('inference-fps', `${inferenceFps.toFixed(0)} FPS`);
    }
  }
}

function loadSeatedCalibration(): boolean {
  return localStorage.getItem(SEATED_CALIBRATION_KEY) === 'true';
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
