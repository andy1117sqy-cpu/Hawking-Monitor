import { describe, expect, it } from 'vitest';
import { LANDMARKS } from '../../src/data/landmarks';
import { computeAtmosphere, formatSolarTime, seasonalDeclination, skyLight, solarPosition } from '../../src/viewer/atmosphere';

const byId = (id: string) => LANDMARKS.find(landmark => landmark.id === id)!;

describe('sun position', () => {
  it('stands due south at noon in the north and due north in the south', () => {
    const pisa = solarPosition(43.7, 12, seasonalDeclination(43.7));
    expect(pisa.azimuth).toBeCloseTo(180, 0);
    expect(pisa.elevation).toBeCloseTo(90 - 43.7 + 12, 0);
    const sydney = solarPosition(-33.86, 12, seasonalDeclination(-33.86));
    expect(sydney.azimuth % 360).toBeCloseTo(0, 0);
    expect(sydney.elevation).toBeCloseTo(90 - 33.86 + 12, 0);
  });

  it('rises in the east and sets in the west', () => {
    expect(solarPosition(30, 7, 12).azimuth).toBeLessThan(180);
    expect(solarPosition(30, 17, 12).azimuth).toBeGreaterThan(180);
    expect(solarPosition(30, 21, 12).elevation).toBeLessThan(0);
  });

  it('formats solar time', () => {
    expect(formatSolarTime(18.25)).toBe('18:15');
    expect(formatSolarTime(6.999)).toBe('07:00');
  });
});

describe('atmosphere', () => {
  it('keeps the original exhibition light in studio mode', () => {
    const studio = computeAtmosphere(byId('pisa'), 'studio', 'clear');
    expect(studio.intensity).toBeCloseTo(2.1);
    expect(studio.shadows).toBe(true);
    expect(studio.fogReach).toBe(0);
    expect(studio.lightDirection[2]).toBeLessThan(0);
  });

  it('switches to dim moonlight without shadows at night', () => {
    const night = computeAtmosphere(byId('burj'), 21, 'clear');
    expect(night.intensity).toBeLessThan(0.5);
    expect(night.shadows).toBe(false);
    expect(Math.max(...night.background)).toBeLessThan(0.25);
    expect(Math.max(...night.zenith)).toBeLessThan(0.1);
  });

  it('lights from the sky above more than from the ground below', () => {
    const [constant, gradient] = skyLight(computeAtmosphere(byId('pisa'), 'studio', 'clear'));
    // Cesium evaluates L00 + L1-1·y with y as "up": up-facing surfaces get more fill than down-facing ones.
    expect(gradient.x).toBeGreaterThan(0);
    expect(constant.z + gradient.z).toBeGreaterThan(constant.z - gradient.z);
  });

  it('glows around a low sun but not in studio light or under cloud', () => {
    expect(computeAtmosphere(byId('pisa'), 18.5, 'clear').sunGlow).toBeGreaterThan(0.5);
    expect(computeAtmosphere(byId('pisa'), 'studio', 'clear').sunGlow).toBe(0);
    expect(computeAtmosphere(byId('pisa'), 18.5, 'overcast').sunGlow).toBeLessThan(0.3);
  });

  it('lights from above even for a sun near the horizon', () => {
    expect(computeAtmosphere(byId('giza'), 6.25, 'clear').lightDirection[2]).toBeLessThan(0);
  });

  it('applies weather on top of the light', () => {
    const clear = computeAtmosphere(byId('eiffel'), 12, 'clear');
    const storm = computeAtmosphere(byId('eiffel'), 12, 'storm');
    expect(storm.intensity).toBeLessThan(clear.intensity * 0.5);
    expect(storm).toMatchObject({ lightning: true, shadows: false });
    expect(storm.rain).toBeGreaterThan(1);
    expect(computeAtmosphere(byId('eiffel'), 12, 'snow').snow).toBe(1);
    expect(computeAtmosphere(byId('eiffel'), 12, 'fog').fogReach).toBeGreaterThan(0);
    expect(storm.label).toBe('12:00 · Storm');
  });
});
