import { describe, expect, it } from 'vitest';
import {
  alignmentFromPoints, calibrationKey, loadCalibration, PISA_AXIS, PISA_REFERENCE_POSE, saveCalibration, screenAxisAngle,
} from '../../src/pisa/calibration';

const memoryStorage = () => {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); }, data };
};

describe('screen axis angle', () => {
  it('is zero for a vertical axis and signed by lean direction', () => {
    expect(screenAxisAngle({ x: 100, y: 400 }, { x: 100, y: 100 })).toBeCloseTo(0);
    expect(screenAxisAngle({ x: 100, y: 400 }, { x: 200, y: 300 })).toBeCloseTo(45);
    expect(screenAxisAngle({ x: 100, y: 400 }, { x: 0, y: 300 })).toBeCloseTo(-45);
  });

  it('rejects points that are too close or picked top-first', () => {
    expect(() => screenAxisAngle({ x: 0, y: 0 }, { x: 3, y: 3 })).toThrow(/8 pixels/);
    expect(() => screenAxisAngle({ x: 100, y: 100 }, { x: 100, y: 400 })).toThrow(/bottom first/);
  });
});

describe('alignment from points', () => {
  it('adds the measured lean to the current roll', () => {
    const result = alignmentFromPoints({ x: 0, y: 100 }, { x: 10, y: 0 }, 2);
    expect(result.roll).toBeCloseTo(2 + 5.71, 1);
    expect(result.residual).toBeCloseTo(0);
    expect(result).toMatchObject({ source: 'manual', verified: false });
  });

  it('clamps to ±90° and reports what could not be corrected', () => {
    const result = alignmentFromPoints({ x: 0, y: 100 }, { x: 100, y: 50 }, 80);
    expect(result.roll).toBe(90);
    expect(result.residual).toBeGreaterThan(50);
  });
});

describe('reference geometry', () => {
  it('places the tower top 56 m above its base, leaning south', () => {
    expect(PISA_AXIS.top.height - PISA_AXIS.base.height).toBeCloseTo(56, 0);
    expect(PISA_AXIS.top.latitude).toBeLessThan(PISA_AXIS.base.latitude);
  });
});

describe('calibration storage', () => {
  it('keeps a calibration across small window resizes but not across shapes', () => {
    expect(calibrationKey(PISA_REFERENCE_POSE, 1.6001)).toBe(calibrationKey(PISA_REFERENCE_POSE, 1.6034));
    expect(calibrationKey(PISA_REFERENCE_POSE, 1.6)).not.toBe(calibrationKey(PISA_REFERENCE_POSE, 1.78));
  });

  it('round-trips a valid manual calibration and rejects bad data', () => {
    const storage = memoryStorage();
    const alignment = { roll: 3.2, residual: 0.4, source: 'manual' as const, verified: true };
    expect(saveCalibration(alignment, PISA_REFERENCE_POSE, 1.5, storage)).toBe(true);
    expect(loadCalibration(PISA_REFERENCE_POSE, 1.5, storage)).toEqual(alignment);
    expect(saveCalibration({ ...alignment, roll: 120 }, PISA_REFERENCE_POSE, 1.5, storage)).toBe(false);
    storage.setItem(calibrationKey(PISA_REFERENCE_POSE, 1.2), '{"roll":"x"}');
    expect(loadCalibration(PISA_REFERENCE_POSE, 1.2, storage)).toBeUndefined();
    expect(() => calibrationKey(PISA_REFERENCE_POSE, 0)).toThrow();
  });
});
