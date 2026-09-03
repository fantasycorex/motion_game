export type TickCallback = (now: number, isBackground: boolean) => void;

/**
 * Ensures the detection/telemetry loop runs continuously even when the tab
 * is in the background, minimized, or when the game client is running fullscreen.
 */
export class BackgroundTicker {
  private worker: Worker | null = null;
  private rafId = 0;
  private isRunning = false;
  private lastTickAt = 0;
  private readonly targetFps = 30;

  constructor(private readonly onTick: TickCallback) {}

  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;

    // 1. Web Worker ticker: immune to the 1000ms clamp modern browsers apply to hidden tab timers.
    try {
      const workerCode = [
        'let intervalId = null;',
        'self.onmessage = function(e) {',
        '  if (e.data === "start") {',
        '    if (!intervalId) {',
        '      intervalId = setInterval(function() {',
        '        self.postMessage("tick");',
        '      }, ' + Math.round(1000 / this.targetFps) + ');',
        '    }',
        '  } else if (e.data === "stop") {',
        '    if (intervalId) {',
        '      clearInterval(intervalId);',
        '      intervalId = null;',
        '    }',
        '  }',
        '};',
      ].join('\n');
      const workerBlob = new Blob([workerCode], { type: 'application/javascript' });
      const workerUrl = URL.createObjectURL(workerBlob);
      this.worker = new Worker(workerUrl);
      this.worker.onmessage = () => {
        const now = performance.now();
        // If document is hidden, rAF is paused by the browser, so worker drives 100% of ticks.
        // If visible, worker serves as fallback if rAF has lagged > 32ms.
        if (document.hidden || now - this.lastTickAt >= 32) {
          this.step(now, document.hidden);
        }
      };
      this.worker.postMessage('start');
    } catch (error) {
      console.warn('Web Worker ticker unavailable, falling back to interval ticker:', error);
      setInterval(() => {
        const now = performance.now();
        if (document.hidden || now - this.lastTickAt >= 32) {
          this.step(now, document.hidden);
        }
      }, 1000 / this.targetFps);
    }

    // 2. Foreground rAF loop for smooth 60 FPS when tab is active.
    const loop = (now: number) => {
      if (!this.isRunning) return;
      if (!document.hidden) {
        this.step(now, false);
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  private step(now: number, isBackground: boolean): void {
    // Avoid double execution if rAF and worker arrive concurrently
    if (now - this.lastTickAt < 12) return;
    this.lastTickAt = now;
    this.onTick(now, isBackground);
  }

  stop(): void {
    this.isRunning = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.worker) {
      this.worker.postMessage('stop');
      this.worker.terminate();
      this.worker = null;
    }
  }
}

/**
 * Plays an inaudible audio stream via Web Audio API.
 * In Chromium (Chrome/Edge), tabs playing audio are categorized as active media tabs
 * and are exempt from aggressive background CPU throttling and tab suspension/discarding.
 */
export class SilentAudioKeepAlive {
  private ctx: AudioContext | null = null;
  private osc: OscillatorNode | null = null;

  start(): void {
    if (this.ctx && this.ctx.state === 'running') return;
    try {
      const AudioCtxClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtxClass) return;

      this.ctx = new AudioCtxClass();
      const gain = this.ctx.createGain();
      gain.gain.value = 0.000001; // Completely inaudible
      gain.connect(this.ctx.destination);

      const osc = this.ctx.createOscillator();
      osc.frequency.value = 220;
      osc.connect(gain);
      osc.start();
      this.osc = osc;

      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    } catch (error) {
      console.warn('Silent audio keep-alive could not be initialized:', error);
    }
  }

  stop(): void {
    try {
      this.osc?.stop();
      this.osc?.disconnect();
      void this.ctx?.close();
    } catch {}
    this.osc = null;
    this.ctx = null;
  }
}

/**
 * Screen WakeLock API to keep display and background threads awake.
 */
export class WakeLockManager {
  private sentinel: WakeLockSentinel | null = null;

  async request(): Promise<void> {
    if (!('wakeLock' in navigator)) return;
    try {
      this.sentinel = await navigator.wakeLock.request('screen');
      this.sentinel.addEventListener('release', () => {
        this.sentinel = null;
      });
    } catch {
      // Ignored if unsupported or forbidden
    }
  }

  release(): void {
    void this.sentinel?.release();
    this.sentinel = null;
  }
}
