import type { ActiveFruit, LineSegment, SliceResult } from './types.js';

export function detectSlices(segments: LineSegment[], fruits: ActiveFruit[]): SliceResult[] {
  const results: SliceResult[] = [];
  if (segments.length === 0 || fruits.length === 0) return results;

  for (const fruit of fruits) {
    // 1. Check whole unsliced fruits (Tier 0 -> Tier 1 Halves)
    if (!fruit.sliced) {
      const fx = fruit.position.x;
      const fy = fruit.position.y;
      const radius = fruit.config.radius * 1.1;

      for (const seg of segments) {
        if (seg.speed < 0.3) continue;

        const dist = distanceToSegment(fx, fy, seg.p1.x, seg.p1.y, seg.p2.x, seg.p2.y);
        if (dist <= radius) {
          const dx = seg.p2.x - seg.p1.x;
          const dy = seg.p2.y - seg.p1.y;
          const sliceAngle = Math.atan2(dy, dx);

          results.push({
            fruit,
            sliceAngle,
            hand: seg.hand,
            speed: seg.speed,
          });
          break;
        }
      }
    } else if (fruit.halves && fruit.halves.length > 0) {
      // 2. Check falling halves (Tier 1 Halves -> Tier 2 Wedges)
      for (const half of fruit.halves) {
        if (half.sliced) continue;

        const hx = half.position.x;
        const hy = half.position.y;
        const radius = fruit.config.radius * 0.75;

        for (const seg of segments) {
          if (seg.speed < 0.3) continue;

          const dist = distanceToSegment(hx, hy, seg.p1.x, seg.p1.y, seg.p2.x, seg.p2.y);
          if (dist <= radius) {
            const dx = seg.p2.x - seg.p1.x;
            const dy = seg.p2.y - seg.p1.y;
            const sliceAngle = Math.atan2(dy, dx);

            results.push({
              fruit,
              targetHalf: half,
              sliceAngle,
              hand: seg.hand,
              speed: seg.speed,
            });
            break;
          }
        }
      }
    }
  }

  return results;
}

function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;

  if (lenSq < 0.0001) return Math.hypot(px - x1, py - y1);

  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));

  const projX = x1 + t * dx;
  const projY = y1 + t * dy;

  return Math.hypot(px - projX, py - projY);
}
