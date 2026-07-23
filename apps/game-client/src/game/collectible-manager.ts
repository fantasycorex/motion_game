import * as THREE from 'three';

const LANE_POSITIONS = [-2.4, 0, 2.4] as const;
const COLLECTIBLE_COUNT = 24;

type CollectibleType = 'coin' | 'star';

interface Collectible {
  object: THREE.Object3D;
  type: CollectibleType;
  baseY: number;
  phase: number;
}

export interface CollectionEvent {
  type: CollectibleType;
  points: number;
  score: number;
}

export class CollectibleManager {
  readonly object = new THREE.Group();
  private readonly items: Collectible[] = [];
  private nextSpawnZ = -8;
  private score = 0;
  private randomState = 0x5eed1234;

  constructor() {
    const coinGeometry = new THREE.TorusGeometry(0.34, 0.1, 8, 20);
    const coinMaterial = new THREE.MeshStandardMaterial({
      color: 0xffca45,
      emissive: 0x422600,
      emissiveIntensity: 0.45,
      metalness: 0.72,
      roughness: 0.25,
    });
    const starGeometry = createStarGeometry();
    const starMaterial = new THREE.MeshStandardMaterial({
      color: 0x8af2ff,
      emissive: 0x124b63,
      emissiveIntensity: 0.8,
      metalness: 0.25,
      roughness: 0.3,
      side: THREE.DoubleSide,
    });

    for (let index = 0; index < COLLECTIBLE_COUNT; index += 1) {
      const type: CollectibleType = index % 5 === 4 ? 'star' : 'coin';
      const mesh = new THREE.Mesh(
        type === 'coin' ? coinGeometry : starGeometry,
        type === 'coin' ? coinMaterial : starMaterial,
      );
      mesh.castShadow = true;
      const item: Collectible = {
        object: mesh,
        type,
        baseY: type === 'star' ? 1.75 : 1.05,
        phase: index * 0.63,
      };
      this.placeAhead(item);
      this.items.push(item);
      this.object.add(mesh);
    }
  }

  update(
    playerPosition: THREE.Vector3,
    elapsedSeconds: number,
    onCollect: (event: CollectionEvent) => void,
  ): void {
    for (const item of this.items) {
      item.object.rotation.y += item.type === 'coin' ? 0.075 : 0.045;
      item.object.rotation.z = item.type === 'star' ? Math.sin(elapsedSeconds * 1.8 + item.phase) * 0.18 : 0;
      item.object.position.y = item.baseY + Math.sin(elapsedSeconds * 3 + item.phase) * 0.12;

      if (item.object.position.z > playerPosition.z + 9) {
        this.placeAhead(item);
        continue;
      }

      const playerCenterY = playerPosition.y + 0.9;
      const closeEnough =
        Math.abs(item.object.position.x - playerPosition.x) < 0.72 &&
        Math.abs(item.object.position.z - playerPosition.z) < 0.8 &&
        Math.abs(item.object.position.y - playerCenterY) < 0.95;
      if (!closeEnough) continue;

      const points = item.type === 'star' ? 3 : 1;
      this.score += points;
      onCollect({ type: item.type, points, score: this.score });
      this.placeAhead(item);
    }
  }

  private placeAhead(item: Collectible): void {
    this.nextSpawnZ -= 4.2 + this.random() * 3.8;
    const laneIndex = Math.floor(this.random() * LANE_POSITIONS.length);
    item.object.position.set(
      LANE_POSITIONS[laneIndex] ?? 0,
      item.baseY,
      this.nextSpawnZ,
    );
  }

  private random(): number {
    this.randomState = (1664525 * this.randomState + 1013904223) >>> 0;
    return this.randomState / 0x1_0000_0000;
  }
}

function createStarGeometry(): THREE.ShapeGeometry {
  const shape = new THREE.Shape();
  for (let point = 0; point < 10; point += 1) {
    const radius = point % 2 === 0 ? 0.48 : 0.22;
    const angle = -Math.PI / 2 + (point * Math.PI) / 5;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (point === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}
