import type { ActionType } from '@motion-game/shared-types';
import { MotionGame } from './game/motion-game.js';
import { GameNetwork } from './network/game-network.js';
import { Hud } from './ui/hud.js';
import './styles.css';

const root = document.getElementById('game-root');
const roomInput = document.getElementById('room-code') as HTMLInputElement | null;
const connectButton = document.getElementById('connect-button');
if (!root || !roomInput || !connectButton) throw new Error('Game shell is incomplete');

const hud = new Hud();
const game = await MotionGame.create(root);
game.onPlayerState = (state) => hud.setPlayerState(state);
game.onCollect = (event) => hud.setCollection(event.type, event.points, event.score);
game.onProgress = (distance) => hud.setDistance(distance);
game.start();

const network = new GameNetwork({
  onConnection: (connected) => hud.setRelayConnected(connected),
  onRoomState: (state) => hud.setRoomState(state),
  onAction: (event) => {
    game.applyAction(event.type);
    hud.setAction(event.type);
  },
  onTelemetry: (telemetry) => hud.setTelemetry(telemetry),
  onLatency: (latency) => hud.setLatency(latency),
  onError: (message) => hud.setError(message),
});

connectButton.addEventListener('click', () => network.connect(roomInput.value));
network.connect(roomInput.value);
void loadControllerUrls();

window.addEventListener('keydown', (event) => {
  const keyActions: Record<string, ActionType> = {
    ArrowLeft: 'LANE_LEFT',
    ArrowRight: 'LANE_RIGHT',
    ' ': 'JUMP',
  };
  const action = keyActions[event.key];
  if (action) {
    event.preventDefault();
    game.applyAction(action);
    hud.setAction(action);
  }
  if (event.key.toLowerCase() === 'c' && !event.repeat) game.applyAction('CROUCH_START');
});

window.addEventListener('keyup', (event) => {
  if (event.key.toLowerCase() === 'c') game.applyAction('CROUCH_END');
});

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
