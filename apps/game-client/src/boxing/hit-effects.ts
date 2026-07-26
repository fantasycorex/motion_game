import * as THREE from 'three';

interface Particle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface Shockwave {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

export class HitEffects {
  readonly group = new THREE.Group();
  private particles: Particle[] = [];
  private shockwaves: Shockwave[] = [];
  private overlayContainer: HTMLElement;

  constructor(private readonly root: HTMLElement) {
    this.overlayContainer = document.createElement('div');
    this.overlayContainer.className = 'boxing-effects-overlay';
    this.root.appendChild(this.overlayContainer);
  }

  update(deltaSeconds: number): void {
    // 1. Update 3D particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.life += deltaSeconds;
      if (p.life >= p.maxLife) {
        this.group.remove(p.mesh);
        this.particles.splice(i, 1);
      } else {
        p.velocity.y -= 12 * deltaSeconds; // Gravity
        p.mesh.position.addScaledVector(p.velocity, deltaSeconds);
        const progress = p.life / p.maxLife;
        p.mesh.scale.setScalar(1 - progress);
      }
    }

    // 2. Update shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i]!;
      sw.life += deltaSeconds;
      if (sw.life >= sw.maxLife) {
        this.group.remove(sw.mesh);
        this.shockwaves.splice(i, 1);
      } else {
        const progress = sw.life / sw.maxLife;
        const scale = 1 + progress * 2.5;
        sw.mesh.scale.set(scale, scale, 1);
        (sw.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - progress;
      }
    }
  }

  spawnPunchSplash(position: THREE.Vector3, color: number, count = 8): void {
    const geo = new THREE.SphereGeometry(0.08, 12, 12);
    const mat = new THREE.MeshBasicMaterial({ color });

    for (let i = 0; i < count; i++) {
      const pMesh = new THREE.Mesh(geo, mat);
      pMesh.position.copy(position);

      const speed = 4 + Math.random() * 6;
      const angle = Math.random() * Math.PI * 2;
      const vx = Math.cos(angle) * speed;
      const vy = Math.sin(angle) * speed + 2;
      const vz = (Math.random() - 0.5) * 4;

      this.group.add(pMesh);
      this.particles.push({
        mesh: pMesh,
        velocity: new THREE.Vector3(vx, vy, vz),
        life: 0,
        maxLife: 0.35 + Math.random() * 0.25,
      });
    }

    // Spawn expanding shockwave ring
    const ringGeo = new THREE.RingGeometry(0.3, 0.45, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.copy(position);
    this.group.add(ringMesh);
    this.shockwaves.push({ mesh: ringMesh, life: 0, maxLife: 0.28 });
  }

  showFloatingText(
    text: string,
    worldX: number,
    worldY: number,
    color = '#ffffff',
    isCombo = false,
  ): void {
    const el = document.createElement('div');
    el.className = `boxing-floating-score ${isCombo ? 'is-combo' : ''}`;
    el.textContent = text;
    el.style.color = color;

    const rect = this.root.getBoundingClientRect();
    const viewportWidth = 16;
    const viewportHeight = 9;
    const screenX = (worldX / viewportWidth + 0.5) * rect.width;
    const screenY = (0.5 - worldY / viewportHeight) * rect.height;

    el.style.left = `${screenX}px`;
    el.style.top = `${screenY}px`;

    this.overlayContainer.appendChild(el);

    let life = 0;
    const interval = window.setInterval(() => {
      life += 0.03;
      const currentY = screenY - life * 50;
      el.style.top = `${currentY}px`;
      el.style.opacity = String(Math.max(0, 1 - life / 0.8));

      if (life >= 0.8) {
        window.clearInterval(interval);
        el.remove();
      }
    }, 30);
  }

  clear(): void {
    for (const p of this.particles) this.group.remove(p.mesh);
    for (const sw of this.shockwaves) this.group.remove(sw.mesh);
    this.particles.length = 0;
    this.shockwaves.length = 0;
    this.overlayContainer.innerHTML = '';
  }

  destroy(): void {
    this.clear();
    this.overlayContainer.remove();
  }
}
