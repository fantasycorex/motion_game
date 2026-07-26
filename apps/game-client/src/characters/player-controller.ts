import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { ActionType } from '@motion-game/shared-types';
import { globalDevSettings } from '../game/dev-settings.js';

const LANE_POSITIONS = [-2.4, 0, 2.4] as const;
const FORWARD_SPEED = 7.2;
const SLOWDOWN_MULTIPLIER = 0.5;
const SLOWDOWN_DURATION_SECONDS = 1.5;
const HIT_SPIN_DURATION_SECONDS = 0.9;
const BIG_VISUAL_SCALE = 2.15;
const BIG_COIN_VACUUM_RADIUS = 6;
const JUMP_VELOCITY = 11.4;
const DANCE_TIME_SCALE = 0.62;

export class PlayerController {
  readonly object = new THREE.Group();
  private readonly body: RAPIER.RigidBody;
  private readonly collider: RAPIER.Collider;
  private readonly capsule: THREE.Mesh;
  private readonly visual = new THREE.Group();
  private readonly animationActions = new Map<string, THREE.AnimationAction>();
  private mixer?: THREE.AnimationMixer;
  private activeAction?: THREE.AnimationAction;
  private laneIndex = 1;
  private crouching = false;
  private running = false;
  private reactionRemaining = 0;
  private turboRemaining = 0;
  private slowdownRemaining = 0;
  private bigRemaining = 0;
  private hitSpinElapsed = HIT_SPIN_DURATION_SECONDS;
  private currentSpeedMultiplier = 0;

  constructor(
    world: RAPIER.World,
    private readonly modelUrl: string,
  ) {
    const material = new THREE.MeshStandardMaterial({
      color: 0x57e7cb,
      roughness: 0.38,
      metalness: 0.08,
      emissive: 0x071b1b,
    });
    this.capsule = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1, 8, 16), material);
    this.capsule.castShadow = true;
    this.capsule.position.y = 0.92;
    this.object.add(this.capsule);
    this.object.add(this.visual);

    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(0, 0.02, 0)
        .setLinearDamping(0.8)
        .enabledRotations(false, false, false)
        .enabledTranslations(true, true, true)
        .setCanSleep(false),
    );
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(0.5, 0.42)
        .setTranslation(0, 0.92, 0)
        .setFriction(0.3)
        .setRestitution(0),
      this.body,
    );
  }

  async loadVisual(): Promise<void> {
    try {
      const gltf = await new GLTFLoader().loadAsync(this.modelUrl);
      const model = gltf.scene;
      model.rotation.y = Math.PI;
      model.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        child.castShadow = false;
        child.receiveShadow = true;
      });
      this.visual.add(model);
      this.mixer = new THREE.AnimationMixer(model);
      for (const clip of gltf.animations) {
        this.animationActions.set(clip.name, this.mixer.clipAction(clip));
      }
      this.capsule.visible = false;
      this.playAnimation('idle');
    } catch (error) {
      console.warn(`Could not load player model ${this.modelUrl}; using capsule fallback.`, error);
    }
  }

  private runningElapsed = 0;

  startRunning(): void {
    if (this.running) return;
    this.running = true;
    this.runningElapsed = 0;
    this.playAnimation('run');
  }

  celebrate(): void {
    this.playReaction('gesture-positive');
  }

  activateTurbo(): void {
    this.turboRemaining = globalDevSettings.settings.turboDuration;
    if (this.bigActive) this.playAnimation('run');
  }

  activateCakePower(): void {
    this.bigRemaining = globalDevSettings.settings.bigDuration;
    this.slowdownRemaining = 0;
    this.playAnimation(this.turboActive ? 'run' : this.defaultAnimation);
  }

  hitObstacle(): void {
    if (this.bigActive) return;
    this.slowdownRemaining = SLOWDOWN_DURATION_SECONDS;
    this.hitSpinElapsed = 0;
    this.playReaction('gesture-negative');
  }

  applyAction(action: ActionType): void {
    switch (action) {
      case 'JUMP':
        this.jump();
        break;
      case 'CROUCH_START':
        this.setCrouching(true);
        break;
      case 'CROUCH_END':
        this.setCrouching(false);
        break;
      case 'LANE_LEFT':
        this.laneIndex = Math.max(0, this.laneIndex - 1);
        break;
      case 'LANE_RIGHT':
        this.laneIndex = Math.min(LANE_POSITIONS.length - 1, this.laneIndex + 1);
        break;
      case 'LANE_LEFT_FAST':
        this.laneIndex = 0;
        break;
      case 'LANE_RIGHT_FAST':
        this.laneIndex = LANE_POSITIONS.length - 1;
        break;
    }
  }

  update(deltaSeconds: number): void {
    const wasBig = this.bigActive;
    const wasTurbo = this.turboActive;
    this.turboRemaining = Math.max(0, this.turboRemaining - deltaSeconds);
    this.slowdownRemaining = Math.max(0, this.slowdownRemaining - deltaSeconds);
    this.bigRemaining = Math.max(0, this.bigRemaining - deltaSeconds);
    if (this.running) this.runningElapsed += deltaSeconds;
    const speedRamp = this.running
      ? THREE.MathUtils.lerp(0.2, 1.0, THREE.MathUtils.smoothstep(this.runningElapsed, 0, 4.0))
      : 0;
    const runningMultiplier = speedRamp;
    const s = globalDevSettings.settings;
    const baseSpeed = this.turboActive ? s.turboSpeed : s.normalRunSpeed;
    const targetSpeedMultiplier =
      runningMultiplier *
      (this.slowdownActive ? SLOWDOWN_MULTIPLIER : 1);
    this.currentSpeedMultiplier = THREE.MathUtils.damp(
      this.currentSpeedMultiplier,
      targetSpeedMultiplier,
      this.slowdownActive ? 10 : 4.5,
      deltaSeconds,
    );
    const translation = this.body.translation();
    const velocity = this.body.linvel();
    const targetX = LANE_POSITIONS[this.laneIndex] ?? 0;
    const laneError = targetX - translation.x;
    // Snap to target when very close to eliminate the floaty exponential tail.
    const desiredXVelocity = Math.abs(laneError) < 0.08
      ? laneError / Math.max(deltaSeconds, 1 / 120)
      : THREE.MathUtils.clamp(laneError * 14, -16, 16);
    const calculatedZSpeed = baseSpeed * this.currentSpeedMultiplier;
    this.body.setLinvel({ x: desiredXVelocity, y: velocity.y, z: -calculatedZSpeed }, true);
    this.object.position.set(translation.x, translation.y, translation.z);

    const spinProgress = Math.min(1, this.hitSpinElapsed / HIT_SPIN_DURATION_SECONDS);
    const spinEase = 1 - Math.pow(1 - spinProgress, 4);
    const hitWobble = spinProgress < 1
      ? Math.sin(spinProgress * Math.PI * 7) * (1 - spinProgress) * 0.22
      : 0;
    const targetTilt =
      THREE.MathUtils.clamp(-desiredXVelocity * 0.025, -0.28, 0.28) + hitWobble;
    this.visual.rotation.z = THREE.MathUtils.damp(this.visual.rotation.z, targetTilt, 18, deltaSeconds);
    this.visual.rotation.y = spinProgress < 1 ? Math.PI * 4 * spinEase : 0;
    const bigScale = this.bigActive ? BIG_VISUAL_SCALE : 1;
    this.visual.scale.x = THREE.MathUtils.damp(this.visual.scale.x, bigScale, 4.5, deltaSeconds);
    this.visual.scale.z = THREE.MathUtils.damp(this.visual.scale.z, bigScale, 4.5, deltaSeconds);
    const targetScaleY = bigScale * (this.crouching ? 0.65 : 1);
    this.visual.scale.y = THREE.MathUtils.damp(this.visual.scale.y, targetScaleY, 14, deltaSeconds);
    const targetVisualY =
      (this.crouching ? -0.05 : 0) +
      (spinProgress < 1 ? Math.sin(spinProgress * Math.PI) * 0.13 : 0);
    this.visual.position.y = THREE.MathUtils.damp(this.visual.position.y, targetVisualY, 14, deltaSeconds);
    this.hitSpinElapsed = Math.min(
      HIT_SPIN_DURATION_SECONDS,
      this.hitSpinElapsed + deltaSeconds,
    );

    if (this.mixer) {
      this.mixer.timeScale =
        this.activeAction?.getClip().name === 'dance' && this.bigActive
          ? DANCE_TIME_SCALE
          : THREE.MathUtils.clamp(this.currentSpeedMultiplier, 0.62, 1.7);
      this.mixer.update(deltaSeconds);
    }
    if (this.reactionRemaining > 0) {
      this.reactionRemaining -= deltaSeconds;
      if (this.reactionRemaining <= 0) this.playAnimation(this.defaultAnimation);
    } else if (wasBig && !this.bigActive) {
      this.playAnimation(this.defaultAnimation);
    } else if (wasTurbo && !this.turboActive && this.bigActive) {
      this.playAnimation(this.defaultAnimation);
    }
  }

  get status(): string {
    const movement = this.crouching ? 'crouching' : this.isGrounded() ? 'standing' : 'airborne';
    return `${movement} · lane ${this.laneIndex + 1}${this.turboActive ? ' · TURBO' : ''}${this.bigActive ? ' · BIG' : ''}${this.slowdownActive ? ' · STUMBLED' : ''}`;
  }

  get position(): THREE.Vector3 {
    return this.object.position;
  }

  get turboActive(): boolean {
    return this.turboRemaining > 0;
  }

  get turboSecondsRemaining(): number {
    return this.turboRemaining;
  }

  get slowdownActive(): boolean {
    return this.slowdownRemaining > 0;
  }

  get slowdownSecondsRemaining(): number {
    return this.slowdownRemaining;
  }

  get bigActive(): boolean {
    return this.bigRemaining > 0;
  }

  get bigSecondsRemaining(): number {
    return this.bigRemaining;
  }

  get obstacleCollisionRadius(): number {
    return this.bigActive ? 2.95 : 0.82;
  }

  get coinVacuumRadius(): number {
    return this.bigActive ? BIG_COIN_VACUUM_RADIUS : 0;
  }

  get speedMultiplier(): number {
    return this.currentSpeedMultiplier;
  }

  private get forwardSpeed(): number {
    return FORWARD_SPEED * this.speedMultiplier;
  }

  private jump(): void {
    if (!this.isGrounded() || this.crouching) return;
    const velocity = this.body.linvel();
    this.body.setLinvel({ x: velocity.x, y: JUMP_VELOCITY, z: -this.forwardSpeed }, true);
  }

  private isGrounded(): boolean {
    return this.body.translation().y < 0.1 && Math.abs(this.body.linvel().y) < 0.35;
  }

  private setCrouching(crouching: boolean): void {
    if (this.crouching === crouching) return;
    this.crouching = crouching;
    this.collider.setHalfHeight(crouching ? 0.2 : 0.5);
    this.collider.setTranslationWrtParent({ x: 0, y: crouching ? 0.62 : 0.92, z: 0 });
    this.capsule.scale.y = crouching ? 0.65 : 1;
    this.capsule.position.y = crouching ? 0.62 : 0.92;
  }

  private playReaction(name: string): void {
    const action = this.animationActions.get(name);
    if (!action) return;
    const clip = action.getClip();
    this.reactionRemaining = clip.duration;
    this.playAnimation(name, true);
  }

  private get defaultAnimation(): string {
    if (this.bigActive && !this.turboActive && this.animationActions.has('dance')) return 'dance';
    return this.running ? 'run' : 'idle';
  }

  private playAnimation(name: string, once = false): void {
    const next = this.animationActions.get(name);
    if (!next || next === this.activeAction) return;
    next.reset();
    next.enabled = true;
    next.clampWhenFinished = once;
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    next.play();
    this.activeAction?.crossFadeTo(next, 0.12, false);
    this.activeAction = next;
  }
}
