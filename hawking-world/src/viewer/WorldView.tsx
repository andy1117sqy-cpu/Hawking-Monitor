import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Cartesian3, SceneTransforms, type Viewer } from 'cesium';
import type { Landmark } from '../data/landmarks';
import { loadManifest } from '../data/manifest';
import type { Quality } from '../settings';
import { applyAtmosphere, type Atmosphere } from './atmosphere';
import { OrbitCamera } from './OrbitCamera';
import type { CameraPose, GeoPoint } from './pose';
import type { WalkNetwork, WalkPosition } from './routes';
import { createViewer, SceneLoader, type SceneStatus } from './SceneLoader';
import { applyEyePose, WalkCamera, type WalkFeed, type WalkState } from './WalkCamera';
import { WeatherEffect } from './weather';

export type WalkSession = {
  network: WalkNetwork;
  origin: GeoPoint;
  start: { position: WalkPosition; heading: number };
  feed: WalkFeed;
  onReport: (state: WalkState) => void;
};

export type WorldViewHandle = {
  getPose: () => CameraPose;
  aspect: () => number;
  isTransitioning: () => boolean;
  project: (point: GeoPoint) => { x: number; y: number } | undefined;
  /** Renders one frame and returns a copy of it, effects included. */
  capture: () => Promise<HTMLCanvasElement>;
};

type Props = {
  landmark: Landmark;
  quality: Quality;
  pose: CameraPose;
  duration: number;
  atmosphere: Atmosphere;
  onPose?: (pose: CameraPose) => void;
  onStatus?: (status: SceneStatus) => void;
  interactive?: boolean;
  onPoint?: (point: { x: number; y: number }) => void;
  /** A passive mirror of the main view: lighter rendering, no shadows. */
  companion?: boolean;
  /** Walk mode for the main view. */
  walk?: WalkSession | null;
  walkRoll?: number;
  /** Walk mode for the companion: follow this eye with the roll removed. */
  follow?: WalkFeed | null;
};

export const WorldView = forwardRef<WorldViewHandle, Props>(function WorldView(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const credits = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const orbit = useRef<OrbitCamera | null>(null);
  const loader = useRef<SceneLoader | null>(null);
  const weather = useRef<WeatherEffect | null>(null);
  const walker = useRef<WalkCamera | null>(null);
  const flash = useRef(0);
  const settling = useRef(true);
  const latest = useRef(props);
  latest.current = props;

  const refreshAtmosphere = () => {
    const v = viewer.current;
    if (!v || v.isDestroyed()) return;
    const { atmosphere, landmark, companion, quality } = latest.current;
    applyAtmosphere(v, loader.current?.currentTileset, landmark, atmosphere,
      { allowShadows: !companion && quality !== 'performance', flash: flash.current });
  };

  useImperativeHandle(ref, () => ({
    getPose: () => orbit.current?.getPose() ?? latest.current.pose,
    aspect: () => (host.current?.clientWidth ?? 1) / (host.current?.clientHeight ?? 1),
    isTransitioning: () => settling.current || (orbit.current?.isTransitioning() ?? false),
    project: point => {
      const v = viewer.current;
      if (!v || v.isDestroyed() || settling.current) return undefined;
      const world = Cartesian3.fromDegrees(point.longitude, point.latitude, point.height);
      const screen = SceneTransforms.worldToWindowCoordinates(v.scene, world);
      const ahead = Cartesian3.dot(Cartesian3.subtract(world, v.camera.positionWC, new Cartesian3()), v.camera.directionWC) > 0;
      const width = host.current?.clientWidth ?? 0, height = host.current?.clientHeight ?? 0;
      if (!ahead || !screen || !Number.isFinite(screen.x) || !Number.isFinite(screen.y)
        || screen.x < 0 || screen.y < 0 || screen.x > width || screen.y > height) return undefined;
      return { x: screen.x, y: screen.y };
    },
    capture: () => new Promise((resolve, reject) => {
      const v = viewer.current;
      if (!v || v.isDestroyed()) { reject(new Error('The view is not ready.')); return; }
      // A viewer whose render loop has stopped would never answer; give up rather than hang the photo.
      const timeout = setTimeout(() => { remove(); reject(new Error('The view did not render a frame.')); }, 4000);
      // Read the drawing buffer in the same frame it was rendered, before the browser clears it.
      const remove = v.scene.postRender.addEventListener(() => {
        remove();
        clearTimeout(timeout);
        const source = v.scene.canvas;
        const copy = document.createElement('canvas');
        copy.width = source.width;
        copy.height = source.height;
        copy.getContext('2d')!.drawImage(source, 0, 0);
        resolve(copy);
      });
      v.scene.requestRender();
    }),
  }), []);

  useEffect(() => {
    if (!host.current) return;
    let removeSettle: (() => void) | undefined;
    try {
      const v = createViewer(host.current, { quality: latest.current.quality, creditContainer: credits.current ?? undefined, companion: latest.current.companion });
      viewer.current = v;
      removeSettle = v.scene.postRender.addEventListener(() => { settling.current = false; });
      orbit.current = new OrbitCamera(v, latest.current.pose, pose => { settling.current = true; latest.current.onPose?.(pose); });
      if (latest.current.interactive === false) v.scene.canvas.style.pointerEvents = 'none';
      loader.current = new SceneLoader(v, status => latest.current.onStatus?.(status), latest.current.companion);
      loader.current.onTileset = refreshAtmosphere;
      weather.current = new WeatherEffect(v, value => { flash.current = value; refreshAtmosphere(); });
      loader.current.load(latest.current.landmark, latest.current.quality);
    } catch {
      latest.current.onStatus?.({ phase: 'error', message: 'The 3D viewer could not start. Check WebGL support and hardware acceleration, then retry.' });
    }
    return () => {
      removeSettle?.();
      walker.current?.destroy(); walker.current = null;
      weather.current?.destroy(); weather.current = null;
      orbit.current?.destroy(); orbit.current = null;
      loader.current?.destroy(); loader.current = null;
      if (viewer.current && !viewer.current.isDestroyed()) viewer.current.destroy();
      viewer.current = null;
    };
  }, []);

  useEffect(() => {
    orbit.current?.setDistanceLimits(props.landmark.minDistance, props.landmark.maxDistance);
    loader.current?.load(props.landmark, latest.current.quality);
    let live = true;
    loadManifest().then(manifest => {
      const scene = manifest.scenes.find(entry => entry.id === props.landmark.id);
      if (live && scene) weather.current?.setIsland(scene);
    }).catch(() => {});
    return () => { live = false; };
  }, [props.landmark]);

  useEffect(() => { orbit.current?.setPose(props.pose, props.duration); }, [props.pose, props.duration]);

  useEffect(() => {
    orbit.current?.setNavigationEnabled(!props.onPoint && props.interactive !== false);
  }, [props.onPoint, props.interactive]);

  useEffect(() => { loader.current?.setQuality(props.quality); }, [props.quality]);

  // Weather fog is scaled to how far away we usually look: the landmark's framing distance, or a street when walking.
  const fogScale = props.walk || props.follow ? 140 : props.landmark.preset.distance;
  useEffect(() => {
    refreshAtmosphere();
    weather.current?.set(props.atmosphere, props.landmark, fogScale, props.quality === 'performance' ? 0.5 : 1);
  }, [props.atmosphere, props.landmark, props.quality, fogScale]);

  // Walk mode: the orbit controller steps aside and a first-person walker drives the camera.
  useEffect(() => {
    const v = viewer.current;
    if (!v || !props.walk) return;
    orbit.current?.setSuspended(true);
    const walk = new WalkCamera(v, props.walk.network, props.walk.origin, props.walk.start, latest.current.walkRoll ?? 0,
      props.walk.feed, state => latest.current.walk?.onReport(state));
    walker.current = walk;
    return () => {
      walk.destroy();
      if (walker.current === walk) walker.current = null;
      orbit.current?.setSuspended(false);
    };
  }, [props.walk]);

  useEffect(() => { walker.current?.setRoll(props.walkRoll ?? 0); }, [props.walkRoll]);

  useEffect(() => {
    const v = viewer.current;
    if (!v || !props.follow) return;
    orbit.current?.setSuspended(true);
    const unsubscribe = props.follow.subscribe(pose => { if (!v.isDestroyed()) applyEyePose(v, { ...pose, roll: 0 }); });
    return () => { unsubscribe(); orbit.current?.setSuspended(false); };
  }, [props.follow]);

  return (
    <>
      <div className="cesium-host" ref={host} data-testid={props.companion ? 'companion-viewer' : 'world-viewer'}
        onClick={event => {
          const { onPoint } = latest.current;
          if (!onPoint || settling.current || orbit.current?.isTransitioning() || !(event.target instanceof HTMLCanvasElement)) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          onPoint({ x: event.clientX - bounds.left, y: event.clientY - bounds.top });
        }} />
      <div className="provider-credits" ref={credits} aria-label="3D data attribution" />
    </>
  );
});
