import type { ActiveTarget, PunchResult } from './types.js';

export function detectPunches(
  leftFist: { position: { x: number; y: number; z: number }; speed: number },
  rightFist: { position: { x: number; y: number; z: number }; speed: number },
  targets: ActiveTarget[],
): PunchResult[] {
  const results: PunchResult[] = [];
  if (targets.length === 0) return results;

  const fists = [
    { hand: 'left' as const, pos: leftFist.position, speed: leftFist.speed },
    { hand: 'right' as const, pos: rightFist.position, speed: rightFist.speed },
  ];

  for (const target of targets) {
    if (target.hit) continue;

    // Target must be near strike zone (z between -3.5 and +1.2)
    if (target.position.z < -3.5 || target.position.z > 1.2) continue;

    for (const fist of fists) {
      // Speed threshold check to ensure active punch
      if (fist.speed < 0.4) continue;

      // Color/Hand matching check
      if (target.config.hand !== 'either' && target.config.hand !== fist.hand) continue;

      // Distance check in X/Y plane near strike zone
      const dist = Math.hypot(fist.pos.x - target.position.x, fist.pos.y - target.position.y);
      const maxHitRadius = target.config.radius + 0.55; // Fist + target radius

      if (dist <= maxHitRadius) {
        // Rhythm Timing Accuracy: 1.0 = Perfect timing right at Z = 0
        const zOff = Math.abs(target.position.z);
        const zAccuracy = Math.max(0, 1 - zOff / 2.5);
        const xyAccuracy = Math.max(0, 1 - dist / maxHitRadius);
        const accuracy = zAccuracy * 0.6 + xyAccuracy * 0.4;

        results.push({
          target,
          hand: fist.hand,
          speed: fist.speed,
          accuracy,
        });
        break; // Target hit by this fist
      }
    }
  }

  return results;
}
