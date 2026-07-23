import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

const CHUNK_LENGTH = 32;
const CHUNK_COUNT = 5;

export class EndlessTrack {
  readonly object = new THREE.Group();
  private readonly chunks: THREE.Group[] = [];

  constructor(world: RAPIER.World) {
    const floorMaterial = new THREE.MeshStandardMaterial({ color: 0x111d2d, roughness: 0.9 });
    const laneMaterial = new THREE.MeshBasicMaterial({ color: 0x294360 });

    for (let index = 0; index < CHUNK_COUNT; index += 1) {
      const chunk = new THREE.Group();
      const floor = new THREE.Mesh(
        new THREE.BoxGeometry(9, 0.2, CHUNK_LENGTH),
        floorMaterial,
      );
      floor.position.y = -0.1;
      floor.receiveShadow = true;
      chunk.add(floor);

      for (const x of [-1.2, 1.2]) {
        const line = new THREE.Mesh(
          new THREE.BoxGeometry(0.035, 0.012, CHUNK_LENGTH),
          laneMaterial,
        );
        line.position.set(x, 0.012, 0);
        chunk.add(line);
      }

      for (let marker = -CHUNK_LENGTH / 2 + 2; marker < CHUNK_LENGTH / 2; marker += 4) {
        const crossLine = new THREE.Mesh(
          new THREE.BoxGeometry(8.7, 0.008, 0.02),
          laneMaterial,
        );
        crossLine.position.set(0, 0.01, marker);
        chunk.add(crossLine);
      }

      chunk.position.z = -8 - index * CHUNK_LENGTH;
      this.chunks.push(chunk);
      this.object.add(chunk);
    }

    // Long invisible physics floor. Visual chunks recycle forever above it.
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(4.5, 0.1, 5000).setTranslation(0, -0.1, -4992),
    );
  }

  update(playerZ: number): void {
    let farthestZ = Math.min(...this.chunks.map((chunk) => chunk.position.z));
    for (const chunk of this.chunks) {
      if (chunk.position.z > playerZ + CHUNK_LENGTH) {
        farthestZ -= CHUNK_LENGTH;
        chunk.position.z = farthestZ;
      }
    }
  }
}
