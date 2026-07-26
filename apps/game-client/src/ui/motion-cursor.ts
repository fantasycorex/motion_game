import type { MotionPointer } from '@motion-game/shared-types';

const DWELL_DURATION_MS = 3000;
const POINTER_TIMEOUT_MS = 1000;
const MANUAL_OVERRIDE_MS = 1800;
const MIN_CONFIDENCE = 0.20;
const TARGET_GRACE_MS = 350;

export class MotionCursor {
  private readonly root: HTMLElement;
  private readonly progressRing: SVGCircleElement;
  private x = window.innerWidth / 2;
  private y = window.innerHeight / 2;
  private hasPosition = false;
  private lastMotionAt = -Infinity;
  private manualOverrideUntil = -Infinity;
  private dwellStartedAt = 0;
  private targetGraceUntil = 0;
  private gameplayActive = false;
  private target?: HTMLElement;
  private completedTarget?: HTMLElement;
  private destroyed = false;

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'motion-cursor';
    this.root.setAttribute('aria-hidden', 'true');
    this.root.innerHTML = `
      <svg viewBox="0 0 52 52" aria-hidden="true">
        <circle class="motion-cursor-track" cx="26" cy="26" r="22"></circle>
        <circle class="motion-cursor-progress" cx="26" cy="26" r="22" pathLength="1"></circle>
      </svg>
      <span></span>
    `;
    const ring = this.root.querySelector<SVGCircleElement>('.motion-cursor-progress');
    if (!ring) throw new Error('Motion cursor progress ring missing');
    this.progressRing = ring;
    document.body.append(this.root);
    document.addEventListener('pointerdown', this.handleManualPointer, true);
    requestAnimationFrame(this.animate);
  }

  update(pointer: MotionPointer): void {
    if (document.body.classList.contains('fruit-ninja-active')) {
      this.root.classList.remove('is-visible');
      return;
    }
    const now = performance.now();
    if (pointer.confidence < MIN_CONFIDENCE || now < this.manualOverrideUntil) return;

    const nextX = clamp(pointer.x, 0.025, 0.975) * window.innerWidth;
    const nextY = clamp(pointer.y, 0.04, 0.96) * window.innerHeight;
    const smoothing = this.hasPosition ? 0.36 : 1;
    this.x += (nextX - this.x) * smoothing;
    this.y += (nextY - this.y) * smoothing;
    this.hasPosition = true;
    this.lastMotionAt = now;
    this.root.style.transform = `translate3d(${this.x}px, ${this.y}px, 0)`;
  }

  setGameplayActive(active: boolean): void {
    this.gameplayActive = active;
    this.cancelDwell();
    this.root.classList.remove('is-visible', 'is-menu-pose');
  }

  suspend(): void {
    this.manualOverrideUntil = performance.now() + MANUAL_OVERRIDE_MS;
    this.cancelDwell();
    this.root.classList.remove('is-visible');
  }

  destroy(): void {
    this.destroyed = true;
    this.cancelDwell();
    document.removeEventListener('pointerdown', this.handleManualPointer, true);
    this.root.remove();
  }

  private readonly handleManualPointer = (event: PointerEvent): void => {
    if (!event.isTrusted) return;
    this.suspend();
  };

  private readonly animate = (now: number): void => {
    if (this.destroyed) return;
    if (document.body.classList.contains('fruit-ninja-active')) {
      this.root.classList.remove('is-visible');
      requestAnimationFrame(this.animate);
      return;
    }
    const active =
      now >= this.manualOverrideUntil &&
      now - this.lastMotionAt <= POINTER_TIMEOUT_MS;

    if (this.gameplayActive) {
      this.root.classList.remove('is-visible', 'is-menu-pose', 'is-dwelling');
      requestAnimationFrame(this.animate);
      return;
    }

    this.root.classList.toggle('is-visible', active);

    if (!active) {
      this.cancelDwell();
      requestAnimationFrame(this.animate);
      return;
    }

    const detected = this.buttonAtCursor();
    if (detected) {
      this.targetGraceUntil = now + TARGET_GRACE_MS;
      if (detected !== this.target) {
        this.setTarget(detected);
      }
    } else if (this.target && now > this.targetGraceUntil) {
      this.setTarget(undefined);
    }

    if (this.target && this.target !== this.completedTarget) {
      const progress = Math.min(1, (now - this.dwellStartedAt) / DWELL_DURATION_MS);
      this.progressRing.style.strokeDashoffset = String(1 - progress);
      if (progress >= 1) {
        const clicked = this.target;
        this.completedTarget = clicked;
        this.setTarget(undefined);
        clicked.click();
      }
    }
    requestAnimationFrame(this.animate);
  };

  private buttonAtCursor(): HTMLElement | undefined {
    const candidate = document
      .elementsFromPoint(this.x, this.y)
      .map((el) => el.closest<HTMLElement>('button, [role="button"], .start-button, .pet-option, .pre-start-button, #start-button, #pre-start-button'))
      .find((el) =>
        Boolean(
          el &&
          !(el as HTMLButtonElement).disabled &&
          el.getAttribute('aria-hidden') !== 'true' &&
          el.getClientRects().length > 0,
        ),
      );
    if (candidate !== this.completedTarget) this.completedTarget = undefined;
    return candidate ?? undefined;
  }

  private setTarget(target: HTMLElement | undefined): void {
    this.target?.classList.remove('motion-dwell-target');
    this.target = target;
    this.dwellStartedAt = performance.now();
    this.progressRing.style.strokeDashoffset = '1';
    this.root.classList.toggle('is-dwelling', Boolean(target));
    target?.classList.add('motion-dwell-target');
  }

  private cancelDwell(): void {
    this.completedTarget = undefined;
    this.setTarget(undefined);
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
