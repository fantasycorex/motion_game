const HIGH_SCORE_KEY = 'fruit-ninja-high-score-v1';

export class ScoreManager {
  private currentScore = 0;
  private highScore = this.loadHighScore();
  private comboCount = 0;
  private lastSliceTime = 0;
  private slicedTotal = 0;

  get score(): number {
    return this.currentScore;
  }

  get bestScore(): number {
    return this.highScore;
  }

  get totalSliced(): number {
    return this.slicedTotal;
  }

  registerSlice(points: number, now: number): { addedPoints: number; comboMultiplier: number; isCombo: boolean } {
    this.slicedTotal++;

    if (now - this.lastSliceTime < 380) {
      this.comboCount++;
    } else {
      this.comboCount = 1;
    }
    this.lastSliceTime = now;

    let comboMultiplier = 1;
    if (this.comboCount >= 3) comboMultiplier = 3;
    else if (this.comboCount >= 2) comboMultiplier = 2;

    const addedPoints = points > 0 ? points * comboMultiplier : points;
    this.currentScore = Math.max(0, this.currentScore + addedPoints);

    if (this.currentScore > this.highScore) {
      this.highScore = this.currentScore;
      this.saveHighScore(this.highScore);
    }

    return {
      addedPoints,
      comboMultiplier,
      isCombo: this.comboCount >= 2,
    };
  }

  reset(): void {
    this.currentScore = 0;
    this.comboCount = 0;
    this.lastSliceTime = 0;
    this.slicedTotal = 0;
  }

  private loadHighScore(): number {
    try {
      const stored = localStorage.getItem(HIGH_SCORE_KEY);
      return stored ? parseInt(stored, 10) || 0 : 0;
    } catch {
      return 0;
    }
  }

  private saveHighScore(score: number): void {
    try {
      localStorage.setItem(HIGH_SCORE_KEY, score.toString());
    } catch {
      // Ignore localStorage errors
    }
  }
}
