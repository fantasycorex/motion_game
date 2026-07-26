import { globalDevSettings, DEFAULT_DEV_SETTINGS, type DevSettings } from '../game/dev-settings.js';

export class DevToolsUi {
  private panelElement: HTMLElement | null = null;
  private toggleButton: HTMLButtonElement | null = null;
  private preStartScreen: HTMLElement | null = null;
  private preStartBtn: HTMLButtonElement | null = null;

  onStartRequested?: () => void;

  init(): void {
    this.createPreStartOverlay();
    this.createDevToolsPanel();
  }

  setVisible(visible: boolean): void {
    if (this.panelElement) {
      this.panelElement.style.display = visible ? 'block' : 'none';
    }
  }

  showPreStart(show: boolean): void {
    if (this.preStartScreen) {
      this.preStartScreen.classList.toggle('is-active', show);
    }
    if (this.panelElement) {
      // Dev tools remain available on top-left before and during runner gameplay
      this.panelElement.style.display = 'block';
    }
  }

  private createPreStartOverlay(): void {
    const existing = document.getElementById('pre-start-screen');
    if (existing) existing.remove();

    const screen = document.createElement('section');
    screen.id = 'pre-start-screen';
    screen.className = 'pre-start-screen';
    screen.innerHTML = `
      <div class="pre-start-card">
        <span class="pre-start-kicker">KAWAN CERIA SOFEA</span>
        <h2>Ready for the Run?</h2>
        <p>Adjust developer settings at the top-left if desired, then tap below to start!</p>
        <button id="pre-start-button" class="pre-start-button" type="button">
          <span>🚀</span>
          <strong>START RUN</strong>
        </button>
      </div>
    `;
    document.getElementById('game-root')?.appendChild(screen);

    this.preStartScreen = screen;
    this.preStartBtn = screen.querySelector('#pre-start-button');
    this.preStartBtn?.addEventListener('click', () => {
      this.showPreStart(false);
      this.onStartRequested?.();
    });
  }

  private createDevToolsPanel(): void {
    const existing = document.getElementById('dev-tools-panel');
    if (existing) existing.remove();

    const panel = document.createElement('div');
    panel.id = 'dev-tools-panel';
    panel.className = 'dev-tools-panel';

    const s = globalDevSettings.settings;

    panel.innerHTML = `
      <button id="dev-tools-toggle" class="dev-tools-toggle" type="button" title="Developer Tools">
        🛠️ <span>DEV TOOLS</span>
      </button>
      <div id="dev-tools-drawer" class="dev-tools-drawer is-collapsed">
        <div class="dev-tools-header">
          <h3>🛠️ Developer Settings</h3>
          <button id="dev-tools-close" class="dev-tools-close" type="button">×</button>
        </div>
        <div class="dev-tools-content">
          <div class="dev-control-group">
            <label><span>🚗 Obstacle Rate</span> <strong id="val-obstacleRate">${s.obstacleSpawnRate.toFixed(1)}x</strong></label>
            <input type="range" id="input-obstacleRate" min="0.2" max="3.0" step="0.1" value="${s.obstacleSpawnRate}">
          </div>
          <div class="dev-control-group">
            <label><span>🌙 Night Start Timer</span> <strong id="val-nightStart">${s.nightStartTime}s</strong></label>
            <input type="range" id="input-nightStart" min="10" max="300" step="5" value="${s.nightStartTime}">
          </div>
          <div class="dev-control-group">
            <label><span>🌌 Night Duration</span> <strong id="val-nightDuration">${s.nightDuration}s</strong></label>
            <input type="range" id="input-nightDuration" min="10" max="180" step="5" value="${s.nightDuration}">
          </div>
          <div class="dev-control-group">
            <label><span>🎥 POV Change Start</span> <strong id="val-povStart">${s.povStartTime}s</strong></label>
            <input type="range" id="input-povStart" min="5" max="300" step="5" value="${s.povStartTime}">
          </div>
          <div class="dev-control-group">
            <label><span>📹 POV Change Duration</span> <strong id="val-povDuration">${s.povDuration}s</strong></label>
            <input type="range" id="input-povDuration" min="5" max="120" step="5" value="${s.povDuration}">
          </div>
          <div class="dev-control-group">
            <label><span>🎬 POV-State Distance</span> <strong id="val-heroPovZoom">${s.heroPovZoom.toFixed(1)}m</strong></label>
            <input type="range" id="input-heroPovZoom" min="10.0" max="40.0" step="0.5" value="${s.heroPovZoom}">
          </div>
          <div class="dev-control-group">
            <label><span>🎥 POV-State Height</span> <strong id="val-heroPovHeight">${s.heroPovHeight.toFixed(1)}m</strong></label>
            <input type="range" id="input-heroPovHeight" min="3.0" max="15.0" step="0.5" value="${s.heroPovHeight}">
          </div>
          <div class="dev-control-group">
            <label><span>🔍 Normal POV Distance</span> <strong id="val-povZoom">${s.normalPovZoom.toFixed(1)}m</strong></label>
            <input type="range" id="input-povZoom" min="5.0" max="25.0" step="0.5" value="${s.normalPovZoom}">
          </div>
          <div class="dev-control-group">
            <label><span>📐 Normal POV Height</span> <strong id="val-povHeight">${s.normalPovHeight.toFixed(1)}m</strong></label>
            <input type="range" id="input-povHeight" min="2.5" max="10.0" step="0.5" value="${s.normalPovHeight}">
          </div>
          <div class="dev-control-group">
            <label><span>🪙 Coin Spawn Rate</span> <strong id="val-coinRate">${s.coinSpawnRate.toFixed(1)}x</strong></label>
            <input type="range" id="input-coinRate" min="0.1" max="3.0" step="0.1" value="${s.coinSpawnRate}">
          </div>
          <div class="dev-control-group">
            <label><span>⭐ Star Spawn Rate</span> <strong id="val-starRate">${s.starSpawnRate.toFixed(1)}x</strong></label>
            <input type="range" id="input-starRate" min="0.1" max="3.0" step="0.1" value="${s.starSpawnRate}">
          </div>
          <div class="dev-control-group">
            <label><span>💰 Multi-Coin Chance</span> <strong id="val-multiCoinChance">${Math.round(s.multiCoinChance * 100)}%</strong></label>
            <input type="range" id="input-multiCoinChance" min="0" max="1.0" step="0.05" value="${s.multiCoinChance}">
          </div>
          <div class="dev-control-group">
            <label><span>🏃 Run Speed</span> <strong id="val-runSpeed">${s.normalRunSpeed.toFixed(1)} m/s</strong></label>
            <input type="range" id="input-runSpeed" min="5.0" max="30.0" step="0.5" value="${s.normalRunSpeed}">
          </div>
          <div class="dev-control-group">
            <label><span>⚡ Turbo Duration</span> <strong id="val-turboDur">${s.turboDuration.toFixed(1)}s</strong></label>
            <input type="range" id="input-turboDur" min="1.0" max="20.0" step="0.5" value="${s.turboDuration}">
          </div>
          <div class="dev-control-group">
            <label><span>⚡ Turbo Speed</span> <strong id="val-turboSpeed">${s.turboSpeed.toFixed(1)} m/s</strong></label>
            <input type="range" id="input-turboSpeed" min="15.0" max="50.0" step="1.0" value="${s.turboSpeed}">
          </div>
          <div class="dev-control-group">
            <label><span>🐘 Big Size Duration</span> <strong id="val-bigDur">${s.bigDuration.toFixed(1)}s</strong></label>
            <input type="range" id="input-bigDur" min="2.0" max="45.0" step="1.0" value="${s.bigDuration}">
          </div>
          <div class="dev-control-group">
            <label><span>↔️ Slight Lean Sensitivity</span> <strong id="val-leanEnter">${s.leanEnterThreshold.toFixed(3)}</strong></label>
            <input type="range" id="input-leanEnter" min="0.010" max="0.080" step="0.002" value="${s.leanEnterThreshold}">
          </div>
          <div class="dev-control-group">
            <label><span>⏩ Deep Lean Skip (0.99 = OFF)</span> <strong id="val-leanFast">${s.leanFastThreshold >= 0.98 ? 'OFF' : s.leanFastThreshold.toFixed(2)}</strong></label>
            <input type="range" id="input-leanFast" min="0.15" max="0.99" step="0.02" value="${s.leanFastThreshold}">
          </div>
          <button id="dev-tools-reset" class="dev-tools-reset" type="button">🔄 Reset to Defaults</button>
        </div>
      </div>
    `;
    document.getElementById('game-root')?.appendChild(panel);

    this.panelElement = panel;
    this.toggleButton = panel.querySelector('#dev-tools-toggle');
    const drawer = panel.querySelector('#dev-tools-drawer') as HTMLElement;
    const closeBtn = panel.querySelector('#dev-tools-close');
    const resetBtn = panel.querySelector('#dev-tools-reset');

    const setDrawerOpen = (open: boolean): void => {
      drawer.classList.toggle('is-collapsed', !open);
    };

    this.toggleButton?.addEventListener('click', () => setDrawerOpen(drawer.classList.contains('is-collapsed')));
    closeBtn?.addEventListener('click', () => setDrawerOpen(false));

    resetBtn?.addEventListener('click', () => {
      globalDevSettings.reset();
      this.updateUiFromSettings(DEFAULT_DEV_SETTINGS);
    });

    this.bindInputs(panel);
  }

  private bindInputs(panel: HTMLElement): void {
    const bindRange = (
      id: string,
      valId: string,
      format: (v: number) => string,
      setter: (v: number) => void,
    ) => {
      const input = panel.querySelector(`#${id}`) as HTMLInputElement;
      const val = panel.querySelector(`#${valId}`);
      input?.addEventListener('input', () => {
        const num = parseFloat(input.value);
        if (val) val.textContent = format(num);
        setter(num);
      });
    };

    bindRange('input-obstacleRate', 'val-obstacleRate', (v) => `${v.toFixed(1)}x`, (v) => globalDevSettings.update({ obstacleSpawnRate: v }));
    bindRange('input-nightStart', 'val-nightStart', (v) => `${v}s`, (v) => globalDevSettings.update({ nightStartTime: v }));
    bindRange('input-nightDuration', 'val-nightDuration', (v) => `${v}s`, (v) => globalDevSettings.update({ nightDuration: v }));
    bindRange('input-povStart', 'val-povStart', (v) => `${v}s`, (v) => globalDevSettings.update({ povStartTime: v }));
    bindRange('input-povDuration', 'val-povDuration', (v) => `${v}s`, (v) => globalDevSettings.update({ povDuration: v }));
    bindRange('input-heroPovZoom', 'val-heroPovZoom', (v) => `${v.toFixed(1)}m`, (v) => globalDevSettings.update({ heroPovZoom: v }));
    bindRange('input-heroPovHeight', 'val-heroPovHeight', (v) => `${v.toFixed(1)}m`, (v) => globalDevSettings.update({ heroPovHeight: v }));
    bindRange('input-povZoom', 'val-povZoom', (v) => `${v.toFixed(1)}m`, (v) => globalDevSettings.update({ normalPovZoom: v }));
    bindRange('input-povHeight', 'val-povHeight', (v) => `${v.toFixed(1)}m`, (v) => globalDevSettings.update({ normalPovHeight: v }));
    bindRange('input-coinRate', 'val-coinRate', (v) => `${v.toFixed(1)}x`, (v) => globalDevSettings.update({ coinSpawnRate: v }));
    bindRange('input-starRate', 'val-starRate', (v) => `${v.toFixed(1)}x`, (v) => globalDevSettings.update({ starSpawnRate: v }));
    bindRange('input-multiCoinChance', 'val-multiCoinChance', (v) => `${Math.round(v * 100)}%`, (v) => globalDevSettings.update({ multiCoinChance: v }));
    bindRange('input-runSpeed', 'val-runSpeed', (v) => `${v.toFixed(1)} m/s`, (v) => globalDevSettings.update({ normalRunSpeed: v }));
    bindRange('input-turboDur', 'val-turboDur', (v) => `${v.toFixed(1)}s`, (v) => globalDevSettings.update({ turboDuration: v }));
    bindRange('input-turboSpeed', 'val-turboSpeed', (v) => `${v.toFixed(1)} m/s`, (v) => globalDevSettings.update({ turboSpeed: v }));
    bindRange('input-bigDur', 'val-bigDur', (v) => `${v.toFixed(1)}s`, (v) => globalDevSettings.update({ bigDuration: v }));
    bindRange('input-leanEnter', 'val-leanEnter', (v) => v.toFixed(3), (v) => globalDevSettings.update({ leanEnterThreshold: v }));
    bindRange('input-leanFast', 'val-leanFast', (v) => v >= 0.98 ? 'OFF' : v.toFixed(2), (v) => globalDevSettings.update({ leanFastThreshold: v }));
  }

  private updateUiFromSettings(s: DevSettings): void {
    if (!this.panelElement) return;
    const setVal = (id: string, text: string) => {
      const el = this.panelElement?.querySelector(`#${id}`);
      if (el) el.textContent = text;
    };
    const setInput = (id: string, val: number) => {
      const el = this.panelElement?.querySelector(`#${id}`) as HTMLInputElement;
      if (el) el.value = String(val);
    };

    setVal('val-obstacleRate', `${s.obstacleSpawnRate.toFixed(1)}x`);
    setInput('input-obstacleRate', s.obstacleSpawnRate);

    setVal('val-nightStart', `${s.nightStartTime}s`);
    setInput('input-nightStart', s.nightStartTime);

    setVal('val-nightDuration', `${s.nightDuration}s`);
    setInput('input-nightDuration', s.nightDuration);

    setVal('val-povStart', `${s.povStartTime}s`);
    setInput('input-povStart', s.povStartTime);

    setVal('val-povDuration', `${s.povDuration}s`);
    setInput('input-povDuration', s.povDuration);

    setVal('val-heroPovZoom', `${s.heroPovZoom.toFixed(1)}m`);
    setInput('input-heroPovZoom', s.heroPovZoom);

    setVal('val-heroPovHeight', `${s.heroPovHeight.toFixed(1)}m`);
    setInput('input-heroPovHeight', s.heroPovHeight);

    setVal('val-povZoom', `${s.normalPovZoom.toFixed(1)}m`);
    setInput('input-povZoom', s.normalPovZoom);

    setVal('val-povHeight', `${s.normalPovHeight.toFixed(1)}m`);
    setInput('input-povHeight', s.normalPovHeight);

    setVal('val-coinRate', `${s.coinSpawnRate.toFixed(1)}x`);
    setInput('input-coinRate', s.coinSpawnRate);

    setVal('val-starRate', `${s.starSpawnRate.toFixed(1)}x`);
    setInput('input-starRate', s.starSpawnRate);

    setVal('val-multiCoinChance', `${Math.round(s.multiCoinChance * 100)}%`);
    setInput('input-multiCoinChance', s.multiCoinChance);

    setVal('val-runSpeed', `${s.normalRunSpeed.toFixed(1)} m/s`);
    setInput('input-runSpeed', s.normalRunSpeed);

    setVal('val-turboDur', `${s.turboDuration.toFixed(1)}s`);
    setInput('input-turboDur', s.turboDuration);

    setVal('val-turboSpeed', `${s.turboSpeed.toFixed(1)} m/s`);
    setInput('input-turboSpeed', s.turboSpeed);

    setVal('val-bigDur', `${s.bigDuration.toFixed(1)}s`);
    setInput('input-bigDur', s.bigDuration);

    setVal('val-leanEnter', s.leanEnterThreshold.toFixed(3));
    setInput('input-leanEnter', s.leanEnterThreshold);

    setVal('val-leanFast', s.leanFastThreshold >= 0.98 ? 'OFF' : s.leanFastThreshold.toFixed(2));
    setInput('input-leanFast', s.leanFastThreshold);
  }
}
