import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { ActionType } from '@motion-game/shared-types';

const LANE_POSITIONS = [-2.4, 0, 2.4] as const;
const FORWARD_SPEED = 3.6;

export class PlayerController {
  readonly object = new THREE.Group();
  private readonly body: RAPIER.RigidBody;
  private readonly collider: RAPIER.Collider;
  private readonly capsule: THREE.Mesh;
  private laneIndex = 1;
  private crouching = false;

  constructor(world: RAPIER.World) {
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
    }
  }

  update(): void {
    const translation = this.body.translation();
    const velocity = this.body.linvel();
    const targetX = LANE_POSITIONS[this.laneIndex] ?? 0;
    const desiredXVelocity = THREE.MathUtils.clamp((targetX - translation.x) * 8, -10, 10);
    this.body.setLinvel({ x: desiredXVelocity, y: velocity.y, z: -FORWARD_SPEED }, true);
    this.object.position.set(translation.x, translation.y, translation.z);
  }

  get status(): string {
    return `${this.crouching ? 'crouching' : this.isGrounded() ? 'standing' : 'airborne'} · lane ${this.laneIndex + 1}`;
  }

  get position(): THREE.Vector3 {
    return this.object.position;
  }

  private jump(): void {
    if (!this.isGrounded() || this.crouching) return;
    const velocity = this.body.linvel();
    this.body.setLinvel({ x: velocity.x, y: 7.2, z: -FORWARD_SPEED }, true);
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
}
