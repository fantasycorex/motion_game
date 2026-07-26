import * as THREE from 'three';
import { globalDevSettings } from './dev-settings.js';

const LANE_POSITIONS = [-2.4, 0, 2.4] as const;
const COIN_COUNT = 24;
const STAR_SPAWN_MIN_SECONDS = 8;
const STAR_SPAWN_MAX_SECONDS = 15;
const CAKE_SPAWN_MIN_SECONDS = 20;
const CAKE_SPAWN_MAX_SECONDS = 32;

export type CollectibleType = 'coin' | 'star' | 'multi-coin' | 'cake';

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
  private readonly coins: Collectible[] = [];
  private readonly star: Collectible;
  private readonly cake: Collectible;
  private nextSpawnZ = -8;
  private nextStarSpawnAt = 0;
  private nextCakeSpawnAt = 0;
  private score = 0;
  private randomState = 0x5eed1234;

  private isObstacleAt?: (x: number, z: number) => boolean;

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

    for (let index = 0; index < COIN_COUNT; index += 1) {
      const mesh = new THREE.Mesh(coinGeometry, coinMaterial);
      mesh.castShadow = true;
      const item: Collectible = {
        object: mesh,
        type: 'coin',
        baseY: 1.05,
        phase: index * 0.63,
      };
      this.placeCoinAhead(item);
      this.coins.push(item);
      this.object.add(mesh);
    }

    const starMesh = new THREE.Mesh(starGeometry, starMaterial);
    starMesh.visible = false;
    starMesh.scale.setScalar(1.18);
    this.star = {
      object: starMesh,
      type: 'star',
      baseY: 1.75,
      phase: 0.4,
    };
    this.object.add(starMesh);
    this.scheduleNextStar(0);

    const cakeObject = createCake();
    cakeObject.visible = false;
    this.cake = {
      object: cakeObject,
      type: 'cake',
      baseY: 0.72,
      phase: 1.2,
    };
    this.object.add(cakeObject);
    this.scheduleNextCake(0);
  }

  setObstacleCheck(fn: (x: number, z: number) => boolean): void {
    this.isObstacleAt = fn;
  }

  update(
    playerPosition: THREE.Vector3,
    elapsedSeconds: number,
    deltaSeconds: number,
    coinVacuumRadius: number,
    onCollect: (event: CollectionEvent) => void,
  ): void {
    for (const item of this.coins) {
      item.object.rotation.y += 0.075;
      item.object.position.y = item.baseY + Math.sin(elapsedSeconds * 3 + item.phase) * 0.12;

      if (item.object.position.z > playerPosition.z + 9) {
        this.placeCoinAhead(item);
        continue;
      }

      const vacuumDistance = Math.hypot(
        item.object.position.x - playerPosition.x,
        item.object.position.z - playerPosition.z,
      );
      if (coinVacuumRadius > 0 && vacuumDistance < coinVacuumRadius) {
        const pull = 1 - Math.exp(-22 * deltaSeconds);
        item.object.position.x = THREE.MathUtils.lerp(item.object.position.x, playerPosition.x, pull);
        item.object.position.y = THREE.MathUtils.lerp(item.object.position.y, playerPosition.y + 0.9, pull);
        item.object.position.z = THREE.MathUtils.lerp(item.object.position.z, playerPosition.z, pull);
      }

      if (!this.isCollected(item, playerPosition, coinVacuumRadius)) continue;

      this.score += 1;
      onCollect({ type: 'coin', points: 1, score: this.score });
      this.placeCoinAhead(item);
    }

    if (!this.star.object.visible) {
      if (elapsedSeconds >= this.nextStarSpawnAt) this.spawnStar(playerPosition.z, elapsedSeconds);
    } else {
      this.star.object.rotation.y += 0.085;
      this.star.object.rotation.z = Math.sin(elapsedSeconds * 2.4 + this.star.phase) * 0.2;
      this.star.object.position.y =
        this.star.baseY + Math.sin(elapsedSeconds * 4 + this.star.phase) * 0.18;

      if (this.star.object.position.z > playerPosition.z + 9) {
        this.star.object.visible = false;
      } else if (this.isCollected(this.star, playerPosition)) {
        this.score += 3;
        onCollect({ type: 'star', points: 3, score: this.score });
        this.star.object.visible = false;
      }
    }

    if (!this.cake.object.visible) {
      if (elapsedSeconds >= this.nextCakeSpawnAt) this.spawnCake(playerPosition.z, elapsedSeconds);
    } else {
      this.cake.object.rotation.y += 0.045;
      this.cake.object.rotation.z =
        Math.sin(elapsedSeconds * 1.8 + this.cake.phase) * 0.06;
      this.cake.object.position.y =
        this.cake.baseY + Math.sin(elapsedSeconds * 3 + this.cake.phase) * 0.1;

      if (this.cake.object.position.z > playerPosition.z + 9) {
        this.cake.object.visible = false;
      } else if (this.isCollected(this.cake, playerPosition)) {
        this.score += 5;
        onCollect({ type: 'cake', points: 5, score: this.score });
        this.cake.object.visible = false;
      }
    }
  }

  awardMultiCoin(points: number): CollectionEvent {
    this.score += points;
    return { type: 'multi-coin', points, score: this.score };
  }

  private placeCoinAhead(item: Collectible): void {
    const rate = Math.max(0.1, globalDevSettings.settings.coinSpawnRate);
    this.nextSpawnZ -= (4.2 + this.random() * 3.8) / rate;
    let laneIndex = Math.floor(this.random() * LANE_POSITIONS.length);
    let posX = LANE_POSITIONS[laneIndex] ?? 0;

    // Check if obstacle occupies this position, if so try another lane or shift Z
    if (this.isObstacleAt?.(posX, this.nextSpawnZ)) {
      const altLanes = [0, 1, 2].filter((l) => l !== laneIndex);
      const altLane = altLanes[Math.floor(this.random() * altLanes.length)] ?? 0;
      const altX = LANE_POSITIONS[altLane] ?? 0;
      if (!this.isObstacleAt?.(altX, this.nextSpawnZ)) {
        posX = altX;
      } else {
        this.nextSpawnZ -= 3.5; // Offset Z to clear obstacle
      }
    }

    item.object.position.set(posX, item.baseY, this.nextSpawnZ);
  }

  private spawnStar(playerZ: number, elapsedSeconds: number): void {
    let laneIndex = Math.floor(this.random() * LANE_POSITIONS.length);
    // Spawn 48m to 78m ahead of player so star is viewable from a distance
    let targetZ = playerZ - 48 - this.random() * 30;
    let posX = LANE_POSITIONS[laneIndex] ?? 0;

    if (this.isObstacleAt?.(posX, targetZ)) {
      const altLanes = [0, 1, 2].filter((l) => l !== laneIndex);
      const altLane = altLanes[Math.floor(this.random() * altLanes.length)] ?? 0;
      posX = LANE_POSITIONS[altLane] ?? 0;
    }

    this.star.object.position.set(posX, this.star.baseY, targetZ);
    this.star.object.visible = true;
    this.scheduleNextStar(elapsedSeconds);
  }

  private scheduleNextStar(elapsedSeconds: number): void {
    const rate = Math.max(0.1, globalDevSettings.settings.starSpawnRate);
    const delay = THREE.MathUtils.lerp(
      STAR_SPAWN_MIN_SECONDS,
      STAR_SPAWN_MAX_SECONDS,
      this.random(),
    ) / rate;
    this.nextStarSpawnAt = elapsedSeconds + delay;
  }

  private spawnCake(playerZ: number, elapsedSeconds: number): void {
    let laneIndex = Math.floor(this.random() * LANE_POSITIONS.length);
    // Spawn 55m to 90m ahead of player so cake is viewable from a distance
    let targetZ = playerZ - 55 - this.random() * 35;
    let posX = LANE_POSITIONS[laneIndex] ?? 0;

    if (this.isObstacleAt?.(posX, targetZ)) {
      const altLanes = [0, 1, 2].filter((l) => l !== laneIndex);
      const altLane = altLanes[Math.floor(this.random() * altLanes.length)] ?? 0;
      posX = LANE_POSITIONS[altLane] ?? 0;
    }

    this.cake.object.position.set(posX, this.cake.baseY, targetZ);
    this.cake.object.visible = true;
    this.scheduleNextCake(elapsedSeconds);
  }

  private scheduleNextCake(elapsedSeconds: number): void {
    const delay = THREE.MathUtils.lerp(
      CAKE_SPAWN_MIN_SECONDS,
      CAKE_SPAWN_MAX_SECONDS,
      this.random(),
    );
    this.nextCakeSpawnAt = elapsedSeconds + delay;
  }

  private isCollected(item: Collectible, playerPosition: THREE.Vector3, coinVacuumRadius = 0): boolean {
    const playerCenterY = playerPosition.y + 0.9;
    const isMagnetActive = coinVacuumRadius > 0 && item.type === 'coin';
    const xRange = isMagnetActive ? 2.4 : 0.72;
    const zRange = isMagnetActive ? 2.4 : 0.8;
    const verticalRange = isMagnetActive ? 2.4 : item.type === 'star' ? 1.15 : item.type === 'cake' ? 1.1 : 0.95;

    return (
      Math.abs(item.object.position.x - playerPosition.x) < xRange &&
      Math.abs(item.object.position.z - playerPosition.z) < zRange &&
      Math.abs(item.object.position.y - playerCenterY) < verticalRange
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

function createCake(): THREE.Group {
  const cake = new THREE.Group();
  const baseMaterial = new THREE.MeshStandardMaterial({
    color: 0xf4b47d,
    roughness: 0.72,
  });
  const frostingMaterial = new THREE.MeshStandardMaterial({
    color: 0xff8fbd,
    emissive: 0x5a102e,
    emissiveIntensity: 0.24,
    roughness: 0.6,
  });
  const creamMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff4d8,
    roughness: 0.72,
  });
  const cherryMaterial = new THREE.MeshStandardMaterial({
    color: 0xff385f,
    emissive: 0x4c0714,
    emissiveIntensity: 0.36,
    roughness: 0.45,
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.52, 0.36, 16), baseMaterial);
  const frosting = new THREE.Mesh(
    new THREE.CylinderGeometry(0.51, 0.49, 0.2, 16),
    frostingMaterial,
  );
  frosting.position.y = 0.27;
  const cream = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.08, 6, 18), creamMaterial);
  cream.rotation.x = Math.PI / 2;
  cream.position.y = 0.4;
  const cherry = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), cherryMaterial);
  cherry.position.y = 0.55;
  cake.add(base, frosting, cream, cherry);
  return cake;
}
