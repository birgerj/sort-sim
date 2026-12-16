import { describe, expect, it } from 'vitest';
import { DynRes } from '../src/scene/dynRes';

const run = (d: DynRes, dt: number, seconds: number): number[] => {
  const seen: number[] = [];
  for (let t = 0; t < seconds; t += dt) if (d.frame(dt)) seen.push(d.scale);
  return seen;
};

describe('DynRes', () => {
  it('stays at full size while frames are on time', () => {
    const d = new DynRes();
    expect(run(d, 1 / 60, 30)).toEqual([]);
    expect(d.scale).toBe(1);
  });

  it('steps down when frames are slow, not below three quarters', () => {
    const d = new DynRes();
    run(d, 1 / 40, 20);
    expect(d.scale).toBe(0.75);
  });

  it('ignores single hitches', () => {
    const d = new DynRes();
    for (let i = 0; i < 600; i++) d.frame(i % 120 === 0 ? 0.2 : 1 / 60);
    expect(d.scale).toBe(1);
  });

  it('steps back up when on time, and backs off after a failed try', () => {
    const d = new DynRes();
    run(d, 1 / 40, 10);
    expect(d.scale).toBe(0.75);
    run(d, 1 / 60, 20);
    expect(d.scale).toBe(1);
    // Slow again at full size: down at once, and the next try waits longer.
    const d2 = new DynRes();
    run(d2, 1 / 40, 3);
    const s = d2.scale;
    expect(s).toBeLessThan(1);
    run(d2, 1 / 60, 6); // tries a step up
    const up = d2.scale;
    expect(up).toBeGreaterThan(s);
    run(d2, 1 / 40, 3); // too slow: back down
    expect(d2.scale).toBe(s);
    // The next try takes more than the first wait (4 s).
    const changes: number[] = [];
    for (let t = 0; t < 7; t += 1 / 60) if (d2.frame(1 / 60)) changes.push(t);
    expect(changes.length === 0 || changes[0]! > 6).toBe(true);
  });
});
