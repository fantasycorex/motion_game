import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { ActionType } from '@motion-game/shared-types';
import { PlayerController } from '../characters/player-controller.js';
import { CollectibleManager, type CollectionEvent } from './collectible-manager.js';
import { EndlessTrack } from './endless-track.js';

export class MotionGame {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true });
  private readonly world: RAPIER.World;
  private readonly player: PlayerController;
  private readonly track: EndlessTrack;
  private readonly collectibles = new CollectibleManager();
  private readonly clock = new THREE.Clock();
  private readonly keyLight = new THREE.DirectionalLight(0xffffff, 3.2);
  private readonly keyTarget = new THREE.Object3D();
  private lastProgressAt = 0;
  onPlayerState?: (state: string) => void;
  onCollect?: (event: CollectionEvent) => void;
  onProgress?: (distance: number) => void;

  private constructor(private readonly container: HTMLElement) {
    this.world = new RAPIER.World({ x: 0, y: -18, z: 0 });
    this.player = new PlayerController(this.world);
    this.track = new EndlessTrack(this.world);
    this.scene.add(this.player.object);
    this.scene.add(this.track.object);
    this.scene.add(this.collectibles.object);
    this.configureScene();
    container.appendChild(this.renderer.domElement);
    window.addEventListener('resize', this.resize);
    this.resize();
  }

  static async create(container: HTMLElement): Promise<MotionGame> {
    await RAPIER.init();
    return new MotionGame(container);
  }

  start(): void {
    this.clock.start();
    requestAnimationFrame(this.animate);
  }

  applyAction(action: ActionType): void {
    this.player.applyAction(action);
  }

  private configureScene(): void {
    this.scene.background = new THREE.Color(0x050b14);
    this.scene.fog = new THREE.Fog(0x050b14, 14, 34);
    this.camera.position.set(0, 5.2, 10.5);
    this.camera.lookAt(0, 1.2, 0);

    this.scene.add(new THREE.HemisphereLight(0x9fc8ff, 0x11182a, 2.2));
    this.keyLight.position.set(-4, 8, 5);
    this.keyLight.castShadow = true;
    this.scene.add(this.keyLight, this.keyTarget);
    this.keyLight.target = this.keyTarget;

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
  }

  private readonly animate = (): void => {
    const delta = Math.min(this.clock.getDelta(), 1 / 20);
    this.world.timestep = delta;
    this.world.step();
    this.player.update();
    const playerPosition = this.player.position;
    const elapsed = this.clock.elapsedTime;
    this.track.update(playerPosition.z);
    this.collectibles.update(playerPosition, elapsed, (event) => this.onCollect?.(event));
    this.updateCameraAndLight(playerPosition);
    this.onPlayerState?.(this.player.status);
    if (elapsed - this.lastProgressAt >= 0.2) {
      this.onProgress?.(Math.max(0, Math.floor(-playerPosition.z)));
      this.lastProgressAt = elapsed;
    }
    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame(this.animate);
  };

  private updateCameraAndLight(playerPosition: THREE.Vector3): void {
    this.camera.position.z = THREE.MathUtils.lerp(this.camera.position.z, playerPosition.z + 10.5, 0.12);
    this.camera.lookAt(0, 1.15, playerPosition.z - 3.5);
    this.keyLight.position.z = playerPosition.z + 5;
    this.keyTarget.position.set(0, 0, playerPosition.z - 3);
    this.keyTarget.updateMatrixWorld();
  }

  private readonly resize = (): void => {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  };
}
