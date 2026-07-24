import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const CHUNK_LENGTH = 36;
const CHUNK_COUNT = 6;
const ROAD_HALF_WIDTH = 4.5;
const GROUND_WIDTH = 15;
const ASSET_ROOT = '/assets/platformer-kit/Models/GLB%20format';

const ASSET_URLS = {
  tree: `${ASSET_ROOT}/tree.glb`,
  pine: `${ASSET_ROOT}/tree-pine-small.glb`,
  rocks: `${ASSET_ROOT}/rocks.glb`,
  flowers: `${ASSET_ROOT}/flowers.glb`,
  mushrooms: `${ASSET_ROOT}/mushrooms.glb`,
} as const;

type EnvironmentAssetKey = keyof typeof ASSET_URLS;
type EnvironmentAssets = Record<EnvironmentAssetKey, THREE.Object3D>;

interface AnimatedProp {
  object: THREE.Object3D;
  phase: number;
  baseY: number;
  sway: number;
}

interface Cloud {
  object: THREE.Group;
  speed: number;
  phase: number;
}

interface Bird {
  object: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  speed: number;
  phase: number;
}

interface Airplane {
  object: THREE.Group;
  speed: number;
  direction: -1 | 1;
  phase: number;
}

function createGableRoofGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([
      -0.5, -0.5, -0.5,
      0.5, -0.5, -0.5,
      0, 0.5, -0.5,
      -0.5, -0.5, 0.5,
      0.5, -0.5, 0.5,
      0, 0.5, 0.5,
    ], 3),
  );
  geometry.setIndex([
    0, 2, 1,
    3, 4, 5,
    0, 1, 4, 0, 4, 3,
    0, 3, 5, 0, 5, 2,
    1, 2, 5, 1, 5, 4,
  ]);
  geometry.computeVertexNormals();
  return geometry;
}

function createRadialGlowTexture(): THREE.DataTexture {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x + 0.5) / size * 2 - 1;
      const dy = (y + 0.5) / size * 2 - 1;
      const distance = Math.min(1, Math.hypot(dx, dy));
      const alpha = Math.pow(1 - distance, 2.2);
      const offset = (y * size + x) * 4;
      data[offset] = 255;
      data[offset + 1] = 255;
      data[offset + 2] = 255;
      data[offset + 3] = Math.round(alpha * 255);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

const LAMP_GLOW_TEXTURE = createRadialGlowTexture();

const SHARED_GEOMETRIES = {
  box: new THREE.BoxGeometry(1, 1, 1),
  roof: createGableRoofGeometry(),
  markerStem: new THREE.CylinderGeometry(0.045, 0.085, 1.55, 8),
  markerOrb: new THREE.SphereGeometry(0.15, 12, 8),
  birdBody: new THREE.SphereGeometry(0.18, 8, 6),
  birdWing: new THREE.PlaneGeometry(0.62, 0.22),
  planeBody: new THREE.CapsuleGeometry(0.16, 0.8, 3, 8),
  planeNose: new THREE.SphereGeometry(0.18, 8, 6),
};

const GROUND_MATERIALS = [0x5ed47a, 0x73df86, 0x58c98a].map(
  (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.92 }),
);
const WALL_MATERIALS = [0xffd6a5, 0xffa9bd, 0xa9e4de, 0xc9b8ff, 0xffe28a, 0x9fd6ff].map(
  (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.84 }),
);
const ROOF_MATERIALS = [0xee6c78, 0x5966b0, 0x2f9f96, 0xf08b51].map(
  (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.78, flatShading: true }),
);
const WINDOW_MATERIALS = [
  new THREE.MeshStandardMaterial({
    color: 0x9eefff,
    emissive: 0x66dfff,
    emissiveIntensity: 0.05,
    roughness: 0.45,
  }),
  new THREE.MeshStandardMaterial({
    color: 0xffef9f,
    emissive: 0xffc85b,
    emissiveIntensity: 0.05,
    roughness: 0.45,
  }),
];
const DOOR_MATERIAL = new THREE.MeshStandardMaterial({ color: 0x76536f, roughness: 0.8 });
const TRIM_MATERIAL = new THREE.MeshStandardMaterial({ color: 0xfff7e7, roughness: 0.9 });
const DARK_TRIM_MATERIAL = new THREE.MeshStandardMaterial({ color: 0x43506f, roughness: 0.78 });
const MARKER_STEM_MATERIAL = new THREE.MeshStandardMaterial({ color: 0x536079, roughness: 0.55 });
const MARKER_ORB_MATERIALS = [
  new THREE.MeshBasicMaterial({ color: 0xffd568, transparent: true, opacity: 0.42 }),
  new THREE.MeshBasicMaterial({ color: 0xffa4df, transparent: true, opacity: 0.42 }),
];
const LAMP_GLOW_MATERIALS = [
  new THREE.SpriteMaterial({
    color: 0xffd568,
    map: LAMP_GLOW_TEXTURE,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }),
  new THREE.SpriteMaterial({
    color: 0xffa4df,
    map: LAMP_GLOW_TEXTURE,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }),
];
const BIRD_MATERIAL = new THREE.MeshBasicMaterial({
  color: 0x43506f,
  side: THREE.DoubleSide,
});
const PLANE_MATERIALS = [
  new THREE.MeshStandardMaterial({ color: 0xfff6e8, roughness: 0.55 }),
  new THREE.MeshStandardMaterial({ color: 0xff6f91, roughness: 0.6 }),
  new THREE.MeshStandardMaterial({ color: 0x4f75c8, roughness: 0.6 }),
];
const DAY_CLOUD_COLOR = new THREE.Color(0xfff7e8);
const NIGHT_CLOUD_COLOR = new THREE.Color(0x7182ad);

export class EndlessEnvironment {
  readonly object = new THREE.Group();
  private readonly chunks: THREE.Group[] = [];
  private readonly animatedProps: AnimatedProp[] = [];
  private readonly clouds: Cloud[] = [];
  private readonly birds: Bird[] = [];
  private readonly airplanes: Airplane[] = [];
  private readonly sky: THREE.Mesh;
  private readonly sun: THREE.Mesh;
  private readonly moon: THREE.Mesh;
  private readonly stars: THREE.Points;
  private readonly sunMaterial = new THREE.MeshBasicMaterial({
    color: 0xffcf68,
    fog: false,
    transparent: true,
  });
  private readonly moonMaterial = new THREE.MeshBasicMaterial({
    color: 0xfff2c8,
    fog: false,
    transparent: true,
    opacity: 0,
  });
  private readonly starMaterial = new THREE.PointsMaterial({
    color: 0xfff3c4,
    size: 0.32,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });
  private readonly cloudMaterial = new THREE.MeshBasicMaterial({
    color: 0xfff7e8,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });

  constructor() {
    this.sky = this.createSky();
    this.sun = new THREE.Mesh(
      new THREE.SphereGeometry(4, 24, 16),
      this.sunMaterial,
    );
    this.moon = new THREE.Mesh(
      new THREE.SphereGeometry(3.4, 24, 16),
      this.moonMaterial,
    );
    this.stars = this.createStars();
    this.object.add(this.sky, this.stars, this.sun, this.moon);
    this.createClouds();
    this.createBirds();
    this.createAirplanes();
  }

  async loadVisuals(): Promise<void> {
    const loader = new GLTFLoader();
    const [tree, pine, rocks, flowers, mushrooms] = await Promise.all([
      loader.loadAsync(ASSET_URLS.tree),
      loader.loadAsync(ASSET_URLS.pine),
      loader.loadAsync(ASSET_URLS.rocks),
      loader.loadAsync(ASSET_URLS.flowers),
      loader.loadAsync(ASSET_URLS.mushrooms),
    ]);
    const assets: EnvironmentAssets = {
      tree: tree.scene,
      pine: pine.scene,
      rocks: rocks.scene,
      flowers: flowers.scene,
      mushrooms: mushrooms.scene,
    };

    for (const asset of Object.values(assets)) {
      asset.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        child.castShadow = false;
        child.receiveShadow = false;
      });
    }

    for (let index = 0; index < CHUNK_COUNT; index += 1) {
      const chunk = this.createChunk(assets, index);
      chunk.position.z = -8 - index * CHUNK_LENGTH;
      this.chunks.push(chunk);
      this.object.add(chunk);
    }
  }

  update(
    playerZ: number,
    elapsedSeconds: number,
    deltaSeconds: number,
    nightStrength: number,
  ): void {
    this.sky.position.z = playerZ;
    this.sun.position.set(23, 18, playerZ - 72);
    this.moon.position.set(-22, 18, playerZ - 70);
    this.stars.position.z = playerZ;
    this.sunMaterial.opacity = 1 - nightStrength;
    this.moonMaterial.opacity = nightStrength;
    this.starMaterial.opacity = nightStrength * 0.92;
    this.cloudMaterial.color
      .copy(DAY_CLOUD_COLOR)
      .lerp(NIGHT_CLOUD_COLOR, nightStrength);
    this.cloudMaterial.opacity = THREE.MathUtils.lerp(0.88, 0.46, nightStrength);
    for (const material of WINDOW_MATERIALS) {
      material.emissiveIntensity = 0.05 + nightStrength * 2.25;
    }
    for (const material of MARKER_ORB_MATERIALS) {
      material.opacity = 0.42 + nightStrength * 0.58;
    }
    for (const material of LAMP_GLOW_MATERIALS) {
      material.opacity = nightStrength * 0.72;
    }
    const skyMaterial = this.sky.material as THREE.ShaderMaterial;
    const nightUniform = skyMaterial.uniforms.uNight;
    if (nightUniform) nightUniform.value = nightStrength;

    let farthestZ = this.chunks.length > 0
      ? Math.min(...this.chunks.map((chunk) => chunk.position.z))
      : playerZ;
    for (const chunk of this.chunks) {
      if (chunk.position.z > playerZ + CHUNK_LENGTH) {
        farthestZ -= CHUNK_LENGTH;
        chunk.position.z = farthestZ;
      }
    }

    for (const prop of this.animatedProps) {
      prop.object.rotation.z = Math.sin(elapsedSeconds * 1.4 + prop.phase) * prop.sway;
      prop.object.position.y = prop.baseY + Math.sin(elapsedSeconds * 2 + prop.phase) * 0.025;
    }

    for (const cloud of this.clouds) {
      cloud.object.position.x += cloud.speed * deltaSeconds;
      cloud.object.position.y += Math.sin(elapsedSeconds * 0.45 + cloud.phase) * deltaSeconds * 0.08;
      if (cloud.object.position.x > 34) cloud.object.position.x = -34;
      if (cloud.object.position.z > playerZ + 28) {
        cloud.object.position.z = playerZ - 105 - cloud.phase * 9;
      }
    }

    for (const bird of this.birds) {
      const flap = Math.sin(elapsedSeconds * 8.5 + bird.phase) * 0.62;
      bird.leftWing.rotation.x = flap;
      bird.rightWing.rotation.x = -flap;
      bird.object.position.x += bird.speed * deltaSeconds;
      bird.object.position.y += Math.sin(elapsedSeconds * 1.2 + bird.phase) * deltaSeconds * 0.12;
      if (bird.object.position.x > 28) bird.object.position.x = -28;
      if (bird.object.position.z > playerZ + 26) {
        bird.object.position.z = playerZ - 82 - bird.phase * 7;
      }
    }

    for (const airplane of this.airplanes) {
      airplane.object.position.x += airplane.speed * airplane.direction * deltaSeconds;
      airplane.object.position.y += Math.sin(elapsedSeconds * 0.38 + airplane.phase) * deltaSeconds * 0.08;
      airplane.object.rotation.x = Math.sin(elapsedSeconds * 0.42 + airplane.phase) * 0.035;
      if (airplane.direction > 0 && airplane.object.position.x > 40) airplane.object.position.x = -40;
      if (airplane.direction < 0 && airplane.object.position.x < -40) airplane.object.position.x = 40;
      if (airplane.object.position.z > playerZ + 34) {
        airplane.object.position.z = playerZ - 118 - airplane.phase * 13;
      }
    }
  }

  private createChunk(assets: EnvironmentAssets, chunkIndex: number): THREE.Group {
    const chunk = new THREE.Group();
    const groundGeometry = new THREE.BoxGeometry(GROUND_WIDTH, 0.45, CHUNK_LENGTH);
    const groundMaterial = GROUND_MATERIALS[chunkIndex % GROUND_MATERIALS.length] ?? GROUND_MATERIALS[0];

    for (const side of [-1, 1] as const) {
      const ground = new THREE.Mesh(groundGeometry, groundMaterial);
      ground.position.set(
        side * (ROAD_HALF_WIDTH + GROUND_WIDTH / 2),
        -0.225,
        0,
      );
      chunk.add(ground);

      for (let buildingIndex = 0; buildingIndex < 3; buildingIndex += 1) {
        const variant = (chunkIndex + buildingIndex + (side > 0 ? 1 : 0)) % 3;
        const building = this.createTownBuilding(
          variant,
          chunkIndex * 7 + buildingIndex + (side > 0 ? 31 : 0),
        );
        const setback = this.random(chunkIndex + 3, side, buildingIndex);
        building.position.set(
          side * (10.2 + setback * 5.4),
          0,
          -12 + buildingIndex * 12 + this.random(chunkIndex + 7, side, buildingIndex) * 3,
        );
        building.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
        chunk.add(building);
      }

      const propSequence: EnvironmentAssetKey[] = ['tree', 'flowers', 'pine', 'rocks', 'mushrooms', 'tree'];
      for (let propIndex = 0; propIndex < propSequence.length; propIndex += 1) {
        const key = propSequence[(propIndex + chunkIndex) % propSequence.length] ?? 'tree';
        const prop = assets[key].clone(true);
        const random = this.random(chunkIndex + 17, side, propIndex);
        const scale = this.assetScale(key) * (0.82 + random * 0.42);
        prop.scale.setScalar(scale);
        prop.position.set(
          side * (5.8 + random * 2.4),
          0,
          CHUNK_LENGTH / 2 - 3.5 - propIndex * 5.8,
        );
        prop.rotation.y = random * Math.PI * 2;
        chunk.add(prop);
        this.animatedProps.push({
          object: prop,
          phase: chunkIndex * 1.7 + propIndex * 0.9 + (side > 0 ? 0.4 : 0),
          baseY: 0,
          sway: key === 'tree' || key === 'pine' ? 0.018 : 0.045,
        });
      }

      for (let lightIndex = 0; lightIndex < 3; lightIndex += 1) {
        const marker = this.createRoadsideMarker(chunkIndex * 6 + lightIndex + (side > 0 ? 3 : 0));
        marker.position.set(side * 5.15, 0, -12 + lightIndex * 12);
        chunk.add(marker);
      }
    }

    return chunk;
  }

  private createRoadsideMarker(index: number): THREE.Group {
    const marker = new THREE.Group();
    const stem = new THREE.Mesh(
      SHARED_GEOMETRIES.markerStem,
      MARKER_STEM_MATERIAL,
    );
    stem.position.y = 0.775;
    const orb = new THREE.Mesh(
      SHARED_GEOMETRIES.markerOrb,
      MARKER_ORB_MATERIALS[index % MARKER_ORB_MATERIALS.length],
    );
    orb.position.y = 1.62;
    const glow = new THREE.Sprite(
      LAMP_GLOW_MATERIALS[index % LAMP_GLOW_MATERIALS.length],
    );
    glow.position.y = 1.62;
    glow.scale.set(0.78, 0.78, 1);
    marker.add(stem, orb, glow);
    this.animatedProps.push({
      object: orb,
      phase: index * 0.65,
      baseY: 1.62,
      sway: 0,
    });
    return marker;
  }

  private createTownBuilding(variant: number, seed: number): THREE.Group {
    const building = new THREE.Group();
    const width = 2.5 + this.random(seed, 1, 0) * 1.1;
    const depth = 2.6 + this.random(seed, 1, 1) * 1.15;
    const height = variant === 1
      ? 4.1 + this.random(seed, 1, 2) * 1.2
      : 2.4 + this.random(seed, 1, 2) * 0.85;
    const wallMaterial = WALL_MATERIALS[seed % WALL_MATERIALS.length] ?? WALL_MATERIALS[0];
    const roofMaterial = ROOF_MATERIALS[(seed + variant) % ROOF_MATERIALS.length] ?? ROOF_MATERIALS[0];
    const windowMaterial = WINDOW_MATERIALS[seed % WINDOW_MATERIALS.length] ?? WINDOW_MATERIALS[0];

    const body = new THREE.Mesh(SHARED_GEOMETRIES.box, wallMaterial);
    body.scale.set(width, height, depth);
    body.position.y = height / 2;
    building.add(body);

    if (variant === 1) {
      const roofCap = new THREE.Mesh(SHARED_GEOMETRIES.box, roofMaterial);
      roofCap.scale.set(width * 1.08, 0.22, depth * 1.08);
      roofCap.position.y = height + 0.11;
      building.add(roofCap);
    } else {
      const roofHeight = variant === 2 ? 0.72 : 1.05;
      const roof = new THREE.Mesh(SHARED_GEOMETRIES.roof, roofMaterial);
      roof.scale.set(width * 1.14, roofHeight, depth * 1.14);
      roof.position.y = height + roofHeight / 2;
      building.add(roof);
    }

    const door = new THREE.Mesh(SHARED_GEOMETRIES.box, DOOR_MATERIAL);
    door.scale.set(0.58, 1.02, 0.12);
    door.position.set(variant === 2 ? -width * 0.25 : 0, 0.51, depth / 2 + 0.055);
    building.add(door);

    const windowY = variant === 1 ? 1.35 : 1.45;
    for (const xFactor of [-0.27, 0.27]) {
      const window = new THREE.Mesh(SHARED_GEOMETRIES.box, windowMaterial);
      window.scale.set(0.55, 0.58, 0.09);
      window.position.set(width * xFactor, windowY, depth / 2 + 0.065);
      building.add(window);
    }

    if (variant === 1) {
      for (const xFactor of [-0.27, 0.27]) {
        const upperWindow = new THREE.Mesh(SHARED_GEOMETRIES.box, windowMaterial);
        upperWindow.scale.set(0.55, 0.58, 0.09);
        upperWindow.position.set(width * xFactor, height - 1.05, depth / 2 + 0.065);
        building.add(upperWindow);
      }
      const balcony = new THREE.Mesh(SHARED_GEOMETRIES.box, DARK_TRIM_MATERIAL);
      balcony.scale.set(width * 0.72, 0.12, 0.48);
      balcony.position.set(0, height * 0.58, depth / 2 + 0.22);
      building.add(balcony);
    } else if (variant === 2) {
      const awning = new THREE.Mesh(SHARED_GEOMETRIES.box, roofMaterial);
      awning.scale.set(width * 0.8, 0.12, 0.62);
      awning.position.set(0, 1.82, depth / 2 + 0.28);
      awning.rotation.x = -0.12;
      building.add(awning);

      const sign = new THREE.Mesh(SHARED_GEOMETRIES.box, TRIM_MATERIAL);
      sign.scale.set(0.9, 0.46, 0.1);
      sign.position.set(width * 0.22, 2.35, depth / 2 + 0.07);
      building.add(sign);
    } else {
      const chimney = new THREE.Mesh(SHARED_GEOMETRIES.box, DARK_TRIM_MATERIAL);
      chimney.scale.set(0.34, 0.92, 0.38);
      chimney.position.set(width * 0.25, height + 0.64, -depth * 0.18);
      building.add(chimney);
    }

    building.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.castShadow = false;
      child.receiveShadow = false;
    });
    return building;
  }

  private createClouds(): void {
    const geometry = new THREE.SphereGeometry(1, 12, 8);

    for (let index = 0; index < 9; index += 1) {
      const cloud = new THREE.Group();
      for (let puff = 0; puff < 4; puff += 1) {
        const mesh = new THREE.Mesh(geometry, this.cloudMaterial);
        mesh.position.set(puff * 1.25 - 1.9, Math.abs(1.5 - puff) * -0.18, 0);
        mesh.scale.set(1.4 + puff * 0.12, 0.72 + (puff % 2) * 0.25, 0.9);
        cloud.add(mesh);
      }
      cloud.position.set(
        -29 + (index % 5) * 13,
        10 + (index % 3) * 3.2,
        -18 - index * 17,
      );
      this.clouds.push({
        object: cloud,
        speed: 0.25 + (index % 4) * 0.08,
        phase: index * 0.74,
      });
      this.object.add(cloud);
    }
  }

  private createBirds(): void {
    for (let index = 0; index < 5; index += 1) {
      const object = new THREE.Group();
      const body = new THREE.Mesh(SHARED_GEOMETRIES.birdBody, BIRD_MATERIAL);
      body.scale.set(1.35, 0.7, 0.6);
      const leftWing = new THREE.Mesh(SHARED_GEOMETRIES.birdWing, BIRD_MATERIAL);
      leftWing.position.x = -0.42;
      leftWing.rotation.z = 0.12;
      const rightWing = new THREE.Mesh(SHARED_GEOMETRIES.birdWing, BIRD_MATERIAL);
      rightWing.position.x = 0.42;
      rightWing.rotation.z = -0.12;
      object.add(body, leftWing, rightWing);
      object.position.set(
        -22 + index * 9,
        7.5 + (index % 3) * 1.4,
        -24 - index * 17,
      );
      object.scale.setScalar(0.72 + (index % 2) * 0.18);
      this.birds.push({
        object,
        leftWing,
        rightWing,
        speed: 1.4 + (index % 3) * 0.38,
        phase: index * 0.83,
      });
      this.object.add(object);
    }
  }

  private createAirplanes(): void {
    for (let index = 0; index < 2; index += 1) {
      const object = new THREE.Group();
      const material = PLANE_MATERIALS[index % PLANE_MATERIALS.length] ?? PLANE_MATERIALS[0];
      const accentMaterial = PLANE_MATERIALS[(index + 1) % PLANE_MATERIALS.length] ?? PLANE_MATERIALS[1];
      const body = new THREE.Mesh(SHARED_GEOMETRIES.planeBody, material);
      body.rotation.z = Math.PI / 2;
      const nose = new THREE.Mesh(SHARED_GEOMETRIES.planeNose, accentMaterial);
      nose.position.x = 0.58;
      const wings = new THREE.Mesh(SHARED_GEOMETRIES.box, accentMaterial);
      wings.scale.set(0.72, 0.07, 1.55);
      const tail = new THREE.Mesh(SHARED_GEOMETRIES.box, accentMaterial);
      tail.scale.set(0.32, 0.5, 0.08);
      tail.position.set(-0.52, 0.22, 0);
      object.add(body, nose, wings, tail);
      const direction: -1 | 1 = index % 2 === 0 ? 1 : -1;
      object.rotation.y = direction > 0 ? 0 : Math.PI;
      object.position.set(
        direction > 0 ? -31 : 31,
        13 + index * 2.2,
        -58 - index * 62,
      );
      object.scale.setScalar(index === 0 ? 0.95 : 0.78);
      this.airplanes.push({
        object,
        speed: 2.1 + index * 0.35,
        direction,
        phase: index * 1.7,
      });
      this.object.add(object);
    }
  }

  private createSky(): THREE.Mesh {
    return new THREE.Mesh(
      new THREE.SphereGeometry(96, 32, 18),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uNight: { value: 0 },
        },
        vertexShader: `
          varying float vHeight;
          void main() {
            vHeight = normalize(position).y;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying float vHeight;
          uniform float uNight;
          void main() {
            vec3 horizon = vec3(1.0, 0.68, 0.56);
            vec3 middle = vec3(0.46, 0.78, 0.88);
            vec3 top = vec3(0.34, 0.35, 0.72);
            float upper = smoothstep(-0.05, 0.72, vHeight);
            vec3 dayColor = mix(horizon, middle, smoothstep(-0.22, 0.2, vHeight));
            dayColor = mix(dayColor, top, upper);
            vec3 nightHorizon = vec3(0.12, 0.18, 0.34);
            vec3 nightMiddle = vec3(0.045, 0.075, 0.19);
            vec3 nightTop = vec3(0.012, 0.018, 0.075);
            vec3 nightColor = mix(nightHorizon, nightMiddle, smoothstep(-0.2, 0.22, vHeight));
            nightColor = mix(nightColor, nightTop, upper);
            vec3 color = mix(dayColor, nightColor, uNight);
            gl_FragColor = vec4(color, 1.0);
          }
        `,
      }),
    );
  }

  private createStars(): THREE.Points {
    const positions: number[] = [];
    for (let index = 0; index < 110; index += 1) {
      const x = -72 + this.random(index + 41, 1, 0) * 144;
      const y = 8 + this.random(index + 53, -1, 1) * 48;
      const z = -92 + this.random(index + 67, 1, 2) * 115;
      positions.push(x, y, z);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    return new THREE.Points(geometry, this.starMaterial);
  }

  private assetScale(key: EnvironmentAssetKey): number {
    switch (key) {
      case 'tree':
        return 1.45;
      case 'pine':
        return 1.3;
      case 'rocks':
        return 1.15;
      case 'flowers':
        return 1.25;
      case 'mushrooms':
        return 1.35;
    }
  }

  private random(seed: number, side: number, index: number): number {
    let value = Math.imul(seed + 1, 0x45d9f3b) ^ Math.imul(index + 11, 0x27d4eb2d) ^ (side < 0 ? 0x9e3779b9 : 0);
    value ^= value >>> 16;
    return (value >>> 0) / 0x1_0000_0000;
  }
}
