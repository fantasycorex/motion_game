import * as THREE from 'three';
import { TARGET_CONFIGS, type ActiveObstacle, type ActiveTarget, type ObstacleType, type TargetHand } from './types.js';

export class TargetSpawner {
  readonly group = new THREE.Group();

  private targets: ActiveTarget[] = [];
  private obstacles: ActiveObstacle[] = [];
  private nextId = 1;

  // Rhythm Ring Guide Markers at Z = 0
  private strikeZoneRings: THREE.Mesh[] = [];

  constructor(private viewportWidth: number, private viewportHeight: number) {
    this.createStrikeZoneGuide();
  }

  updateViewport(width: number, height: number): void {
    this.viewportWidth = width;
    this.viewportHeight = height;
  }

  private createStrikeZoneGuide(): void {
    // 2 Glowing Target Rings in 3D space marking the exact hit zone (Z = 0)
    const ringGeo = new THREE.RingGeometry(0.8, 0.95, 32);
    const leftRingMat = new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
    });
    const rightRingMat = new THREE.MeshBasicMaterial({
      color: 0xff3d00,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
    });

    const leftRing = new THREE.Mesh(ringGeo, leftRingMat);
    const rightRing = new THREE.Mesh(ringGeo, rightRingMat);

    leftRing.position.set(-this.viewportWidth * 0.22, 0, 0);
    rightRing.position.set(this.viewportWidth * 0.22, 0, 0);

    this.group.add(leftRing);
    this.group.add(rightRing);
    this.strikeZoneRings.push(leftRing, rightRing);
  }

  spawnTarget(forceHand?: TargetHand): ActiveTarget {
    const handOptions: TargetHand[] = ['left', 'right', 'left', 'right', 'either'];
    const hand = forceHand ?? handOptions[Math.floor(Math.random() * handOptions.length)]!;
    const config = TARGET_CONFIGS[hand];

    const mesh = this.createTargetMesh(config);

    // Spawn far back at Z = -28, flying down the rhythm lane to Z = 0
    let spawnX = (Math.random() - 0.5) * (this.viewportWidth * 0.55);
    if (hand === 'left') spawnX = -Math.abs(spawnX) - 0.5;
    if (hand === 'right') spawnX = Math.abs(spawnX) + 0.5;

    const spawnY = (Math.random() - 0.5) * (this.viewportHeight * 0.4);
    const spawnZ = -28;

    mesh.position.set(spawnX, spawnY, spawnZ);
    mesh.scale.setScalar(0.35); // Small in distance

    const activeTarget: ActiveTarget = {
      id: this.nextId++,
      config,
      mesh,
      position: mesh.position,
      velocity: new THREE.Vector3(0, 0, 11.5), // Rhythm travel speed
      rotSpeed: new THREE.Vector3(0, 0, (Math.random() - 0.5) * 2),
      hit: false,
      spawnTime: performance.now(),
    };

    this.targets.push(activeTarget);
    this.group.add(mesh);
    return activeTarget;
  }

  spawnObstacle(): ActiveObstacle {
    const types: ObstacleType[] = ['beam-high', 'wall-left', 'wall-right'];
    const type = types[Math.floor(Math.random() * types.length)]!;
    const mesh = this.createObstacleMesh(type);

    const spawnZ = -30;
    let spawnX = 0;
    let spawnY = 0;

    if (type === 'beam-high') {
      spawnY = this.viewportHeight * 0.22;
    } else if (type === 'wall-left') {
      spawnX = -this.viewportWidth * 0.25;
    } else if (type === 'wall-right') {
      spawnX = this.viewportWidth * 0.25;
    }

    mesh.position.set(spawnX, spawnY, spawnZ);

    const obstacle: ActiveObstacle = {
      id: this.nextId++,
      type,
      mesh,
      position: mesh.position,
      velocity: new THREE.Vector3(0, 0, 13.0),
      dodged: false,
      spawnTime: performance.now(),
    };

    this.obstacles.push(obstacle);
    this.group.add(mesh);
    return obstacle;
  }

  update(deltaSeconds: number): { missedTargets: ActiveTarget[]; hitObstacles: ActiveObstacle[] } {
    const missedTargets: ActiveTarget[] = [];
    const hitObstacles: ActiveObstacle[] = [];
    const despawnZ = 3.5;

    // 1. Update targets (Depth scaling Z = -28 to Z = 0)
    for (let i = this.targets.length - 1; i >= 0; i--) {
      const target = this.targets[i]!;

      if (!target.hit) {
        target.mesh.position.z += target.velocity.z * deltaSeconds;
        target.mesh.position.x += target.velocity.x * deltaSeconds;
        target.mesh.position.y += target.velocity.y * deltaSeconds;

        target.mesh.rotation.z += target.rotSpeed.z * deltaSeconds;

        // Dynamic depth scale: small far away, full-size at strike zone
        const distProgress = Math.max(0, Math.min(1, (target.mesh.position.z + 28) / 28));
        const currentScale = 0.35 + distProgress * 0.65;
        target.mesh.scale.setScalar(currentScale);

        // Target passed strike zone without being hit
        if (target.mesh.position.z > 1.4) {
          missedTargets.push(target);
          this.removeTargetAtIndex(i);
        }
      } else {
        // Hit explosion scaling animation
        const age = performance.now() - (target.hitAt ?? 0);
        if (age > 250) {
          this.removeTargetAtIndex(i);
        } else {
          const scale = 1 + (age / 250) * 0.6;
          target.mesh.scale.setScalar(scale);
        }
      }
    }

    // 2. Update obstacles
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i]!;
      obs.mesh.position.z += obs.velocity.z * deltaSeconds;

      if (obs.mesh.position.z >= -0.5 && obs.mesh.position.z <= 0.8 && !obs.dodged) {
        hitObstacles.push(obs);
      }

      if (obs.mesh.position.z > despawnZ) {
        this.removeObstacleAtIndex(i);
      }
    }

    return { missedTargets, hitObstacles };
  }

  markTargetHit(target: ActiveTarget): void {
    if (target.hit) return;
    target.hit = true;
    target.hitAt = performance.now();
  }

  markObstacleDodged(obstacle: ActiveObstacle): void {
    obstacle.dodged = true;
  }

  getActiveTargets(): ActiveTarget[] {
    return this.targets.filter((t) => !t.hit);
  }

  getActiveObstacles(): ActiveObstacle[] {
    return this.obstacles.filter((o) => !o.dodged);
  }

  clear(): void {
    for (const t of this.targets) this.group.remove(t.mesh);
    for (const o of this.obstacles) this.group.remove(o.mesh);
    this.targets.length = 0;
    this.obstacles.length = 0;
  }

  private removeTargetAtIndex(index: number): void {
    const t = this.targets[index];
    if (t) this.group.remove(t.mesh);
    this.targets.splice(index, 1);
  }

  private removeObstacleAtIndex(index: number): void {
    const o = this.obstacles[index];
    if (o) this.group.remove(o.mesh);
    this.obstacles.splice(index, 1);
  }

  private createTargetMesh(config: typeof TARGET_CONFIGS[TargetHand]): THREE.Group {
    const group = new THREE.Group();

    // Outer Target Pad Ring
    const outerGeo = new THREE.CylinderGeometry(config.radius, config.radius * 0.95, 0.22, 32);
    const outerMat = new THREE.MeshStandardMaterial({
      color: 0x111625,
      roughness: 0.3,
      metalness: 0.7,
    });
    const outerMesh = new THREE.Mesh(outerGeo, outerMat);
    outerMesh.rotation.x = Math.PI / 2;
    group.add(outerMesh);

    // Inner Target Surface
    const innerGeo = new THREE.CylinderGeometry(config.radius * 0.78, config.radius * 0.78, 0.24, 32);
    const innerMat = new THREE.MeshStandardMaterial({
      color: config.mainColor,
      emissive: config.mainColor,
      emissiveIntensity: 0.55,
      roughness: 0.2,
    });
    const innerMesh = new THREE.Mesh(innerGeo, innerMat);
    innerMesh.rotation.x = Math.PI / 2;
    group.add(innerMesh);

    // Bullseye Ring
    const ringGeo = new THREE.TorusGeometry(config.radius * 0.45, 0.04, 16, 32);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.z = 0.13;
    group.add(ringMesh);

    // Center Core Dot
    const coreGeo = new THREE.SphereGeometry(config.radius * 0.2, 16, 16);
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.position.z = 0.14;
    group.add(coreMesh);

    return group;
  }

  private createObstacleMesh(type: ObstacleType): THREE.Group {
    const group = new THREE.Group();

    let width = 12;
    let height = 1.2;
    const color = type === 'beam-high' ? 0xff1744 : 0xff9100;

    if (type !== 'beam-high') {
      width = 4.5;
      height = 10;
    }

    const geo = new THREE.BoxGeometry(width, height, 0.3);
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.6,
      transparent: true,
      opacity: 0.75,
    });
    const mesh = new THREE.Mesh(geo, mat);
    group.add(mesh);

    // Glowing border frame
    const frameGeo = new THREE.BoxGeometry(width + 0.1, height + 0.1, 0.32);
    const frameMat = new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true });
    const frameMesh = new THREE.Mesh(frameGeo, frameMat);
    group.add(frameMesh);

    return group;
  }
}
