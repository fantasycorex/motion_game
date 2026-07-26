export class FruitNinjaHud {
  readonly element: HTMLDivElement;
  private scoreText: HTMLElement;
  private highScoreText: HTMLElement;
  private slicedText: HTMLElement;
  private comboBadge: HTMLElement;
  private comboTimer = 0;

  constructor(onBackToMenu: () => void) {
    this.element = document.createElement('div');
    this.element.className = 'fn-hud-overlay';
    this.element.innerHTML = `
      <div class="fn-hud-top">
        <button id="fn-top-menu-btn" class="fn-btn fn-btn-secondary fn-top-menu-btn" type="button">🏠 Menu Utama</button>
        <div class="fn-stat-card">
          <span class="fn-stat-label">SKOR</span>
          <strong id="fn-score-val" class="fn-stat-value">0</strong>
        </div>
        <div class="fn-stat-card fn-center-card">
          <div id="fn-combo-badge" class="fn-combo-badge" hidden>DOUBLE SLICE x2!</div>
        </div>
        <div class="fn-stat-card align-right">
          <span class="fn-stat-label">REKOD TERTINGGI</span>
          <strong id="fn-high-score-val" class="fn-stat-value">0</strong>
        </div>
      </div>
      <div class="fn-hud-bottom">
        <button id="fn-menu-btn" class="fn-btn fn-btn-secondary">Menu Utama</button>
        <div class="fn-sliced-counter">Terpotong: <strong id="fn-sliced-count">0</strong></div>
      </div>
    `;

    this.scoreText = this.element.querySelector('#fn-score-val')!;
    this.highScoreText = this.element.querySelector('#fn-high-score-val')!;
    this.slicedText = this.element.querySelector('#fn-sliced-count')!;
    this.comboBadge = this.element.querySelector('#fn-combo-badge')!;

    const menuBtn = this.element.querySelector('#fn-menu-btn')!;
    const topMenuBtn = this.element.querySelector('#fn-top-menu-btn')!;
    menuBtn.addEventListener('click', onBackToMenu);
    topMenuBtn.addEventListener('click', onBackToMenu);
  }

  update(score: number, highScore: number, sliced: number): void {
    this.scoreText.textContent = score.toLocaleString();
    this.highScoreText.textContent = highScore.toLocaleString();
    this.slicedText.textContent = sliced.toString();
  }

  triggerCombo(multiplier: number): void {
    this.comboBadge.textContent = multiplier >= 3 ? 'SUPER COMBO x3! 🔥' : 'DOUBLE SLICE x2! ⚡';
    this.comboBadge.hidden = false;
    window.clearTimeout(this.comboTimer);
    this.comboTimer = window.setTimeout(() => {
      this.comboBadge.hidden = true;
    }, 1200);
  }

  destroy(): void {
    window.clearTimeout(this.comboTimer);
    this.element.remove();
  }
}
