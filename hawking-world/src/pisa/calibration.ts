import { clamp, localToGeo, toDegrees, type CameraPose, type GeoPoint } from '../viewer/pose';

export type ScreenPoint = { x: number; y: number };
export type Alignment = { roll: number; residual: number; source: 'reference' | 'manual'; verified: boolean };

/** The authored tower's base and its top, 56 m up and 3.9 m south, in the Pisa scene frame. */
export const PISA_ORIGIN: GeoPoint = { longitude: 10.396597, latitude: 43.722952, height: 53 };
export const PISA_AXIS = {
  base: localToGeo(PISA_ORIGIN, 0, 0, 0),
  top: localToGeo(PISA_ORIGIN, 0, -3.9, 56),
};
/** The stable reference view from which alignment is measured and calibrations are stored. */
export const PISA_REFERENCE_POSE: CameraPose = {
  target: localToGeo(PISA_ORIGIN, 0, -1.95, 28), heading: 270, pitch: -14, distance: 240, roll: 0,
};

/** Signed lean of the screen segment base→top from vertical, in degrees. */
export function screenAxisAngle(base: ScreenPoint, top: ScreenPoint) {
  const dx = top.x - base.x, dy = base.y - top.y;
  if (![base.x, base.y, top.x, top.y].every(Number.isFinite) || Math.hypot(dx, dy) < 8)
    throw new Error('Choose distinct axis points at least 8 pixels apart.');
  const angle = toDegrees(Math.atan2(dx, dy));
  if (Math.abs(angle) > 80) throw new Error('Select the bottom first, then the top of the tower.');
  return angle;
}

export function alignmentFromPoints(base: ScreenPoint, top: ScreenPoint, currentRoll = 0): Alignment {
  if (!Number.isFinite(currentRoll)) throw new Error('Current roll must be finite.');
  const angle = screenAxisAngle(base, top);
  const roll = clamp(currentRoll + angle, -90, 90);
  return { roll, residual: Math.abs(angle - (roll - currentRoll)), source: 'manual', verified: false };
}

const STORAGE_PREFIX = 'hawking-world:pisa-calibration:original-v3:';

/** Calibrations are tied to the reference view and to the window shape, rounded so small resizes keep them. */
export function calibrationKey(pose: CameraPose, aspect: number) {
  if (!Number.isFinite(aspect) || aspect <= 0) throw new Error('Calibration requires a positive viewport aspect ratio.');
  const fixed = (value: number, digits: number) => value.toFixed(digits);
  return STORAGE_PREFIX + [fixed(pose.target.longitude, 6), fixed(pose.target.latitude, 6), fixed(pose.target.height, 1),
    fixed(pose.heading, 2), fixed(pose.pitch, 2), fixed(pose.distance, 1), fixed(aspect, 2)].join(':');
}

function isValidStored(value: Partial<Alignment> | null | undefined): value is Alignment {
  return !!value && Number.isFinite(value.roll) && Math.abs(value.roll!) <= 90 && Number.isFinite(value.residual)
    && value.residual! >= 0 && value.source === 'manual';
}

export function loadCalibration(pose: CameraPose, aspect: number, storage: Pick<Storage, 'getItem'> = localStorage): Alignment | undefined {
  try {
    const raw = storage.getItem(calibrationKey(pose, aspect));
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<Alignment>;
    return isValidStored(parsed) ? { ...parsed, verified: parsed.verified === true } : undefined;
  } catch {
    return undefined;
  }
}

export function saveCalibration(alignment: Alignment, pose: CameraPose, aspect: number, storage: Pick<Storage, 'setItem'> = localStorage) {
  if (!isValidStored(alignment)) return false;
  try {
    storage.setItem(calibrationKey(pose, aspect), JSON.stringify(alignment));
    return true;
  } catch {
    return false;
  }
}
