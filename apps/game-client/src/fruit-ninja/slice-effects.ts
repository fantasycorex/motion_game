import * as THREE from 'three';

interface Particle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface FloatingText {
  element: HTMLDivElement;
  x: number;
  y: number;
  vy: number;
  life: number;
}

export class SliceEffects {
  readonly group = new THREE.Group();
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];
  private container: HTMLElement;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  spawnFruitSplash(position: THREE.Vector3, color: number, count = 5): void {
    const pGeo = new THREE.SphereGeometry(0.12 + Math.random() * 0.1, 8, 8);
    const pMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 });

    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(pGeo, pMat.clone());
      mesh.position.copy(position);

      const speed = 4 + Math.random() * 8;
      const angle = Math.random() * Math.PI * 2;
      const velocity = new THREE.Vector3(
        Math.cos(angle) * speed,
        Math.sin(angle) * speed + (Math.random() - 0.2) * 4,
        (Math.random() - 0.5) * 4,
      );

      const life = 0.3 + Math.random() * 0.4;
      this.particles.push({ mesh, velocity, life: 0, maxLife: life });
      this.group.add(mesh);
    }
  }

  spawnBombExplosion(position: THREE.Vector3): void {
    this.spawnFruitSplash(position, 0xff3d00, 50);
    this.spawnFruitSplash(position, 0xffeb3b, 30);
  }

  showFloatingText(text: string, worldX: number, worldY: number, color = '#ffeb3b', isCombo = false): void {
    const div = document.createElement('div');
    div.className = `fn-floating-score${isCombo ? ' is-combo' : ''}`;
    div.textContent = text;
    div.style.color = color;
    this.container.appendChild(div);

    this.floatingTexts.push({
      element: div,
      x: worldX,
      y: worldY,
      vy: 1.5,
      life: 0,
    });
  }

  update(deltaSeconds: number, viewportWidth: number, viewportHeight: number): void {
    const gravity = -15;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      if (!p) continue;

      p.life += deltaSeconds;
      if (p.life >= p.maxLife) {
        this.group.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }

      p.velocity.y += gravity * deltaSeconds;
      p.mesh.position.addScaledVector(p.velocity, deltaSeconds);
      const alpha = 1 - p.life / p.maxLife;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = alpha;
    }

    const rect = this.container.getBoundingClientRect();
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      if (!ft) continue;

      ft.life += deltaSeconds;
      if (ft.life >= 0.9) {
        ft.element.remove();
        this.floatingTexts.splice(i, 1);
        continue;
      }

      ft.y += ft.vy * deltaSeconds;

      const screenX = ((ft.x / viewportWidth) + 0.5) * rect.width;
      const screenY = ((0.5 - (ft.y / viewportHeight))) * rect.height;

      ft.element.style.transform = `translate3d(${screenX}px, ${screenY}px, 0) scale(${1 + ft.life * 0.4})`;
      ft.element.style.opacity = `${1 - ft.life / 0.9}`;
    }
  }

  clear(): void {
    for (const p of this.particles) {
      if (p) {
        this.group.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
      }
    }
    this.particles.length = 0;

    for (const ft of this.floatingTexts) {
      if (ft) ft.element.remove();
    }
    this.floatingTexts.length = 0;
  }
}
