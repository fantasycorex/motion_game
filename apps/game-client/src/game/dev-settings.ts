export interface DevSettings {
  obstacleSpawnRate: number;   // Spacing multiplier (0.2 - 3.0, default 1.0)
  nightStartTime: number;      // Seconds into cycle when night starts (10 - 300, default 120)
  nightDuration: number;       // Night duration in seconds (10 - 180, default 60)
  povStartTime: number;        // Seconds into run when Frontal POV starts (5 - 300, default 60)
  povDuration: number;         // Frontal POV duration in seconds (5 - 120, default 30)
  heroPovZoom: number;         // Camera Z distance ahead for Frontal POV (10.0 - 40.0, default 32.0)
  heroPovHeight: number;       // Camera Y height for Frontal POV (3.0 - 15.0, default 8.0)
  normalPovZoom: number;       // Camera Z distance behind player for Normal POV (5.0 - 25.0, default 8.5)
  normalPovHeight: number;     // Camera Y height for Normal POV (2.5 - 10.0, default 5.0)
  coinSpawnRate: number;       // Coin spawn probability multiplier (0.1 - 3.0, default 1.0)
  starSpawnRate: number;       // Star spawn frequency multiplier (0.1 - 3.0, default 1.0)
  multiCoinChance: number;     // Multi-coin chance on obstacles (0.0 - 1.0, default 0.25)
  normalRunSpeed: number;      // Normal running speed in m/s (5.0 - 30.0, default 14.5)
  turboDuration: number;       // Turbo boost duration in seconds (1.0 - 20.0, default 6.0)
  turboSpeed: number;          // Turbo boost running speed in m/s (15.0 - 50.0, default 25.0)
  bigDuration: number;         // Big size duration in seconds (2.0 - 45.0, default 15.0)
  leanEnterThreshold: number;  // Slight lean sensitivity (0.010 - 0.080, default 0.032)
  leanFastThreshold: number;   // Deep lean fast-switch threshold (0.15 - 0.99, default 0.99 = disabled)
}

export const DEFAULT_DEV_SETTINGS: DevSettings = {
  obstacleSpawnRate: 1.0,
  nightStartTime: 120,
  nightDuration: 60,
  povStartTime: 60,
  povDuration: 30,
  heroPovZoom: 32.0,
  heroPovHeight: 8.0,
  normalPovZoom: 8.5,
  normalPovHeight: 5.0,
  coinSpawnRate: 1.0,
  starSpawnRate: 1.0,
  multiCoinChance: 0.25,
  normalRunSpeed: 14.5,
  turboDuration: 6.0,
  turboSpeed: 25.0,
  bigDuration: 15.0,
  leanEnterThreshold: 0.032,
  leanFastThreshold: 0.99,
};

export class DevSettingsManager {
  private current: DevSettings = { ...DEFAULT_DEV_SETTINGS };
  onChange?: (settings: DevSettings) => void;

  get settings(): DevSettings {
    return this.current;
  }

  update(partial: Partial<DevSettings>): void {
    this.current = { ...this.current, ...partial };
    this.onChange?.(this.current);
  }

  reset(): void {
    this.current = { ...DEFAULT_DEV_SETTINGS };
    this.onChange?.(this.current);
  }
}

export const globalDevSettings = new DevSettingsManager();
