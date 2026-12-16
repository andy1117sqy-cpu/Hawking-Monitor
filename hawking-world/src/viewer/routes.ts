import type { SceneId } from '../data/landmarks';

type Vec3 = [number, number, number];
export type LayoutRoute = { id: string; kind: string; points: Vec3[]; width: number; left?: Vec3[]; right?: Vec3[] };
export type SceneLayout = { id: SceneId; routes: LayoutRoute[] };
export type SiteLayout = { version: number; units: string; scenes: SceneLayout[] };

/** Viaducts carry trains; every other authored route is open to a pedestrian. */
const WALKABLE = new Set(['path', 'road', 'bridge', 'ramp', 'shrine-trail']);

type Segment = { ax: number; ay: number; az: number; bx: number; by: number; bz: number; halfA: number; halfB: number; length: number };
export type WalkRoute = { id: string; name: string; kind: string; segments: Segment[]; points: Vec3[] };
export type WalkNetwork = { scene: SceneId; routes: WalkRoute[]; bounds: { minX: number; minY: number; maxX: number; maxY: number } };
/** A pedestrian standing on the network, in the scene's local metres. `z` is the authored ground height. */
export type WalkPosition = { x: number; y: number; z: number; routeId: string };

export const routeName = (id: string) => id.split('-').map(word => word ? word[0].toUpperCase() + word.slice(1) : word).join(' ');

export function buildWalkNetwork(layout: SceneLayout): WalkNetwork {
  const routes: WalkRoute[] = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const route of layout.routes) {
    if (!WALKABLE.has(route.kind) || route.points.length < 2) continue;
    const half = route.points.map((_, index) => {
      const left = route.left?.[index], right = route.right?.[index];
      const measured = left && right ? Math.hypot(left[0] - right[0], left[1] - right[1]) / 2 : NaN;
      // Keep a small margin from the authored edge so the eye never hangs over a kerb or parapet.
      return Math.max(0.6, (Number.isFinite(measured) ? measured : route.width / 2) - 0.35);
    });
    const segments: Segment[] = [];
    for (let i = 0; i < route.points.length - 1; i++) {
      const [ax, ay, az] = route.points[i], [bx, by, bz] = route.points[i + 1];
      const length = Math.hypot(bx - ax, by - ay);
      if (length < 1e-6) continue;
      segments.push({ ax, ay, az, bx, by, bz, halfA: half[i], halfB: half[i + 1], length });
    }
    if (!segments.length) continue;
    for (const [x, y] of route.points) {
      minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    }
    routes.push({ id: route.id, name: routeName(route.id), kind: route.kind, segments, points: route.points });
  }
  if (!routes.length) throw new Error(`The ${layout.id} scene has no walkable routes.`);
  return { scene: layout.id, routes, bounds: { minX, minY, maxX, maxY } };
}

type Nearest = { distance: number; half: number; x: number; y: number; z: number; tangent: [number, number] };

function nearestOnRoute(route: WalkRoute, x: number, y: number): Nearest {
  let best: Nearest | undefined;
  for (const s of route.segments) {
    const dx = s.bx - s.ax, dy = s.by - s.ay;
    const t = Math.min(1, Math.max(0, ((x - s.ax) * dx + (y - s.ay) * dy) / (s.length * s.length)));
    const px = s.ax + dx * t, py = s.ay + dy * t;
    const distance = Math.hypot(x - px, y - py);
    if (!best || distance < best.distance)
      best = { distance, half: s.halfA + (s.halfB - s.halfA) * t, x: px, y: py, z: s.az + (s.bz - s.az) * t, tangent: [dx / s.length, dy / s.length] };
  }
  return best!;
}

/**
 * Moves a pedestrian towards (x, y) while keeping them inside the union of the route corridors. Leaving every corridor
 * slides them along the edge of the one they were on instead.
 */
export function constrainMove(network: WalkNetwork, from: WalkPosition, x: number, y: number): WalkPosition {
  let chosen: { route: WalkRoute; nearest: Nearest } | undefined;
  for (const route of network.routes) {
    const nearest = nearestOnRoute(route, x, y);
    if (nearest.distance > nearest.half) continue;
    const score = nearest.distance / nearest.half - (route.id === from.routeId ? 0.25 : 0);
    if (!chosen || score < chosen.nearest.distance / chosen.nearest.half - (chosen.route.id === from.routeId ? 0.25 : 0))
      chosen = { route, nearest };
  }
  if (chosen) return { x, y, z: chosen.nearest.z, routeId: chosen.route.id };
  const current = network.routes.find(route => route.id === from.routeId) ?? network.routes[0];
  const nearest = nearestOnRoute(current, x, y);
  const scaleBack = nearest.distance > 1e-9 ? nearest.half * 0.98 / nearest.distance : 0;
  return { x: nearest.x + (x - nearest.x) * scaleBack, y: nearest.y + (y - nearest.y) * scaleBack, z: nearest.z, routeId: current.id };
}

/** The closest point on any walkable route to (x, y), with a heading along that route nearest to `preferredHeading`. */
export function entryPoint(network: WalkNetwork, x: number, y: number, preferredHeading: number) {
  let best: { route: WalkRoute; nearest: Nearest } | undefined;
  for (const route of network.routes) {
    const nearest = nearestOnRoute(route, x, y);
    if (!best || nearest.distance < best.nearest.distance) best = { route, nearest };
  }
  const { route, nearest } = best!;
  const along = (Math.atan2(nearest.tangent[0], nearest.tangent[1]) * 180 / Math.PI + 360) % 360;
  const reverse = (along + 180) % 360;
  const gap = (a: number) => Math.abs(((a - preferredHeading + 540) % 360) - 180);
  return {
    position: { x: nearest.x, y: nearest.y, z: nearest.z, routeId: route.id } satisfies WalkPosition,
    heading: gap(along) <= gap(reverse) ? along : reverse,
  };
}

let pending: Promise<SiteLayout> | undefined;

/** The 4.7 MB layout is fetched only when someone first starts walking. */
export function loadSiteLayout(): Promise<SiteLayout> {
  pending ??= fetch('/scenes/site-layout.json').then(response => {
    if (!response.ok) throw new Error(`Site layout request failed (${response.status}).`);
    return response.json() as Promise<SiteLayout>;
  }).catch(error => { pending = undefined; throw error; });
  return pending;
}

const networks = new Map<SceneId, WalkNetwork>();
export async function loadWalkNetwork(scene: SceneId) {
  const cached = networks.get(scene);
  if (cached) return cached;
  const layout = (await loadSiteLayout()).scenes.find(entry => entry.id === scene);
  if (!layout) throw new Error(`No site layout for ${scene}.`);
  const network = buildWalkNetwork(layout);
  networks.set(scene, network);
  return network;
}
