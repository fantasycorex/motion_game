import { describe, expect, it } from 'vitest';
import type { HandLandmarkData, HandPoint } from '@motion-game/shared-types';
import { SeatedRunnerHandControls } from '../src/input/seated-runner-controls.js';

function point(x: number, y: number, vx = 0, vy = 0): HandPoint {
  return { x, y, vx, vy, confidence: 0.9 };
}

function frame(time: number, right: HandPoint | null, left: HandPoint | null = null): HandLandmarkData {
  return { protocolVersion: 1, clientTime: time, sequence: time, right, left };
}

describe('SeatedRunnerHandControls', () => {
  it.each([
    [0.5, 0.32, 0.5, 0.9, 0, 'LANE_LEFT'],
    [0.5, 0.68, 0.5, 0.9, 0, 'LANE_RIGHT'],
    [0.5, 0.5, 0.30, 0, -0.9, 'JUMP'],
  ] as const)('maps right-hand swipe to %s', (_startX, endX, endY, vx, vy, expected) => {
    const controls = new SeatedRunnerHandControls();
    const actions: string[] = [];
    controls.update(frame(0, point(0.5, 0.5)), (action) => actions.push(action));
    controls.update(frame(120, point(endX, endY, vx, vy)), (action) => actions.push(action));
    expect(actions).toEqual([expected]);
  });

  it('supports left-hand movement and downward swipe crouch', () => {
    const controls = new SeatedRunnerHandControls();
    const actions: string[] = [];
    controls.update(frame(0, null, point(0.5, 0.5)), (action) => actions.push(action));
    controls.update(frame(120, null, point(0.2, 0.5, -0.9, 0)), (action) => actions.push(action));
    expect(actions).toEqual(['LANE_LEFT']);

    const crouchActions: string[] = [];
    controls.reset();
    controls.update(frame(300, point(0.5, 0.5)), (action) => crouchActions.push(action));
    controls.update(frame(420, point(0.5, 0.72, 0, 0.9)), (action) => crouchActions.push(action));
    expect(crouchActions).toEqual(['CROUCH_START']);
  });

  it('requires meaningful speed and distance', () => {
    const controls = new SeatedRunnerHandControls();
    const actions: string[] = [];
    controls.update(frame(0, point(0.5, 0.5)), (action) => actions.push(action));
    controls.update(frame(120, point(0.59, 0.5, 0.1, 0)), (action) => actions.push(action));
    expect(actions).toEqual([]);
  });
});