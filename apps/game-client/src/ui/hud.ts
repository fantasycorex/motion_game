import type { ActionType, PhoneTelemetry, RoomState } from '@motion-game/shared-types';

function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id}`);
  return found;
}

export class Hud {
  setRelayConnected(connected: boolean): void {
    const status = element('connection-status');
    status.textContent = connected ? 'Relay connected' : 'Offline';
    status.className = `status ${connected ? 'waiting' : 'offline'}`;
  }

  setRoomState(state: RoomState): void {
    const status = element('connection-status');
    status.textContent = state.phoneConnected ? 'Phone paired' : 'Waiting for phone';
    status.className = `status ${state.phoneConnected ? 'online' : 'waiting'}`;
    element('connection-help').textContent = state.phoneConnected
      ? `Room ${state.roomCode} is receiving motion input.`
      : `Open the phone controller and join room ${state.roomCode}.`;
  }

  setTelemetry(telemetry: PhoneTelemetry): void {
    element('camera-fps').textContent = `${telemetry.cameraFps.toFixed(0)} FPS`;
    element('pose-fps').textContent = `${telemetry.inferenceFps.toFixed(0)} FPS`;
    element('pose-confidence').textContent = `${Math.round(telemetry.poseConfidence * 100)}%`;
    element('detected-action').textContent = telemetry.detectedAction.replaceAll('_', ' ');
  }

  setLatency(latency: number): void {
    element('network-latency').textContent = `${Math.round(latency)} ms`;
  }

  setAction(action: ActionType): void {
    element('detected-action').textContent = action.replaceAll('_', ' ');
  }

  setPlayerState(state: string): void {
    element('player-state').textContent = state;
  }

  setCollection(type: 'coin' | 'star', points: number, score: number): void {
    element('score').textContent = String(score);
    element('last-pickup').textContent = `${type.toUpperCase()} +${points}`;
  }

  setDistance(distance: number): void {
    element('distance').textContent = `${distance} m`;
  }

  setControllerUrls(urls: string[]): void {
    element('controller-url').textContent = urls.length > 0
      ? `Open on phone: ${urls[0]}`
      : 'Phone address unavailable. Check the PC network connection.';
  }

  setError(message: string): void {
    const status = element('connection-status');
    status.textContent = message;
    status.className = 'status offline';
  }
}
