import { Cartesian3, Cesium3DTileset, Color, Credit, Tonemapper, Viewer } from 'cesium';
import type { Landmark } from '../data/landmarks';
import type { Quality } from '../settings';

export type SceneStatus =
  | { phase: 'loading'; message: string; pending?: number; processing?: number }
  | { phase: 'ready'; message: string }
  | { phase: 'error'; message: string };

const QUALITY = {
  performance: { maximumScreenSpaceError: 32, cacheBytes: 192 * 1024 * 1024, resolutionScale: 0.75 },
  balanced: { maximumScreenSpaceError: 16, cacheBytes: 384 * 1024 * 1024, resolutionScale: 1 },
  high: { maximumScreenSpaceError: 8, cacheBytes: 640 * 1024 * 1024, resolutionScale: 1 },
} as const;

const LOAD_TIMEOUT_MS = 25_000;
/** Base image-based light for the original scenery (only the constant term is set). */
export const AMBIENT_LIGHT = new Cartesian3(0.58, 0.64, 0.72);

export type ViewerOptions = { quality: Quality; creditContainer?: Element; companion?: boolean };

export function createViewer(container: Element, { quality, creditContainer, companion = false }: ViewerOptions) {
  const viewer = new Viewer(container, {
    baseLayer: false, baseLayerPicker: false, geocoder: false, globe: false, animation: false, timeline: false,
    homeButton: false, navigationHelpButton: false, sceneModePicker: false, fullscreenButton: false,
    selectionIndicator: false, infoBox: false, requestRenderMode: true, maximumRenderTimeChange: Infinity,
    // The comparison pane is a passive mirror; skipping its shadow map and multisampling keeps two viewers affordable.
    shadows: !companion, creditContainer, msaaSamples: companion ? 1 : 4,
  });
  const { scene } = viewer;
  // Filmic tone mapping rolls bright marble and sunlit stone off gently instead of clipping to white.
  scene.highDynamicRange = true;
  scene.postProcessStages.tonemapper = Tonemapper.PBR_NEUTRAL;
  scene.postProcessStages.exposure = 1;
  scene.backgroundColor = Color.fromCssColorString('#a0bac8');
  if (scene.skyBox) scene.skyBox.show = false;
  if (scene.sun) scene.sun.show = false;
  if (scene.moon) scene.moon.show = false;
  scene.screenSpaceCameraController.enableCollisionDetection = true;
  applyQuality(viewer, undefined, quality, companion);
  return viewer;
}

export function applyQuality(viewer: Viewer, tileset: Cesium3DTileset | undefined, quality: Quality, companion = false) {
  const preset = QUALITY[quality];
  viewer.resolutionScale = companion ? QUALITY.performance.resolutionScale : preset.resolutionScale;
  // Whether shadows are on at all is decided with the light and weather (see applyAtmosphere).
  if (!companion) viewer.shadowMap.size = quality === 'high' ? 4096 : quality === 'balanced' ? 2048 : 1024;
  if (tileset) {
    tileset.maximumScreenSpaceError = preset.maximumScreenSpaceError;
    tileset.cacheBytes = preset.cacheBytes;
    tileset.maximumCacheOverflowBytes = preset.cacheBytes / 2;
  }
  viewer.scene.requestRender();
}

/** Loads one bundled scene at a time into a viewer and reports when its detail has actually rendered. */
export class SceneLoader {
  private tileset?: Cesium3DTileset;
  private credit?: Credit;
  private identity = '';
  private providerVersion = 0;
  private viewVersion = 0;
  private destroyed = false;
  private pendingProvider?: { identity: string; promise: Promise<Cesium3DTileset | undefined> };
  private viewRemovers: Array<() => void> = [];
  private timer?: ReturnType<typeof setTimeout>;
  private readonly removeRenderError: () => void;
  private quality: Quality = 'balanced';
  private lastStatus = '';
  /** Called whenever a new tileset becomes current, so lighting can be re-applied to it. */
  onTileset?: (tileset: Cesium3DTileset) => void;

  constructor(private readonly viewer: Viewer, private readonly onStatus: (status: SceneStatus) => void, private readonly companion = false) {
    this.removeRenderError = viewer.scene.renderError.addEventListener(() => {
      if (this.destroyed) return;
      this.clearTimer();
      this.emit({ phase: 'error', message: 'The browser could not render the 3D scene. Try Performance quality or reload with WebGL enabled.' });
    });
  }

  get currentTileset() { return this.tileset; }

  async load(landmark: Landmark, quality = this.quality) {
    if (this.destroyed) return;
    const version = ++this.viewVersion;
    this.clearViewListeners();
    this.setQuality(quality);
    // Spend the shadow map on what the framing shows; long low-sun shadows stay crisp instead of blocky.
    this.viewer.shadowMap.maximumDistance = Math.min(8000, Math.max(600, landmark.preset.distance * 3));
    this.emit({ phase: 'loading', message: `Preparing ${landmark.name}…` });
    this.timer = setTimeout(() => {
      if (this.isCurrent(version)) this.emit({ phase: 'error', message: 'The original scene has not loaded in 25 seconds. Retry, or check that its local scene files are available.' });
    }, LOAD_TIMEOUT_MS);
    try {
      const tileset = await this.ensureTileset(landmark);
      if (!tileset || !this.isCurrent(version)) return;
      this.clearTimer();
      applyQuality(this.viewer, tileset, this.quality, this.companion);
      this.onTileset?.(tileset);
      this.observeView(tileset, landmark, version);
    } catch {
      if (this.isCurrent(version)) {
        this.clearTimer();
        this.emit({ phase: 'error', message: 'The original scene file could not load. Retry the scene, or check that the /scenes/ assets were included in the build.' });
      }
    }
  }

  setQuality(quality: Quality) {
    this.quality = quality;
    if (!this.destroyed && !this.viewer.isDestroyed()) applyQuality(this.viewer, this.tileset, quality, this.companion);
  }

  private async ensureTileset(landmark: Landmark) {
    const identity = `original:${landmark.id}`;
    if (this.tileset && this.identity === identity) return this.tileset;
    if (this.pendingProvider?.identity === identity) return this.pendingProvider.promise;
    this.invalidateTileset();
    this.identity = identity;
    const version = this.providerVersion;
    const preset = QUALITY[this.quality];
    const promise = Cesium3DTileset.fromUrl(`/scenes/${landmark.id}/tileset.json`, {
      maximumScreenSpaceError: preset.maximumScreenSpaceError, cacheBytes: preset.cacheBytes,
      maximumCacheOverflowBytes: preset.cacheBytes / 2, showCreditsOnScreen: true, enableCollision: true,
      preloadWhenHidden: false, preloadFlightDestinations: false, cullRequestsWhileMoving: true, skipLevelOfDetail: false,
    }).then(tileset => {
      if (this.destroyed || version !== this.providerVersion || this.viewer.isDestroyed()) {
        if (!tileset.isDestroyed()) tileset.destroy();
        return undefined;
      }
      tileset.imageBasedLighting.sphericalHarmonicCoefficients = Array.from({ length: 9 },
        (_, index) => index === 0 ? Cartesian3.clone(AMBIENT_LIGHT) : new Cartesian3());
      this.tileset = this.viewer.scene.primitives.add(tileset);
      this.credit = new Credit('Original 3D scenery · CC0', true);
      this.viewer.creditDisplay.addStaticCredit(this.credit);
      this.viewer.scene.requestRender();
      return tileset;
    }).finally(() => {
      if (this.pendingProvider?.promise === promise) this.pendingProvider = undefined;
    });
    this.pendingProvider = { identity, promise };
    return promise;
  }

  private observeView(tileset: Cesium3DTileset, landmark: Landmark, version: number) {
    let anyVisible = false, fineVisible = false, pending = 0, processing = 0, failed = false, done = false;
    const check = () => {
      if (!this.isCurrent(version) || failed || done) return;
      if (fineVisible && tileset.tilesLoaded && pending === 0 && processing === 0) {
        done = true;
        this.clearTimer();
        this.emit({ phase: 'ready', message: `${landmark.name}: original 3D reconstruction ready.` });
        // Shadow maps lag the last tile by a frame or two; in request-render mode nothing else would draw them.
        for (const delay of [100, 400, 1200]) setTimeout(() => {
          if (this.isCurrent(version) && !this.viewer.isDestroyed()) this.viewer.scene.requestRender();
        }, delay);
      }
    };
    this.viewRemovers.push(tileset.tileVisible.addEventListener(tile => {
      if (!this.isCurrent(version)) return;
      anyVisible = true;
      if (tile.geometricError <= 20) fineVisible = true;
      check();
    }));
    this.viewRemovers.push(tileset.loadProgress.addEventListener((requests: number, tilesProcessing: number) => {
      if (!this.isCurrent(version) || failed) return;
      pending = requests;
      processing = tilesProcessing;
      if (!done) this.emit({ phase: 'loading', message: `Streaming ${landmark.name}…`, pending, processing });
      check();
      this.viewer.scene.requestRender();
    }));
    this.viewRemovers.push(tileset.allTilesLoaded.addEventListener(check));
    this.viewRemovers.push(tileset.tileFailed.addEventListener(() => {
      if (!this.isCurrent(version)) return;
      failed = true;
      this.clearTimer();
      this.emit({ phase: 'error', message: 'The original scene file could not load. Retry the scene, or check that the /scenes/ assets were included in the build.' });
    }));
    this.emit({ phase: 'loading', message: `Waiting for visible 3D detail at ${landmark.name}…` });
    this.timer = setTimeout(() => {
      if (!this.isCurrent(version) || done || failed) return;
      this.emit({ phase: 'error', message: anyVisible
        ? 'The original scene could not finish rendering. Try Performance quality, reset the camera, or retry the scene.'
        : 'No visible detail arrived for this view. Try Performance quality, reset the camera, or retry the scene.' });
    }, LOAD_TIMEOUT_MS);
    this.viewer.scene.requestRender();
  }

  private isCurrent(version: number) { return !this.destroyed && version === this.viewVersion; }

  private emit(status: SceneStatus) {
    const serialized = JSON.stringify(status);
    if (serialized !== this.lastStatus && !this.destroyed) {
      this.lastStatus = serialized;
      this.onStatus(status);
    }
  }

  private clearTimer() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private clearViewListeners() {
    this.clearTimer();
    for (const remove of this.viewRemovers.splice(0)) remove();
  }

  private invalidateTileset() {
    ++this.providerVersion;
    this.pendingProvider = undefined;
    if (this.tileset) {
      const tileset = this.tileset;
      this.tileset = undefined;
      if (this.viewer.isDestroyed()) { if (!tileset.isDestroyed()) tileset.destroy(); }
      else if (!this.viewer.scene.primitives.remove(tileset) && !tileset.isDestroyed()) tileset.destroy();
    }
    if (this.credit && !this.viewer.isDestroyed()) this.viewer.creditDisplay.removeStaticCredit(this.credit);
    this.credit = undefined;
    this.identity = '';
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    ++this.viewVersion;
    this.clearViewListeners();
    this.removeRenderError();
    this.invalidateTileset();
  }
}
