import type { ActionType, ControlMode, HandLandmarkData } from '@motion-game/shared-types';
import { GameAudio } from './audio/game-audio.js';
import { BoxingGame } from './boxing/boxing-game.js';
import { FruitSlicerGame, type GameMode } from './fruit-ninja/fruit-slicer-game.js';
import { MotionGame } from './game/motion-game.js';
import { TouchControls } from './input/touch-controls.js';
import { SeatedRunnerHandControls } from './input/seated-runner-controls.js';
import { GameNetwork } from './network/game-network.js';
import { Hud } from './ui/hud.js';
import { DevToolsUi } from './ui/dev-tools.js';
import { globalDevSettings } from './game/dev-settings.js';
import { MotionCursor } from './ui/motion-cursor.js';
import { LocalMotionController } from './input/local-motion-controller.js';
import './styles.css';

function requiredElement<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id}`);
  return found as T;
}

const root = requiredElement<HTMLElement>('game-root');
const roomInput = requiredElement<HTMLInputElement>('room-code');
const connectButton = requiredElement<HTMLButtonElement>('connect-button');
const startScreen = requiredElement<HTMLElement>('start-screen');
const selectRunnerBtn = requiredElement<HTMLButtonElement>('select-runner-btn');
const selectNinjaBtn = requiredElement<HTMLButtonElement>('select-ninja-btn');
const selectBoxingBtn = requiredElement<HTMLButtonElement>('select-boxing-btn');
const selectFullBodyBtn = requiredElement<HTMLButtonElement>('select-full-body-btn');
const selectSeatedBtn = requiredElement<HTMLButtonElement>('select-seated-btn');
const startIntro = requiredElement<HTMLElement>('start-intro');
const startButton = requiredElement<HTMLButtonElement>('start-button');
const petSelection = requiredElement<HTMLElement>('pet-selection');
const petLoadStatus = requiredElement<HTMLElement>('pet-load-status');
const startSetupSlot = requiredElement<HTMLElement>('start-setup-slot');
const mainHud = requiredElement<HTMLElement>('main-hud');
const controllerConnect = requiredElement<HTMLElement>('controller-connect');
const controllerUrl = requiredElement<HTMLElement>('controller-url');
const pauseButton = requiredElement<HTMLButtonElement>('pause-button');
const pauseScreen = requiredElement<HTMLElement>('pause-screen');
const resumeButton = requiredElement<HTMLButtonElement>('resume-button');
const mainMenuButton = requiredElement<HTMLButtonElement>('main-menu-button');
const countdownScreen = requiredElement<HTMLElement>('countdown-screen');
const countdownValue = requiredElement<HTMLElement>('countdown-value');
const petButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.pet-option'));
const inGameModeToggle = requiredElement<HTMLButtonElement>('in-game-mode-toggle');

const audio = new GameAudio();
const hud = new Hud();
const devToolsUi = new DevToolsUi();
devToolsUi.init();

const SAVED_CONTROL_MODE_KEY = 'motion-game-preferred-control-mode';
let activeGameMode: 'runner' | 'fruit-ninja' | 'boxing' = 'runner';
let activeControlMode: ControlMode = (localStorage.getItem(SAVED_CONTROL_MODE_KEY) as ControlMode) || 'seated';
let activeGame: GameMode | undefined;
let runnerGame: MotionGame | undefined;
let gameLoading = false;
let turboWasActive = false;
let bigWarningWasActive = false;
let startToken = 0;

const motionCursor = new MotionCursor();

const seatedRunnerControls = new SeatedRunnerHandControls();

const touchControls = new TouchControls(root, (action) => {
  if (!runnerGame || runnerGame.isPaused || pauseButton.disabled) return;
  runnerGame.applyAction(action);
  hud.setAction(action);
});

startSetupSlot.append(controllerConnect, controllerUrl, mainHud);
audio.start();
hud.bindAudioToggle(() => audio.toggleMuted(), audio.muted);

let activeInputSource: 'laptop' | 'phone' = 'laptop';
const fullscreenButton = requiredElement<HTMLButtonElement>('fullscreen-button');
const sourceLaptopBtn = requiredElement<HTMLButtonElement>('source-laptop-btn');
const sourcePhoneBtn = requiredElement<HTMLButtonElement>('source-phone-btn');
const startLocalWebcamBtn = requiredElement<HTMLButtonElement>('start-local-webcam-btn');
const remotePhoneSection = requiredElement<HTMLElement>('remote-phone-section');
const localWebcamControls = requiredElement<HTMLElement>('local-webcam-controls');

function toggleFullscreen(): void {
  if (!document.fullscreenElement) {
    void document.documentElement.requestFullscreen().catch(() => {});
  } else {
    void document.exitFullscreen().catch(() => {});
  }
}

fullscreenButton.addEventListener('click', toggleFullscreen);
window.addEventListener('keydown', (e) => {
  if ((e.key === 'f' || e.key === 'F') && !['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) {
    e.preventDefault();
    toggleFullscreen();
  }
});
document.addEventListener('fullscreenchange', () => {
  fullscreenButton.textContent = document.fullscreenElement ? '🗗' : '⛶';
  fullscreenButton.title = document.fullscreenElement ? 'Exit Fullscreen (F)' : 'Toggle Fullscreen (F)';
});

const localController = new LocalMotionController({
  onAction: (event) => {
    if (activeInputSource !== 'laptop') return;
    runnerGame?.applyAction(event.type);
    activeGame?.applyAction?.(event.type);
    hud.setAction(event.type);
  },
  onHandData: (data: HandLandmarkData) => {
    if (activeInputSource !== 'laptop') return;
    activeGame?.applyHandData?.(data);
    if (activeGameMode === 'runner' && activeControlMode === 'seated' && runnerGame) {
      seatedRunnerControls.update(data, (action) => {
        runnerGame?.applyAction(action);
        hud.setAction(action);
      });
    }
  },
  onPointer: (pointer) => {
    if (activeInputSource !== 'laptop') return;
    motionCursor.update(pointer);
  },
  onTelemetry: (telemetry) => {
    if (activeInputSource !== 'laptop') return;
    hud.setTelemetry(telemetry);
    const fpsBadge = document.getElementById('local-cam-fps');
    if (fpsBadge) fpsBadge.textContent = `${Math.round(telemetry.inferenceFps)} FPS`;
  },
  onStatusChange: (status) => {
    startLocalWebcamBtn.classList.toggle('running', status.running);
    startLocalWebcamBtn.textContent = status.running ? 'Stop Laptop Camera' : 'Start Laptop Camera';
    const statusEl = document.getElementById('connection-status');
    if (statusEl && activeInputSource === 'laptop') {
      statusEl.textContent = status.running ? 'Webcam active' : 'Webcam stopped';
      statusEl.className = `status ${status.running ? 'online' : 'offline'}`;
    }
  },
});

sourceLaptopBtn.addEventListener('click', () => setInputSource('laptop'));
sourcePhoneBtn.addEventListener('click', () => setInputSource('phone'));

function setInputSource(source: 'laptop' | 'phone'): void {
  activeInputSource = source;
  sourceLaptopBtn.classList.toggle('active', source === 'laptop');
  sourcePhoneBtn.classList.toggle('active', source === 'phone');
  localWebcamControls.style.display = source === 'laptop' ? 'flex' : 'none';
  remotePhoneSection.style.display = source === 'phone' ? 'block' : 'none';
  controllerConnect.style.display = source === 'phone' ? 'block' : 'none';
  controllerUrl.style.display = source === 'phone' ? 'block' : 'none';

  const statusEl = document.getElementById('connection-status');
  if (source === 'laptop') {
    hud.setLatency(0);
    if (statusEl) {
      statusEl.textContent = 'Webcam mode';
      statusEl.className = 'status waiting';
    }
  } else {
    localController.stop();
  }
}

setInputSource('laptop');

startLocalWebcamBtn.addEventListener('click', async () => {
  if (startLocalWebcamBtn.classList.contains('running')) {
    localController.stop();
  } else {
    try {
      await localController.start();
    } catch (err) {
      console.error('Could not start laptop webcam:', err);
    }
  }
});

const network = new GameNetwork({
  onConnection: (connected) => {
    if (activeInputSource === 'phone') hud.setRelayConnected(connected);
  },
  onRoomState: (state) => {
    if (activeInputSource === 'phone') hud.setRoomState(state);
  },
  onAction: (event) => {
    if (activeInputSource !== 'phone') return;
    runnerGame?.applyAction(event.type);
    activeGame?.applyAction?.(event.type);
    hud.setAction(event.type);
  },
  onHandData: (data: HandLandmarkData) => {
    if (activeInputSource !== 'phone') return;
    activeGame?.applyHandData?.(data);
    if (activeGameMode === 'runner' && activeControlMode === 'seated' && runnerGame) {
      seatedRunnerControls.update(data, (action) => {
        runnerGame?.applyAction(action);
        hud.setAction(action);
      });
    }
  },
  onTelemetry: (telemetry) => {
    if (activeInputSource !== 'phone') return;
    hud.setTelemetry(telemetry);
  },
  onPointer: (pointer) => {
    if (activeInputSource !== 'phone') return;
    motionCursor.update(pointer);
  },
  onLatency: (latency) => {
    if (activeInputSource === 'phone') hud.setLatency(latency);
  },
  onError: (message) => {
    if (activeInputSource === 'phone') hud.setError(message);
  },
});

connectButton.addEventListener('click', () => network.connect(roomInput.value));
network.connect(roomInput.value);
void loadControllerUrls();

// Control-mode selection Handler
selectFullBodyBtn.addEventListener('click', () => setControlMode('full-body'));
selectSeatedBtn.addEventListener('click', () => setControlMode('seated'));

function setControlMode(mode: ControlMode): void {
  activeControlMode = mode;
  localStorage.setItem(SAVED_CONTROL_MODE_KEY, mode);
  seatedRunnerControls.reset();
  selectFullBodyBtn.classList.toggle('active', mode === 'full-body');
  selectSeatedBtn.classList.toggle('active', mode === 'seated');
  network.setControlMode(mode);
  localController.setControlMode(mode);
  hud.setControlMode(mode);
  inGameModeToggle.textContent = mode === 'seated' ? '🪑 Seated' : '🧍 Standing';
  inGameModeToggle.title = `Currently ${mode === 'seated' ? 'Seated' : 'Standing'}. Click to toggle.`;
}

inGameModeToggle.addEventListener('click', () => {
  setControlMode(activeControlMode === 'seated' ? 'full-body' : 'seated');
});

// Initialize to persisted or default seated mode
setControlMode(activeControlMode);

// Mini-Game Selection Handler
selectRunnerBtn.addEventListener('click', () => {
  activeGameMode = 'runner';
  selectRunnerBtn.classList.add('active');
  selectNinjaBtn.classList.remove('active');
  selectBoxingBtn.classList.remove('active');
  audio.start();
  startIntro.hidden = true;
  petSelection.hidden = false;
  petButtons[0]?.focus();
});

selectNinjaBtn.addEventListener('click', () => {
  activeGameMode = 'fruit-ninja';
  selectNinjaBtn.classList.add('active');
  selectRunnerBtn.classList.remove('active');
  selectBoxingBtn.classList.remove('active');
  startIntro.hidden = true;
  petSelection.hidden = true;
  void startFruitNinja();
});

selectBoxingBtn.addEventListener('click', () => {
  activeGameMode = 'boxing';
  selectBoxingBtn.classList.add('active');
  selectRunnerBtn.classList.remove('active');
  selectNinjaBtn.classList.remove('active');
  startIntro.hidden = true;
  petSelection.hidden = true;
  void startBoxingGame();
});

startButton.addEventListener('click', () => {
  audio.start();
  startIntro.hidden = true;
  petSelection.hidden = false;
  petButtons[0]?.focus();
});

for (const button of petButtons) {
  button.addEventListener('click', () => {
    const petUrl = button.dataset.petUrl;
    const petName = button.dataset.petName;
    if (!petUrl || !petName || gameLoading || activeGame) return;
    void startRunnerGame(petUrl, petName, button);
  });
}

pauseButton.addEventListener('click', () => setPaused(!(runnerGame?.isPaused ?? false)));
resumeButton.addEventListener('click', () => setPaused(false));
mainMenuButton.addEventListener('click', returnToMainMenu);

window.addEventListener('keydown', (event) => {
  if ((event.key === 'Escape' || event.key.toLowerCase() === 'p') && runnerGame && !event.repeat) {
    event.preventDefault();
    setPaused(!runnerGame.isPaused);
    return;
  }

  const keyActions: Record<string, ActionType> = {
    ArrowLeft: 'LANE_LEFT',
    ArrowRight: 'LANE_RIGHT',
    ArrowUp: 'JUMP',
    ' ': 'JUMP',
  };
  const action = keyActions[event.key];
  if (action && runnerGame) {
    event.preventDefault();
    runnerGame.applyAction(action);
    hud.setAction(action);
  }
  if (event.key.toLowerCase() === 'c' && !event.repeat) runnerGame?.applyAction('CROUCH_START');
  if (import.meta.env.DEV && event.key.toLowerCase() === 't' && !event.repeat) runnerGame?.activateTurbo();
  if (import.meta.env.DEV && event.key.toLowerCase() === 'b' && !event.repeat) runnerGame?.activateCakePower();
  if (import.meta.env.DEV && event.key.toLowerCase() === 'n' && !event.repeat) runnerGame?.toggleNightPreview();
});

window.addEventListener('keyup', (event) => {
  if (event.key.toLowerCase() === 'c') runnerGame?.applyAction('CROUCH_END');
});

async function startRunnerGame(
  petUrl: string,
  petName: string,
  selectedButton: HTMLButtonElement,
): Promise<void> {
  const token = ++startToken;
  gameLoading = true;
  selectedButton.classList.add('is-loading');
  for (const button of petButtons) button.disabled = true;
  petLoadStatus.textContent = `Loading ${petName} and building the road…`;

  try {
    const createdGame = await MotionGame.create(root, petUrl);
    if (token !== startToken) {
      createdGame.destroy();
      return;
    }
    bindGameEvents(createdGame);
    runnerGame = createdGame;
    activeGame = createdGame;
    turboWasActive = false;
    bigWarningWasActive = false;
    mainHud.classList.add('is-collapsed');
    document.body.append(mainHud);
    document.body.classList.remove('game-not-started');
    startScreen.classList.add('is-hidden');
    devToolsUi.setVisible(true);
    motionCursor.setGameplayActive(false);
    touchControls.setEnabled(true);
    seatedRunnerControls.reset();
    if (activeInputSource === 'laptop') {
      void localController.start().catch((err) => console.warn('Could not auto-start laptop webcam:', err));
    }
    // Reset developer settings to default for new game session
    globalDevSettings.reset();
    createdGame.start();
    devToolsUi.showPreStart(true);
    await new Promise<void>((resolve) => {
      devToolsUi.onStartRequested = resolve;
    });
    devToolsUi.showPreStart(false);
    motionCursor.setGameplayActive(true);
    await runCountdown(createdGame, token);
    if (token !== startToken || runnerGame !== createdGame) return;
    seatedRunnerControls.reset();
    createdGame.beginRun();
    pauseButton.disabled = false;
    selectedButton.classList.remove('is-loading');
    gameLoading = false;
  } catch (error) {
    console.error(`Could not start game with ${petName}.`, error);
    petLoadStatus.textContent = `Could not load ${petName}. Choose another pet.`;
    selectedButton.classList.remove('is-loading');
    for (const button of petButtons) button.disabled = false;
    gameLoading = false;
  }
}

async function startFruitNinja(): Promise<void> {
  const token = ++startToken;
  gameLoading = true;
  try {
    audio.stopBgm();
    devToolsUi.setVisible(false);
    const ninjaGame = FruitSlicerGame.create(root, audio, () => returnToMainMenu());
    if (token !== startToken) {
      ninjaGame.destroy();
      return;
    }
    activeGame = ninjaGame;
    document.body.classList.add('fruit-ninja-active');
    startScreen.classList.add('is-hidden');
    motionCursor.setGameplayActive(false);
    touchControls.setEnabled(false);
    seatedRunnerControls.reset();
    if (activeInputSource === 'laptop') {
      void localController.start().catch((err) => console.warn('Could not auto-start laptop webcam:', err));
    }
    ninjaGame.beginGame();
    gameLoading = false;
  } catch (error) {
    console.error('Could not start Fruit Ninja.', error);
    returnToMainMenu();
  }
}

async function startBoxingGame(): Promise<void> {
  const token = ++startToken;
  gameLoading = true;
  try {
    audio.stopBgm();
    devToolsUi.setVisible(false);
    const boxingGame = BoxingGame.create(root, audio, () => returnToMainMenu());
    if (token !== startToken) {
      boxingGame.destroy();
      return;
    }
    activeGame = boxingGame;
    document.body.classList.add('boxing-active');
    startScreen.classList.add('is-hidden');
    motionCursor.setGameplayActive(false);
    touchControls.setEnabled(false);
    seatedRunnerControls.reset();
    if (activeInputSource === 'laptop') {
      void localController.start().catch((err) => console.warn('Could not auto-start laptop webcam:', err));
    }
    boxingGame.beginGame();
    gameLoading = false;
  } catch (error) {
    console.error('Could not start Motion Boxing.', error);
    returnToMainMenu();
  }
}

async function runCountdown(createdGame: MotionGame, token: number): Promise<void> {
  countdownScreen.classList.add('is-active');
  countdownScreen.setAttribute('aria-hidden', 'false');
  for (const value of ['3', '2', '1']) {
    if (token !== startToken || runnerGame !== createdGame) return;
    countdownValue.textContent = value;
    audio.playCountdownCue(value as '3' | '2' | '1');
    restartCountdownAnimation();
    await delay(1000);
  }
  if (token !== startToken || runnerGame !== createdGame) return;
  countdownValue.textContent = 'GO!';
  audio.playCountdownCue('GO!');
  restartCountdownAnimation();
  await delay(450);
  countdownScreen.classList.remove('is-active');
  countdownScreen.setAttribute('aria-hidden', 'true');
}

function restartCountdownAnimation(): void {
  countdownValue.style.animation = 'none';
  void countdownValue.offsetWidth;
  countdownValue.style.animation = '';
}

function bindGameEvents(createdGame: MotionGame): void {
  createdGame.onGameFps = (fps) => hud.setGameFps(fps);
  createdGame.onPlayerState = (state) => hud.setPlayerState(state);
  createdGame.onCollect = (event) => {
    hud.setCollection(event.type, event.points, event.score);
    audio.playPickup(event.type);
  };
  createdGame.onProgress = (distance) => hud.setDistance(distance);
  createdGame.onSessionTime = (seconds) => hud.setSessionTime(seconds);
  createdGame.onSlowdown = (secondsRemaining) => hud.setSlowdown(secondsRemaining);
  createdGame.onBig = (secondsRemaining) => {
    hud.setBig(secondsRemaining);
    const warning = secondsRemaining > 0 && secondsRemaining <= 3;
    hud.setBigWarning(warning);
    if (warning && !bigWarningWasActive) audio.playBigEndingWarning();
    bigWarningWasActive = warning;
  };
  createdGame.onObstacleHit = () => {
    audio.playImpact();
    hud.flashImpact();
  };
  createdGame.onObstacleRam = () => audio.playRam();
  createdGame.onTurbo = (secondsRemaining) => {
    hud.setTurbo(secondsRemaining);
    const active = secondsRemaining > 0;
    if (active !== turboWasActive) {
      audio.setTurbo(active);
      turboWasActive = active;
    }
  };
}

function setPaused(paused: boolean): void {
  if (!runnerGame || pauseButton.disabled) return;
  if (paused) {
    touchControls.setEnabled(false);
    seatedRunnerControls.reset();
  }
  runnerGame.setPaused(paused);
  if (!paused) touchControls.setEnabled(true);
  audio.setPaused(paused);
  motionCursor.setGameplayActive(!paused);
  pauseScreen.classList.toggle('is-active', paused);
  pauseScreen.setAttribute('aria-hidden', String(!paused));
  pauseButton.classList.toggle('is-paused', paused);
  pauseButton.textContent = paused ? '▶' : 'Ⅱ';
  pauseButton.setAttribute('aria-label', paused ? 'Resume game' : 'Pause game');
  pauseButton.title = paused ? 'Resume game' : 'Pause game';
  if (paused) resumeButton.focus();
}

function returnToMainMenu(): void {
  ++startToken;
  const oldGame = activeGame;
  activeGame = undefined;
  runnerGame = undefined;
  oldGame?.destroy();

  gameLoading = false;
  turboWasActive = false;
  bigWarningWasActive = false;
  audio.setTurbo(false);
  audio.restartBgm();

  pauseButton.disabled = true;
  pauseButton.classList.remove('is-paused');
  pauseButton.textContent = 'Ⅱ';
  pauseButton.setAttribute('aria-label', 'Pause game');
  pauseButton.title = 'Pause game';
  pauseScreen.classList.remove('is-active');
  pauseScreen.setAttribute('aria-hidden', 'true');
  countdownScreen.classList.remove('is-active');
  countdownScreen.setAttribute('aria-hidden', 'true');
  document.body.classList.add('game-not-started');
  document.body.classList.remove('fruit-ninja-active');
  document.body.classList.remove('boxing-active');

  motionCursor.setGameplayActive(false);
  touchControls.setEnabled(false);
  seatedRunnerControls.reset();
  startSetupSlot.append(mainHud);

  if (activeGameMode === 'runner') {
    startIntro.hidden = false;
    petSelection.hidden = true;
  } else {
    startIntro.hidden = true;
    petSelection.hidden = true;
  }

  startScreen.classList.remove('is-hidden');
  devToolsUi.setVisible(true);
  petLoadStatus.textContent = 'Every pet has identical moves and powers.';
  for (const button of petButtons) {
    button.disabled = false;
    button.classList.remove('is-loading');
  }
  hud.resetGameState();
}

async function loadControllerUrls(): Promise<void> {
  try {
    const response = await fetch('/api/controller-info');
    if (!response.ok) throw new Error('Controller address request failed');
    const payload = (await response.json()) as { controllerUrls?: string[] };
    hud.setControllerUrls(payload.controllerUrls ?? []);
  } catch {
    hud.setControllerUrls([]);
  }
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

let gameFpsFrames = 0;
let gameFpsLastTime = performance.now();
function trackGameLoopFps(): void {
  gameFpsFrames++;
  const now = performance.now();
  const elapsed = now - gameFpsLastTime;
  if (elapsed >= 500) {
    const fps = Math.round((gameFpsFrames * 1000) / elapsed);
    gameFpsFrames = 0;
    gameFpsLastTime = now;
    hud.setGameFps(fps);
  }
  requestAnimationFrame(trackGameLoopFps);
}
requestAnimationFrame(trackGameLoopFps);

