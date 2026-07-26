import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { globalDevSettings } from './dev-settings.js';

const LANE_POSITIONS = [-2.4, 0, 2.4] as const;
const WAVE_COUNT = 10;
const MAX_DIFFICULTY_LEVEL = 5;
const ASSET_ROOT = '/assets/cars/Models/GLB%20format';

const OBSTACLE_DEFINITIONS = [
  { url: `${ASSET_ROOT}/box.glb`, scale: 1.02, sourceTop: 1, vehicle: false },
  { url: `${ASSET_ROOT}/cone.glb`, scale: 1.02, sourceTop: 1, vehicle: false },
  { url: `${ASSET_ROOT}/firetruck.glb`, scale: 0.72, sourceTop: 1.5, vehicle: true },
  { url: `${ASSET_ROOT}/police.glb`, scale: 0.72, sourceTop: 1.1, vehicle: true },
  { url: `${ASSET_ROOT}/ambulance.glb`, scale: 0.72, sourceTop: 1.6, vehicle: true },
  { url: `${ASSET_ROOT}/truck.glb`, scale: 0.72, sourceTop: 1.15, vehicle: true },
] as const;

const MULTI_COIN_GEOMETRY = new THREE.TorusGeometry(0.27, 0.085, 8, 18);
const MULTI_COIN_HALO_GEOMETRY = new THREE.TorusGeometry(0.5, 0.025, 6, 24);
const MULTI_COIN_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0xffca45,
  emissive: 0x6d3500,
  emissiveIntensity: 0.72,
  metalness: 0.75,
  roughness: 0.2,
});
const MULTI_COIN_HALO_MATERIAL = new THREE.MeshBasicMaterial({
  color: 0x8ffcff,
  transparent: true,
  opacity: 0.72,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});
const HEADLIGHT_GEOMETRY = new THREE.SphereGeometry(0.09, 8, 6);
const HEADLIGHT_MATERIAL = new THREE.MeshBasicMaterial({
  color: 0xfff2ad,
  transparent: true,
  opacity: 0,
  depthWrite: false,
});

export interface ObstacleSlot {
  object: THREE.Group;
  model: THREE.Object3D;
  multiCoin: THREE.Group;
  headlights: THREE.Group;
  clearHeight: number;
  active: boolean;
  collided: boolean;
  coinActive: boolean;
  coinValue: number;
  phase: number;
  ramming: boolean;
  ramDirection: -1 | 1;
  isVehicle: boolean;
  driveSpeed: number;
}

interface ObstacleWave {
  object: THREE.Group;
  slots: ObstacleSlot[];
}

export class ObstacleManager {
  readonly object = new THREE.Group();
  private readonly waves: ObstacleWave[] = [];
  private randomState = 0x0b57ac1e;

  async loadVisuals(): Promise<void> {
    const loader = new GLTFLoader();
    const loaded = await Promise.all(
      OBSTACLE_DEFINITIONS.map(async (definition) => ({
        definition,
        template: (await loader.loadAsync(definition.url)).scene,
      })),
    );

    for (const { template } of loaded) {
      template.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        child.castShadow = false;
        child.receiveShadow = false;
      });
    }

    let nextZ = -30;
    for (let waveIndex = 0; waveIndex < WAVE_COUNT; waveIndex += 1) {
      const waveObject = new THREE.Group();
      const slots: ObstacleSlot[] = [];

      for (let slotIndex = 0; slotIndex < 2; slotIndex += 1) {
        const loadedIndex = (waveIndex * 2 + slotIndex * 3) % loaded.length;
        const selected = loaded[loadedIndex] ?? loaded[0];
        if (!selected) continue;
        const { definition, template } = selected;
        const slotObject = new THREE.Group();
        const model = template.clone(true);
        model.scale.setScalar(definition.scale);
        model.position.y = definition.scale;
        const clearHeight = definition.scale * (1 + definition.sourceTop);
        const multiCoin = this.createMultiCoin();
        multiCoin.position.y = clearHeight + 0.72;
        const headlights = this.createHeadlights(definition.vehicle);
        slotObject.add(model, multiCoin, headlights);
        waveObject.add(slotObject);
        slots.push({
          object: slotObject,
          model,
          multiCoin,
          headlights,
          clearHeight,
          active: true,
          collided: false,
          coinActive: true,
          coinValue: 3,
          phase: waveIndex * 1.13 + slotIndex * 0.57,
          ramming: false,
          ramDirection: 1,
          isVehicle: definition.vehicle,
          driveSpeed: definition.vehicle ? 7.5 : 0,
        });
      }

      const wave = { object: waveObject, slots };
      this.placeWave(wave, nextZ, 0, true);
      nextZ -= this.spacingFor(0);
      this.waves.push(wave);
      this.object.add(waveObject);
    }
  }

  isPositionOccupied(x: number, z: number, marginZ = 3.2): boolean {
    for (const wave of this.waves) {
      const waveZ = wave.object.position.z;
      for (const slot of wave.slots) {
        if (!slot.active || slot.collided) continue;
        const slotWorldZ = waveZ + slot.object.position.z;
        const slotWorldX = slot.object.position.x;
        if (Math.abs(slotWorldX - x) < 0.9 && Math.abs(slotWorldZ - z) < marginZ) {
          return true;
        }
      }
    }
    return false;
  }

  update(
    playerPosition: THREE.Vector3,
    elapsedSeconds: number,
    deltaSeconds: number,
    bigActive: boolean,
    collisionRadius: number,
    vacuumRadius: number,
    nightStrength: number,
    onHit: () => void,
    onRam: () => void,
    onMultiCoin: (value: number) => void,
  ): void {
    if (this.waves.length === 0) return;
    HEADLIGHT_MATERIAL.opacity = nightStrength * 0.95;

    const s = globalDevSettings.settings;
    const povStart = s.povStartTime;
    const povEnd = povStart + s.povDuration;

    // Safety window: First 10 seconds of gameplay + 3.5s buffer before transition, transition duration, and 3.5s buffer after transition
    const isNoObstaclePhase =
      elapsedSeconds < 10.0 ||
      (elapsedSeconds >= povStart - 6.5 && elapsedSeconds <= povStart + 6.5) ||
      (elapsedSeconds >= povEnd - 6.5 && elapsedSeconds <= povEnd + 6.5);

    let farthestZ = Math.min(...this.waves.map((wave) => wave.object.position.z));
    for (const wave of this.waves) {
      if (wave.object.position.z > playerPosition.z + 14) {
        farthestZ -= this.spacingFor(elapsedSeconds);
        this.placeWave(wave, farthestZ, elapsedSeconds, isNoObstaclePhase);
      }

      for (const slot of wave.slots) {
        if (!slot.active) continue;
        slot.headlights.visible = nightStrength > 0.05 && !slot.ramming;

        // Vehicle Movement along Z axis towards player
        if (slot.isVehicle && !slot.ramming && !slot.collided) {
          slot.object.position.z += slot.driveSpeed * deltaSeconds;
        }

        if (slot.ramming) {
          slot.object.position.x += slot.ramDirection * deltaSeconds * 7.5;
          slot.model.rotation.z += slot.ramDirection * deltaSeconds * 5.5;
          slot.model.rotation.y += deltaSeconds * 3.2;
        }

        slot.multiCoin.rotation.y += 0.07;
        slot.multiCoin.rotation.z = Math.sin(elapsedSeconds * 2.2 + slot.phase) * 0.09;
        slot.multiCoin.position.y =
          slot.clearHeight + 0.72 + Math.sin(elapsedSeconds * 3.6 + slot.phase) * 0.13;

        const slotWorldZ = wave.object.position.z + slot.object.position.z;
        const slotWorldX = slot.object.position.x;
        const distanceZ = Math.abs(slotWorldZ - playerPosition.z);
        const distanceX = Math.abs(slotWorldX - playerPosition.x);

        if (
          !slot.collided &&
          distanceZ < 0.95 &&
          distanceX < collisionRadius &&
          playerPosition.y < slot.clearHeight - 0.04
        ) {
          slot.collided = true;
          if (bigActive) {
            slot.ramming = true;
            slot.ramDirection = slotWorldX < playerPosition.x ? -1 : 1;
            onRam();
          } else {
            onHit();
          }
        }

        if (!slot.coinActive) continue;
        if (bigActive && distanceZ < vacuumRadius && distanceX < vacuumRadius) {
          slot.coinActive = false;
          slot.multiCoin.visible = false;
          onMultiCoin(slot.coinValue);
          continue;
        }
        const jumpedOver =
          distanceZ < 1.45 &&
          distanceX < 1.05 &&
          playerPosition.y >= slot.clearHeight - 0.04;
        if (jumpedOver) {
          slot.coinActive = false;
          slot.multiCoin.visible = false;
          onMultiCoin(slot.coinValue);
          continue;
        }
        if (distanceZ >= 0.9 || distanceX >= 0.76) continue;
        const playerCenterY = playerPosition.y + 0.9;
        if (Math.abs(slot.multiCoin.position.y - playerCenterY) >= 0.88) continue;
        slot.coinActive = false;
        slot.multiCoin.visible = false;
        onMultiCoin(slot.coinValue);
      }
    }
  }

  private placeWave(
    wave: ObstacleWave,
    z: number,
    elapsedSeconds: number,
    clearTrack = false,
  ): void {
    const difficulty = Math.min(
      MAX_DIFFICULTY_LEVEL,
      Math.floor(elapsedSeconds / 60),
    );
    const doubleChance = 0.12 + difficulty * 0.08;
    const activeCount = clearTrack ? 0 : this.random() < doubleChance ? 2 : 1;
    const firstLane = Math.floor(this.random() * LANE_POSITIONS.length);
    const remainingLanes = [0, 1, 2].filter((lane) => lane !== firstLane);
    const secondLane = remainingLanes[Math.floor(this.random() * remainingLanes.length)] ?? 1;

    wave.object.position.z = z;
    for (let index = 0; index < wave.slots.length; index += 1) {
      const slot = wave.slots[index];
      if (!slot) continue;
      slot.active = index < activeCount;
      slot.object.visible = slot.active;
      const laneIndex = index === 0 ? firstLane : secondLane;
      let selectedX = LANE_POSITIONS[laneIndex] ?? 0;
      if (slot.isVehicle) {
        slot.model.rotation.y = 0; // Front bumper & headlights face player as vehicle drives forward towards them
        slot.driveSpeed = 6.0 + this.random() * 5.0;

        // Check if a stationary obstacle exists ahead on this lane
        if (this.hasStationaryObstacleAhead(selectedX, z)) {
          const clearLaneIdx = [0, 1, 2].find(
            (lIdx) => !this.hasStationaryObstacleAhead(LANE_POSITIONS[lIdx] ?? 0, z),
          );
          if (clearLaneIdx !== undefined) {
            selectedX = LANE_POSITIONS[clearLaneIdx] ?? selectedX;
          } else {
            slot.driveSpeed = 0; // Freeze drive speed if path blocked by stationary box/cone
          }
        }
      } else {
        slot.model.rotation.y = this.random() < 0.5 ? 0 : Math.PI;
        slot.driveSpeed = 0;
      }
      slot.object.position.set(selectedX, 0, 0); // Reset local Z
      slot.headlights.rotation.y = slot.model.rotation.y;
      slot.model.rotation.z = 0;
      slot.collided = false;
      slot.ramming = false;
      slot.ramDirection = 1;

      // Multi-coin spawn rate from dev settings
      const hasMultiCoin = this.random() < globalDevSettings.settings.multiCoinChance;
      slot.coinActive = hasMultiCoin;
      slot.coinValue = 3 + Math.floor(this.random() * 8);
      slot.multiCoin.visible = hasMultiCoin;
    }
  }

  private hasStationaryObstacleAhead(laneX: number, waveZ: number, lookAheadZ = 45): boolean {
    for (const wave of this.waves) {
      const wZ = wave.object.position.z;
      if (wZ > waveZ && wZ < waveZ + lookAheadZ) {
        for (const slot of wave.slots) {
          if (slot.active && !slot.isVehicle && Math.abs(slot.object.position.x - laneX) < 0.9) {
            return true;
          }
        }
      }
    }
    return false;
  }

  private spacingFor(elapsedSeconds: number): number {
    const difficulty = Math.min(
      MAX_DIFFICULTY_LEVEL,
      Math.floor(elapsedSeconds / 60),
    );
    const baseSpacing = 34 - difficulty * 3.2 + this.random() * 5;
    const rate = Math.max(0.2, globalDevSettings.settings.obstacleSpawnRate);
    return baseSpacing / rate;
  }

  private createMultiCoin(): THREE.Group {
    const group = new THREE.Group();
    for (let index = 0; index < 3; index += 1) {
      const coin = new THREE.Mesh(MULTI_COIN_GEOMETRY, MULTI_COIN_MATERIAL);
      coin.position.set((index - 1) * 0.34, Math.abs(index - 1) * -0.1, index * 0.025);
      coin.scale.setScalar(index === 1 ? 1.05 : 0.78);
      group.add(coin);
    }
    const halo = new THREE.Mesh(MULTI_COIN_HALO_GEOMETRY, MULTI_COIN_HALO_MATERIAL);
    halo.rotation.z = Math.PI / 2;
    group.add(halo);
    return group;
  }

  private createHeadlights(enabled: boolean): THREE.Group {
    const group = new THREE.Group();
    if (!enabled) return group;
    for (const x of [-0.42, 0.42]) {
      const bulb = new THREE.Mesh(HEADLIGHT_GEOMETRY, HEADLIGHT_MATERIAL);
      bulb.position.set(x, 0.55, -1.08);
      group.add(bulb);
    }
    group.visible = false;
    return group;
  }

  private random(): number {
    this.randomState = (1664525 * this.randomState + 1013904223) >>> 0;
    return this.randomState / 0x1_0000_0000;
  }
}
