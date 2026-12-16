import { Cartesian3, Ellipsoid, Matrix4, Transforms, type Viewer } from 'cesium';
import { clamp, clonePose, interpolatePose, poseFrame, sanitizePose, toDegrees, withRoll, type CameraPose } from './pose';

/**
 * Orbits a target with an explicit roll angle. Cesium's own camera controller is switched off so the roll is
 * never "corrected" back to the horizon.
 */
export class OrbitCamera {
  private pose: CameraPose;
  private animation = 0;
  private destroyed = false;
  private navigationEnabled = true;
  private suspended = false;
  private minimumDistance = 50;
  private maximumDistance = 3e4;
  private readonly canvas: HTMLCanvasElement;
  private readonly previousInputs: boolean;
  private readonly previousTouchAction: string;
  private readonly previousTabIndex: number;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinchDistance = 0;
  private readonly motionQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)') : undefined;

  constructor(private readonly viewer: Viewer, pose: CameraPose, private readonly onChange?: (pose: CameraPose) => void) {
    this.pose = sanitizePose(pose);
    this.canvas = viewer.scene.canvas;
    const controller = viewer.scene.screenSpaceCameraController;
    this.previousInputs = controller.enableInputs;
    controller.enableInputs = false;
    this.previousTouchAction = this.canvas.style.touchAction;
    this.canvas.style.touchAction = 'none';
    this.previousTabIndex = this.canvas.tabIndex;
    this.canvas.tabIndex = 0;
    this.canvas.addEventListener('pointerdown', this.pointerDown);
    this.canvas.addEventListener('pointermove', this.pointerMove);
    this.canvas.addEventListener('pointerup', this.pointerUp);
    this.canvas.addEventListener('pointercancel', this.pointerUp);
    this.canvas.addEventListener('lostpointercapture', this.pointerUp);
    this.canvas.addEventListener('wheel', this.wheel, { passive: false });
    this.canvas.addEventListener('keydown', this.keyDown);
    this.canvas.addEventListener('contextmenu', this.contextMenu);
    this.apply(this.pose);
  }

  getPose() { return clonePose(this.pose); }
  isTransitioning() { return this.animation !== 0; }

  setNavigationEnabled(enabled: boolean) {
    this.navigationEnabled = enabled;
    if (!enabled) { this.pointers.clear(); this.pinchDistance = 0; }
  }

  /** While suspended (walk mode) the orbit controller neither reacts to input nor moves the camera. */
  setSuspended(suspended: boolean) {
    if (this.suspended === suspended) return;
    this.suspended = suspended;
    this.cancelAnimation();
    this.pointers.clear();
    if (!suspended) this.apply(this.pose);
  }

  setDistanceLimits(minimum: number, maximum: number) {
    if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum < 15 || maximum < minimum)
      throw new Error('Camera distance limits must be finite, at least 15 m, and ordered.');
    this.minimumDistance = minimum;
    this.maximumDistance = maximum;
  }

  setPose(next: CameraPose, duration = 0) {
    if (this.destroyed) return;
    this.cancelAnimation();
    const target = sanitizePose(next);
    target.distance = clamp(target.distance, this.minimumDistance, this.maximumDistance);
    if (this.suspended) { this.pose = target; return; }
    if (!Number.isFinite(duration) || duration <= 0 || this.motionQuery?.matches || typeof requestAnimationFrame === 'undefined') {
      this.apply(target);
      return;
    }
    const start = this.getPose();
    const startTime = performance.now();
    const step = (now: number) => {
      if (this.destroyed) return;
      const progress = clamp((now - startTime) / duration, 0, 1);
      this.apply(progress === 1 ? target : interpolatePose(start, target, progress));
      this.animation = progress < 1 ? requestAnimationFrame(step) : 0;
    };
    this.animation = requestAnimationFrame(step);
  }

  setCameraRoll(roll: number, duration = 0) { this.setPose(withRoll(this.pose, roll), duration); }

  orbit(headingDelta: number, pitchDelta: number) {
    this.setPose({ ...this.getPose(), heading: this.pose.heading + headingDelta, pitch: this.pose.pitch + pitchDelta });
  }

  zoom(factor: number) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    this.setPose({ ...this.getPose(), distance: this.pose.distance * factor });
  }

  pan(east: number, north: number) {
    if (!this.navigationEnabled || !Number.isFinite(east) || !Number.isFinite(north)) return;
    const pose = this.getPose();
    const origin = Cartesian3.fromDegrees(pose.target.longitude, pose.target.latitude, pose.target.height);
    const offset = Matrix4.multiplyByPointAsVector(Transforms.eastNorthUpToFixedFrame(origin),
      new Cartesian3(clamp(east, -5000, 5000), clamp(north, -5000, 5000), 0), new Cartesian3());
    const moved = Ellipsoid.WGS84.cartesianToCartographic(Cartesian3.add(origin, offset, new Cartesian3()));
    if (moved) this.setPose({ ...pose, target: { longitude: toDegrees(moved.longitude), latitude: toDegrees(moved.latitude), height: pose.target.height } });
  }

  private apply(pose: CameraPose) {
    this.pose = clonePose(pose);
    const frame = poseFrame(pose);
    this.viewer.camera.setView({ destination: frame.position, orientation: { direction: frame.direction, up: frame.up }, endTransform: Matrix4.IDENTITY });
    this.viewer.scene.requestRender();
    this.onChange?.(this.getPose());
  }

  private cancelAnimation() {
    if (this.animation) cancelAnimationFrame(this.animation);
    this.animation = 0;
    this.viewer.camera.cancelFlight();
  }

  private get accepting() { return this.navigationEnabled && !this.suspended; }

  private pointerDown = (event: PointerEvent) => {
    if (!this.accepting || event.button !== 0) return;
    this.cancelAnimation();
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.canvas.setPointerCapture(event.pointerId);
    this.canvas.focus({ preventScroll: true });
    if (this.pointers.size === 2) this.pinchDistance = this.currentPinchDistance();
  };

  private currentPinchDistance() {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private pointerMove = (event: PointerEvent) => {
    const previous = this.pointers.get(event.pointerId);
    if (!previous) return;
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.pointers.size >= 2) {
      const distance = this.currentPinchDistance();
      if (distance > 0 && this.pinchDistance > 0) this.zoom(this.pinchDistance / distance);
      this.pinchDistance = distance;
    } else if (event.shiftKey) {
      // Shift-drag slides the target over the ground in the direction the screen is showing.
      const frame = poseFrame(this.pose);
      const toLocal = Matrix4.inverseTransformation(Transforms.eastNorthUpToFixedFrame(frame.target), new Matrix4());
      const right = Matrix4.multiplyByPointAsVector(toLocal, frame.right, new Cartesian3());
      const up = Matrix4.multiplyByPointAsVector(toLocal, frame.up, new Cartesian3());
      const metresPerPixel = this.pose.distance * 1.2 / Math.max(1, this.canvas.clientHeight);
      const dx = (previous.x - event.clientX) * metresPerPixel, dy = (event.clientY - previous.y) * metresPerPixel;
      this.pan(right.x * dx + up.x * dy, right.y * dx + up.y * dy);
    } else {
      this.orbit((previous.x - event.clientX) * 0.25, (event.clientY - previous.y) * 0.15);
    }
  };

  private pointerUp = (event: PointerEvent) => {
    this.pointers.delete(event.pointerId);
    this.pinchDistance = 0;
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
  };

  private wheel = (event: WheelEvent) => {
    event.preventDefault();
    if (!this.accepting) return;
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.canvas.clientHeight : 1);
    this.zoom(Math.exp(clamp(delta, -500, 500) * 0.0015));
  };

  private contextMenu = (event: Event) => event.preventDefault();

  private keyDown = (event: KeyboardEvent) => {
    if (!this.accepting || event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key.toLowerCase(), step = event.shiftKey ? 6 : 2;
    if (['w', 'a', 's', 'd', '+', '=', '-', 'pageup', 'pagedown'].includes(key)) event.preventDefault();
    if (key === 'a') this.orbit(-step, 0);
    if (key === 'd') this.orbit(step, 0);
    if (key === 'w') this.orbit(0, -step);
    if (key === 's') this.orbit(0, step);
    if (['+', '=', 'pageup'].includes(key)) this.zoom(1 / 1.15);
    if (['-', 'pagedown'].includes(key)) this.zoom(1.15);
  };

  destroy() {
    if (this.destroyed) return;
    this.cancelAnimation();
    this.destroyed = true;
    this.canvas.removeEventListener('pointerdown', this.pointerDown);
    this.canvas.removeEventListener('pointermove', this.pointerMove);
    this.canvas.removeEventListener('pointerup', this.pointerUp);
    this.canvas.removeEventListener('pointercancel', this.pointerUp);
    this.canvas.removeEventListener('lostpointercapture', this.pointerUp);
    this.canvas.removeEventListener('wheel', this.wheel);
    this.canvas.removeEventListener('keydown', this.keyDown);
    this.canvas.removeEventListener('contextmenu', this.contextMenu);
    for (const id of this.pointers.keys()) if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    this.pointers.clear();
    this.canvas.style.touchAction = this.previousTouchAction;
    this.canvas.tabIndex = this.previousTabIndex;
    if (!this.viewer.isDestroyed()) this.viewer.scene.screenSpaceCameraController.enableInputs = this.previousInputs;
  }
}
