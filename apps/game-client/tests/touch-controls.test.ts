import { describe, expect, it } from 'vitest';
import { classifySwipe, type SwipeSample } from '../src/input/touch-controls.js';

const swipe = (changes: Partial<SwipeSample>): SwipeSample => ({
  startX: 100,
  startY: 100,
  endX: 100,
  endY: 100,
  durationMs: 250,
  ...changes,
});

describe('classifySwipe', () => {
  it.each([
    [{ endX: 20 }, 'LANE_LEFT'],
    [{ endX: 180 }, 'LANE_RIGHT'],
    [{ endY: 20 }, 'JUMP'],
    [{ endY: 180 }, 'CROUCH_START'],
  ] as const)('maps a directional swipe to an action', (changes, expected) => {
    expect(classifySwipe(swipe(changes), 40)).toBe(expected);
  });

  it('ignores taps and short drags', () => {
    expect(classifySwipe(swipe({ endX: 130 }), 40)).toBeNull();
  });

  it('ignores slow swipes', () => {
    expect(classifySwipe(swipe({ endX: 20, durationMs: 701 }), 40)).toBeNull();
  });

  it('ignores ambiguous diagonal swipes', () => {
    expect(classifySwipe(swipe({ endX: 40, endY: 40 }), 40)).toBeNull();
  });
});
