import { Cartographic, Math as CesiumMath, Matrix4, type Viewer } from 'cesium';
import { clamp, eyeFrame, geoToLocal, localToGeo, normalizeHeading, toRadians, type EyePose, type GeoPoint } from './pose';
import { constrainMove, type WalkNetwork, type WalkPosition } from './routes';

export const EYE_HEIGHT = 1.7;
const WALK_SPEED = 1.6, JOG_SPEED = 4.5, TURN_SPEED = 70;
/** A sampled mesh height is trusted only near the authored route surface, so canopies and bridges overhead are ignored. */
const SAMPLE_TOLERANCE = 2.5;

export type WalkState = { position: WalkPosition; heading: number; pitch: number; eye: GeoPoint };

/** Shares the walker's eye with the comparison pane without going through React on every frame. */
export class WalkFeed {
  private listeners = new Set<(pose: EyePose) => void>();
  latest?: EyePose;
  publish(pose: EyePose) { this.latest = pose; for (const listener of this.listeners) listener(pose); }
  subscribe(listener: (pose: EyePose) => void) {
    this.listeners.add(listener);
    if (this.latest) listener(this.latest);
    return () => { this.listeners.delete(listener); };
  }
}

export function applyEyePose(viewer: Viewer, pose: EyePose) {
  const frame = eyeFrame(pose);
  viewer.camera.setView({ destination: frame.position, orientation: { direction: frame.direction, up: frame.up }, endTransform: Matrix4.IDENTITY });
  viewer.scene.requestRender();
}

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement
  && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable);

/** First-person stroll along a scene's authored paths: W/S or ↑/↓ to walk, A/D to step aside, ←/→ or drag to look. */
export class WalkCamera {
  private position: WalkPosition;
  private heading: number;
  private pitch = -3;
  private roll: number;
  private eyeZ: number;
  private groundZ: number;
  private readonly keys = new Set<string>();
  private frame = 0;
  private lastTime = 0;
  private lastSample = 0;
  private sampledAt = { x: NaN, y: NaN };
  private lastReport = 0;
  private dragging?: { id: number; x: number; y: number };
  private destroyed = false;
  private readonly canvas: HTMLCanvasElement;

  constructor(private readonly viewer: Viewer, private readonly network: WalkNetwork, private readonly origin: GeoPoint,
    start: { position: WalkPosition; heading: number }, roll: number,
    private readonly feed: WalkFeed, private readonly onReport: (state: WalkState) => void) {
    this.position = start.position;
    this.heading = start.heading;
    this.roll = roll;
    this.groundZ = start.position.z;
    this.eyeZ = start.position.z + EYE_HEIGHT;
    this.canvas = viewer.scene.canvas;
    window.addEventListener('keydown', this.keyDown);
    window.addEventListener('keyup', this.keyUp);
    window.addEventListener('blur', this.blur);
    this.canvas.addEventListener('pointerdown', this.pointerDown);
    this.canvas.addEventListener('pointermove', this.pointerMove);
    this.canvas.addEventListener('pointerup', this.pointerUp);
    this.canvas.addEventListener('pointercancel', this.pointerUp);
    this.apply(true);
    this.wake();
  }

  setRoll(roll: number) {
    this.roll = clamp(roll, -90, 90);
    this.apply(true);
  }

  getState(): WalkState {
    return { position: { ...this.position }, heading: this.heading, pitch: this.pitch, eye: this.eye() };
  }

  private eye() { return localToGeo(this.origin, this.position.x, this.position.y, this.eyeZ); }

  private apply(report: boolean) {
    if (this.destroyed || this.viewer.isDestroyed()) return;
    const pose: EyePose = { eye: this.eye(), heading: this.heading, pitch: this.pitch, roll: this.roll };
    applyEyePose(this.viewer, pose);
    this.feed.publish(pose);
    const now = performance.now();
    if (report || now - this.lastReport > 100) {
      this.lastReport = now;
      this.onReport(this.getState());
    }
  }

  private wake() {
    if (!this.frame && !this.destroyed) {
      this.lastTime = performance.now();
      this.frame = requestAnimationFrame(this.step);
    }
  }

  private step = (now: number) => {
    this.frame = 0;
    if (this.destroyed) return;
    // Generous cap so slow GPUs still walk at true speed, without leaping after a stall.
    const dt = Math.min(0.3, (now - this.lastTime) / 1000);
    this.lastTime = now;
    const held = (...names: string[]) => names.some(name => this.keys.has(name)) ? 1 : 0;
    const forward = held('w', 'arrowup') - held('s', 'arrowdown');
    const strafe = held('d') - held('a');
    const turn = held('arrowright') - held('arrowleft');
    if (turn) this.heading = normalizeHeading(this.heading + turn * TURN_SPEED * dt);
    if (forward || strafe) {
      const speed = (this.keys.has('shift') ? JOG_SPEED : WALK_SPEED) * dt / Math.hypot(forward, strafe);
      const h = toRadians(this.heading);
      const dx = (Math.sin(h) * forward + Math.cos(h) * strafe) * speed;
      const dy = (Math.cos(h) * forward - Math.sin(h) * strafe) * speed;
      this.position = constrainMove(this.network, this.position, this.position.x + dx, this.position.y + dy);
    }
    this.updateGround(now);
    const targetEye = this.groundZ + EYE_HEIGHT;
    const settling = Math.abs(targetEye - this.eyeZ) > 0.005;
    this.eyeZ += (targetEye - this.eyeZ) * Math.min(1, dt * 8);
    if (forward || strafe || turn || settling) this.apply(false);
    if (this.keys.size || settling) this.frame = requestAnimationFrame(this.step);
    else this.onReport(this.getState());
  };

  /** Follows the real mesh under the walker (bridge crowns, stair treads), falling back to the authored route height. */
  private updateGround(now: number) {
    const moved = Math.hypot(this.position.x - this.sampledAt.x, this.position.y - this.sampledAt.y);
    if (!(moved > 0.4) && !Number.isNaN(this.sampledAt.x)) return;
    if (now - this.lastSample < 90) return;
    this.lastSample = now;
    this.sampledAt = { x: this.position.x, y: this.position.y };
    let ground = this.position.z;
    const scene = this.viewer.scene;
    if (scene.sampleHeightSupported) {
      try {
        const geo = localToGeo(this.origin, this.position.x, this.position.y, this.position.z);
        const height = scene.sampleHeight(Cartographic.fromDegrees(geo.longitude, geo.latitude), [], 0.2);
        if (height !== undefined && Number.isFinite(height)) {
          const local = geoToLocal(this.origin, { ...geo, height }).z;
          if (Math.abs(local - this.position.z) <= SAMPLE_TOLERANCE) ground = local;
        }
      } catch { /* picking can fail while tiles stream in; the authored height is still correct */ }
    }
    this.groundZ = ground;
  }

  private keyDown = (event: KeyboardEvent) => {
    if (isTyping(event.target) || event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (key === 'shift') { this.keys.add('shift'); return; }
    if (!['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) return;
    event.preventDefault();
    this.keys.add(key);
    if (event.shiftKey) this.keys.add('shift');
    this.wake();
  };

  private keyUp = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    this.keys.delete(key);
    if (!event.shiftKey) this.keys.delete('shift');
  };

  private blur = () => this.keys.clear();

  private pointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    this.dragging = { id: event.pointerId, x: event.clientX, y: event.clientY };
    this.canvas.setPointerCapture(event.pointerId);
    this.canvas.focus({ preventScroll: true });
  };

  private pointerMove = (event: PointerEvent) => {
    if (!this.dragging || this.dragging.id !== event.pointerId) return;
    const dx = event.clientX - this.dragging.x, dy = event.clientY - this.dragging.y;
    this.dragging = { ...this.dragging, x: event.clientX, y: event.clientY };
    // Dragging moves the view with the hand, rotated by the roll so it still feels natural in Hawking view.
    const r = CesiumMath.toRadians(this.roll);
    const sx = dx * Math.cos(r) + dy * Math.sin(r), sy = dy * Math.cos(r) - dx * Math.sin(r);
    this.heading = normalizeHeading(this.heading - sx * 0.18);
    this.pitch = clamp(this.pitch + sy * 0.12, -60, 50);
    this.apply(false);
  };

  private pointerUp = (event: PointerEvent) => {
    if (this.dragging?.id !== event.pointerId) return;
    this.dragging = undefined;
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
    this.onReport(this.getState());
  };

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.frame) cancelAnimationFrame(this.frame);
    window.removeEventListener('keydown', this.keyDown);
    window.removeEventListener('keyup', this.keyUp);
    window.removeEventListener('blur', this.blur);
    this.canvas.removeEventListener('pointerdown', this.pointerDown);
    this.canvas.removeEventListener('pointermove', this.pointerMove);
    this.canvas.removeEventListener('pointerup', this.pointerUp);
    this.canvas.removeEventListener('pointercancel', this.pointerUp);
    if (this.dragging && this.canvas.hasPointerCapture(this.dragging.id)) this.canvas.releasePointerCapture(this.dragging.id);
  }
}
