import * as THREE from 'three';

const STREAK_COUNT = 32;

interface Streak {
  x: number;
  y: number;
  z: number;
  length: number;
  speed: number;
}

export class TurboEffects {
  readonly object = new THREE.Group();
  private readonly streaks: Streak[] = [];
  private readonly streakMesh: THREE.InstancedMesh;
  private readonly streakMaterial = new THREE.MeshBasicMaterial({
    color: 0x8ffcff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  private readonly aura = new THREE.Group();
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly quaternion = new THREE.Quaternion();
  private strength = 0;
  private randomState = 0x7ab05eed;

  constructor() {
    const streakGeometry = new THREE.BoxGeometry(0.035, 0.035, 1);
    this.streakMesh = new THREE.InstancedMesh(streakGeometry, this.streakMaterial, STREAK_COUNT);
    this.streakMesh.frustumCulled = false;
    this.object.add(this.streakMesh);

    const ringMaterial = new THREE.MeshBasicMaterial({
      color: 0x7df9ff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    for (let index = 0; index < 3; index += 1) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.72 + index * 0.16, 0.025, 6, 24),
        ringMaterial,
      );
      ring.position.z = 0.25 + index * 0.12;
      ring.rotation.z = index * 0.7;
      this.aura.add(ring);
    }
    this.object.add(this.aura);

    for (let index = 0; index < STREAK_COUNT; index += 1) {
      this.streaks.push(this.createStreak(-52 + this.random() * 62));
    }
    this.object.visible = false;
  }

  update(
    playerPosition: THREE.Vector3,
    elapsedSeconds: number,
    deltaSeconds: number,
    active: boolean,
  ): void {
    this.strength = THREE.MathUtils.damp(this.strength, active ? 1 : 0, active ? 11 : 5, deltaSeconds);
    this.object.visible = this.strength > 0.015;
    if (!this.object.visible) return;

    this.object.position.z = playerPosition.z;
    this.streakMaterial.opacity = this.strength * 0.82;

    for (let index = 0; index < this.streaks.length; index += 1) {
      const streak = this.streaks[index];
      if (!streak) continue;
      streak.z += deltaSeconds * streak.speed * (0.45 + this.strength);
      if (streak.z > 11) Object.assign(streak, this.createStreak(-52 - this.random() * 14));
      this.position.set(streak.x, streak.y, streak.z);
      this.scale.set(1, 1, streak.length * (0.55 + this.strength));
      this.matrix.compose(this.position, this.quaternion, this.scale);
      this.streakMesh.setMatrixAt(index, this.matrix);
    }
    this.streakMesh.instanceMatrix.needsUpdate = true;

    this.aura.position.set(playerPosition.x, playerPosition.y + 0.92, 0);
    const pulse = 1 + Math.sin(elapsedSeconds * 14) * 0.09;
    this.aura.scale.setScalar(this.strength * pulse);
    this.aura.rotation.z = elapsedSeconds * 2.8;
  }

  private createStreak(z: number): Streak {
    return {
      x: -7.5 + this.random() * 15,
      y: 0.25 + this.random() * 5.5,
      z,
      length: 2.5 + this.random() * 5.5,
      speed: 21 + this.random() * 18,
    };
  }

  private random(): number {
    this.randomState = (1664525 * this.randomState + 1013904223) >>> 0;
    return this.randomState / 0x1_0000_0000;
  }
}
