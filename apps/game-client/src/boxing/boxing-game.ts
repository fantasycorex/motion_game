import * as THREE from 'three';
import type { ActionType, HandLandmarkData } from '@motion-game/shared-types';
import type { GameAudio } from '../audio/game-audio.js';
import type { GameMode } from '../fruit-ninja/fruit-slicer-game.js';
import { BoxingHud } from './boxing-hud.js';
import { BoxingScoreManager } from './boxing-score.js';
import { GloveRenderer } from './glove-renderer.js';
import { HitEffects } from './hit-effects.js';
import { detectPunches } from './punch-detector.js';
import { TargetSpawner } from './target-spawner.js';

export class BoxingGame implements GameMode {
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.OrthographicCamera;
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private readonly clock = new THREE.Clock();

  private readonly gloveRenderer: GloveRenderer;
  private readonly spawner: TargetSpawner;
  private readonly hitEffects: HitEffects;
  private readonly scoreManager = new BoxingScoreManager();
  private readonly hud: BoxingHud;

  private isRunning = false;
  private animFrameId = 0;

  private viewportWidth = 16;
  private viewportHeight = 9;

  private lastSpawnAt = 0;
  private lastObstacleAt = 0;
  private elapsedGameTime = 0;

  private currentPosture: 'neutral' | 'crouching' | 'leaning-left' | 'leaning-right' = 'neutral';
  private touchMouseDown = false;

  // Dynamic 3D Cyber Rhythm Tunnel Light Streaks
  private tunnelLines: THREE.Line[] = [];

  // Live 16:9 Mirrored Camera AR Background
  private bgMesh: THREE.Mesh;
  private videoElement?: HTMLVideoElement;
  private videoTexture?: THREE.VideoTexture;
  private mediaStream?: MediaStream;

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
    root.appendChild(this.renderer.domElement);

    const ambientLight = new THREE.AmbientLight(0xffffff, 1.3);
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.5);
    dirLight.position.set(5, 10, 8);
    this.scene.add(ambientLight);
    this.scene.add(dirLight);

    // Live 16:9 Camera AR Background Plane
    const bgGeo = new THREE.PlaneGeometry(this.viewportWidth * 1.05, this.viewportHeight * 1.05);
    const bgMat = new THREE.MeshBasicMaterial({ color: 0x0a0c16, depthWrite: false });
    this.bgMesh = new THREE.Mesh(bgGeo, bgMat);
    this.bgMesh.position.z = -35;
    this.scene.add(this.bgMesh);

    // Dynamic 3D Cyber Rhythm Tunnel Lines
    this.createRhythmTunnel();

    this.gloveRenderer = new GloveRenderer(this.viewportWidth, this.viewportHeight);
    this.spawner = new TargetSpawner(this.viewportWidth, this.viewportHeight);
    this.hitEffects = new HitEffects(root);
    this.hud = new BoxingHud(
      () => this.onReturnToMenu(),
      () => this.startGameplay(),
    );

    this.scene.add(this.gloveRenderer.group);
    this.scene.add(this.spawner.group);
    this.scene.add(this.hitEffects.group);

    window.addEventListener('resize', this.onWindowResize);
    window.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);

    void this.setupWebcamBackground();
  }

  static create(root: HTMLElement, audio: GameAudio, onReturnToMenu: () => void): BoxingGame {
    return new BoxingGame(root, audio, onReturnToMenu);
  }

  private async setupWebcamBackground(): Promise<void> {
    try {
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, aspectRatio: 16 / 9 },
        audio: false,
      });

      this.videoElement = document.createElement('video');
      this.videoElement.autoplay = true;
      this.videoElement.playsInline = true;
      this.videoElement.muted = true;
      this.videoElement.srcObject = this.mediaStream;
      await this.videoElement.play();

      this.videoTexture = new THREE.VideoTexture(this.videoElement);
      this.videoTexture.colorSpace = THREE.SRGBColorSpace;

      // Mirror flip video horizontally so physical player movement mirrors naturally
      this.videoTexture.wrapS = THREE.RepeatWrapping;
      this.videoTexture.repeat.x = -1;

      const mat = this.bgMesh.material as THREE.MeshBasicMaterial;
      mat.map = this.videoTexture;
      mat.color.setHex(0xbbbbbb); // Slightly dimmed camera background so 3D elements pop
      mat.needsUpdate = true;
    } catch (err) {
      console.warn('[BoxingGame] Camera feed unavailable for AR background, using dark cyber bg:', err);
    }
  }

  beginGame(): void {
    this.hud.showHowToPlay();
  }

  private startGameplay(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.scoreManager.reset();
    this.spawner.clear();
    this.hitEffects.clear();
    this.elapsedGameTime = 0;
    this.lastSpawnAt = performance.now();
    this.lastObstacleAt = performance.now();
    this.clock.start();
    this.hud.update(
      this.scoreManager.score,
      this.scoreManager.bestScore,
      this.scoreManager.hp,
      this.scoreManager.totalPunches,
    );
    this.hud.hideGameOver();
    this.animate();
  }

  applyHandData(data: HandLandmarkData): void {
    if (!this.isRunning) return;
    this.gloveRenderer.updateHandPoints(data.left, data.right);
  }

  applyAction(action: ActionType): void {
    if (!this.isRunning) return;

    if (action === 'CROUCH_START') {
      this.currentPosture = 'crouching';
    } else if (action === 'CROUCH_END') {
      this.currentPosture = 'neutral';
    } else if (action === 'LANE_LEFT') {
      this.currentPosture = 'leaning-left';
      window.setTimeout(() => (this.currentPosture = 'neutral'), 300);
    } else if (action === 'LANE_RIGHT') {
      this.currentPosture = 'leaning-right';
      window.setTimeout(() => (this.currentPosture = 'neutral'), 300);
    }
  }

  destroy(): void {
    this.isRunning = false;
    if (this.animFrameId) cancelAnimationFrame(this.animFrameId);
    window.removeEventListener('resize', this.onWindowResize);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
    }
    if (this.videoElement) {
      this.videoElement.remove();
    }

    this.hud.destroy();
    this.hitEffects.destroy();
    this.spawner.clear();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private animate = (): void => {
    if (!this.isRunning) return;

    const deltaSeconds = Math.min(this.clock.getDelta(), 1 / 20);
    const now = performance.now();
    this.elapsedGameTime += deltaSeconds;

    // 0. Update Cyber Rhythm Tunnel Animation
    this.updateRhythmTunnel(deltaSeconds);

    // 1. Spawning targets
    const spawnIntervalMs = Math.max(450, 1100 - Math.min(650, this.elapsedGameTime * 12));
    if (now - this.lastSpawnAt >= spawnIntervalMs) {
      this.spawner.spawnTarget();
      this.lastSpawnAt = now;
    }

    // 2. Spawning dodge obstacles every 9-12s
    if (this.elapsedGameTime > 6 && now - this.lastObstacleAt >= 9000 + Math.random() * 3000) {
      const obs = this.spawner.spawnObstacle();
      this.lastObstacleAt = now;
      this.hud.triggerDodgeWarning(
        obs.type === 'beam-high'
          ? 'TUNDUK! / DUCK!'
          : obs.type === 'wall-left'
            ? 'ELAK KANAN! / LEAN RIGHT!'
            : 'ELAK KIRI! / LEAN LEFT!',
      );
    }

    // 3. Update 3D Physics
    const { missedTargets, hitObstacles } = this.spawner.update(deltaSeconds);
    this.hitEffects.update(deltaSeconds);

    // 4. Check Misses
    for (const _missed of missedTargets) {
      this.scoreManager.registerMiss();
      this.audio.playImpact();
      if (this.scoreManager.isGameOver) {
        this.handleGameOver();
        return;
      }
    }

    // 5. Check Obstacle Hits & Dodges
    for (const obs of hitObstacles) {
      let isDodged = false;
      if (obs.type === 'beam-high' && this.currentPosture === 'crouching') isDodged = true;
      if (obs.type === 'wall-left' && this.currentPosture === 'leaning-right') isDodged = true;
      if (obs.type === 'wall-right' && this.currentPosture === 'leaning-left') isDodged = true;

      if (isDodged) {
        this.spawner.markObstacleDodged(obs);
        this.audio.playDodgeSuccess();
        this.hitEffects.showFloatingText('ELAK HEBAT! +15', 0, 2, '#00e676');
      } else {
        this.spawner.markObstacleDodged(obs);
        this.scoreManager.registerObstacleHit();
        this.audio.playHitTaken();
        this.hitEffects.showFloatingText('TERKENA! -20', 0, 0, '#ff1744');
        if (this.scoreManager.isGameOver) {
          this.handleGameOver();
          return;
        }
      }
    }

    // 6. Punch Collision Detection
    const leftFist = this.gloveRenderer.getFist('left');
    const rightFist = this.gloveRenderer.getFist('right');
    const unslicedTargets = this.spawner.getActiveTargets();
    const punchResults = detectPunches(leftFist, rightFist, unslicedTargets);

    for (const res of punchResults) {
      this.spawner.markTargetHit(res.target);

      const scoreRes = this.scoreManager.registerPunch(
        res.target.config.points,
        res.accuracy,
        res.speed,
        now,
      );

      this.audio.playPunchHit(scoreRes.isPerfect);
      this.hitEffects.spawnPunchSplash(res.target.position, res.target.config.mainColor);

      const labelText = scoreRes.isPerfect
        ? `+${scoreRes.addedPoints} PERFECT!`
        : scoreRes.isCombo
          ? `+${scoreRes.addedPoints} (x${scoreRes.comboMultiplier})`
          : `+${scoreRes.addedPoints}`;

      const colorHex = `#${res.target.config.mainColor.toString(16).padStart(6, '0')}`;

      this.hitEffects.showFloatingText(
        labelText,
        res.target.position.x,
        res.target.position.y,
        scoreRes.isPerfect ? '#ffd700' : colorHex,
        scoreRes.isCombo,
      );

      if (scoreRes.isCombo) {
        this.hud.triggerCombo(scoreRes.comboMultiplier);
        this.audio.playPickup('star');
      }
    }

    // 7. Update HUD
    this.hud.update(
      this.scoreManager.score,
      this.scoreManager.bestScore,
      this.scoreManager.hp,
      this.scoreManager.totalPunches,
    );

    this.renderer.render(this.scene, this.camera);
    this.animFrameId = requestAnimationFrame(this.animate);
  };

  private createRhythmTunnel(): void {
    const lineCount = 18;
    for (let i = 0; i < lineCount; i++) {
      const geo = new THREE.BufferGeometry();
      const zStart = -i * 2.5;
      const points = [new THREE.Vector3(-10, -5, zStart), new THREE.Vector3(10, -5, zStart)];
      geo.setFromPoints(points);

      const mat = new THREE.LineBasicMaterial({
        color: i % 2 === 0 ? 0x00e5ff : 0xff3d00,
        transparent: true,
        opacity: 0.45,
      });

      const line = new THREE.Line(geo, mat);
      this.scene.add(line);
      this.tunnelLines.push(line);
    }
  }

  private updateRhythmTunnel(deltaSeconds: number): void {
    const speed = 14;
    for (const line of this.tunnelLines) {
      line.position.z += speed * deltaSeconds;
      if (line.position.z > 5) {
        line.position.z -= 45;
      }
    }
  }

  private handleGameOver(): void {
    this.isRunning = false;
    this.audio.playGameOverSound();
    this.hud.showGameOver(this.scoreManager.score, this.scoreManager.bestScore);
  }

  private onWindowResize = (): void => {
    const aspect = window.innerWidth / window.innerHeight;
    this.viewportWidth = this.viewportHeight * aspect;

    this.camera.left = -this.viewportWidth / 2;
    this.camera.right = this.viewportWidth / 2;
    this.camera.top = this.viewportHeight / 2;
    this.camera.bottom = -this.viewportHeight / 2;
    this.camera.updateProjectionMatrix();

    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.gloveRenderer.updateViewport(this.viewportWidth, this.viewportHeight);
    this.spawner.updateViewport(this.viewportWidth, this.viewportHeight);
  };

  private onPointerDown = (e: PointerEvent): void => {
    this.touchMouseDown = true;
    this.updateMousePunch(e);
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.touchMouseDown) return;
    this.updateMousePunch(e);
  };

  private onPointerUp = (): void => {
    this.touchMouseDown = false;
  };

  private updateMousePunch(e: PointerEvent): void {
    const normX = e.clientX / window.innerWidth;
    const normY = e.clientY / window.innerHeight;
    const worldX = (normX - 0.5) * this.viewportWidth;
    const worldY = (0.5 - normY) * this.viewportHeight;

    this.gloveRenderer.updateWorldPoint('right', worldX, worldY);
  }
}
