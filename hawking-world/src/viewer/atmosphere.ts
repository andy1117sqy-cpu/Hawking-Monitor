import { Cartesian3, Color, DirectionalLight, Matrix4, Transforms, type Cesium3DTileset, type Viewer } from 'cesium';
import type { Landmark } from '../data/landmarks';
import type { LightingTime, WeatherId } from '../settings';
import { clamp, toDegrees, toRadians } from './pose';

type Rgb = [number, number, number];
export type Atmosphere = {
  /** Direction the light travels, in the landmark's local east-north-up frame. */
  lightDirection: Rgb;
  lightColor: Rgb;
  intensity: number;
  /** Sky colour at the horizon; distant scenery dissolves into it. */
  background: Rgb;
  /** Sky colour overhead. */
  zenith: Rgb;
  /** Strength of the halo around a low sun (0 when the sun is behind the camera, hidden or clouded over). */
  sunGlow: number;
  /** Light from the sky; a warmer, dimmer ground bounce is derived from it. */
  ambient: Rgb;
  shadows: boolean;
  shadowDarkness: number;
  /** Colour distant geometry fades into; equals the sky. */
  fogColor: Rgb;
  /** Multiplier of the viewing distance at which fog reaches ~63%; 0 disables fog. */
  fogReach: number;
  rain: number;
  snow: number;
  lightning: boolean;
  label: string;
};

/** Sun elevation and azimuth (degrees clockwise from north) for local solar time on a day with the given declination. */
export function solarPosition(latitude: number, solarHour: number, declination: number) {
  const lat = toRadians(latitude), dec = toRadians(declination), hourAngle = toRadians(15 * (solarHour - 12));
  const sinElevation = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hourAngle);
  const elevation = Math.asin(clamp(sinElevation, -1, 1));
  const cosAzimuth = (Math.sin(dec) - Math.sin(elevation) * Math.sin(lat)) / Math.max(1e-9, Math.cos(elevation) * Math.cos(lat));
  const azimuth = toDegrees(Math.acos(clamp(cosAzimuth, -1, 1)));
  return { elevation: toDegrees(elevation), azimuth: hourAngle > 0 ? 360 - azimuth : azimuth };
}

/** Late-spring sun in either hemisphere, so every landmark gets a long, bright day. */
export const seasonalDeclination = (latitude: number) => latitude >= 0 ? 12 : -12;

const hex = (value: string): Rgb => {
  const n = parseInt(value.slice(1), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
};
const mix = (a: Rgb, b: Rgb, t: number): Rgb => {
  const k = clamp(t, 0, 1);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};
const scale = (a: Rgb, k: number): Rgb => [a[0] * k, a[1] * k, a[2] * k];
const smooth = (edge0: number, edge1: number, x: number) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
const towards = (azimuth: number, elevation: number): Rgb => {
  const a = toRadians(azimuth), e = toRadians(elevation);
  return [-Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), -Math.sin(e)];
};

const DAY_LIGHT = hex('#fff0d5'), GOLD_LIGHT = hex('#ffb36b'), DUSK_LIGHT = hex('#ff8a5c'), MOON_LIGHT = hex('#9fb4ff');
// Skies are painted as a gradient from the horizon colour to the zenith colour.
const DAY_SKY = hex('#c6d5db'), GOLD_SKY = hex('#efc49c'), DUSK_SKY = hex('#b47c69'), NIGHT_SKY = hex('#18243a');
const DAY_ZENITH = hex('#5d8cc0'), GOLD_ZENITH = hex('#6c86ae'), DUSK_ZENITH = hex('#2a3454'), NIGHT_ZENITH = hex('#050a17');
// A low sun is often behind the landmark, so the warm sky fill has to carry the shaded facades.
const DAY_AMBIENT: Rgb = [0.58, 0.64, 0.72], GOLD_AMBIENT: Rgb = [0.8, 0.64, 0.55];
const DUSK_AMBIENT: Rgb = [0.38, 0.37, 0.5], NIGHT_AMBIENT: Rgb = [0.1, 0.12, 0.19];

function baseLighting(landmark: Landmark, lighting: LightingTime) {
  if (lighting === 'studio') {
    // The original exhibition light: warm sun over the preset camera's shoulder, 57° up.
    const a = toRadians(landmark.preset.heading + 25);
    const length = Math.hypot(0.65, 1);
    return { direction: [0.65 * Math.sin(a) / length, 0.65 * Math.cos(a) / length, -1 / length] as Rgb, color: DAY_LIGHT,
      intensity: 2.1, background: DAY_SKY, zenith: DAY_ZENITH, ambient: DAY_AMBIENT, shadows: true, sunGlow: 0, elevation: 57 };
  }
  const { elevation, azimuth } = solarPosition(landmark.coordinates.latitude, lighting, seasonalDeclination(landmark.coordinates.latitude));
  if (elevation <= -8) {
    return { direction: towards(azimuth + 180, 40), color: MOON_LIGHT, intensity: 0.35, background: NIGHT_SKY, zenith: NIGHT_ZENITH,
      ambient: NIGHT_AMBIENT, shadows: false, sunGlow: 0, elevation };
  }
  if (elevation <= 0) {
    const t = smooth(-8, 0, elevation);
    return { direction: towards(azimuth, 2), color: mix(MOON_LIGHT, DUSK_LIGHT, t), intensity: 0.35 + 0.55 * t,
      background: mix(NIGHT_SKY, DUSK_SKY, t), zenith: mix(NIGHT_ZENITH, DUSK_ZENITH, t),
      ambient: mix(NIGHT_AMBIENT, DUSK_AMBIENT, t), shadows: false, sunGlow: 0.6 * t, elevation };
  }
  const day = smooth(0, 20, elevation);
  const low = smooth(0, 6, elevation);
  return {
    direction: towards(azimuth, Math.max(elevation, 2)),
    color: mix(mix(DUSK_LIGHT, GOLD_LIGHT, low), DAY_LIGHT, day),
    intensity: 1.3 + 0.8 * day,
    background: mix(mix(DUSK_SKY, GOLD_SKY, low), DAY_SKY, day),
    zenith: mix(mix(DUSK_ZENITH, GOLD_ZENITH, low), DAY_ZENITH, day),
    ambient: mix(GOLD_AMBIENT, DAY_AMBIENT, day),
    shadows: elevation > 3,
    sunGlow: 1 - 0.6 * day,
    elevation,
  };
}

const WEATHER = {
  clear: { label: 'Clear', light: 1, grey: 0, sky: undefined, skyMix: 0, ambient: 1, shadows: true, fogReach: 0, rain: 0, snow: 0 },
  overcast: { label: 'Overcast', light: 0.45, grey: 0.7, sky: '#8d98a3', skyMix: 0.6, ambient: 1, shadows: false, fogReach: 4.5, rain: 0, snow: 0 },
  fog: { label: 'Fog', light: 0.6, grey: 0.5, sky: '#b9c3c9', skyMix: 0.85, ambient: 1, shadows: false, fogReach: 1.6, rain: 0, snow: 0 },
  rain: { label: 'Rain', light: 0.4, grey: 0.75, sky: '#6f7b86', skyMix: 0.7, ambient: 0.85, shadows: false, fogReach: 2.6, rain: 1, snow: 0 },
  snow: { label: 'Snow', light: 0.55, grey: 0.6, sky: '#c9d2da', skyMix: 0.7, ambient: 1.15, shadows: false, fogReach: 2.2, rain: 0, snow: 1 },
  storm: { label: 'Storm', light: 0.28, grey: 0.8, sky: '#3c4652', skyMix: 0.8, ambient: 0.6, shadows: false, fogReach: 1.9, rain: 1.35, snow: 0 },
} as const;

export const WEATHER_LABELS: Record<WeatherId, string> = Object.fromEntries(
  Object.entries(WEATHER).map(([id, spec]) => [id, spec.label])) as Record<WeatherId, string>;

export function computeAtmosphere(landmark: Landmark, lighting: LightingTime, weather: WeatherId): Atmosphere {
  const base = baseLighting(landmark, lighting);
  const spec = WEATHER[weather];
  const grey = hex('#d8dde2');
  // Night keeps a dark sky even under weather; the weather tint is scaled by how bright the base sky is.
  const brightness = Math.max(...base.background);
  const weatherSky = spec.sky ? scale(hex(spec.sky), clamp(brightness / 0.78, 0.15, 1)) : base.background;
  const background = mix(base.background, weatherSky, spec.skyMix);
  return {
    lightDirection: base.direction,
    lightColor: mix(base.color, grey, spec.grey),
    intensity: base.intensity * spec.light,
    background,
    zenith: mix(base.zenith, scale(weatherSky, 0.82), spec.skyMix),
    sunGlow: base.sunGlow * (1 - spec.skyMix) ** 2,
    ambient: scale(base.ambient, spec.ambient),
    shadows: base.shadows && spec.shadows,
    shadowDarkness: landmark.id === 'liberty' ? 0.9 : 0.24,
    fogColor: background,
    fogReach: spec.fogReach,
    rain: spec.rain,
    snow: spec.snow,
    lightning: weather === 'storm',
    label: `${lighting === 'studio' ? 'Studio light' : formatSolarTime(lighting)} · ${spec.label}`,
  };
}

export function formatSolarTime(hours: number) {
  const whole = Math.floor(hours), minutes = Math.round((hours - whole) * 60);
  const h = minutes === 60 ? whole + 1 : whole, m = minutes === 60 ? 0 : minutes;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const toColor = (rgb: Rgb) => new Color(rgb[0], rgb[1], rgb[2], 1);

/** Pushes an atmosphere into a viewer. `flash` (0–1) brightens the scene during a lightning strike. */
export function applyAtmosphere(viewer: Viewer, tileset: Cesium3DTileset | undefined, landmark: Landmark,
  atmosphere: Atmosphere, { allowShadows = true, flash = 0 }: { allowShadows?: boolean; flash?: number } = {}) {
  if (viewer.isDestroyed()) return;
  const enu = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(landmark.coordinates.longitude, landmark.coordinates.latitude));
  const direction = Matrix4.multiplyByPointAsVector(enu, new Cartesian3(...atmosphere.lightDirection), new Cartesian3());
  viewer.scene.light = new DirectionalLight({
    direction: Cartesian3.normalize(direction, direction),
    color: toColor(mix(atmosphere.lightColor, [0.86, 0.9, 1], flash)),
    intensity: atmosphere.intensity + flash * 3.2,
  });
  viewer.scene.backgroundColor = toColor(mix(atmosphere.background, [0.78, 0.82, 0.95], flash * 0.8));
  viewer.shadows = allowShadows && atmosphere.shadows;
  viewer.shadowMap.darkness = atmosphere.shadowDarkness;
  if (tileset && !tileset.isDestroyed()) tileset.imageBasedLighting.sphericalHarmonicCoefficients = skyLight(atmosphere, flash);
  viewer.scene.requestRender();
}

/**
 * Directional fill light as spherical harmonics: cool light from the sky above, a warm, dim bounce from the ground
 * below. Cesium evaluates these in the tileset's frame with "up" on the y axis, so the gradient lives in L1-1.
 */
export function skyLight(atmosphere: Atmosphere, flash = 0) {
  const sky = mix(scale(atmosphere.ambient, 1.08), [1.2, 1.25, 1.4], flash * 0.7);
  const [r, g, b] = atmosphere.ambient;
  const ground = mix([r * 0.7, g * 0.6, b * 0.48], [1.2, 1.25, 1.4], flash * 0.7);
  return Array.from({ length: 9 }, (_, index) =>
    index === 0 ? new Cartesian3((sky[0] + ground[0]) / 2, (sky[1] + ground[1]) / 2, (sky[2] + ground[2]) / 2)
      : index === 1 ? new Cartesian3((sky[0] - ground[0]) / 2, (sky[1] - ground[1]) / 2, (sky[2] - ground[2]) / 2)
      : new Cartesian3());
}

/** The direction towards the sun (or moon) in world coordinates, for the sky's glow. */
export function sunDirectionWorld(landmark: Landmark, atmosphere: Atmosphere) {
  const enu = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(landmark.coordinates.longitude, landmark.coordinates.latitude));
  const [x, y, z] = atmosphere.lightDirection;
  const direction = Matrix4.multiplyByPointAsVector(enu, new Cartesian3(-x, -y, -z), new Cartesian3());
  return Cartesian3.normalize(direction, direction);
}
