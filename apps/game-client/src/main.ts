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
import { CameraPreview } from './ui/camera-preview.js';
import { globalDevSettings } from './game/dev-settings.js';
import { MotionCursor } from './ui/motion-cursor.js';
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

const audio = new GameAudio();
const hud = new Hud();
const devToolsUi = new DevToolsUi();
devToolsUi.init();
const cameraPreview = new CameraPreview();
cameraPreview.init();

let activeGameMode: 'runner' | 'fruit-ninja' | 'boxing' = 'runner';
let activeControlMode: ControlMode = 'full-body';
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

const network = new GameNetwork({
  onConnection: (connected) => hud.setRelayConnected(connected),
  onRoomState: (state) => {
    hud.setRoomState(state);
    cameraPreview.setPhoneConnected(state.phoneConnected);
  },
  onAction: (event) => {
    runnerGame?.applyAction(event.type);
    activeGame?.applyAction?.(event.type);
    hud.setAction(event.type);
  },
  onHandData: (data: HandLandmarkData) => {
    activeGame?.applyHandData?.(data);
    if (activeGameMode === 'runner' && activeControlMode === 'seated' && runnerGame) {
      seatedRunnerControls.update(data, (action) => {
        runnerGame?.applyAction(action);
        hud.setAction(action);
      });
    }
  },
  onTelemetry: (telemetry) => hud.setTelemetry(telemetry),
  onPointer: (pointer) => motionCursor.update(pointer),
  onLatency: (latency) => hud.setLatency(latency),
  onError: (message) => hud.setError(message),
});

connectButton.addEventListener('click', () => network.connect(roomInput.value));
network.connect(roomInput.value);
void loadControllerUrls();

// Control-mode selection Handler
selectFullBodyBtn.addEventListener('click', () => setControlMode('full-body'));
selectSeatedBtn.addEventListener('click', () => setControlMode('seated'));

function setControlMode(mode: ControlMode): void {
  activeControlMode = mode;
  seatedRunnerControls.reset();
  selectFullBodyBtn.classList.toggle('active', mode === 'full-body');
  selectSeatedBtn.classList.toggle('active', mode === 'seated');
  network.setControlMode(mode);
}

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
    document.body.append(mainHud);
    document.body.classList.remove('game-not-started');
    startScreen.classList.add('is-hidden');
    devToolsUi.setVisible(true);
    motionCursor.setGameplayActive(false);
    touchControls.setEnabled(true);
    seatedRunnerControls.reset();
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
