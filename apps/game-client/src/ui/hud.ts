import type { ActionType, PhoneTelemetry, RoomState } from '@motion-game/shared-types';
import QRCode from 'qrcode';
import type { CollectibleType } from '../game/collectible-manager.js';

function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id}`);
  return found;
}

export class Hud {
  private readonly collectionCounts = { coin: 0, star: 0 };
  private displayedTurboTenths = -1;
  private displayedSlowdownTenths = -1;
  private displayedBigTenths = -1;

  constructor() {
    this.bindPanelToggle('main-hud', 'hud-toggle', 'motion-game:menu-hidden', {
      hideLabel: 'Hide game menu',
      showLabel: 'Show game menu',
      hideGlyph: '‹',
      showGlyph: '›',
    });
    this.bindPanelToggle('keyboard-help', 'keyboard-toggle', 'motion-game:controls-hidden', {
      hideLabel: 'Hide keyboard controls',
      showLabel: 'Show keyboard controls',
      hideGlyph: '×',
      showGlyph: '⌨',
    });
  }

  bindAudioToggle(toggle: () => boolean, initiallyMuted: boolean): void {
    const button = element('audio-toggle') as HTMLButtonElement;
    this.setAudioMuted(initiallyMuted);
    button.addEventListener('click', () => this.setAudioMuted(toggle()));
  }

  private bindPanelToggle(
    panelId: string,
    toggleId: string,
    storageKey: string,
    labels: { hideLabel: string; showLabel: string; hideGlyph: string; showGlyph: string },
  ): void {
    const panel = element(panelId);
    const toggle = element(toggleId) as HTMLButtonElement;

    const setCollapsed = (collapsed: boolean): void => {
      panel.classList.toggle('is-collapsed', collapsed);
      toggle.setAttribute('aria-expanded', String(!collapsed));
      const label = collapsed ? labels.showLabel : labels.hideLabel;
      toggle.setAttribute('aria-label', label);
      toggle.title = label;
      toggle.textContent = collapsed ? labels.showGlyph : labels.hideGlyph;
      localStorage.setItem(storageKey, String(collapsed));
    };

    setCollapsed(localStorage.getItem(storageKey) !== 'false');
    toggle.addEventListener('click', () => setCollapsed(!panel.classList.contains('is-collapsed')));
  }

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

  private currentControlMode: 'full-body' | 'seated' = 'seated';

  setControlMode(mode: 'full-body' | 'seated'): void {
    this.currentControlMode = mode;
  }

  setAction(action: ActionType): void {
    let formatted = action.replaceAll('_', ' ');
    if (this.currentControlMode === 'seated') {
      if (action === 'LANE_LEFT' || action === 'LANE_LEFT_FAST') formatted = 'SWIPE LEFT 👈';
      else if (action === 'LANE_RIGHT' || action === 'LANE_RIGHT_FAST') formatted = 'SWIPE RIGHT 👉';
      else if (action === 'JUMP') formatted = 'HAND UP / JUMP ⬆';
      else if (action === 'CROUCH_START') formatted = 'HAND DOWN / CROUCH ⬇';
      else if (action === 'CROUCH_END') formatted = 'READY';
    } else {
      if (action === 'LANE_LEFT_FAST') formatted = 'LEAN LEFT FAST ⚡';
      else if (action === 'LANE_RIGHT_FAST') formatted = 'LEAN RIGHT FAST ⚡';
      else if (action === 'LANE_LEFT') formatted = 'LEAN LEFT 👈';
      else if (action === 'LANE_RIGHT') formatted = 'LEAN RIGHT 👉';
    }
    element('detected-action').textContent = formatted;
  }

  setSessionTime(elapsedSeconds: number): void {
    const min = Math.floor(elapsedSeconds / 60);
    const sec = Math.floor(elapsedSeconds % 60);
    const minStr = String(min).padStart(2, '0');
    const secStr = String(sec).padStart(2, '0');
    element('session-time').textContent = `${minStr}:${secStr}`;
  }

  setPlayerState(state: string): void {
    element('player-state').textContent = state;
  }

  setGameFps(fps: number): void {
    const el = document.getElementById('game-fps');
    if (el) el.textContent = `${fps} FPS`;
  }

  setCollection(type: CollectibleType, points: number, score: number): void {
    element('score').textContent = String(score);
    const lastPickup = document.getElementById('last-pickup');
    if (lastPickup) lastPickup.textContent = `${type.toUpperCase()} +${points}`;
    if (type === 'cake') return;
    const counterType = type === 'star' ? 'star' : 'coin';
    this.collectionCounts[counterType] += type === 'multi-coin' ? points : 1;
    element(`${counterType}-count`).textContent = String(this.collectionCounts[counterType]);
    const card = element(`${counterType}-counter`);
    card.classList.remove('pickup-bump');
    void card.offsetWidth;
    card.classList.add('pickup-bump');
  }

  setDistance(distance: number): void {
    element('distance').textContent = `${distance} m`;
  }

  resetGameState(): void {
    this.collectionCounts.coin = 0;
    this.collectionCounts.star = 0;
    element('coin-count').textContent = '0';
    element('star-count').textContent = '0';
    element('score').textContent = '0';
    element('distance').textContent = '0 m';
    element('session-time').textContent = '00:00';
    const lastPickup = document.getElementById('last-pickup');
    if (lastPickup) lastPickup.textContent = '—';
    element('player-state').textContent = 'standing · lane 2';
    this.displayedTurboTenths = -1;
    this.displayedSlowdownTenths = -1;
    this.displayedBigTenths = -1;
    this.setTurbo(0);
    this.setSlowdown(0);
    this.setBig(0);
    this.setBigWarning(false);
  }

  setTurbo(secondsRemaining: number): void {
    const active = secondsRemaining > 0;
    const tenths = active ? Math.ceil(secondsRemaining * 10) : 0;
    if (tenths === this.displayedTurboTenths) return;
    this.displayedTurboTenths = tenths;
    const status = element('turbo-status');
    status.classList.toggle('is-active', active);
    status.setAttribute('aria-hidden', String(!active));
    element('turbo-time').textContent = `${(tenths / 10).toFixed(1)}s`;
    (element('turbo-fill') as HTMLElement).style.width =
      `${toPercent(secondsRemaining / 6)}%`;
    element('turbo-screen').classList.toggle('is-active', active);
  }

  setSlowdown(secondsRemaining: number): void {
    const active = secondsRemaining > 0;
    const tenths = active ? Math.ceil(secondsRemaining * 10) : 0;
    if (tenths === this.displayedSlowdownTenths) return;
    this.displayedSlowdownTenths = tenths;
    const status = element('slowdown-status');
    status.classList.toggle('is-active', active);
    status.setAttribute('aria-hidden', String(!active));
    element('slowdown-time').textContent = `${(tenths / 10).toFixed(1)}s`;
    (element('slowdown-fill') as HTMLElement).style.width =
      `${toPercent(secondsRemaining / 1.5)}%`;
  }

  setBig(secondsRemaining: number): void {
    const active = secondsRemaining > 0;
    const tenths = active ? Math.ceil(secondsRemaining * 10) : 0;
    if (tenths === this.displayedBigTenths) return;
    this.displayedBigTenths = tenths;
    const status = element('big-status');
    status.classList.toggle('is-active', active);
    status.setAttribute('aria-hidden', String(!active));
    element('big-time').textContent = `${(tenths / 10).toFixed(1)}s`;
    (element('big-fill') as HTMLElement).style.width =
      `${toPercent(secondsRemaining / 15)}%`;
    element('big-screen').classList.toggle('is-active', active);
  }

  setBigWarning(warning: boolean): void {
    element('big-status').classList.toggle('is-warning', warning);
    element('big-screen').classList.toggle('is-warning', warning);
  }

  flashImpact(): void {
    const screen = element('impact-screen');
    screen.classList.remove('is-active');
    void screen.offsetWidth;
    screen.classList.add('is-active');
  }

  setControllerUrls(urls: string[]): void {
    const url = urls[0];
    const address = element('controller-url');
    const canvas = element('controller-qr') as HTMLCanvasElement;
    const panel = element('controller-connect');
    panel.classList.toggle('is-unavailable', !url);

    if (!url) {
      address.textContent = 'Phone address unavailable. Check the PC network connection.';
      canvas.hidden = true;
      return;
    }

    // One URL drives both visible text and QR payload; they cannot drift apart.
    address.textContent = `Open on phone: ${url}`;
    canvas.hidden = false;
    canvas.setAttribute('aria-label', `Open phone controller at ${url}`);
    void QRCode.toCanvas(canvas, url, {
      errorCorrectionLevel: 'M',
      margin: 4,
      width: 168,
      color: {
        dark: '#07111fff',
        light: '#ffffffff',
      },
    }).catch(() => {
      canvas.hidden = true;
      panel.classList.add('is-unavailable');
    });
  }

  setError(message: string): void {
    const status = element('connection-status');
    status.textContent = message;
    status.className = 'status offline';
  }

  private setAudioMuted(muted: boolean): void {
    const button = element('audio-toggle');
    button.textContent = muted ? '🔇' : '♫';
    button.setAttribute('aria-label', muted ? 'Enable game audio' : 'Mute game audio');
    button.title = muted ? 'Enable game audio' : 'Mute game audio';
    button.classList.toggle('is-muted', muted);
  }
}

function toPercent(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 1000) / 10;
}
