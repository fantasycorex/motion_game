import type * as THREE from 'three';

export type TargetHand = 'left' | 'right' | 'either';

export type ObstacleType = 'beam-high' | 'wall-left' | 'wall-right';

export interface TargetConfig {
  hand: TargetHand;
  mainColor: number;
  innerColor: number;
  points: number;
  radius: number;
  label: string;
}

export const TARGET_CONFIGS: Record<TargetHand, TargetConfig> = {
  left: {
    hand: 'left',
    mainColor: 0x00e5ff,
    innerColor: 0x00838f,
    points: 10,
    radius: 0.7,
    label: 'KIRI',
  },
  right: {
    hand: 'right',
    mainColor: 0xff3d00,
    innerColor: 0xb71c1c,
    points: 10,
    radius: 0.7,
    label: 'KANAN',
  },
  either: {
    hand: 'either',
    mainColor: 0xffd700,
    innerColor: 0xff8f00,
    points: 25,
    radius: 0.85,
    label: 'BEBAS',
  },
};

export interface ActiveTarget {
  id: number;
  config: TargetConfig;
  mesh: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  rotSpeed: THREE.Vector3;
  hit: boolean;
  hitAt?: number;
  spawnTime: number;
}

export interface ActiveObstacle {
  id: number;
  type: ObstacleType;
  mesh: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  dodged: boolean;
  spawnTime: number;
}

export interface PunchResult {
  target: ActiveTarget;
  hand: 'left' | 'right';
  speed: number;
  accuracy: number; // 0..1 (1 = perfect center hit)
}
