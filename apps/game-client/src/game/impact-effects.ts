import * as THREE from 'three';

const IMPACT_DURATION_SECONDS = 0.82;
const SHARD_COUNT = 12;

export class ImpactEffects {
  readonly object = new THREE.Group();
  private readonly ringMaterial = new THREE.MeshBasicMaterial({
    color: 0xffb05f,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  private readonly shardMaterial = new THREE.MeshBasicMaterial({
    color: 0xffef83,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  private readonly ring: THREE.Mesh;
  private readonly shards: THREE.InstancedMesh;
  private readonly directions: THREE.Vector3[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly quaternion = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly position = new THREE.Vector3();
  private remaining = 0;

  constructor() {
    this.ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.055, 6, 28),
      this.ringMaterial,
    );
    this.ring.rotation.x = Math.PI / 2;
    this.object.add(this.ring);

    this.shards = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.11, 0),
      this.shardMaterial,
      SHARD_COUNT,
    );
    this.object.add(this.shards);

    for (let index = 0; index < SHARD_COUNT; index += 1) {
      const angle = (index / SHARD_COUNT) * Math.PI * 2;
      this.directions.push(
        new THREE.Vector3(
          Math.cos(angle),
          0.25 + (index % 3) * 0.28,
          Math.sin(angle) * 0.7,
        ).normalize(),
      );
    }
    this.object.visible = false;
  }

  trigger(): void {
    this.remaining = IMPACT_DURATION_SECONDS;
    this.object.visible = true;
  }

  update(playerPosition: THREE.Vector3, deltaSeconds: number): void {
    if (this.remaining <= 0) {
      this.object.visible = false;
      return;
    }

    this.remaining = Math.max(0, this.remaining - deltaSeconds);
    const progress = 1 - this.remaining / IMPACT_DURATION_SECONDS;
    const fade = Math.pow(1 - progress, 1.7);
    this.object.position.set(playerPosition.x, playerPosition.y + 0.9, playerPosition.z);
    this.object.rotation.y += deltaSeconds * 4;
    this.ring.scale.setScalar(0.55 + progress * 2.5);
    this.ringMaterial.opacity = fade * 0.9;
    this.shardMaterial.opacity = fade;

    for (let index = 0; index < this.directions.length; index += 1) {
      const direction = this.directions[index];
      if (!direction) continue;
      this.position.copy(direction).multiplyScalar(0.25 + progress * 1.85);
      this.scale.setScalar(0.45 + fade * (index % 2 === 0 ? 1.2 : 0.8));
      this.matrix.compose(this.position, this.quaternion, this.scale);
      this.shards.setMatrixAt(index, this.matrix);
    }
    this.shards.instanceMatrix.needsUpdate = true;
  }
}
