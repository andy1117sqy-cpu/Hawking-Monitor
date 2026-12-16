import { Cartesian2, Cartesian3, Matrix4, PostProcessStage, Transforms, type Viewer } from 'cesium';
import type { Landmark } from '../data/landmarks';
import type { SceneManifestEntry } from '../data/manifest';
import { sunDirectionWorld, type Atmosphere } from './atmosphere';

const SHADER = /* glsl */ `
uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform float time;
uniform vec3 zenith;
uniform vec3 horizon;
uniform vec3 sunDirection;
uniform vec3 sunColor;
uniform float sunGlow;
uniform vec3 up;
uniform mat4 worldToLocal;
uniform vec2 islandCenter;
uniform vec2 islandHalf;
uniform float hazeDistance;
uniform float hazeStrength;
uniform float rain;
uniform float snow;
uniform float fogReach;
uniform float fogScale;
uniform float flash;
uniform float roll;
uniform float aspect;
in vec2 v_textureCoordinates;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// The sky seen along a world-space direction: horizon to zenith, a soft sun halo, and a hazy ground below.
vec3 skyColor(vec3 direction) {
  float e = dot(direction, up);
  vec3 sky = mix(horizon, zenith, pow(smoothstep(-0.02, 0.75, e), 0.7));
  vec3 below = mix(horizon, horizon * vec3(0.78, 0.8, 0.8), smoothstep(0.0, 0.35, -e));
  sky = e < 0.0 ? below : sky;
  float s = max(dot(direction, sunDirection), 0.0);
  sky += sunColor * sunGlow * (0.55 * pow(s, 48.0) + 0.22 * pow(s, 6.0)) * smoothstep(-0.1, 0.05, e);
  return sky;
}

// Streaks falling through a grid of tall cells; scale sets streak size, so layers read as near and far rain.
float rainLayer(vec2 p, float scale, float speed, float seed) {
  p *= vec2(scale, scale * 0.22);
  float column = floor(p.x);
  float offset = hash(vec2(column, seed));
  p.y += time * speed * (0.75 + 0.5 * offset) + offset * 37.0;
  vec2 cell = floor(p);
  vec2 f = fract(p);
  float present = step(1.0 - 0.42 * clamp(rain, 0.0, 1.5), hash(cell + seed));
  float x = abs(f.x - 0.5 - (hash(cell + 3.1) - 0.5) * 0.7);
  return present * smoothstep(0.07, 0.0, x) * smoothstep(0.0, 0.35, f.y) * smoothstep(1.0, 0.55, f.y);
}

// Soft flakes that sway as they fall.
float snowLayer(vec2 p, float scale, float speed, float seed) {
  p *= scale;
  p.y += time * speed;
  p.x += sin(time * 0.7 + p.y * 0.9 + seed) * 0.35;
  vec2 cell = floor(p);
  vec2 f = fract(p) - 0.5;
  float present = step(1.0 - 0.55 * clamp(snow, 0.0, 1.5), hash(cell + seed));
  vec2 jitter = vec2(hash(cell + 1.7), hash(cell + 9.2)) - 0.5;
  float radius = 0.06 + 0.08 * hash(cell + 4.4);
  return present * smoothstep(radius, radius * 0.25, length(f - jitter * 0.6));
}

void main(void) {
  vec4 color = texture(colorTexture, v_textureCoordinates);
  float rawDepth = texture(depthTexture, v_textureCoordinates).r;
  vec4 far = czm_inverseProjection * vec4(v_textureCoordinates * 2.0 - 1.0, 1.0, 1.0);
  vec3 viewDirection = normalize(czm_inverseViewRotation * normalize(far.xyz / far.w));
  if (rawDepth >= 1.0) {
    color.rgb = skyColor(viewDirection);
  } else {
    // Handles Cesium's logarithmic depth buffer.
    vec4 eye = czm_windowToEyeCoordinates(v_textureCoordinates * czm_viewport.zw + czm_viewport.xy, rawDepth);
    float distance = length(eye.xyz / eye.w);
    vec3 world = (czm_inverseView * vec4(eye.xyz / eye.w, 1.0)).xyz;
    vec3 local = (worldToLocal * vec4(world, 1.0)).xyz;
    // The authored ground ends in a rectangle; let the island dissolve into the horizon before its edge shows.
    vec2 q = abs(local.xy - islandCenter) / islandHalf;
    float edge = pow(pow(q.x, 6.0) + pow(q.y, 6.0), 1.0 / 6.0);
    float island = smoothstep(0.7, 0.99, edge);
    // Aerial perspective: distance softens and cools everything a little.
    float haze = (1.0 - exp(-distance / hazeDistance)) * hazeStrength;
    vec3 distant = skyColor(viewDirection);
    color.rgb = mix(color.rgb, distant, max(island, haze));
    if (fogReach > 0.0) {
      float amount = 1.0 - exp(-pow(distance / max(1.0, fogScale * fogReach), 2.0));
      color.rgb = mix(color.rgb, horizon, amount * 0.94);
    }
  }
  if (rawDepth >= 1.0 && fogReach > 0.0) color.rgb = mix(color.rgb, horizon, 0.6);
  // Precipitation falls along the world's vertical, so it turns with the camera roll.
  vec2 q = (v_textureCoordinates - 0.5) * vec2(aspect, 1.0);
  float c = cos(roll), s = sin(roll);
  q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  if (rain > 0.0) {
    vec2 slanted = vec2(q.x + q.y * 0.12, q.y);
    float streaks = rainLayer(slanted, 28.0, 9.0, 1.0) * 0.55 + rainLayer(slanted, 52.0, 12.0, 2.0) * 0.4
      + rainLayer(slanted, 90.0, 15.0, 3.0) * 0.28;
    color.rgb = mix(color.rgb, vec3(0.78, 0.83, 0.9), clamp(streaks * min(rain, 1.0), 0.0, 0.6));
  }
  if (snow > 0.0) {
    float flakes = snowLayer(q, 9.0, 0.45, 1.0) + snowLayer(q, 17.0, 0.7, 2.0) * 0.8 + snowLayer(q, 31.0, 0.9, 3.0) * 0.6;
    color.rgb = mix(color.rgb, vec3(0.97, 0.98, 1.0), clamp(flakes * min(snow, 1.0), 0.0, 0.9));
  }
  color.rgb += flash * vec3(0.32, 0.34, 0.4);
  out_FragColor = color;
}
`;

/**
 * Lightning shared by every viewer, so both comparison panes flash together. Strikes come every 6–20 s as a bright
 * double pulse; with reduced motion they become a slow, faint glow.
 */
class LightningClock {
  private strikes: number[] = [];
  private random = mulberry32(0x5eed);

  value(nowSeconds: number, reducedMotion: boolean) {
    if (!this.strikes.length) this.strikes.push(nowSeconds + 2.5);
    while (this.strikes[this.strikes.length - 1] < nowSeconds + 30)
      this.strikes.push(this.strikes[this.strikes.length - 1] + 6 + this.random() * 14);
    while (this.strikes.length > 1 && this.strikes[1] < nowSeconds - 2) this.strikes.shift();
    let value = 0;
    for (const start of this.strikes) {
      const t = nowSeconds - start;
      if (t < 0 || t > 1.4) continue;
      value = Math.max(value, reducedMotion
        ? 0.18 * Math.sin(Math.PI * Math.min(1, t / 1.4))
        : Math.exp(-t * 18) + (t > 0.22 ? 0.7 * Math.exp(-(t - 0.22) * 14) : 0));
    }
    return Math.min(1, value);
  }

  reset() { this.strikes = []; }
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = seed + 0x6d2b79f5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export const lightning = new LightningClock();
const vec3 = (rgb: readonly number[]) => new Cartesian3(rgb[0], rgb[1], rgb[2]);

/**
 * One post-process pass per viewer: the painted sky, aerial haze that lets each scene fade into the horizon, depth
 * fog, rain or snow, and the lightning flash.
 */
export class WeatherEffect {
  private readonly stage: PostProcessStage;
  private atmosphere?: Atmosphere;
  private density = 1;
  private fogScale = 400;
  private flash = 0;
  private sun = new Cartesian3(0, 0, 1);
  private up = new Cartesian3(0, 0, 1);
  private worldToLocal = Matrix4.clone(Matrix4.IDENTITY);
  private islandCenter = new Cartesian2(0, 0);
  private islandHalf = new Cartesian2(1e7, 1e7);
  private readonly removePreRender: () => void;
  private readonly reducedMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)') : undefined;

  constructor(private readonly viewer: Viewer, private readonly onFlash: (flash: number) => void) {
    const start = performance.now();
    this.stage = new PostProcessStage({
      name: 'hawking-atmosphere',
      fragmentShader: SHADER,
      uniforms: {
        time: () => (performance.now() - start) / 1000,
        zenith: () => vec3(this.atmosphere?.zenith ?? [0.36, 0.55, 0.75]),
        horizon: () => vec3(this.atmosphere?.background ?? [0.78, 0.83, 0.86]),
        sunDirection: () => this.sun,
        sunColor: () => vec3(this.atmosphere?.lightColor ?? [1, 1, 1]),
        sunGlow: () => this.atmosphere?.sunGlow ?? 0,
        up: () => this.up,
        worldToLocal: () => this.worldToLocal,
        islandCenter: () => this.islandCenter,
        islandHalf: () => this.islandHalf,
        hazeDistance: () => this.fogScale * 8,
        hazeStrength: () => 0.18,
        rain: () => (this.atmosphere?.rain ?? 0) * this.density,
        snow: () => (this.atmosphere?.snow ?? 0) * this.density,
        fogReach: () => this.atmosphere?.fogReach ?? 0,
        fogScale: () => this.fogScale,
        flash: () => this.flash,
        // Counter-rotating screen space by the camera roll keeps rain parallel to the world's vertical edges.
        roll: () => -viewer.camera.roll,
        aspect: () => viewer.scene.canvas.clientWidth / Math.max(1, viewer.scene.canvas.clientHeight),
      },
    });
    viewer.scene.postProcessStages.add(this.stage);
    this.removePreRender = viewer.scene.preRender.addEventListener(() => this.tick());
  }

  /** `fogScale` is the typical viewing distance in metres; `density` scales rain and snow (lower on Performance). */
  set(atmosphere: Atmosphere, landmark: Landmark, fogScale: number, density: number) {
    this.atmosphere = atmosphere;
    this.fogScale = fogScale;
    this.density = density;
    this.sun = sunDirectionWorld(landmark, atmosphere);
    const animated = atmosphere.rain > 0 || atmosphere.snow > 0 || atmosphere.lightning;
    // Animated weather needs a frame every refresh; otherwise only render when something changes.
    this.viewer.scene.requestRenderMode = !animated;
    if (!atmosphere.lightning && this.flash !== 0) { this.flash = 0; this.onFlash(0); }
    this.viewer.scene.requestRender();
  }

  /** The scene's ground footprint, from its manifest entry, so the island can fade out before its edges. */
  setIsland(scene: SceneManifestEntry) {
    const [longitude, latitude, height] = scene.origin;
    const frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(longitude, latitude, height));
    this.worldToLocal = Matrix4.inverseTransformation(frame, new Matrix4());
    this.up = Cartesian3.normalize(Matrix4.multiplyByPointAsVector(frame, Cartesian3.UNIT_Z, new Cartesian3()), new Cartesian3());
    if (scene.bounds) {
      const { min, max } = scene.bounds;
      this.islandCenter = new Cartesian2((min[0] + max[0]) / 2, (min[1] + max[1]) / 2);
      this.islandHalf = new Cartesian2((max[0] - min[0]) / 2, (max[1] - min[1]) / 2);
    }
    this.viewer.scene.requestRender();
  }

  private tick() {
    if (!this.atmosphere?.lightning) return;
    const flash = lightning.value(performance.now() / 1000, this.reducedMotion?.matches ?? false);
    if (Math.abs(flash - this.flash) > 0.01 || (flash === 0 && this.flash !== 0)) {
      this.flash = flash;
      this.onFlash(flash);
    }
  }

  destroy() {
    this.removePreRender();
    if (!this.viewer.isDestroyed()) {
      this.viewer.scene.postProcessStages.remove(this.stage);
      this.viewer.scene.requestRenderMode = true;
    }
  }
}
