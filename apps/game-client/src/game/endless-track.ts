import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const CHUNK_LENGTH = 28.8;
const CHUNK_COUNT = 14;
const ROAD_WIDTH = 9;
const SOURCE_TILE_SIZE = 3;
const SOURCE_TILE_HEIGHT = 0.6;
const LANE_DIVIDERS = [-1.2, 1.2] as const;
const ROAD_ASSET_URL = '/assets/road-tiles/Models/gLTF/roadTile_034.gltf';

export class EndlessTrack {
  readonly object = new THREE.Group();
  private readonly chunks: THREE.Group[] = [];

  constructor(world: RAPIER.World) {
    // Long invisible physics floor. Road chunks recycle forever above it.
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(ROAD_WIDTH / 2, 0.1, 5000).setTranslation(0, -0.1, -4992),
    );
  }

  async loadVisuals(): Promise<void> {
    const gltf = await new GLTFLoader().loadAsync(ROAD_ASSET_URL);
    const roadTemplate = gltf.scene;
    roadTemplate.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.castShadow = false;
      child.receiveShadow = false;
      if (child.material instanceof THREE.MeshStandardMaterial && child.material.name === 'Asphalt') {
        const asphalt = child.material.clone();
        asphalt.color.setHex(0x59617a);
        asphalt.roughness = 0.86;
        child.material = asphalt;
      }
    });

    // Spawn 3 chunks behind player (+86.4m) and 11 chunks ahead (-316.8m)
    for (let index = 0; index < CHUNK_COUNT; index += 1) {
      const chunk = this.createChunk(roadTemplate);
      chunk.position.z = 86.4 - index * CHUNK_LENGTH;
      this.chunks.push(chunk);
      this.object.add(chunk);
    }
  }

  update(playerZ: number): void {
    if (this.chunks.length === 0) return;
    let farthestZ = Math.min(...this.chunks.map((chunk) => chunk.position.z));
    for (const chunk of this.chunks) {
      if (chunk.position.z > playerZ + 86.4) {
        farthestZ -= CHUNK_LENGTH;
        chunk.position.z = farthestZ;
      }
    }
  }

  private createChunk(roadTemplate: THREE.Object3D): THREE.Group {
    const chunk = new THREE.Group();
    const road = roadTemplate.clone(true);
    road.position.set(-ROAD_WIDTH / 2, -SOURCE_TILE_HEIGHT, CHUNK_LENGTH / 2);
    road.scale.set(
      ROAD_WIDTH / SOURCE_TILE_SIZE,
      1,
      CHUNK_LENGTH / SOURCE_TILE_SIZE,
    );
    chunk.add(road);

    const dividerMaterial = new THREE.MeshBasicMaterial({ color: 0xfff1d5 });
    for (const x of LANE_DIVIDERS) {
      const divider = new THREE.Mesh(
        new THREE.BoxGeometry(0.045, 0.012, CHUNK_LENGTH),
        dividerMaterial,
      );
      divider.position.set(x, 0.008, 0);
      chunk.add(divider);
    }

    return chunk;
  }
}
