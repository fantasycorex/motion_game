export class RateLimiter {
  private readonly history = new Map<string, number[]>();

  allows(key: string, limit: number, windowMs = 1000): boolean {
    const now = Date.now();
    const recent = (this.history.get(key) ?? []).filter((time) => now - time < windowMs);
    if (recent.length >= limit) {
      this.history.set(key, recent);
      return false;
    }
    recent.push(now);
    this.history.set(key, recent);
    return true;
  }

  clearPrefix(prefix: string): void {
    for (const key of this.history.keys()) {
      if (key.startsWith(prefix)) this.history.delete(key);
    }
  }
}
