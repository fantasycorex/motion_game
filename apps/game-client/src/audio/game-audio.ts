export type PickupSound = 'coin' | 'star' | 'multi-coin' | 'cake';

const BGM_PATH = '/assets/audio/glade-sprint-64k.mp3';
const MUTED_STORAGE_KEY = 'motion-game:audio-muted';

export class GameAudio {
  readonly bgm = new Audio(BGM_PATH);
  private context?: AudioContext;
  private isStarted = false;
  private turboActive = false;
  private paused = false;
  private mutedState = localStorage.getItem(MUTED_STORAGE_KEY) === 'true';

  constructor() {
    this.bgm.loop = true;
    this.bgm.preload = 'auto';
    this.bgm.volume = 0.26;
    this.bgm.muted = this.mutedState;
  }

  get muted(): boolean {
    return this.mutedState;
  }

  start(): void {
    window.addEventListener('pointerdown', this.unlock, { passive: true });
    window.addEventListener('keydown', this.unlock);
    void this.tryStartBgm();
  }

  restartBgm(): void {
    this.paused = false;
    this.turboActive = false;
    this.bgm.playbackRate = 1;
    this.bgm.currentTime = 0;
    void this.tryStartBgm();
  }

  toggleMuted(): boolean {
    this.mutedState = !this.mutedState;
    this.bgm.muted = this.mutedState;
    localStorage.setItem(MUTED_STORAGE_KEY, String(this.mutedState));
    if (this.mutedState || this.paused) {
      this.bgm.pause();
    } else {
      this.unlock();
    }
    return this.mutedState;
  }

  playPickup(type: PickupSound): void {
    if (this.mutedState || this.paused) return;
    const context = this.getContext();
    if (context.state !== 'running') return;

    if (type === 'coin') {
      this.playTone(context, 880, 0, 0.09, 'sine', 0.13, 1320);
      this.playTone(context, 1320, 0.055, 0.11, 'triangle', 0.08);
      return;
    }

    if (type === 'multi-coin') {
      this.playTone(context, 760, 0, 0.11, 'triangle', 0.11, 1120);
      this.playTone(context, 1040, 0.06, 0.14, 'sine', 0.1, 1540);
      this.playTone(context, 1380, 0.12, 0.18, 'sine', 0.085, 1960);
      return;
    }

    if (type === 'cake') {
      this.playTone(context, 260, 0, 0.12, 'triangle', 0.1, 210);
      this.playTone(context, 420, 0.09, 0.16, 'sine', 0.09, 680);
      this.playTone(context, 680, 0.19, 0.22, 'triangle', 0.085, 1040);
      return;
    }

    this.playTone(context, 660, 0, 0.16, 'triangle', 0.11, 900);
    this.playTone(context, 990, 0.055, 0.18, 'sine', 0.09, 1320);
    this.playTone(context, 1480, 0.115, 0.25, 'sine', 0.075, 1900);
  }

  setTurbo(active: boolean): void {
    if (active === this.turboActive) return;
    this.turboActive = active;
    this.bgm.playbackRate = active ? 1.08 : 1;
    if (this.mutedState || this.paused) return;

    const context = this.getContext();
    if (context.state !== 'running') return;
    if (active) {
      this.playTone(context, 170, 0, 0.48, 'sawtooth', 0.075, 760);
      this.playTone(context, 520, 0.08, 0.34, 'triangle', 0.08, 1040);
      this.playTone(context, 1040, 0.2, 0.32, 'sine', 0.07, 1560);
    } else {
      this.playTone(context, 620, 0, 0.25, 'triangle', 0.06, 190);
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.bgm.pause();
    } else if (!this.mutedState) {
      this.unlock();
    }
  }

  playCountdownCue(value: '3' | '2' | '1' | 'GO!'): void {
    if (this.mutedState || this.paused) return;
    const context = this.getContext();
    if (context.state !== 'running') return;
    if (value === 'GO!') {
      this.playTone(context, 660, 0, 0.24, 'triangle', 0.12, 1320);
      this.playTone(context, 990, 0.04, 0.3, 'sine', 0.1, 1760);
      this.playTone(context, 1320, 0.09, 0.28, 'sine', 0.075, 1980);
      return;
    }
    const frequency = value === '3' ? 420 : value === '2' ? 510 : 620;
    this.playTone(context, frequency, 0, 0.15, 'triangle', 0.1, frequency * 1.12);
    this.playTone(context, frequency / 2, 0, 0.1, 'square', 0.035);
  }

  playBigEndingWarning(): void {
    if (this.mutedState || this.paused) return;
    const context = this.getContext();
    if (context.state !== 'running') return;
    this.playTone(context, 620, 0, 0.13, 'triangle', 0.085, 460);
    this.playTone(context, 520, 0.2, 0.13, 'triangle', 0.085, 390);
    this.playTone(context, 420, 0.4, 0.2, 'sawtooth', 0.06, 260);
  }

  playImpact(): void {
    if (this.mutedState) return;
    const context = this.getContext();
    if (context.state !== 'running') return;
    this.playTone(context, 145, 0, 0.2, 'square', 0.1, 58);
    this.playTone(context, 310, 0.025, 0.13, 'sawtooth', 0.055, 92);

    const duration = 0.16;
    const buffer = context.createBuffer(
      1,
      Math.floor(context.sampleRate * duration),
      context.sampleRate,
    );
    const samples = buffer.getChannelData(0);
    for (let index = 0; index < samples.length; index += 1) {
      samples[index] = (Math.random() * 2 - 1) * Math.pow(1 - index / samples.length, 2);
    }
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    source.buffer = buffer;
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    gain.gain.value = 0.12;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);
    source.start();
  }

  playRam(): void {
    if (this.mutedState) return;
    const context = this.getContext();
    if (context.state !== 'running') return;
    this.playTone(context, 105, 0, 0.16, 'square', 0.075, 72);
    this.playTone(context, 280, 0.035, 0.22, 'sawtooth', 0.05, 620);
    this.playTone(context, 760, 0.12, 0.18, 'triangle', 0.055, 1180);
  }

  private readonly unlock = (): void => {
    if (this.mutedState) return;
    const context = this.getContext();
    if (context.state === 'suspended') void context.resume();
    void this.tryStartBgm();
  };

  private async tryStartBgm(): Promise<void> {
    if (
      this.mutedState ||
      this.paused ||
      (!navigator.userActivation?.hasBeenActive && !this.isStarted)
    ) return;
    try {
      await this.bgm.play();
      this.isStarted = true;
    } catch {
      // Browser will retry on next pointer or keyboard gesture.
    }
  }

  private getContext(): AudioContext {
    this.context ??= new AudioContext();
    return this.context;
  }

  private playTone(
    context: AudioContext,
    frequency: number,
    delay: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    endFrequency?: number,
  ): void {
    const start = context.currentTime + delay;
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (endFrequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, start + duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }
}
