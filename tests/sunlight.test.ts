import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { cloudOver, kelvin, setSkylights, skyIndex, sunAt, sunDirection, sunHour } from '../src/scene/sunlight';

describe('the Day sun', () => {
  it('starts at 10:00 and swings between morning and afternoon in about 6 minutes', () => {
    expect(sunHour(0)).toBeCloseTo(10, 5);
    let lo = 24;
    let hi = 0;
    let step = 0;
    for (let m = 0; m <= 360; m += 1) {
      const h = sunHour(m);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
      if (m) step = Math.max(step, Math.abs(h - sunHour(m - 1)));
    }
    expect(lo).toBeGreaterThan(8.7);
    expect(hi).toBeLessThan(16.3);
    expect(hi - lo).toBeGreaterThan(7);
    // One hub minute (two seconds at 120 BPM) never moves it more than ten minutes of sun time.
    expect(step * 60).toBeLessThan(10);
    // A whole swing, there and back, is 180 hub minutes: 6 minutes of watching at 120 BPM.
    expect(sunHour(180)).toBeCloseTo(10, 5);
  });

  it('stands in the south at noon, east in the morning, west in the afternoon, never below the roof lights', () => {
    const noon = sunDirection(12);
    expect(noon.z).toBeGreaterThan(0.4); // south is +z
    expect(sunDirection(9).x).toBeGreaterThan(noon.x);
    expect(sunDirection(15).x).toBeLessThan(noon.x);
    for (let h = 8.75; h <= 16.25; h += 0.25) {
      const d = sunDirection(h);
      expect(d.length()).toBeCloseTo(1, 5);
      expect(d.y).toBeGreaterThan(0.4); // above about 24°
    }
    expect(sunAt(12).elev).toBeGreaterThan(sunAt(9).elev);
  });

  it('is warm when low and near neutral when high', () => {
    const low = sunAt(8.75);
    const high = sunAt(12.5);
    expect(low.kelvin).toBeLessThan(high.kelvin);
    expect(high.kelvin).toBeGreaterThan(5000);
    expect(low.colour.b / low.colour.r).toBeLessThan(high.colour.b / high.colour.r);
    const c = kelvin(6600);
    expect(c.r).toBeCloseTo(1, 2);
    expect(c.g).toBeGreaterThan(0.9);
  });

  it('passes clouds over the roof lights one by one', () => {
    const d = sunDirection(11);
    const seen = new Set<number>();
    let open = 0;
    let thick = 0;
    for (let t = 0; t < 400; t += 2) {
      const v = cloudOver(0, 0, d, t);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      if (v < 0.05) open++;
      if (v > 0.95) thick++;
      seen.add(Math.round(v * 4));
    }
    // Mostly clear, now and then under a cloud.
    expect(open).toBeGreaterThan(thick);
    expect(seen.size).toBeGreaterThan(2);
    // Two roof lights 80 m apart are not always under the same cloud.
    let differ = 0;
    for (let t = 0; t < 400; t += 2) if (Math.abs(cloudOver(-40, 0, d, t) - cloudOver(40, 0, d, t)) > 0.5) differ++;
    expect(differ).toBeGreaterThan(0);
  });

  it('numbers the roof lights row by row, as the shaders find them', () => {
    const lights = [-45, -25, -5].flatMap((x) => [-20, 20].map((z) => ({ x, z })));
    setSkylights(lights, 11, 3, 1.8);
    const ids = lights.map((l) => skyIndex(l.x, l.z));
    expect(new Set(ids).size).toBe(lights.length);
    expect(skyIndex(-45, -20)).toBe(0);
    expect(skyIndex(-5, 20)).toBe(5);
    expect(skyIndex(-44, -19)).toBe(0);
    expect(new THREE.Vector3().copy(sunDirection(10)).y).toBeGreaterThan(0);
  });
});
