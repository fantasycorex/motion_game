import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { ActionType } from '@motion-game/shared-types';
import { PlayerController } from '../characters/player-controller.js';
import { CollectibleManager, type CollectionEvent } from './collectible-manager.js';
import { EndlessEnvironment } from './endless-environment.js';
import { EndlessTrack } from './endless-track.js';
import { ImpactEffects } from './impact-effects.js';
import { ObstacleManager } from './obstacle-manager.js';
import { TurboEffects } from './turbo-effects.js';
import { globalDevSettings } from './dev-settings.js';

export class MotionGame {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 180);
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true });
  private readonly world: RAPIER.World;
  private readonly player: PlayerController;
  private readonly track: EndlessTrack;
  private readonly environment = new EndlessEnvironment();
  private readonly collectibles = new CollectibleManager();
  private readonly obstacles = new ObstacleManager();
  private readonly turboEffects = new TurboEffects();
  private readonly impactEffects = new ImpactEffects();
  private readonly clock = new THREE.Clock();
  private readonly resizeObserver: ResizeObserver;
  private readonly keyLight = new THREE.DirectionalLight(0xffffff, 3.2);
  private readonly keyTarget = new THREE.Object3D();
  private readonly hemisphereLight = new THREE.HemisphereLight(0xfff1c7, 0x3b806a, 2.35);
  private readonly roadLights = [
    new THREE.PointLight(0xffc76b, 0, 18, 2),
    new THREE.PointLight(0xff9fda, 0, 18, 2),
  ];
  private readonly dayBackground = new THREE.Color(0x7fc9dc);
  private readonly nightBackground = new THREE.Color(0x0b1933);
  private readonly dayFog = new THREE.Color(0x91d4d8);
  private readonly nightFog = new THREE.Color(0x1a2a4a);
  private readonly dayKeyColor = new THREE.Color(0xffd8a8);
  private readonly nightKeyColor = new THREE.Color(0x9bbcff);
  private readonly daySkyLight = new THREE.Color(0xfff1c7);
  private readonly nightSkyLight = new THREE.Color(0x6689c7);
  private readonly dayGroundLight = new THREE.Color(0x3b806a);
  private readonly nightGroundLight = new THREE.Color(0x24435a);
  private nightStrength = 0;
  private nightPreviewOverride?: number;
  private paused = false;
  private runningStarted = false;
  private destroyed = false;
  private animationFrame = 0;
  private elapsedSeconds = 0;
  private lastProgressAt = 0;

  // Relative camera offsets for smooth POV transitions without Z lag
  private currentRelCamY = 5.2;
  private currentRelCamZ = 10.5;
  private currentRelLookY = 1.15;
  private currentRelLookZ = -3.5;

  onPlayerState?: (state: string) => void;
  onCollect?: (event: CollectionEvent) => void;
  onProgress?: (distance: number) => void;
  onSessionTime?: (seconds: number) => void;
  onTurbo?: (secondsRemaining: number) => void;
  onSlowdown?: (secondsRemaining: number) => void;
  onBig?: (secondsRemaining: number) => void;
  onObstacleHit?: () => void;
  onObstacleRam?: () => void;

  private constructor(
    private readonly container: HTMLElement,
    petModelUrl: string,
  ) {
    this.world = new RAPIER.World({ x: 0, y: -18, z: 0 });
    this.player = new PlayerController(this.world, petModelUrl);
    this.track = new EndlessTrack(this.world);
    this.scene.add(this.player.object);
    this.scene.add(this.track.object);
    this.scene.add(this.environment.object);
    this.scene.add(this.collectibles.object);
    this.scene.add(this.obstacles.object);
    this.scene.add(this.turboEffects.object);
    this.scene.add(this.impactEffects.object);
    this.configureScene();
    container.appendChild(this.renderer.domElement);
    this.resizeObserver = new ResizeObserver(this.resize);
    this.resizeObserver.observe(container);
    window.addEventListener('resize', this.resize);
    window.visualViewport?.addEventListener('resize', this.resize);
    this.resize();
  }

  static async create(container: HTMLElement, petModelUrl: string): Promise<MotionGame> {
    await RAPIER.init();
    const game = new MotionGame(container, petModelUrl);
    try {
      await Promise.all([
        game.player.loadVisual(),
        game.track.loadVisuals(),
        game.environment.loadVisuals(),
        game.obstacles.loadVisuals(),
      ]);
      return game;
    } catch (error) {
      game.destroy();
      throw error;
    }
  }

  start(): void {
    if (this.destroyed || this.animationFrame) return;
    this.clock.start();
    this.animationFrame = requestAnimationFrame(this.animate);
  }

  beginRun(): void {
    if (this.destroyed || this.runningStarted) return;
    this.runningStarted = true;
    this.player.startRunning();
  }

  applyAction(action: ActionType): void {
    if (this.paused || !this.runningStarted) return;

    // Invert left/right controls during Frontal POV for natural screen-relative movement
    const s = globalDevSettings.settings;
    const isHeroPov = this.elapsedSeconds >= s.povStartTime && this.elapsedSeconds < (s.povStartTime + s.povDuration);
    let effectiveAction = action;

    if (isHeroPov) {
      if (action === 'LANE_LEFT') effectiveAction = 'LANE_RIGHT';
      else if (action === 'LANE_RIGHT') effectiveAction = 'LANE_LEFT';
      else if (action === 'LANE_LEFT_FAST') effectiveAction = 'LANE_RIGHT_FAST';
      else if (action === 'LANE_RIGHT_FAST') effectiveAction = 'LANE_LEFT_FAST';
    }

    this.player.applyAction(effectiveAction);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this.animationFrame);
    this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.resize);
    window.visualViewport?.removeEventListener('resize', this.resize);
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) material.dispose();
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.world.free();
  }

  activateTurbo(): void {
    this.player.activateTurbo();
  }

  activateCakePower(): void {
    this.player.activateCakePower();
  }

  toggleNightPreview(): void {
    this.nightPreviewOverride = this.nightPreviewOverride === 1 ? 0 : 1;
  }

  private configureScene(): void {
    this.scene.background = this.dayBackground.clone();
    this.scene.fog = new THREE.Fog(0x91d4d8, 50, 140); // Deep view distance fog
    this.camera.position.set(0, 6.15, 13.4);
    this.camera.lookAt(0, 3.05, -8.2);

    this.scene.add(this.hemisphereLight);
    this.keyLight.position.set(-4, 8, 5);
    this.keyLight.target = this.keyTarget;
    this.scene.add(this.keyLight, this.keyTarget);
    this.scene.add(...this.roadLights);

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
  }

  public onGameFps?: (fps: number) => void;
  private frameCount = 0;
  private fpsWindowStart = performance.now();

  private readonly animate = (): void => {
    if (this.destroyed) return;

    this.frameCount++;
    const now = performance.now();
    const elapsedFps = now - this.fpsWindowStart;
    if (elapsedFps >= 500) {
      const fps = Math.round((this.frameCount * 1000) / elapsedFps);
      this.frameCount = 0;
      this.fpsWindowStart = now;
      this.onGameFps?.(fps);
    }

    const delta = Math.min(this.clock.getDelta(), 1 / 20);
    if (this.paused) {
      this.renderer.render(this.scene, this.camera);
      this.animationFrame = requestAnimationFrame(this.animate);
      return;
    }
    if (!this.runningStarted) {
      this.world.timestep = delta;
      this.world.step();
      this.player.update(delta);
      const idlePosition = this.player.position;
      this.track.update(idlePosition.z);
      this.environment.update(idlePosition.z, 0, delta, this.nightStrength);
      this.updateCameraAndLight(idlePosition, 0, delta);
      this.onPlayerState?.(this.player.status);
      this.renderer.render(this.scene, this.camera);
      this.animationFrame = requestAnimationFrame(this.animate);
      return;
    }
    this.elapsedSeconds += delta;
    const elapsed = this.elapsedSeconds;
    this.onSessionTime?.(elapsed);
    this.updateDayNight(elapsed, delta);
    this.world.timestep = delta;
    this.world.step();
    this.player.update(delta);
    const playerPosition = this.player.position;
    this.track.update(playerPosition.z);
    this.environment.update(playerPosition.z, elapsed, delta, this.nightStrength);
    this.collectibles.update(
      playerPosition,
      elapsed,
      delta,
      this.player.coinVacuumRadius,
      (event) => {
        const isCoin = event.type === 'coin' || event.type === 'multi-coin';
        if (!(this.player.bigActive && isCoin)) this.player.celebrate();
        if (event.type === 'star') this.activateTurbo();
        if (event.type === 'cake') this.activateCakePower();
        this.onCollect?.(event);
      },
    );
    this.obstacles.update(
      playerPosition,
      elapsed,
      delta,
      this.player.bigActive,
      this.player.obstacleCollisionRadius,
      this.player.coinVacuumRadius,
      this.nightStrength,
      () => {
        this.player.hitObstacle();
        this.impactEffects.trigger();
        this.onObstacleHit?.();
      },
      () => {
        this.impactEffects.trigger();
        this.onObstacleRam?.();
      },
      (value) => {
        const event = this.collectibles.awardMultiCoin(value);
        if (!this.player.bigActive) this.player.celebrate();
        this.onCollect?.(event);
      },
    );
    this.turboEffects.update(playerPosition, elapsed, delta, this.player.turboActive);
    this.impactEffects.update(playerPosition, delta);
    this.updateTurboCamera(delta);
    this.onTurbo?.(this.player.turboSecondsRemaining);
    this.onSlowdown?.(this.player.slowdownSecondsRemaining);
    this.onBig?.(this.player.bigSecondsRemaining);
    this.updateCameraAndLight(playerPosition, elapsed, delta);
    this.onPlayerState?.(this.player.status);
    if (elapsed - this.lastProgressAt >= 0.2) {
      this.onProgress?.(Math.max(0, Math.floor(-playerPosition.z)));
      this.lastProgressAt = elapsed;
    }
    this.renderer.render(this.scene, this.camera);
    this.animationFrame = requestAnimationFrame(this.animate);
  };

  private updateCameraAndLight(
    playerPosition: THREE.Vector3,
    elapsedSeconds: number,
    deltaSeconds: number,
  ): void {
    const s = globalDevSettings.settings;
    const isHeroPov = elapsedSeconds >= s.povStartTime && elapsedSeconds < (s.povStartTime + s.povDuration);

    let targetRelCamY = s.normalPovHeight;
    let targetRelCamZ = s.normalPovZoom;
    let targetRelLookY = 1.15;
    let targetRelLookZ = -3.5;

    if (isHeroPov) {
      // Zoomed out Frontal Camera: Positioned 24m ahead, higher Y for clear obstacle reaction time
      targetRelCamY = s.heroPovHeight;
      targetRelCamZ = -s.heroPovZoom;
      targetRelLookY = 2.6;
      targetRelLookZ = 8.0;
    }

    // Damp relative offsets smoothly for cinematic POV transitions
    const dampSpeed = 0.65;
    this.currentRelCamY = THREE.MathUtils.damp(
      this.currentRelCamY,
      targetRelCamY,
      dampSpeed,
      deltaSeconds,
    );
    this.currentRelCamZ = THREE.MathUtils.damp(
      this.currentRelCamZ,
      targetRelCamZ,
      dampSpeed,
      deltaSeconds,
    );
    this.currentRelLookY = THREE.MathUtils.damp(
      this.currentRelLookY,
      targetRelLookY,
      dampSpeed,
      deltaSeconds,
    );
    this.currentRelLookZ = THREE.MathUtils.damp(
      this.currentRelLookZ,
      targetRelLookZ,
      dampSpeed,
      deltaSeconds,
    );

    // Absolute camera position locks Z directly to playerPosition.z -> ZERO lag in Z position!
    this.camera.position.set(0, this.currentRelCamY, playerPosition.z + this.currentRelCamZ);
    this.camera.lookAt(0, this.currentRelLookY, playerPosition.z + this.currentRelLookZ);

    // Adjust key light target position
    if (isHeroPov) {
      this.keyLight.position.set(4, 8, playerPosition.z - 5);
      this.keyTarget.position.set(0, 0, playerPosition.z + 3);
    } else {
      this.keyLight.position.set(-4, 8, playerPosition.z + 5);
      this.keyTarget.position.set(0, 0, playerPosition.z - 3);
    }
    this.keyTarget.updateMatrixWorld();
    this.roadLights[0]?.position.set(-4.8, 2.1, playerPosition.z - 5.5);
    this.roadLights[1]?.position.set(4.8, 2.1, playerPosition.z - 10.5);
  }

  private updateDayNight(elapsedSeconds: number, deltaSeconds: number): void {
    const s = globalDevSettings.settings;
    const totalCycle = s.nightStartTime + s.nightDuration;
    const cyclePosition = elapsedSeconds % Math.max(1, totalCycle);
    const cycleTarget = cyclePosition >= s.nightStartTime ? 1 : 0;
    const target = this.nightPreviewOverride ?? cycleTarget;
    this.nightStrength = THREE.MathUtils.damp(
      this.nightStrength,
      target,
      0.7,
      deltaSeconds,
    );

    const background = this.scene.background;
    if (background instanceof THREE.Color) {
      background.copy(this.dayBackground).lerp(this.nightBackground, this.nightStrength);
    }
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(this.dayFog).lerp(this.nightFog, this.nightStrength);
    }
    this.hemisphereLight.color
      .copy(this.daySkyLight)
      .lerp(this.nightSkyLight, this.nightStrength);
    this.hemisphereLight.groundColor
      .copy(this.dayGroundLight)
      .lerp(this.nightGroundLight, this.nightStrength);
    this.hemisphereLight.intensity = THREE.MathUtils.lerp(2.35, 1.18, this.nightStrength);
    this.keyLight.color
      .copy(this.dayKeyColor)
      .lerp(this.nightKeyColor, this.nightStrength);
    this.keyLight.intensity = THREE.MathUtils.lerp(2.4, 1.25, this.nightStrength);
    for (const light of this.roadLights) {
      light.intensity = this.nightStrength * 11;
    }
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(1.05, 0.98, this.nightStrength);
  }

  private updateTurboCamera(deltaSeconds: number): void {
    const targetFov = this.player.turboActive ? 58 : this.player.bigActive ? 54 : 50;
    const nextFov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, deltaSeconds);
    if (Math.abs(nextFov - this.camera.fov) < 0.001) return;
    this.camera.fov = nextFov;
    this.camera.updateProjectionMatrix();
  }

  private readonly resize = (): void => {
    const bounds = this.container.getBoundingClientRect();
    const width = Math.max(1, Math.round(bounds.width));
    const height = Math.max(1, Math.round(bounds.height));
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  };
}
