export type PickupSound = 'coin' | 'star' | 'multi-coin' | 'cake';

const BGM_PATH = '/assets/audio/glade-sprint-64k.mp3';
const MUTED_STORAGE_KEY = 'motion-game:audio-muted';

const FRUIT_SOUND_FILES: Record<string, string> = {
  watermelon: '/assets/fruits-sounds/Impact-Watermelon.wav',
  orange: '/assets/fruits-sounds/Impact-Watermelon.wav',
  apple: '/assets/fruits-sounds/Impact-Apple.wav',
  banana: '/assets/fruits-sounds/Impact-Banana.wav',
  pineapple: '/assets/fruits-sounds/Impact-Pineapple.wav',
  coconut: '/assets/fruits-sounds/Impact-Coconut.wav',
  strawberry: '/assets/fruits-sounds/Impact-Strawberry.wav',
  avocado: '/assets/fruits-sounds/Impact-Avocado.wav',
  lemon: '/assets/fruits-sounds/Impact-Lemon.wav',
  bomb: '/assets/fruits-sounds/impact-bomb.wav',
  'slice-1': '/assets/fruits-sounds/slice-1.wav',
  'slice-2': '/assets/fruits-sounds/slice-2.wav',
  'slice-3': '/assets/fruits-sounds/slice-3.wav',
  'slice-4': '/assets/fruits-sounds/slice-4.wav',
};

export class GameAudio {
  readonly bgm = new Audio(BGM_PATH);
  private context?: AudioContext;
  private isStarted = false;
  private turboActive = false;
  private paused = false;
  private mutedState = localStorage.getItem(MUTED_STORAGE_KEY) === 'true';

  private readonly audioBuffers = new Map<string, AudioBuffer>();
  private lastSwooshAt = 0;

  constructor() {
    this.bgm.loop = true;
    this.bgm.preload = 'auto';
    this.bgm.volume = 0.26;
    this.bgm.muted = this.mutedState;

    void this.preloadFruitSounds();
  }

  private async preloadFruitSounds(): Promise<void> {
    try {
      const ctx = this.getContext();
      for (const [key, url] of Object.entries(FRUIT_SOUND_FILES)) {
        const res = await fetch(url);
        const arrayBuffer = await res.arrayBuffer();
        const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
        this.audioBuffers.set(key, audioBuffer);
      }
    } catch (e) {
      console.warn('[GameAudio] Error preloading fruit audio files:', e);
    }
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

  stopBgm(): void {
    this.paused = true;
    this.bgm.pause();
    this.bgm.currentTime = 0;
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
  }

  // Fruit Ninja Real SFX Playback
  playBladeSwoosh(): void {
    if (this.mutedState) return;
    const now = performance.now();
    if (now - this.lastSwooshAt < 180) return;
    this.lastSwooshAt = now;

    const sliceIdx = Math.floor(Math.random() * 4) + 1;
    this.playBuffer(`slice-${sliceIdx}`, 0.32);
  }

  playFruitSliceImpact(fruitType: string): void {
    if (this.mutedState) return;
    this.playBuffer(fruitType, 0.42);
  }

  playSliceSound(): void {
    this.playBladeSwoosh();
  }

  playExplosionSound(): void {
    if (this.mutedState) return;
    this.playBuffer('bomb', 0.45);
  }

  // Motion Boxing Audio Synthesis
  playPunchHit(isPerfect = false): void {
    if (this.mutedState) return;
    const context = this.getContext();
    if (context.state !== 'running') return;

    // Heavy punch thud + high frequency impact snap
    const baseFreq = isPerfect ? 160 : 120;
    this.playTone(context, baseFreq, 0, 0.14, 'square', 0.22, 45);
    this.playTone(context, baseFreq * 2.5, 0.01, 0.08, 'triangle', 0.18, 60);

    if (isPerfect) {
      this.playTone(context, 880, 0.02, 0.1, 'sine', 0.12, 1320);
    }
  }

  playPunchWhoosh(): void {
    if (this.mutedState) return;
    const now = performance.now();
    if (now - this.lastSwooshAt < 160) return;
    this.lastSwooshAt = now;

    const context = this.getContext();
    if (context.state !== 'running') return;
    this.playTone(context, 280, 0, 0.12, 'triangle', 0.1, 740);
  }

  playDodgeSuccess(): void {
    if (this.mutedState) return;
    const context = this.getContext();
    if (context.state !== 'running') return;
    this.playTone(context, 520, 0, 0.1, 'sine', 0.12, 780);
    this.playTone(context, 780, 0.06, 0.12, 'triangle', 0.1, 1040);
  }

  playHitTaken(): void {
    if (this.mutedState) return;
    const context = this.getContext();
    if (context.state !== 'running') return;
    this.playTone(context, 90, 0, 0.25, 'sawtooth', 0.25, 30);
  }

  playGameOverSound(): void {
    if (this.mutedState) return;
    const context = this.getContext();
    if (context.state !== 'running') return;
    this.playTone(context, 350, 0, 0.25, 'sawtooth', 0.2, 180);
    this.playTone(context, 220, 0.2, 0.4, 'square', 0.18, 90);
  }

  private playBuffer(key: string, volume = 1.0): void {
    if (this.mutedState) return;
    const ctx = this.getContext();
    if (ctx.state === 'suspended') void ctx.resume();

    const buffer = this.audioBuffers.get(key);
    if (!buffer) return;

    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gainNode = ctx.createGain();
      gainNode.gain.value = volume;
      source.connect(gainNode);
      gainNode.connect(ctx.destination);
      source.start();
    } catch {
      // Ignore transient audio playback errors
    }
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
