const HIGH_SCORE_KEY = 'boxing-high-score-v1';

export interface ScoreRegisterResult {
  addedPoints: number;
  comboMultiplier: number;
  isCombo: boolean;
  isPerfect: boolean;
}

export class BoxingScoreManager {
  private currentScore = 0;
  private highSavedScore = 0;
  private currentHp = 10;
  private maxHp = 10;
  private comboCount = 0;
  private lastHitTime = 0;
  private totalHits = 0;

  constructor() {
    const saved = localStorage.getItem(HIGH_SCORE_KEY);
    if (saved) {
      this.highSavedScore = Math.max(0, Number.parseInt(saved, 10) || 0);
    }
  }

  get score(): number {
    return this.currentScore;
  }

  get bestScore(): number {
    return this.highSavedScore;
  }

  get hp(): number {
    return this.currentHp;
  }

  get totalPunches(): number {
    return this.totalHits;
  }

  get isGameOver(): boolean {
    return this.currentHp <= 0;
  }

  registerPunch(basePoints: number, accuracy: number, speed: number, now: number): ScoreRegisterResult {
    this.totalHits++;

    const isCombo = now - this.lastHitTime <= 450;
    if (isCombo) {
      this.comboCount++;
    } else {
      this.comboCount = 1;
    }
    this.lastHitTime = now;

    let comboMultiplier = 1;
    if (this.comboCount >= 6) comboMultiplier = 4;
    else if (this.comboCount >= 4) comboMultiplier = 3;
    else if (this.comboCount >= 2) comboMultiplier = 2;

    const isPerfect = accuracy >= 0.75;
    const accuracyBonus = isPerfect ? 1.8 : 1.0;
    const speedBonus = Math.min(2.0, Math.max(1.0, speed / 3.0));

    const addedPoints = Math.round(basePoints * accuracyBonus * speedBonus * comboMultiplier);
    this.currentScore += addedPoints;

    if (this.currentScore > this.highSavedScore) {
      this.highSavedScore = this.currentScore;
      localStorage.setItem(HIGH_SCORE_KEY, String(this.highSavedScore));
    }

    return {
      addedPoints,
      comboMultiplier,
      isCombo: comboMultiplier > 1,
      isPerfect,
    };
  }

  registerMiss(): void {
    this.comboCount = 0;
    this.currentHp = Math.max(0, this.currentHp - 1);
    this.currentScore = Math.max(0, this.currentScore - 5);
  }

  registerObstacleHit(): void {
    this.comboCount = 0;
    this.currentHp = Math.max(0, this.currentHp - 2);
    this.currentScore = Math.max(0, this.currentScore - 20);
  }

  reset(): void {
    this.currentScore = 0;
    this.currentHp = this.maxHp;
    this.comboCount = 0;
    this.totalHits = 0;
  }
}
