import type * as THREE from 'three';

export type FruitType =
  | 'watermelon'
  | 'orange'
  | 'apple'
  | 'banana'
  | 'pineapple'
  | 'coconut'
  | 'strawberry'
  | 'avocado'
  | 'lemon'
  | 'bomb';

export interface FruitConfig {
  type: FruitType;
  radius: number;
  points: number;
  mainColor: number;
  innerColor: number;
  name: string;
  gltfFull?: string;
  gltfHalf1?: string;
  gltfHalf2?: string;
}

export const FRUIT_CONFIGS: Record<FruitType, FruitConfig> = {
  watermelon: {
    type: 'watermelon',
    radius: 1.25,
    points: 10,
    mainColor: 0x2e7d32,
    innerColor: 0xff1744,
    name: 'Watermelon',
    gltfFull: '/assets/gltf/watermelon01.gltf',
    gltfHalf1: '/assets/gltf/watermelon02.gltf',
    gltfHalf2: '/assets/gltf/watermelon03.gltf',
  },
  orange: {
    type: 'orange',
    radius: 0.95,
    points: 15,
    mainColor: 0xef6c00,
    innerColor: 0xff9800,
    name: 'Orange',
    gltfFull: '/assets/gltf/orange01.gltf',
    gltfHalf1: '/assets/gltf/orange02.gltf',
    gltfHalf2: '/assets/gltf/clementine03.gltf',
  },
  apple: {
    type: 'apple',
    radius: 0.9,
    points: 20,
    mainColor: 0xd50000,
    innerColor: 0xfff9c4,
    name: 'Apple',
    gltfFull: '/assets/gltf/applered01.gltf',
    gltfHalf1: '/assets/gltf/applered02.gltf',
    gltfHalf2: '/assets/gltf/applered03.gltf',
  },
  banana: {
    type: 'banana',
    radius: 0.9,
    points: 25,
    mainColor: 0xffeb3b,
    innerColor: 0xfff59d,
    name: 'Banana',
    gltfFull: '/assets/gltf/banana01.gltf',
    gltfHalf1: '/assets/gltf/banana02.gltf',
    gltfHalf2: '/assets/gltf/banana03.gltf',
  },
  pineapple: {
    type: 'pineapple',
    radius: 1.2,
    points: 30,
    mainColor: 0xfbc02d,
    innerColor: 0xfff176,
    name: 'Pineapple',
    gltfFull: '/assets/gltf/pineapple01.gltf',
    gltfHalf1: '/assets/gltf/pineapple02.gltf',
    gltfHalf2: '/assets/gltf/pineapple03.gltf',
  },
  coconut: {
    type: 'coconut',
    radius: 1.0,
    points: 25,
    mainColor: 0x5d4037,
    innerColor: 0xffffff,
    name: 'Coconut',
    gltfFull: '/assets/gltf/coconut01.gltf',
    gltfHalf1: '/assets/gltf/coconut02.gltf',
    gltfHalf2: '/assets/gltf/coconut03.gltf',
  },
  strawberry: {
    type: 'strawberry',
    radius: 0.85,
    points: 20,
    mainColor: 0xe53935,
    innerColor: 0xff8a80,
    name: 'Strawberry',
    gltfFull: '/assets/gltf/strawberry01.gltf',
    gltfHalf1: '/assets/gltf/strawberry02.gltf',
    gltfHalf2: '/assets/gltf/strawberry03.gltf',
  },
  avocado: {
    type: 'avocado',
    radius: 0.9,
    points: 25,
    mainColor: 0x33691e,
    innerColor: 0xdce775,
    name: 'Avocado',
    gltfFull: '/assets/gltf/avocado01.gltf',
    gltfHalf1: '/assets/gltf/avocado02.gltf',
    gltfHalf2: '/assets/gltf/avocado02.gltf',
  },
  lemon: {
    type: 'lemon',
    radius: 0.85,
    points: 15,
    mainColor: 0xfbc02d,
    innerColor: 0xffeb3b,
    name: 'Lemon',
    gltfFull: '/assets/gltf/lemon01.gltf',
    gltfHalf1: '/assets/gltf/lemon02.gltf',
    gltfHalf2: '/assets/gltf/lemon03.gltf',
  },
  bomb: {
    type: 'bomb',
    radius: 0.95,
    points: -50,
    mainColor: 0x111111,
    innerColor: 0xff1744,
    name: 'BOMB',
  },
};

export interface ActiveHalf {
  id: number;
  mesh: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  rotSpeed: THREE.Vector3;
  sliced: boolean;
}

export interface ActiveWedge {
  mesh: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  rotSpeed: THREE.Vector3;
}

export interface ActiveFruit {
  id: number;
  config: FruitConfig;
  mesh: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  rotationSpeed: THREE.Vector3;
  sliced: boolean;
  slicedAt?: number;
  halves?: ActiveHalf[];
  wedges?: ActiveWedge[];
  spawnTime: number;
}

export interface BladePoint {
  x: number; // World coordinates
  y: number;
  timestamp: number;
}

export interface LineSegment {
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  hand: 'left' | 'right';
  speed: number;
}

export interface SliceResult {
  fruit: ActiveFruit;
  targetHalf?: ActiveHalf;
  sliceAngle: number;
  hand: 'left' | 'right';
  speed: number;
}
