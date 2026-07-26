import * as THREE from 'three';
import type { ActionType, HandLandmarkData, HandPoint } from '@motion-game/shared-types';
import { GameAudio } from '../audio/game-audio.js';
import { BladeRenderer } from './blade-renderer.js';
import { detectSlices } from './collision-detector.js';
import { FruitNinjaHud } from './fruit-ninja-hud.js';
import { FruitSpawner } from './fruit-spawner.js';
import { ScoreManager } from './score-manager.js';
import { SliceEffects } from './slice-effects.js';

/** Stored hand state for client-side interpolation between network frames. */
interface InterpolatedHand {
  /** Last received hand point from network. */
  point: HandPoint;
  /** performance.now() when this point was received. */
  receivedAt: number;
  /** Current interpolated screen position (0-1 normalized). */
  x: number;
  y: number;
}

export interface GameMode {
  beginGame?(): void;
  pause?(): void;
  resume?(): void;
  destroy(): void;
  applyHandData?(data: HandLandmarkData): void;
  applyAction?(action: ActionType): void;
}

export class FruitSlicerGame implements GameMode {
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.OrthographicCamera;
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private readonly clock = new THREE.Clock();

  private readonly bladeRenderer: BladeRenderer;
  private readonly spawner: FruitSpawner;
  private readonly sliceEffects: SliceEffects;
  private readonly scoreManager = new ScoreManager();
  private readonly hud: FruitNinjaHud;

  private isRunning = false;
  private animFrameId = 0;

  private viewportWidth = 16;
  private viewportHeight = 9;

  private lastSpawnAt = 0;
  private elapsedGameTime = 0;
  private handSwooshActive = { left: false, right: false };

  // Client-side interpolation state for each hand.
  // Extrapolates position between network frames using velocity.
  private leftHand: InterpolatedHand | null = null;
  private rightHand: InterpolatedHand | null = null;

  private constructor(
    readonly root: HTMLElement,
    private readonly audio: GameAudio,
    private readonly onReturnToMenu: () => void,
  ) {
    const aspect = window.innerWidth / window.innerHeight;
    this.viewportHeight = 12;
    this.viewportWidth = this.viewportHeight * aspect;

    this.camera = new THREE.OrthographicCamera(
      -this.viewportWidth / 2,
      this.viewportWidth / 2,
      this.viewportHeight / 2,
      -this.viewportHeight / 2,
      0.1,
      100,
    );
    this.camera.position.z = 10;

    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    root.appendChild(this.renderer.domElement);

    const ambientLight = new THREE.AmbientLight(0xffffff, 1.25);
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.4);
    dirLight.position.set(5, 10, 7);
    this.scene.add(ambientLight);
    this.scene.add(dirLight);

    const bgGeo = new THREE.PlaneGeometry(this.viewportWidth * 1.5, this.viewportHeight * 1.5);
    
    // Base plane behind image
    const darkBaseMat = new THREE.MeshBasicMaterial({ color: 0x1a1226, depthWrite: false });
    const darkBaseMesh = new THREE.Mesh(bgGeo, darkBaseMat);
    darkBaseMesh.position.z = -6;
    this.scene.add(darkBaseMesh);

    // Background image with 0.8 opacity
    const bgTex = new THREE.TextureLoader().load('/assets/fruit-ninja-bg.png');
    bgTex.colorSpace = THREE.SRGBColorSpace;
    const bgMat = new THREE.MeshBasicMaterial({
      map: bgTex,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });
    const bgMesh = new THREE.Mesh(bgGeo, bgMat);
    bgMesh.position.z = -5;
    this.scene.add(bgMesh);

    this.bladeRenderer = new BladeRenderer(this.viewportWidth, this.viewportHeight);
    this.spawner = new FruitSpawner(this.viewportWidth, this.viewportHeight);
    this.sliceEffects = new SliceEffects(root);
    this.hud = new FruitNinjaHud(() => this.onReturnToMenu());

    this.scene.add(this.bladeRenderer.group);
    this.scene.add(this.spawner.group);
    this.scene.add(this.sliceEffects.group);

    root.appendChild(this.hud.element);

    this.bindMouseAndTouchInput();
    window.addEventListener('resize', this.onResize);
  }

  static create(root: HTMLElement, audio: GameAudio, onReturnToMenu: () => void): FruitSlicerGame {
    return new FruitSlicerGame(root, audio, onReturnToMenu);
  }

  beginGame(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.clock.start();
    this.scoreManager.reset();
    this.elapsedGameTime = 0;
    this.hud.update(0, this.scoreManager.bestScore, 0);
    this.audio.stopBgm();
    this.animate();
  }

  pause(): void {
    this.isRunning = false;
  }

  resume(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.clock.start();
    this.animate();
  }

  applyHandData(data: HandLandmarkData): void {
    const now = performance.now();
    // Store latest hand data for client-side interpolation.
    // Don't push to blade renderer here — animate() handles it each frame.
    if (data.left && data.left.confidence >= 0.4) {
      if (this.leftHand) {
        // Snap interpolated position to new real data.
        this.leftHand.point = data.left;
        this.leftHand.receivedAt = now;
        this.leftHand.x = data.left.x;
        this.leftHand.y = data.left.y;
      } else {
        this.leftHand = { point: data.left, receivedAt: now, x: data.left.x, y: data.left.y };
      }
    } else {
      this.leftHand = null;
    }
    if (data.right && data.right.confidence >= 0.4) {
      if (this.rightHand) {
        this.rightHand.point = data.right;
        this.rightHand.receivedAt = now;
        this.rightHand.x = data.right.x;
        this.rightHand.y = data.right.y;
      } else {
        this.rightHand = { point: data.right, receivedAt: now, x: data.right.x, y: data.right.y };
      }
    } else {
      this.rightHand = null;
    }
  }

  destroy(): void {
    this.isRunning = false;
    cancelAnimationFrame(this.animFrameId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('mousemove', this.onPointerMove);
    window.removeEventListener('touchmove', this.onPointerMove);

    this.spawner.clear();
    this.sliceEffects.clear();
    this.bladeRenderer.dispose();
    this.hud.destroy();

    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private bindMouseAndTouchInput(): void {
    window.addEventListener('mousemove', this.onPointerMove, { passive: true });
    window.addEventListener('touchmove', this.onPointerMove, { passive: true });
  }

  private onPointerMove = (e: MouseEvent | TouchEvent): void => {
    if (!this.isRunning) return;
    let clientX = 0;
    let clientY = 0;

    if ('touches' in e && e.touches.length > 0 && e.touches[0]) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else if ('clientX' in e) {
      clientX = e.clientX;
      clientY = e.clientY;
    } else {
      return;
    }

    const normX = clientX / window.innerWidth;
    const normY = clientY / window.innerHeight;

    const worldX = (normX - 0.5) * this.viewportWidth;
    const worldY = (0.5 - normY) * this.viewportHeight;

    this.bladeRenderer.updateWorldPoint('right', worldX, worldY, performance.now());
  };

  /**
   * Interpolate a hand's position using its velocity.
   * Clamps extrapolation to 80ms to prevent runaway drift.
   */
  private interpolateHand(hand: InterpolatedHand, now: number, side: 'left' | 'right'): void {
    const age = now - hand.receivedAt;
    // If data is too old (>300ms), treat as lost.
    if (age > 300) {
      this.bladeRenderer.updateHand(side, null, now);
      return;
    }
    // Extrapolate using velocity, clamped to 80ms to prevent overshoot.
    const extrapolateMs = Math.min(age, 80);
    const dt = extrapolateMs / 1000;
    const predX = Math.max(0, Math.min(1, hand.x + hand.point.vx * dt));
    const predY = Math.max(0, Math.min(1, hand.y + hand.point.vy * dt));

    this.bladeRenderer.updateHand(side, {
      x: predX,
      y: predY,
      vx: hand.point.vx,
      vy: hand.point.vy,
      confidence: hand.point.confidence,
    }, now);
  }

  private animate = (): void => {
    if (!this.isRunning) return;

    const deltaSeconds = Math.min(this.clock.getDelta(), 1 / 20);
    const now = performance.now();
    this.elapsedGameTime += deltaSeconds;

    // ── Interpolate hand positions each frame (60 FPS) ──
    // Network data arrives at 18-30 FPS; this fills the gaps with velocity prediction.
    if (this.leftHand) {
      this.interpolateHand(this.leftHand, now, 'left');
    } else {
      this.bladeRenderer.updateHand('left', null, now);
    }
    if (this.rightHand) {
      this.interpolateHand(this.rightHand, now, 'right');
    } else {
      this.bladeRenderer.updateHand('right', null, now);
    }

    // Fruit Spawner 2x Spawn Rate Ramp
    const spawnIntervalMs = Math.max(350, 900 - Math.min(550, this.elapsedGameTime * 14));
    const allowBombs = this.elapsedGameTime > 10;

    if (now - this.lastSpawnAt >= spawnIntervalMs) {
      // Spawn 1 to 2 fruits per wave for intense arcade slicing action
      const waveSize = Math.random() < 0.35 ? 2 : 1;
      for (let i = 0; i < waveSize; i++) {
        this.spawner.spawn(allowBombs);
      }
      this.lastSpawnAt = now;
    }

    this.spawner.update(deltaSeconds);

    const activeSegments = this.bladeRenderer.getActiveSegments();

    // Play exactly 1 swoosh per long slice stroke, do not repeat until stroke resets
    for (const hand of ['left', 'right'] as const) {
      const handSegs = activeSegments.filter((seg) => seg.hand === hand);
      const isSlashing = handSegs.some((seg) => seg.speed > 1.8);
      if (isSlashing) {
        if (!this.handSwooshActive[hand]) {
          this.audio.playBladeSwoosh();
          this.handSwooshActive[hand] = true;
        }
      } else {
        const isMoving = handSegs.some((seg) => seg.speed > 0.8);
        if (!isMoving) {
          this.handSwooshActive[hand] = false;
        }
      }
    }

    const unslicedFruits = this.spawner.getActiveFruits();
    const sliceResults = detectSlices(activeSegments, unslicedFruits);

    for (const result of sliceResults) {
      if (result.targetHalf) {
        // Cut Tier 2: Falling Half -> Small Wedges
        this.spawner.sliceHalf(result.fruit, result.targetHalf, result.sliceAngle);
        const scoreResult = this.scoreManager.registerSlice(Math.round(result.fruit.config.points * 0.5), now);
        this.audio.playFruitSliceImpact(result.fruit.config.type);
        this.sliceEffects.spawnFruitSplash(result.targetHalf.position, result.fruit.config.innerColor, 3);
        const ptsText = `+${scoreResult.addedPoints}`;
        this.sliceEffects.showFloatingText(ptsText, result.targetHalf.position.x, result.targetHalf.position.y, '#ffffff');
      } else {
        // Cut Tier 1: Whole Fruit -> Halves
        this.spawner.sliceFruit(result.fruit, result.sliceAngle);

        if (result.fruit.config.type === 'bomb') {
          this.sliceEffects.spawnBombExplosion(result.fruit.position);
          this.scoreManager.registerSlice(result.fruit.config.points, now);
          this.sliceEffects.showFloatingText('-50 BOMB!', result.fruit.position.x, result.fruit.position.y, '#ff1744');
          this.audio.playExplosionSound();
        } else {
          this.sliceEffects.spawnFruitSplash(result.fruit.position, result.fruit.config.innerColor, 4);

          const scoreResult = this.scoreManager.registerSlice(result.fruit.config.points, now);
          this.audio.playFruitSliceImpact(result.fruit.config.type);

          const ptsText = scoreResult.isCombo ? `+${scoreResult.addedPoints} (x${scoreResult.comboMultiplier})` : `+${scoreResult.addedPoints}`;
          this.sliceEffects.showFloatingText(
            ptsText,
            result.fruit.position.x,
            result.fruit.position.y,
            scoreResult.isCombo ? '#ffee58' : '#ffffff',
            scoreResult.isCombo,
          );

          if (scoreResult.isCombo) {
            this.hud.triggerCombo(scoreResult.comboMultiplier);
            this.audio.playPickup('star');
          }
        }
      }

      this.hud.update(this.scoreManager.score, this.scoreManager.bestScore, this.scoreManager.totalSliced);
    }

    this.sliceEffects.update(deltaSeconds, this.viewportWidth, this.viewportHeight);

    this.renderer.render(this.scene, this.camera);
    this.animFrameId = requestAnimationFrame(this.animate);
  };

  private onResize = (): void => {
    const aspect = window.innerWidth / window.innerHeight;
    this.viewportWidth = this.viewportHeight * aspect;

    this.camera.left = -this.viewportWidth / 2;
    this.camera.right = this.viewportWidth / 2;
    this.camera.top = this.viewportHeight / 2;
    this.camera.bottom = -this.viewportHeight / 2;
    this.camera.updateProjectionMatrix();

    this.bladeRenderer.updateViewport(this.viewportWidth, this.viewportHeight);
    this.spawner.updateViewport(this.viewportWidth, this.viewportHeight);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };
}
