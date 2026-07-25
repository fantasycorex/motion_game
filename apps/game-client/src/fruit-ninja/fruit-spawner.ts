import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FRUIT_CONFIGS, type ActiveFruit, type ActiveHalf, type ActiveWedge, type FruitConfig, type FruitType } from './types.js';

export class FruitSpawner {
  readonly group = new THREE.Group();
  private fruits: ActiveFruit[] = [];
  private nextId = 1;

  private readonly gltfLoader = new GLTFLoader();
  private readonly gltfCache = new Map<string, THREE.Group>();
  private readonly textureCache = new Map<string, THREE.CanvasTexture>();

  private readonly availableTypes: FruitType[] = [
    'watermelon',
    'apple',
    'orange',
    'banana',
    'pineapple',
    'coconut',
    'strawberry',
    'avocado',
    'lemon',
  ];

  constructor(private viewportWidth: number, private viewportHeight: number) {
    this.preloadGltfModels();
  }

  private preloadGltfModels(): void {
    const urlsToLoad = new Set<string>();
    for (const key of Object.keys(FRUIT_CONFIGS) as FruitType[]) {
      const cfg = FRUIT_CONFIGS[key];
      if (cfg.gltfFull) urlsToLoad.add(cfg.gltfFull);
      if (cfg.gltfHalf1) urlsToLoad.add(cfg.gltfHalf1);
      if (cfg.gltfHalf2) urlsToLoad.add(cfg.gltfHalf2);
    }

    for (const url of urlsToLoad) {
      this.gltfLoader.load(
        url,
        (gltf) => {
          const loadedScene = gltf.scene;

          loadedScene.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const mesh = child as THREE.Mesh;
              if (mesh.material) {
                const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                materials.forEach((mat) => {
                  mat.side = THREE.DoubleSide;
                  if ('roughness' in mat) (mat as THREE.MeshStandardMaterial).roughness = 0.25;
                  if ('metalness' in mat) (mat as THREE.MeshStandardMaterial).metalness = 0.05;
                  if ('emissive' in mat) {
                    const stdMat = mat as THREE.MeshStandardMaterial;
                    stdMat.emissive = new THREE.Color(0x333333);
                    stdMat.emissiveIntensity = 0.25;
                  }
                });
              }
            }
          });

          this.gltfCache.set(url, loadedScene);
        },
        undefined,
        (err) => {
          console.warn(`[FruitSpawner] Failed to load GLTF model: ${url}`, err);
        },
      );
    }
  }

  updateViewport(width: number, height: number): void {
    this.viewportWidth = width;
    this.viewportHeight = height;
  }

  spawn(allowBomb = false): ActiveFruit {
    const isBomb = allowBomb && Math.random() < 0.22;
    const type = isBomb ? 'bomb' : this.availableTypes[Math.floor(Math.random() * this.availableTypes.length)]!;
    const config = FRUIT_CONFIGS[type];

    const mesh = this.createFruitMesh(config);

    const spawnX = (Math.random() - 0.5) * (this.viewportWidth * 0.7);
    const spawnY = -this.viewportHeight / 2 - 1.5;

    mesh.position.set(spawnX, spawnY, 0);

    const targetX = (Math.random() - 0.5) * (this.viewportWidth * 0.4);
    const vx = (targetX - spawnX) * (0.55 + Math.random() * 0.3);
    const vy = 16.5 + Math.random() * 4.5;

    const rotationSpeed = new THREE.Vector3(
      (Math.random() - 0.5) * 4,
      (Math.random() - 0.5) * 4,
      (Math.random() - 0.5) * 4,
    );

    const activeFruit: ActiveFruit = {
      id: this.nextId++,
      config,
      mesh,
      position: mesh.position,
      velocity: new THREE.Vector3(vx, vy, 0),
      rotationSpeed,
      sliced: false,
      spawnTime: performance.now(),
    };

    this.fruits.push(activeFruit);
    this.group.add(mesh);
    return activeFruit;
  }

  update(deltaSeconds: number): ActiveFruit[] {
    const gravity = -18;
    const despawnY = -this.viewportHeight / 2 - 3.5;
    const missed: ActiveFruit[] = [];

    for (let i = this.fruits.length - 1; i >= 0; i--) {
      const fruit = this.fruits[i];
      if (!fruit) continue;

      if (!fruit.sliced) {
        // Physics update for whole fruit
        fruit.velocity.y += gravity * deltaSeconds;
        fruit.mesh.position.x += fruit.velocity.x * deltaSeconds;
        fruit.mesh.position.y += fruit.velocity.y * deltaSeconds;

        fruit.mesh.rotation.x += fruit.rotationSpeed.x * deltaSeconds;
        fruit.mesh.rotation.y += fruit.rotationSpeed.y * deltaSeconds;
        fruit.mesh.rotation.z += fruit.rotationSpeed.z * deltaSeconds;

        // Despawn check
        if (fruit.mesh.position.y < despawnY && fruit.velocity.y < 0) {
          if (fruit.config.type !== 'bomb') missed.push(fruit);
          this.removeFruitAtIndex(i);
        }
      } else {
        const slicedAge = performance.now() - (fruit.slicedAt ?? 0);
        if (slicedAge > 2500) {
          this.removeFruitAtIndex(i);
          continue;
        }

        // Physics update for falling halves (Cut Tier 1)
        if (fruit.halves && fruit.halves.length > 0) {
          for (const half of fruit.halves) {
            half.velocity.y += gravity * deltaSeconds;
            half.position.addScaledVector(half.velocity, deltaSeconds);
            half.mesh.rotation.x += half.rotSpeed.x * deltaSeconds;
            half.mesh.rotation.y += half.rotSpeed.y * deltaSeconds;
            half.mesh.rotation.z += half.rotSpeed.z * deltaSeconds;
          }
        }

        // Physics update for small wedges (Cut Tier 2)
        if (fruit.wedges && fruit.wedges.length > 0) {
          for (const wedge of fruit.wedges) {
            wedge.velocity.y += gravity * deltaSeconds;
            wedge.position.addScaledVector(wedge.velocity, deltaSeconds);
            wedge.mesh.rotation.x += wedge.rotSpeed.x * deltaSeconds;
            wedge.mesh.rotation.y += wedge.rotSpeed.y * deltaSeconds;
            wedge.mesh.rotation.z += wedge.rotSpeed.z * deltaSeconds;
          }
        }

        // Check if all pieces have fallen off screen
        const halvesAlive = fruit.halves?.some((h) => h.position.y >= despawnY);
        const wedgesAlive = fruit.wedges?.some((w) => w.position.y >= despawnY);

        if (!halvesAlive && !wedgesAlive) {
          this.removeFruitAtIndex(i);
        }
      }
    }

    return missed;
  }

  // CUT TIER 1: Cut Whole Fruit -> 2 Halves aligned with slice angle
  sliceFruit(fruit: ActiveFruit, sliceAngleRad: number): void {
    if (fruit.sliced) return;
    fruit.sliced = true;
    fruit.slicedAt = performance.now();

    // Remove whole mesh
    this.group.remove(fruit.mesh);

    if (fruit.config.type === 'bomb') return; // Bombs explode

    const perpX = -Math.sin(sliceAngleRad);
    const perpY = Math.cos(sliceAngleRad);
    const sepOffset = 0.5;
    const sepSpeed = 9.5 + Math.random() * 3;

    const half1Mesh = this.createHalfFruitMesh(fruit.config, true);
    const half2Mesh = this.createHalfFruitMesh(fruit.config, false);

    half1Mesh.position.set(
      fruit.mesh.position.x + perpX * sepOffset,
      fruit.mesh.position.y + perpY * sepOffset,
      fruit.mesh.position.z,
    );
    half2Mesh.position.set(
      fruit.mesh.position.x - perpX * sepOffset,
      fruit.mesh.position.y - perpY * sepOffset,
      fruit.mesh.position.z,
    );

    half1Mesh.rotation.z = sliceAngleRad;
    half2Mesh.rotation.z = sliceAngleRad;

    const half1: ActiveHalf = {
      id: 1,
      mesh: half1Mesh,
      position: half1Mesh.position,
      velocity: new THREE.Vector3(
        fruit.velocity.x * 0.4 + perpX * sepSpeed,
        fruit.velocity.y * 0.5 + perpY * sepSpeed,
        (Math.random() - 0.5) * 4,
      ),
      rotSpeed: new THREE.Vector3(
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12,
      ),
      sliced: false,
    };

    const half2: ActiveHalf = {
      id: 2,
      mesh: half2Mesh,
      position: half2Mesh.position,
      velocity: new THREE.Vector3(
        fruit.velocity.x * 0.4 - perpX * sepSpeed,
        fruit.velocity.y * 0.5 - perpY * sepSpeed,
        (Math.random() - 0.5) * 4,
      ),
      rotSpeed: new THREE.Vector3(
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12,
      ),
      sliced: false,
    };

    fruit.halves = [half1, half2];
    this.group.add(half1Mesh);
    this.group.add(half2Mesh);
  }

  // CUT TIER 2: Cut Falling Half -> 2 Small Fruit Wedges
  sliceHalf(fruit: ActiveFruit, half: ActiveHalf, sliceAngleRad: number): void {
    if (half.sliced) return;
    half.sliced = true;

    // Remove half mesh
    this.group.remove(half.mesh);

    const perpX = -Math.sin(sliceAngleRad);
    const perpY = Math.cos(sliceAngleRad);
    const sepSpeed = 7.0 + Math.random() * 2;

    const wedge1Mesh = this.createWedgeMesh(fruit.config, true);
    const wedge2Mesh = this.createWedgeMesh(fruit.config, false);

    wedge1Mesh.position.set(
      half.position.x + perpX * 0.3,
      half.position.y + perpY * 0.3,
      half.position.z,
    );
    wedge2Mesh.position.set(
      half.position.x - perpX * 0.3,
      half.position.y - perpY * 0.3,
      half.position.z,
    );

    wedge1Mesh.rotation.z = sliceAngleRad;
    wedge2Mesh.rotation.z = sliceAngleRad;

    const wedge1: ActiveWedge = {
      mesh: wedge1Mesh,
      position: wedge1Mesh.position,
      velocity: new THREE.Vector3(
        half.velocity.x * 0.5 + perpX * sepSpeed,
        half.velocity.y * 0.5 + perpY * sepSpeed,
        (Math.random() - 0.5) * 5,
      ),
      rotSpeed: new THREE.Vector3(
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16,
      ),
    };

    const wedge2: ActiveWedge = {
      mesh: wedge2Mesh,
      position: wedge2Mesh.position,
      velocity: new THREE.Vector3(
        half.velocity.x * 0.5 - perpX * sepSpeed,
        half.velocity.y * 0.5 - perpY * sepSpeed,
        (Math.random() - 0.5) * 5,
      ),
      rotSpeed: new THREE.Vector3(
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16,
      ),
    };

    if (!fruit.wedges) fruit.wedges = [];
    fruit.wedges.push(wedge1, wedge2);

    this.group.add(wedge1Mesh);
    this.group.add(wedge2Mesh);
  }

  getActiveFruits(): ActiveFruit[] {
    return this.fruits.filter((f) => !f.sliced || (f.halves && f.halves.some((h) => !h.sliced)));
  }

  clear(): void {
    for (const fruit of this.fruits) {
      if (fruit.mesh) this.group.remove(fruit.mesh);
      if (fruit.halves) {
        fruit.halves.forEach((h) => this.group.remove(h.mesh));
      }
      if (fruit.wedges) {
        fruit.wedges.forEach((w) => this.group.remove(w.mesh));
      }
    }
    this.fruits.length = 0;
  }

  private removeFruitAtIndex(index: number): void {
    const fruit = this.fruits[index];
    if (fruit) {
      if (fruit.mesh) this.group.remove(fruit.mesh);
      if (fruit.halves) {
        fruit.halves.forEach((h) => this.group.remove(h.mesh));
      }
      if (fruit.wedges) {
        fruit.wedges.forEach((w) => this.group.remove(w.mesh));
      }
    }
    this.fruits.splice(index, 1);
  }

  private scaleGltfScene(gltfScene: THREE.Group, targetRadius: number): void {
    const box = new THREE.Box3().setFromObject(gltfScene);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z);
    if (maxDim > 0) {
      const desiredDiameter = targetRadius * 2.3;
      const scaleFactor = desiredDiameter / maxDim;
      gltfScene.scale.setScalar(scaleFactor);
    }
  }

  private createFruitMesh(config: FruitConfig): THREE.Group {
    const group = new THREE.Group();

    if (config.gltfFull && this.gltfCache.has(config.gltfFull)) {
      const gltfScene = this.gltfCache.get(config.gltfFull)!.clone(true);
      this.scaleGltfScene(gltfScene, config.radius);
      group.add(gltfScene);
      return group;
    }

    if (config.type === 'bomb') {
      const sphereGeo = new THREE.SphereGeometry(config.radius, 36, 36);
      const bombMat = new THREE.MeshStandardMaterial({
        color: 0x111111,
        roughness: 0.15,
        metalness: 0.85,
      });
      const bombMesh = new THREE.Mesh(sphereGeo, bombMat);
      group.add(bombMesh);

      const collarGeo = new THREE.CylinderGeometry(0.18, 0.2, 0.18, 16);
      const collarMat = new THREE.MeshStandardMaterial({ color: 0xffd54f, metalness: 0.9, roughness: 0.2 });
      const collar = new THREE.Mesh(collarGeo, collarMat);
      collar.position.set(0, config.radius + 0.08, 0);
      group.add(collar);

      const fuseGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.45, 12);
      const fuseMat = new THREE.MeshStandardMaterial({ color: 0xd7ccc8, roughness: 0.8 });
      const fuse = new THREE.Mesh(fuseGeo, fuseMat);
      fuse.position.set(0.08, config.radius + 0.32, 0);
      fuse.rotation.z = 0.35;
      group.add(fuse);

      const sparkGeo = new THREE.SphereGeometry(0.14, 16, 16);
      const sparkMat = new THREE.MeshBasicMaterial({ color: 0xff3d00 });
      const spark = new THREE.Mesh(sparkGeo, sparkMat);
      spark.position.set(0.2, config.radius + 0.52, 0);
      group.add(spark);

      return group;
    }

    // Procedural Fallback Mesh
    const geo = new THREE.SphereGeometry(config.radius, 48, 48);
    const outerTex = this.getTexture(config.type, 'outer');
    const mat = new THREE.MeshStandardMaterial({
      map: outerTex,
      color: config.mainColor,
      roughness: 0.25,
      metalness: 0.05,
    });
    const fruitMesh = new THREE.Mesh(geo, mat);
    group.add(fruitMesh);

    const stemGeo = new THREE.CylinderGeometry(0.04, 0.06, 0.35, 12);
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x33691e, roughness: 0.7 });
    const stem = new THREE.Mesh(stemGeo, stemMat);
    stem.position.set(0, config.radius + 0.12, 0);
    group.add(stem);

    return group;
  }

  private createHalfFruitMesh(config: FruitConfig, isTopHalf: boolean): THREE.Group {
    const group = new THREE.Group();

    const gltfUrl = isTopHalf ? config.gltfHalf1 : config.gltfHalf2;
    if (gltfUrl && this.gltfCache.has(gltfUrl)) {
      const gltfScene = this.gltfCache.get(gltfUrl)!.clone(true);
      this.scaleGltfScene(gltfScene, config.radius * 0.9);
      group.add(gltfScene);
      return group;
    }

    // Fallback Procedural Hemisphere
    const outerGeo = new THREE.SphereGeometry(
      config.radius,
      48,
      24,
      0,
      Math.PI * 2,
      isTopHalf ? 0 : Math.PI / 2,
      Math.PI / 2,
    );
    const outerTex = this.getTexture(config.type, 'outer');
    const outerMat = new THREE.MeshLambertMaterial({
      map: outerTex,
      color: config.mainColor,
      emissive: config.mainColor,
      emissiveIntensity: 0.35,
      side: THREE.DoubleSide,
    });
    const outerMesh = new THREE.Mesh(outerGeo, outerMat);
    group.add(outerMesh);

    const innerGeo = new THREE.CircleGeometry(config.radius * 0.98, 48);
    const innerTex = this.getTexture(config.type, 'inner');
    const innerMat = new THREE.MeshBasicMaterial({
      map: innerTex,
      side: THREE.DoubleSide,
    });
    const innerCap = new THREE.Mesh(innerGeo, innerMat);
    innerCap.rotation.x = (Math.PI / 2) * (isTopHalf ? 1 : -1);
    group.add(innerCap);

    return group;
  }

  private createWedgeMesh(config: FruitConfig, isFirstWedge: boolean): THREE.Group {
    const group = new THREE.Group();

    const gltfUrl = config.gltfHalf2 ?? config.gltfHalf1;
    if (gltfUrl && this.gltfCache.has(gltfUrl)) {
      const gltfScene = this.gltfCache.get(gltfUrl)!.clone(true);
      this.scaleGltfScene(gltfScene, config.radius * 0.55);
      group.add(gltfScene);
      return group;
    }

    // Fallback Procedural Wedge
    const outerGeo = new THREE.SphereGeometry(
      config.radius * 0.6,
      32,
      16,
      0,
      Math.PI,
      isFirstWedge ? 0 : Math.PI / 2,
      Math.PI / 2,
    );
    const outerTex = this.getTexture(config.type, 'outer');
    const outerMat = new THREE.MeshBasicMaterial({
      map: outerTex,
      color: config.mainColor,
      side: THREE.DoubleSide,
    });
    const outerMesh = new THREE.Mesh(outerGeo, outerMat);
    group.add(outerMesh);

    return group;
  }

  private getTexture(type: FruitType, part: 'outer' | 'inner'): THREE.CanvasTexture {
    const key = `${type}_${part}`;
    if (this.textureCache.has(key)) return this.textureCache.get(key)!;

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    if (part === 'outer') {
      ctx.fillStyle = type === 'watermelon' ? '#1b5e20' : type === 'orange' ? '#e65100' : type === 'apple' ? '#b71c1c' : '#f57f17';
      ctx.fillRect(0, 0, 512, 512);

      if (type === 'watermelon') {
        ctx.fillStyle = '#4caf50';
        for (let i = 0; i < 10; i++) {
          ctx.beginPath();
          ctx.moveTo(i * 51.2, 0);
          ctx.bezierCurveTo(i * 51.2 + 30, 160, i * 51.2 - 30, 320, i * 51.2, 512);
          ctx.lineWidth = 26;
          ctx.strokeStyle = '#4caf50';
          ctx.stroke();
        }
      }
    } else {
      const cx = 256;
      const cy = 256;
      const r = 240;

      ctx.fillStyle = type === 'watermelon' ? '#2e7d32' : type === 'orange' ? '#e65100' : type === 'apple' ? '#c62828' : '#fbc02d';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = type === 'watermelon' ? '#e8f5e9' : type === 'orange' ? '#fff3e0' : type === 'apple' ? '#f1f8e9' : '#fffde7';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = type === 'watermelon' ? '#ff1744' : type === 'orange' ? '#ff9800' : type === 'apple' ? '#fff9c4' : '#ffeb3b';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    this.textureCache.set(key, tex);
    return tex;
  }
}
