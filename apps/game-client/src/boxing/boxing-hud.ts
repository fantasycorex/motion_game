export class BoxingHud {
  readonly root: HTMLElement;
  private scoreEl!: HTMLElement;
  private bestScoreEl!: HTMLElement;
  private hpBarEl!: HTMLElement;
  private punchCountEl!: HTMLElement;
  private comboBadgeEl!: HTMLElement;
  private comboTextEl!: HTMLElement;
  private warningEl!: HTMLElement;
  private gameOverEl!: HTMLElement;
  private guideModalEl!: HTMLElement;

  private comboTimer = 0;

  constructor(private readonly onMenuClick: () => void, private readonly onStartGame: () => void) {
    this.root = document.createElement('div');
    this.root.className = 'boxing-hud';
    this.buildHud();
  }

  update(score: number, bestScore: number, hp: number, totalHits: number): void {
    this.scoreEl.textContent = score.toLocaleString();
    this.bestScoreEl.textContent = bestScore.toLocaleString();
    this.punchCountEl.textContent = String(totalHits);

    // Update HP bar (10 segments)
    const hpPercent = Math.max(0, Math.min(100, (hp / 10) * 100));
    this.hpBarEl.style.width = `${hpPercent}%`;
    if (hp <= 3) {
      this.hpBarEl.style.background = '#ff1744';
    } else if (hp <= 6) {
      this.hpBarEl.style.background = '#ff9100';
    } else {
      this.hpBarEl.style.background = '#00e676';
    }
  }

  showHowToPlay(): void {
    this.guideModalEl.classList.add('is-active');
  }

  hideHowToPlay(): void {
    this.guideModalEl.classList.remove('is-active');
  }

  triggerCombo(multiplier: number): void {
    window.clearTimeout(this.comboTimer);
    this.comboTextEl.textContent = `RHYTHM COMBO x${multiplier}! 🥊`;
    this.comboBadgeEl.classList.add('is-active');

    this.comboTimer = window.setTimeout(() => {
      this.comboBadgeEl.classList.remove('is-active');
    }, 1000);
  }

  triggerDodgeWarning(message = 'ELAK! / DODGE!'): void {
    this.warningEl.textContent = message;
    this.warningEl.classList.add('is-active');
    window.setTimeout(() => {
      this.warningEl.classList.remove('is-active');
    }, 900);
  }

  showGameOver(finalScore: number, bestScore: number): void {
    const finalScoreEl = this.gameOverEl.querySelector('#boxing-final-score');
    const bestScoreEl = this.gameOverEl.querySelector('#boxing-best-score');
    if (finalScoreEl) finalScoreEl.textContent = finalScore.toLocaleString();
    if (bestScoreEl) bestScoreEl.textContent = bestScore.toLocaleString();

    this.gameOverEl.classList.add('is-active');
  }

  hideGameOver(): void {
    this.gameOverEl.classList.remove('is-active');
  }

  destroy(): void {
    window.clearTimeout(this.comboTimer);
    this.root.remove();
  }

  private buildHud(): void {
    this.root.innerHTML = `
      <div class="boxing-hud-top">
        <div class="boxing-card">
          <span class="card-label">SKOR</span>
          <span id="boxing-score" class="card-value">0</span>
        </div>
        
        <div class="boxing-hp-container">
          <span class="hp-label">NYAWA / HEALTH</span>
          <div class="hp-bar-bg">
            <div id="boxing-hp-bar" class="hp-bar-fill" style="width: 100%;"></div>
          </div>
        </div>

        <div class="boxing-card">
          <span class="card-label">REKOD TERTINGGI</span>
          <span id="boxing-best-score" class="card-value">0</span>
        </div>
      </div>

      <div id="boxing-combo-badge" class="boxing-combo-badge">
        <span id="boxing-combo-text">RHYTHM COMBO x2! 🥊</span>
      </div>

      <div id="boxing-warning" class="boxing-warning">
        ELAK! / DODGE!
      </div>

      <div class="boxing-hud-bottom">
        <button id="boxing-menu-btn" class="hud-menu-btn" type="button">Menu Utama</button>
        <div class="boxing-count-card">Tumbukan: <span id="boxing-punch-count">0</span></div>
      </div>

      <!-- How To Play Modal Guide -->
      <div id="boxing-guide-modal" class="boxing-game-over is-active">
        <div class="game-over-box guide-box">
          <h2>🥊 CARA MAIN / HOW TO PLAY</h2>
          <p class="go-subtitle">Ketik/Tumbuk mengikut ritma apabila sasaran menghampiri bulatan gelanggang!</p>

          <div class="guide-grid">
            <div class="guide-item">
              <span class="guide-icon cyan">🔵</span>
              <strong>TANGAN KIRI</strong>
              <p>Tumbuk Sasaran Cyan/Biru dengan Tangan Kiri</p>
            </div>

            <div class="guide-item">
              <span class="guide-icon red">🔴</span>
              <strong>TANGAN KANAN</strong>
              <p>Tumbuk Sasaran Merah dengan Tangan Kanan</p>
            </div>

            <div class="guide-item">
              <span class="guide-icon gold">🟡</span>
              <strong>MANA-MANA TANGAN</strong>
              <p>Bonus Emas! Tumbuk dengan mana-mana tangan</p>
            </div>

            <div class="guide-item">
              <span class="guide-icon warning">⚠️</span>
              <strong>ELAK HALANGAN</strong>
              <p>Tunduk bawah Palang Merah & Condong badan elak Dinding Side!</p>
            </div>
          </div>

          <button id="boxing-start-game-btn" class="start-button" type="button" style="margin-top: 20px;">MULA TINJU! / START!</button>
        </div>
      </div>

      <!-- Game Over Modal -->
      <div id="boxing-game-over" class="boxing-game-over">
        <div class="game-over-box">
          <h2>TUMBANG! / GAME OVER</h2>
          <p class="go-subtitle">Kemenangan milik pencabar!</p>
          <div class="go-scores">
            <div><span>Skor Akhir:</span> <strong id="boxing-final-score">0</strong></div>
            <div><span>Rekod Terbaik:</span> <strong id="boxing-best-score">0</strong></div>
          </div>
          <button id="boxing-restart-menu-btn" class="start-button" type="button">Kembali ke Menu</button>
        </div>
      </div>
    `;

    document.body.appendChild(this.root);

    this.scoreEl = this.root.querySelector('#boxing-score')!;
    this.bestScoreEl = this.root.querySelector('#boxing-best-score')!;
    this.hpBarEl = this.root.querySelector('#boxing-hp-bar')!;
    this.punchCountEl = this.root.querySelector('#boxing-punch-count')!;
    this.comboBadgeEl = this.root.querySelector('#boxing-combo-badge')!;
    this.comboTextEl = this.root.querySelector('#boxing-combo-text')!;
    this.warningEl = this.root.querySelector('#boxing-warning')!;
    this.gameOverEl = this.root.querySelector('#boxing-game-over')!;
    this.guideModalEl = this.root.querySelector('#boxing-guide-modal')!;

    const menuBtn = this.root.querySelector('#boxing-menu-btn')!;
    const restartMenuBtn = this.root.querySelector('#boxing-restart-menu-btn')!;
    const startGameBtn = this.root.querySelector('#boxing-start-game-btn')!;

    menuBtn.addEventListener('click', () => this.onMenuClick());
    restartMenuBtn.addEventListener('click', () => this.onMenuClick());
    startGameBtn.addEventListener('click', () => {
      this.hideHowToPlay();
      this.onStartGame();
    });
  }
}
