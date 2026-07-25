import * as THREE from 'three';
import type { HandPoint } from '@motion-game/shared-types';
import type { BladePoint, LineSegment } from './types.js';

const TRAIL_MAX_POINTS = 45;
const TRAIL_LIFETIME_MS = 660;
const MIN_MOVE_DIST = 0.12;

export class BladeRenderer {
  readonly group = new THREE.Group();
  private leftPoints: BladePoint[] = [];
  private rightPoints: BladePoint[] = [];

  private leftMesh: THREE.Mesh;
  private rightMesh: THREE.Mesh;
  private leftGeo: THREE.BufferGeometry;
  private rightGeo: THREE.BufferGeometry;

  private leftCursor: THREE.Mesh;
  private rightCursor: THREE.Mesh;

  constructor(private viewportWidth: number, private viewportHeight: number) {
    this.leftGeo = new THREE.BufferGeometry();
    this.rightGeo = new THREE.BufferGeometry();

    const ribbonMatLeft = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const ribbonMatRight = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.leftMesh = new THREE.Mesh(this.leftGeo, ribbonMatLeft);
    this.rightMesh = new THREE.Mesh(this.rightGeo, ribbonMatRight);
    this.group.add(this.leftMesh);
    this.group.add(this.rightMesh);

    // Tiny dot hand cursors (radius 0.06 - reduced by another half!)
    const cursorGeo = new THREE.CircleGeometry(0.06, 24);
    this.leftCursor = new THREE.Mesh(
      cursorGeo,
      new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.95, side: THREE.DoubleSide }),
    );
    this.rightCursor = new THREE.Mesh(
      cursorGeo,
      new THREE.MeshBasicMaterial({ color: 0xff3d00, transparent: true, opacity: 0.95, side: THREE.DoubleSide }),
    );
    this.leftCursor.visible = false;
    this.rightCursor.visible = false;
    this.group.add(this.leftCursor);
    this.group.add(this.rightCursor);
  }

  updateViewport(width: number, height: number): void {
    this.viewportWidth = width;
    this.viewportHeight = height;
  }

  updateWorldPoint(side: 'left' | 'right', worldX: number, worldY: number, now: number): void {
    const points = side === 'left' ? this.leftPoints : this.rightPoints;
    const cursor = side === 'left' ? this.leftCursor : this.rightCursor;

    cursor.position.set(worldX, worldY, 0.1);
    cursor.visible = true;

    if (points.length > 0 && points[0]) {
      const prev = points[0];
      const dist = Math.hypot(worldX - prev.x, worldY - prev.y);
      if (dist < MIN_MOVE_DIST) {
        // Rapidly prune trail when motion slows or stops
        this.pruneAndRebuild(side, now, true);
        return;
      }

      if (dist > 0.3) {
        points.unshift({
          x: (prev.x + worldX) / 2,
          y: (prev.y + worldY) / 2,
          timestamp: (prev.timestamp + now) / 2,
        });
      }
    }

    points.unshift({ x: worldX, y: worldY, timestamp: now });
    this.pruneAndRebuild(side, now, false);
  }

  updateHand(side: 'left' | 'right', point: HandPoint | null, now: number): void {
    const cursor = side === 'left' ? this.leftCursor : this.rightCursor;

    if (point && point.confidence >= 0.4) {
      const worldX = (point.x - 0.5) * this.viewportWidth;
      const worldY = (0.5 - point.y) * this.viewportHeight;
      this.updateWorldPoint(side, worldX, worldY, now);
    } else {
      cursor.visible = false;
      this.pruneAndRebuild(side, now, true);
    }
  }

  private pruneAndRebuild(side: 'left' | 'right', now: number, fastFade = false): void {
    const points = side === 'left' ? this.leftPoints : this.rightPoints;

    const lifetime = fastFade ? 110 : TRAIL_LIFETIME_MS;

    while (points.length > 0) {
      const last = points[points.length - 1];
      if (last && now - last.timestamp > lifetime) {
        points.pop();
      } else {
        break;
      }
    }

    if (points.length > TRAIL_MAX_POINTS) {
      points.length = TRAIL_MAX_POINTS;
    }

    this.rebuildRibbon(side);
  }

  getActiveSegments(): LineSegment[] {
    const segments: LineSegment[] = [];

    const addFromPoints = (points: BladePoint[], hand: 'left' | 'right') => {
      if (points.length < 2) return;
      const checkCount = Math.min(8, points.length - 1);
      for (let i = 0; i < checkCount; i++) {
        const p1 = points[i];
        const p2 = points[i + 1];
        if (!p1 || !p2) continue;

        const dx = p1.x - p2.x;
        const dy = p1.y - p2.y;
        const dist = Math.hypot(dx, dy);
        const dt = (p1.timestamp - p2.timestamp) / 1000;
        const speed = dt > 0 ? dist / dt : 0;

        segments.push({
          p1: { x: p1.x, y: p1.y },
          p2: { x: p2.x, y: p2.y },
          hand,
          speed,
        });
      }
    };

    addFromPoints(this.leftPoints, 'left');
    addFromPoints(this.rightPoints, 'right');

    return segments;
  }

  private rebuildRibbon(side: 'left' | 'right'): void {
    const points = side === 'left' ? this.leftPoints : this.rightPoints;
    const geo = side === 'left' ? this.leftGeo : this.rightGeo;

    if (points.length < 3) {
      geo.setDrawRange(0, 0);
      return;
    }

    const maxQuads = TRAIL_MAX_POINTS;
    const positions = new Float32Array(maxQuads * 6 * 3);

    let idx = 0;
    const baseWidth = 0.18;

    for (let i = 0; i < points.length - 1; i++) {
      const curr = points[i];
      const next = points[i + 1];
      if (!curr || !next) continue;

      const prevPt = i > 0 && points[i - 1] ? points[i - 1]! : curr;
      const nextPt = i + 2 < points.length && points[i + 2] ? points[i + 2]! : next;

      const tangentX1 = curr.x - nextPt.x;
      const tangentY1 = curr.y - nextPt.y;
      const len1 = Math.hypot(tangentX1, tangentY1);
      if (len1 < 0.001) continue;

      const nx1 = -tangentY1 / len1;
      const ny1 = tangentX1 / len1;

      const tangentX2 = prevPt.x - next.x;
      const tangentY2 = prevPt.y - next.y;
      const len2 = Math.hypot(tangentX2, tangentY2);
      if (len2 < 0.001) continue;

      const nx2 = -tangentY2 / len2;
      const ny2 = tangentX2 / len2;

      const t1 = 1 - i / points.length;
      const t2 = 1 - (i + 1) / points.length;

      const w1 = baseWidth * Math.sin(t1 * Math.PI);
      const w2 = baseWidth * Math.sin(t2 * Math.PI);

      // Triangle 1
      positions[idx++] = curr.x + nx1 * w1;
      positions[idx++] = curr.y + ny1 * w1;
      positions[idx++] = 0.08;

      positions[idx++] = curr.x - nx1 * w1;
      positions[idx++] = curr.y - ny1 * w1;
      positions[idx++] = 0.08;

      positions[idx++] = next.x + nx2 * w2;
      positions[idx++] = next.y + ny2 * w2;
      positions[idx++] = 0.08;

      // Triangle 2
      positions[idx++] = next.x + nx2 * w2;
      positions[idx++] = next.y + ny2 * w2;
      positions[idx++] = 0.08;

      positions[idx++] = curr.x - nx1 * w1;
      positions[idx++] = curr.y - ny1 * w1;
      positions[idx++] = 0.08;

      positions[idx++] = next.x - nx2 * w2;
      positions[idx++] = next.y - ny2 * w2;
      positions[idx++] = 0.08;
    }

    const numVerts = idx / 3;
    geo.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0, idx), 3));
    geo.setDrawRange(0, numVerts);
    geo.computeVertexNormals();
  }

  dispose(): void {
    this.leftGeo.dispose();
    this.rightGeo.dispose();
    (this.leftMesh.material as THREE.Material).dispose();
    (this.rightMesh.material as THREE.Material).dispose();
    (this.leftCursor.material as THREE.Material).dispose();
    (this.rightCursor.material as THREE.Material).dispose();
    this.leftCursor.geometry.dispose();
  }
}
