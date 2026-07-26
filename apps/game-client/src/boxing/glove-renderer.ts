import * as THREE from 'three';
import type { HandPoint } from '@motion-game/shared-types';

export class GloveRenderer {
  readonly group = new THREE.Group();

  private readonly leftGlove: THREE.Group;
  private readonly rightGlove: THREE.Group;

  private leftPos = new THREE.Vector3(0, 0, 0);
  private rightPos = new THREE.Vector3(0, 0, 0);
  private leftPrevPos = new THREE.Vector3(0, 0, 0);
  private rightPrevPos = new THREE.Vector3(0, 0, 0);

  private leftSpeed = 0;
  private rightSpeed = 0;
  private lastUpdate = performance.now();

  constructor(private viewportWidth: number, private viewportHeight: number) {
    this.leftGlove = this.createGloveMesh(0x00e5ff, 0x00838f);
    this.rightGlove = this.createGloveMesh(0xff3d00, 0xbf360c);

    this.leftGlove.position.set(-999, -999, 0);
    this.rightGlove.position.set(-999, -999, 0);

    this.group.add(this.leftGlove);
    this.group.add(this.rightGlove);
  }

  updateViewport(width: number, height: number): void {
    this.viewportWidth = width;
    this.viewportHeight = height;
  }

  updateHandPoints(left: HandPoint | null, right: HandPoint | null): void {
    const now = performance.now();
    const dt = Math.max(0.008, (now - this.lastUpdate) / 1000);
    this.lastUpdate = now;

    if (left && left.confidence > 0.1) {
      const wx = (left.x - 0.5) * this.viewportWidth;
      const wy = (0.5 - left.y) * this.viewportHeight;

      this.leftPrevPos.copy(this.leftPos);
      this.leftPos.set(wx, wy, 0.5);

      this.leftSpeed = this.leftPos.distanceTo(this.leftPrevPos) / dt;

      this.leftGlove.position.copy(this.leftPos);
      this.orientGlove(this.leftGlove, this.leftPos, this.leftPrevPos, true);
    } else {
      this.leftGlove.position.set(-999, -999, 0);
      this.leftSpeed = 0;
    }

    if (right && right.confidence > 0.1) {
      const wx = (right.x - 0.5) * this.viewportWidth;
      const wy = (0.5 - right.y) * this.viewportHeight;

      this.rightPrevPos.copy(this.rightPos);
      this.rightPos.set(wx, wy, 0.5);

      this.rightSpeed = this.rightPos.distanceTo(this.rightPrevPos) / dt;

      this.rightGlove.position.copy(this.rightPos);
      this.orientGlove(this.rightGlove, this.rightPos, this.rightPrevPos, false);
    } else {
      this.rightGlove.position.set(-999, -999, 0);
      this.rightSpeed = 0;
    }
  }

  updateWorldPoint(hand: 'left' | 'right', x: number, y: number): void {
    const now = performance.now();
    const dt = Math.max(0.008, (now - this.lastUpdate) / 1000);
    this.lastUpdate = now;

    if (hand === 'left') {
      this.leftPrevPos.copy(this.leftPos);
      this.leftPos.set(x, y, 0.5);
      this.leftSpeed = this.leftPos.distanceTo(this.leftPrevPos) / dt;
      this.leftGlove.position.copy(this.leftPos);
      this.orientGlove(this.leftGlove, this.leftPos, this.leftPrevPos, true);
    } else {
      this.rightPrevPos.copy(this.rightPos);
      this.rightPos.set(x, y, 0.5);
      this.rightSpeed = this.rightPos.distanceTo(this.rightPrevPos) / dt;
      this.rightGlove.position.copy(this.rightPos);
      this.orientGlove(this.rightGlove, this.rightPos, this.rightPrevPos, false);
    }
  }

  getFist(hand: 'left' | 'right'): { position: THREE.Vector3; speed: number } {
    return hand === 'left'
      ? { position: this.leftPos.clone(), speed: this.leftSpeed }
      : { position: this.rightPos.clone(), speed: this.rightSpeed };
  }

  private orientGlove(
    glove: THREE.Group,
    pos: THREE.Vector3,
    prevPos: THREE.Vector3,
    isLeft: boolean,
  ): void {
    const dx = pos.x - prevPos.x;
    const dy = pos.y - prevPos.y;
    const dist = Math.hypot(dx, dy);

    if (dist > 0.05) {
      const angle = Math.atan2(dy, dx);
      glove.rotation.z = angle - Math.PI / 2;
    } else {
      glove.rotation.z = isLeft ? 0.2 : -0.2;
    }
  }

  private createGloveMesh(mainColor: number, cuffColor: number): THREE.Group {
    const group = new THREE.Group();

    // Main Padded Glove Head
    const mainGeo = new THREE.SphereGeometry(0.38, 24, 24);
    mainGeo.scale(1.0, 1.25, 0.85);
    const mainMat = new THREE.MeshStandardMaterial({
      color: mainColor,
      roughness: 0.3,
      metalness: 0.1,
      emissive: mainColor,
      emissiveIntensity: 0.2,
    });
    const mainMesh = new THREE.Mesh(mainGeo, mainMat);
    group.add(mainMesh);

    // Glove Thumb
    const thumbGeo = new THREE.SphereGeometry(0.18, 16, 16);
    thumbGeo.scale(0.8, 1.1, 0.8);
    const thumbMesh = new THREE.Mesh(thumbGeo, mainMat);
    thumbMesh.position.set(-0.25, 0.05, 0.1);
    thumbMesh.rotation.z = 0.5;
    group.add(thumbMesh);

    // Glove Wrist Cuff Band
    const cuffGeo = new THREE.CylinderGeometry(0.26, 0.28, 0.2, 20);
    const cuffMat = new THREE.MeshStandardMaterial({
      color: cuffColor,
      roughness: 0.4,
      metalness: 0.2,
    });
    const cuffMesh = new THREE.Mesh(cuffGeo, cuffMat);
    cuffMesh.position.set(0, -0.38, 0);
    group.add(cuffMesh);

    // White Trim Band
    const trimGeo = new THREE.TorusGeometry(0.27, 0.03, 12, 24);
    const trimMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const trimMesh = new THREE.Mesh(trimGeo, trimMat);
    trimMesh.position.set(0, -0.28, 0);
    trimMesh.rotation.x = Math.PI / 2;
    group.add(trimMesh);

    return group;
  }
}
