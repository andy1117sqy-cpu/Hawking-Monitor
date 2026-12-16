import { describe, expect, it } from 'vitest';
import { Cartesian3 } from 'cesium';
import { wrapIndex } from '../../src/data/landmarks';
import { angleDelta, geoToLocal, interpolatePose, localToGeo, poseFrame, posesEqual, sanitizePose, type CameraPose } from '../../src/viewer/pose';

const pose: CameraPose = { target: { longitude: 10.3966, latitude: 43.7229, height: 30 }, heading: 270, pitch: -14, distance: 240, roll: 0 };

describe('pose helpers', () => {
  it('clamps and normalises a pose', () => {
    const result = sanitizePose({ ...pose, heading: -30, pitch: 10, distance: 2, roll: 120, target: { ...pose.target, longitude: 190 } });
    expect(result).toMatchObject({ heading: 330, pitch: -5, distance: 15, roll: 90 });
    expect(result.target.longitude).toBeCloseTo(-170);
    expect(() => sanitizePose({ ...pose, pitch: NaN })).toThrow();
  });

  it('takes the short way round', () => {
    expect(angleDelta(350, 10)).toBe(20);
    expect(angleDelta(10, 350)).toBe(-20);
  });

  it('interpolates end to end and compares poses', () => {
    const end = { ...pose, heading: 300, roll: 45 };
    expect(posesEqual(interpolatePose(pose, end, 0), pose)).toBe(true);
    expect(posesEqual(interpolatePose(pose, end, 1), end)).toBe(true);
    expect(interpolatePose(pose, end, 0.5).roll).toBeCloseTo(22.5);
  });

  it('rolls the camera without moving it', () => {
    const level = poseFrame(pose), rolled = poseFrame({ ...pose, roll: 45 });
    expect(Cartesian3.distance(level.position, rolled.position)).toBeLessThan(1e-6);
    expect(Cartesian3.dot(level.up, rolled.up)).toBeCloseTo(Math.cos(Math.PI / 4), 5);
  });

  it('converts local metres to geographic coordinates and back', () => {
    const origin = { longitude: 31.134202, latitude: 29.979235, height: 60 };
    const geo = localToGeo(origin, 1200, -800, 12);
    const local = geoToLocal(origin, geo);
    expect(local.x).toBeCloseTo(1200, 3);
    expect(local.y).toBeCloseTo(-800, 3);
    expect(local.z).toBeCloseTo(12, 3);
  });

  it('wraps landmark indices', () => {
    expect(wrapIndex(0, -1, 10)).toBe(9);
    expect(wrapIndex(9, 1, 10)).toBe(0);
  });
});
