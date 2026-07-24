import type { ActionType } from '@motion-game/shared-types';
import { GameAudio } from './audio/game-audio.js';
import { MotionGame } from './game/motion-game.js';
import { TouchControls } from './input/touch-controls.js';
import { GameNetwork } from './network/game-network.js';
import { Hud } from './ui/hud.js';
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
let game: MotionGame | undefined;
let gameLoading = false;
let turboWasActive = false;
let bigWarningWasActive = false;
let startToken = 0;
const motionCursor = new MotionCursor(() => {
  if (!game || game.isPaused || pauseButton.disabled) return false;
  setPaused(true);
  return true;
});
const touchControls = new TouchControls(root, (action) => {
  if (!game || game.isPaused || pauseButton.disabled) return;
  game.applyAction(action);
  hud.setAction(action);
});

// QR and address belong to lobby only. Keep them outside the HUD because the
// HUD is moved into gameplay after a runner is selected.
startSetupSlot.append(controllerConnect, controllerUrl, mainHud);
audio.start();
hud.bindAudioToggle(() => audio.toggleMuted(), audio.muted);

const network = new GameNetwork({
  onConnection: (connected) => hud.setRelayConnected(connected),
  onRoomState: (state) => hud.setRoomState(state),
  onAction: (event) => {
    game?.applyAction(event.type);
    hud.setAction(event.type);
  },
  onTelemetry: (telemetry) => hud.setTelemetry(telemetry),
  onPointer: (pointer) => motionCursor.update(pointer),
  onLatency: (latency) => hud.setLatency(latency),
  onError: (message) => hud.setError(message),
});

connectButton.addEventListener('click', () => network.connect(roomInput.value));
network.connect(roomInput.value);
void loadControllerUrls();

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
    if (!petUrl || !petName || gameLoading || game) return;
    void startGame(petUrl, petName, button);
  });
}

pauseButton.addEventListener('click', () => setPaused(!(game?.isPaused ?? false)));
resumeButton.addEventListener('click', () => setPaused(false));
mainMenuButton.addEventListener('click', returnToMainMenu);

window.addEventListener('keydown', (event) => {
  if ((event.key === 'Escape' || event.key.toLowerCase() === 'p') && game && !event.repeat) {
    event.preventDefault();
    setPaused(!game.isPaused);
    return;
  }

  const keyActions: Record<string, ActionType> = {
    ArrowLeft: 'LANE_LEFT',
    ArrowRight: 'LANE_RIGHT',
    ArrowUp: 'JUMP',
    ' ': 'JUMP',
  };
  const action = keyActions[event.key];
  if (action && game) {
    event.preventDefault();
    game.applyAction(action);
    hud.setAction(action);
  }
  if (event.key.toLowerCase() === 'c' && !event.repeat) game?.applyAction('CROUCH_START');
  if (import.meta.env.DEV && event.key.toLowerCase() === 't' && !event.repeat) game?.activateTurbo();
  if (import.meta.env.DEV && event.key.toLowerCase() === 'b' && !event.repeat) game?.activateCakePower();
  if (import.meta.env.DEV && event.key.toLowerCase() === 'n' && !event.repeat) game?.toggleNightPreview();
});

window.addEventListener('keyup', (event) => {
  if (event.key.toLowerCase() === 'c') game?.applyAction('CROUCH_END');
});

async function startGame(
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
    game = createdGame;
    turboWasActive = false;
    bigWarningWasActive = false;
    audio.restartBgm();
    document.body.append(mainHud);
    document.body.classList.remove('game-not-started');
    startScreen.classList.add('is-hidden');
    motionCursor.setGameplayActive(true);
    touchControls.setEnabled(true);
    createdGame.start();
    await runCountdown(createdGame, token);
    if (token !== startToken || game !== createdGame) return;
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

async function runCountdown(createdGame: MotionGame, token: number): Promise<void> {
  countdownScreen.classList.add('is-active');
  countdownScreen.setAttribute('aria-hidden', 'false');
  for (const value of ['3', '2', '1']) {
    if (token !== startToken || game !== createdGame) return;
    countdownValue.textContent = value;
    audio.playCountdownCue(value as '3' | '2' | '1');
    restartCountdownAnimation();
    await delay(1000);
  }
  if (token !== startToken || game !== createdGame) return;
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
  if (!game || pauseButton.disabled) return;
  if (paused) touchControls.setEnabled(false);
  game.setPaused(paused);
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
  const oldGame = game;
  game = undefined;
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
  motionCursor.setGameplayActive(false);
  touchControls.setEnabled(false);
  startSetupSlot.append(mainHud);
  startIntro.hidden = false;
  petSelection.hidden = true;
  startScreen.classList.remove('is-hidden');
  petLoadStatus.textContent = 'Every pet has identical moves and powers.';
  for (const button of petButtons) {
    button.disabled = false;
    button.classList.remove('is-loading');
  }
  hud.resetGameState();
  startButton.focus();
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
