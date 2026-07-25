import type { MotionPointer } from '@motion-game/shared-types';

const DWELL_DURATION_MS = 3000;
const POINTER_TIMEOUT_MS = 650;
const MANUAL_OVERRIDE_MS = 1800;
const MIN_CONFIDENCE = 0.45;

export class MotionCursor {
  private readonly root: HTMLElement;
  private readonly progressRing: SVGCircleElement;
  private x = window.innerWidth / 2;
  private y = window.innerHeight / 2;
  private hasPosition = false;
  private lastMotionAt = -Infinity;
  private manualOverrideUntil = -Infinity;
  private dwellStartedAt = 0;
  private menuPoseStartedAt = 0;
  private menuPoseActive = false;
  private menuPoseTriggered = false;
  private gameplayActive = false;
  private target?: HTMLButtonElement;
  private completedTarget?: HTMLButtonElement;
  private destroyed = false;

  constructor(private readonly onMenuPoseComplete: () => boolean = () => false) {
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
    document.addEventListener('pointermove', this.handleManualPointer, true);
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
    if (this.gameplayActive) {
      if (pointer.menuPose && !this.menuPoseActive) {
        this.menuPoseActive = true;
        this.menuPoseTriggered = false;
        this.menuPoseStartedAt = now;
        this.progressRing.style.strokeDashoffset = '1';
      } else if (!pointer.menuPose) {
        this.resetMenuPose();
      }
    }
  }

  setGameplayActive(active: boolean): void {
    this.gameplayActive = active;
    this.cancelDwell();
    this.resetMenuPose();
    this.root.classList.remove('is-visible', 'is-menu-pose');
  }

  suspend(): void {
    this.manualOverrideUntil = performance.now() + MANUAL_OVERRIDE_MS;
    this.cancelDwell();
    this.resetMenuPose();
    this.root.classList.remove('is-visible');
  }

  destroy(): void {
    this.destroyed = true;
    this.cancelDwell();
    document.removeEventListener('pointerdown', this.handleManualPointer, true);
    document.removeEventListener('pointermove', this.handleManualPointer, true);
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
      if (!active && this.menuPoseActive) this.resetMenuPose();
      const menuPoseVisible = active && this.menuPoseActive;
      this.root.classList.toggle('is-visible', menuPoseVisible);
      this.root.classList.toggle('is-menu-pose', menuPoseVisible);
      this.root.classList.toggle('is-dwelling', menuPoseVisible);
      if (menuPoseVisible && !this.menuPoseTriggered) {
        const progress = Math.min(1, (now - this.menuPoseStartedAt) / DWELL_DURATION_MS);
        this.progressRing.style.strokeDashoffset = String(1 - progress);
        if (progress >= 1) {
          if (this.onMenuPoseComplete()) this.menuPoseTriggered = true;
          else this.menuPoseStartedAt = now;
        }
      }
      requestAnimationFrame(this.animate);
      return;
    }
    this.root.classList.toggle('is-visible', active);

    if (!active) {
      this.cancelDwell();
      requestAnimationFrame(this.animate);
      return;
    }

    const nextTarget = this.buttonAtCursor();
    if (nextTarget !== this.target) {
      this.setTarget(nextTarget);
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

  private buttonAtCursor(): HTMLButtonElement | undefined {
    const button = document
      .elementsFromPoint(this.x, this.y)
      .map((element) => element.closest<HTMLButtonElement>('button'))
      .find((candidate) =>
        Boolean(
          candidate &&
          !candidate.disabled &&
          candidate.getAttribute('aria-hidden') !== 'true' &&
          candidate.getClientRects().length > 0,
        ),
      );
    if (button !== this.completedTarget) this.completedTarget = undefined;
    return button ?? undefined;
  }

  private setTarget(target: HTMLButtonElement | undefined): void {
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

  private resetMenuPose(): void {
    this.menuPoseActive = false;
    this.menuPoseTriggered = false;
    this.menuPoseStartedAt = 0;
    this.root.classList.remove('is-menu-pose');
    this.progressRing.style.strokeDashoffset = '1';
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
