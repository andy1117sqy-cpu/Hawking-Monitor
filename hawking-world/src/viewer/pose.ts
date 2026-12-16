import { Cartesian3, Ellipsoid, Matrix4, Transforms } from 'cesium';

export type GeoPoint = { longitude: number; latitude: number; height: number };
/** Orbit camera: a target, the direction we look at it from, how far away, and the camera roll. */
export type CameraPose = { target: GeoPoint; heading: number; pitch: number; distance: number; roll: number };
/** First-person camera used by walk mode. */
export type EyePose = { eye: GeoPoint; heading: number; pitch: number; roll: number };

export const toRadians = (degrees: number) => degrees * Math.PI / 180;
export const toDegrees = (radians: number) => radians * 180 / Math.PI;
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export const normalizeHeading = (degrees: number) => degrees >= 0 && degrees < 360 ? degrees : (degrees % 360 + 360) % 360;
export const normalizeLongitude = (degrees: number) => degrees >= -180 && degrees <= 180 ? degrees : normalizeHeading(degrees + 180) - 180;
/** Shortest signed angle from `from` to `to`, in degrees. */
export const angleDelta = (from: number, to: number) => normalizeHeading(to - from + 180) - 180;

export function clonePose(pose: CameraPose): CameraPose {
  return { ...pose, target: { ...pose.target } };
}

export function sanitizePose(pose: CameraPose): CameraPose {
  const { target } = pose;
  if (![target.longitude, target.latitude, target.height, pose.heading, pose.pitch, pose.distance, pose.roll].every(Number.isFinite))
    throw new Error('Camera pose must contain finite numbers.');
  if (Math.abs(target.latitude) > 90) throw new Error('Camera target latitude must be between -90° and 90°.');
  return {
    ...clonePose(pose),
    target: { ...target, longitude: normalizeLongitude(target.longitude) },
    heading: normalizeHeading(pose.heading),
    pitch: clamp(pose.pitch, -85, -5),
    distance: clamp(pose.distance, 15, 5e7),
    roll: clamp(pose.roll, -90, 90),
  };
}

/** Rotates the camera's up vector around its forward axis; positive roll leans the horizon one way, negative the other. */
function rollBasis(direction: Cartesian3, up: Cartesian3, rollDegrees: number) {
  const forward = Cartesian3.normalize(direction, new Cartesian3());
  const right = Cartesian3.normalize(Cartesian3.cross(forward, up, new Cartesian3()), new Cartesian3());
  const trueUp = Cartesian3.normalize(Cartesian3.cross(right, forward, new Cartesian3()), new Cartesian3());
  const angle = toRadians(rollDegrees);
  const rolledUp = Cartesian3.add(
    Cartesian3.multiplyByScalar(trueUp, Math.cos(angle), new Cartesian3()),
    Cartesian3.multiplyByScalar(right, Math.sin(angle), new Cartesian3()),
    new Cartesian3());
  return { up: rolledUp, right: Cartesian3.cross(forward, rolledUp, new Cartesian3()) };
}

/** Direction and up vectors for a heading/pitch/roll in the local east-north-up frame at `origin`. */
function orient(origin: Cartesian3, heading: number, pitch: number, roll: number) {
  const enu = Transforms.eastNorthUpToFixedFrame(origin);
  const h = toRadians(heading), p = toRadians(pitch);
  const localForward = new Cartesian3(Math.cos(p) * Math.sin(h), Math.cos(p) * Math.cos(h), Math.sin(p));
  const localUp = new Cartesian3(-Math.sin(p) * Math.sin(h), -Math.sin(p) * Math.cos(h), Math.cos(p));
  const direction = Cartesian3.normalize(Matrix4.multiplyByPointAsVector(enu, localForward, new Cartesian3()), new Cartesian3());
  const up = Matrix4.multiplyByPointAsVector(enu, localUp, new Cartesian3());
  return { direction, ...rollBasis(direction, up, roll) };
}

export function poseFrame(pose: CameraPose) {
  const target = Cartesian3.fromDegrees(pose.target.longitude, pose.target.latitude, pose.target.height);
  const frame = orient(target, pose.heading, pose.pitch, pose.roll);
  const position = Cartesian3.subtract(target, Cartesian3.multiplyByScalar(frame.direction, pose.distance, new Cartesian3()), new Cartesian3());
  return { target, position, ...frame };
}

export function eyeFrame(pose: EyePose) {
  const position = Cartesian3.fromDegrees(pose.eye.longitude, pose.eye.latitude, pose.eye.height);
  return { position, ...orient(position, pose.heading, pose.pitch, pose.roll) };
}

export function withRoll(pose: CameraPose, roll: number): CameraPose {
  if (!Number.isFinite(roll)) throw new Error('Camera roll must be finite.');
  return { ...clonePose(pose), roll: clamp(roll, -90, 90) };
}

/** Smoothstep blend between two poses; long journeys arc outward so the camera does not skim the scenery. */
export function interpolatePose(from: CameraPose, to: CameraPose, progress: number): CameraPose {
  const t = clamp(progress, 0, 1);
  if (t === 0) return clonePose(from);
  if (t === 1) return clonePose(to);
  const eased = t * t * (3 - 2 * t);
  const lerp = (a: number, b: number) => a + (b - a) * eased;
  const travel = Cartesian3.distance(
    Cartesian3.fromDegrees(from.target.longitude, from.target.latitude),
    Cartesian3.fromDegrees(to.target.longitude, to.target.latitude));
  return {
    target: {
      longitude: normalizeLongitude(from.target.longitude + angleDelta(from.target.longitude, to.target.longitude) * eased),
      latitude: lerp(from.target.latitude, to.target.latitude),
      height: lerp(from.target.height, to.target.height),
    },
    heading: normalizeHeading(from.heading + angleDelta(from.heading, to.heading) * eased),
    pitch: lerp(from.pitch, to.pitch),
    distance: (from.distance === to.distance ? from.distance : Math.exp(lerp(Math.log(from.distance), Math.log(to.distance))))
      + Math.sin(Math.PI * eased) * Math.min(travel * 0.65, 5e6),
    roll: lerp(from.roll, to.roll),
  };
}

export function posesEqual(a: CameraPose, b: CameraPose) {
  const sameAngle = (x: number, y: number) => Math.abs(((x - y + 180) % 360 + 360) % 360 - 180) < 1e-5;
  return sameAngle(a.heading, b.heading) && sameAngle(a.roll, b.roll) && Math.abs(a.pitch - b.pitch) < 1e-5
    && Math.abs(a.distance - b.distance) < 1e-4 && Math.abs(a.target.longitude - b.target.longitude) < 1e-8
    && Math.abs(a.target.latitude - b.target.latitude) < 1e-8 && Math.abs(a.target.height - b.target.height) < 1e-4;
}

/** Converts metres in a scene's local east-north-up frame to geographic coordinates. */
export function localToGeo(origin: GeoPoint, x: number, y: number, z: number): GeoPoint {
  const frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(origin.longitude, origin.latitude, origin.height));
  const world = Matrix4.multiplyByPoint(frame, new Cartesian3(x, y, z), new Cartesian3());
  const geo = Ellipsoid.WGS84.cartesianToCartographic(world);
  return { longitude: toDegrees(geo.longitude), latitude: toDegrees(geo.latitude), height: geo.height };
}

/** Converts geographic coordinates to metres in a scene's local east-north-up frame. */
export function geoToLocal(origin: GeoPoint, point: GeoPoint) {
  const frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(origin.longitude, origin.latitude, origin.height));
  const local = Matrix4.multiplyByPoint(Matrix4.inverseTransformation(frame, new Matrix4()),
    Cartesian3.fromDegrees(point.longitude, point.latitude, point.height), new Cartesian3());
  return { x: local.x, y: local.y, z: local.z };
}

export const formatRoll = (roll: number) => `${roll > 0 ? '+' : ''}${roll.toFixed(1)}°`;
