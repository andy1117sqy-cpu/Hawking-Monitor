import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight, Camera, ChevronDown, ChevronLeft, ChevronRight, CloudSun, Compass, Crosshair, Footprints, Info,
  LoaderCircle, Maximize2, Minus, Pause, Play, Plus, RotateCcw, Settings2, SlidersHorizontal, SquareSplitHorizontal,
} from 'lucide-react';
import { LANDMARKS, wrapIndex } from './data/landmarks';
import { loadManifest } from './data/manifest';
import {
  alignmentFromPoints, loadCalibration, PISA_AXIS, PISA_REFERENCE_POSE, saveCalibration, screenAxisAngle,
  type Alignment, type ScreenPoint,
} from './pisa/calibration';
import { useSettings, WEATHER_IDS } from './settings';
import { AtmospherePanel } from './ui/AtmospherePanel';
import { CalibrationPanel, type CalibrationState } from './ui/CalibrationPanel';
import { DestinationsPanel } from './ui/DestinationsPanel';
import { InfoPanel } from './ui/InfoPanel';
import { PhotoOverlay } from './ui/PhotoOverlay';
import { SettingsPanel } from './ui/SettingsPanel';
import { WalkHud } from './ui/WalkHud';
import { computeAtmosphere } from './viewer/atmosphere';
import { composePhoto, photoName, savePhoto, type PhotoPanel } from './viewer/photo';
import { clonePose, formatRoll, geoToLocal, posesEqual, type CameraPose } from './viewer/pose';
import { entryPoint, loadWalkNetwork } from './viewer/routes';
import type { SceneStatus } from './viewer/SceneLoader';
import { WalkFeed, type WalkState } from './viewer/WalkCamera';
import { WorldView, type WalkSession, type WorldViewHandle } from './viewer/WorldView';

type Mode = 'normal' | 'hawking' | 'pisa' | 'custom';
type Panel = 'info' | 'destinations' | 'settings' | 'atmosphere' | null;

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement
  && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable);
const nearReference = (pose: CameraPose) => Math.abs(pose.heading - PISA_REFERENCE_POSE.heading) < 0.01
  && Math.abs(pose.pitch - PISA_REFERENCE_POSE.pitch) < 0.01 && Math.abs(pose.distance - PISA_REFERENCE_POSE.distance) < 0.1
  && Math.abs(pose.target.latitude - PISA_REFERENCE_POSE.target.latitude) < 1e-6
  && Math.abs(pose.target.longitude - PISA_REFERENCE_POSE.target.longitude) < 1e-6;

export default function App() {
  const [settings, updateSettings] = useSettings(LANDMARKS.length);
  const [index, setIndex] = useState(settings.landmarkIndex);
  const landmark = LANDMARKS[index];
  const [pose, setPose] = useState<CameraPose>(() => clonePose(landmark.preset));
  const [command, setCommand] = useState({ pose: clonePose(landmark.preset), duration: 0 });
  const [mode, setMode] = useState<Mode>('normal');
  const [status, setStatus] = useState<SceneStatus>({ phase: 'loading', message: 'Preparing original 3D scenery' });
  const [companionStatus, setCompanionStatus] = useState<SceneStatus>({ phase: 'loading', message: 'Loading comparison' });
  const [panel, setPanel] = useState<Panel>(null);
  const [comparison, setComparison] = useState(false);
  const [touring, setTouring] = useState(false);
  const [tourProgress, setTourProgress] = useState(0);
  const [retryKey, setRetryKey] = useState(0);
  const [toast, setToast] = useState('');
  const [calibration, setCalibration] = useState<CalibrationState | null>(null);
  const [alignment, setAlignment] = useState<Alignment | null>(null);
  const [aligning, setAligning] = useState(false);
  const [walk, setWalk] = useState<WalkSession | null>(null);
  const [walkState, setWalkState] = useState<WalkState>();
  const [walkRoll, setWalkRoll] = useState(0);
  const [walkLoading, setWalkLoading] = useState(false);
  const [photoMode, setPhotoMode] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [shutter, setShutter] = useState(0);

  const view = useRef<WorldViewHandle>(null);
  const companionView = useRef<WorldViewHandle>(null);
  const intended = useRef(clonePose(landmark.preset));
  const appRef = useRef<HTMLDivElement>(null);
  const waitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tourElapsed = useRef(0);
  const reducedMotion = useRef(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const snapshot = useRef({ pose, status, index, tourSeconds: settings.tourSeconds, hawkingRoll: settings.hawkingRoll });
  snapshot.current = { pose, status, index, tourSeconds: settings.tourSeconds, hawkingRoll: settings.hawkingRoll };

  const atmosphere = useMemo(() => computeAtmosphere(landmark, settings.lighting, settings.weather),
    [landmark, settings.lighting, settings.weather]);
  const walking = !!walk;
  const roll = walking ? walkRoll : pose.roll;
  const ready = status.phase === 'ready';

  useEffect(() => { updateSettings({ landmarkIndex: index }); }, [index]);

  const stopWaiting = () => {
    if (waitTimer.current) clearTimeout(waitTimer.current);
    waitTimer.current = null;
    setAligning(false);
  };

  const go = useCallback((next: CameraPose, duration = 650) => {
    const target = clonePose(next);
    intended.current = target;
    setCommand({ pose: target, duration: reducedMotion.current ? 0 : duration });
    if (!view.current) setPose(target);
  }, []);

  /** Runs `then` once the camera has arrived at the last requested pose and a frame has rendered there. */
  const whenSettled = useCallback((then: () => void) => {
    if (waitTimer.current) clearTimeout(waitTimer.current);
    const wanted = intended.current;
    const check = () => {
      const current = view.current;
      if (!current || current.isTransitioning() || !posesEqual(current.getPose(), wanted)) {
        waitTimer.current = setTimeout(check, 50);
        return;
      }
      waitTimer.current = null;
      then();
    };
    waitTimer.current = setTimeout(check, 100);
  }, []);

  const currentPose = () => view.current?.getPose() ?? snapshot.current.pose;

  const walkRollRef = useRef(walkRoll);
  walkRollRef.current = walkRoll;
  const leaveWalk = useCallback((returnToPreset = true) => {
    setWalk(null);
    setWalkState(undefined);
    if (returnToPreset) go({ ...LANDMARKS[snapshot.current.index].preset, roll: walkRollRef.current });
  }, [go]);

  const selectLandmark = useCallback((next: number) => {
    if (waitTimer.current) clearTimeout(waitTimer.current);
    tourElapsed.current = 0;
    setAligning(false);
    setWalk(null);
    setWalkState(undefined);
    setStatus({ phase: 'loading', message: `Travelling to ${LANDMARKS[next].name}…` });
    setIndex(next);
    setPanel(null);
    setMode('normal');
    setAlignment(null);
    setCalibration(null);
    setTourProgress(0);
    const preset = LANDMARKS[next].preset;
    go({ ...preset, distance: preset.distance * 1.35, roll: 0 }, 0);
    waitTimer.current = setTimeout(() => go({ ...preset, roll: 0 }, 1700), reducedMotion.current ? 0 : 150);
  }, [go]);

  const rollFor = (next: Mode, current: number) => next === 'normal' ? 0 : next === 'hawking' ? settings.hawkingRoll : current;

  const changeMode = (next: Mode) => {
    stopWaiting();
    tourElapsed.current = 0;
    setTourProgress(0);
    setTouring(false);
    setCalibration(null);
    setAlignment(null);
    setMode(next);
    if (walking) { setWalkRoll(rollFor(next, walkRoll)); return; }
    const current = currentPose();
    go({ ...current, target: { ...current.target }, roll: rollFor(next, current.roll) });
  };

  const toggleTour = () => {
    stopWaiting();
    setCalibration(null);
    setAlignment(null);
    if (touring) { setTouring(false); return; }
    if (tourElapsed.current > 0) { setTouring(true); return; }
    setMode('normal');
    go({ ...landmark.preset, roll: 0 }, 650);
    whenSettled(() => setTouring(true));
  };

  const alignPisa = useCallback(() => {
    setTouring(false);
    setCalibration(null);
    setMode('pisa');
    setAlignment(null);
    setAligning(true);
    const aspect = view.current?.aspect() ?? 1;
    const saved = loadCalibration(PISA_REFERENCE_POSE, aspect);
    go({ ...PISA_REFERENCE_POSE, roll: 0 }, 650);
    whenSettled(() => {
      try {
        const base = view.current?.project(PISA_AXIS.base), top = view.current?.project(PISA_AXIS.top);
        if (saved) {
          setAlignment(saved);
          go({ ...PISA_REFERENCE_POSE, roll: saved.roll });
          setAligning(false);
        } else if (base && top) {
          const projected = alignmentFromPoints(base, top, 0).roll;
          const result: Alignment = { roll: projected, residual: 0, source: 'reference', verified: false };
          setAlignment(result);
          go({ ...PISA_REFERENCE_POSE, roll: projected });
          // Re-project after rolling: what is left over is the alignment error we actually achieved.
          whenSettled(() => {
            const b = view.current?.project(PISA_AXIS.base), t = view.current?.project(PISA_AXIS.top);
            const residual = b && t ? Math.abs(screenAxisAngle(b, t)) : Infinity;
            setAlignment({ ...result, residual, verified: residual <= 1 });
            setAligning(false);
          });
        } else {
          setAligning(false);
          setToast('Projection is not available yet. Wait for the scene to load, then try again.');
        }
      } catch {
        setAligning(false);
        setToast('The reference axis could not be projected safely. Use manual calibration after the scene settles.');
      }
    });
  }, [go, whenSettled]);

  const startCalibration = () => {
    setAligning(false);
    setTouring(false);
    setMode('pisa');
    setAlignment(null);
    setCalibration({ stage: 'select', points: [], waiting: true });
    if (waitTimer.current) clearTimeout(waitTimer.current);
    waitTimer.current = setTimeout(() => {
      go({ ...PISA_REFERENCE_POSE, roll: 0 }, 0);
      whenSettled(() => setCalibration({ stage: 'select', points: [] }));
    }, 100);
  };

  const calibrationPoint = (point: ScreenPoint) => {
    if (!calibration || calibration.waiting || calibration.stage === 'done') return;
    const points = [...calibration.points, point];
    if (points.length === 1) { setCalibration({ ...calibration, points }); return; }
    try {
      if (calibration.stage === 'select') {
        const rolled = alignmentFromPoints(points[0], points[1], currentPose().roll).roll;
        const result: Alignment = { roll: rolled, residual: 0, source: 'manual', verified: false };
        go({ ...PISA_REFERENCE_POSE, roll: rolled });
        setAlignment(result);
        setCalibration({ stage: 'verify', points: [], result, waiting: true });
        whenSettled(() => setCalibration({ stage: 'verify', points: [], result }));
      } else {
        const residual = Math.abs(alignmentFromPoints(points[0], points[1], 0).roll);
        const result = { ...calibration.result!, residual, verified: residual <= 1 };
        setAlignment(result);
        setCalibration({ stage: 'done', points: [], result });
      }
    } catch {
      setToast('Select the bottom first, then a clearly separated point at the top.');
      setCalibration({ ...calibration, points: [] });
    }
  };

  const fineAdjust = (value: number) => {
    if (!calibration?.result) return;
    stopWaiting();
    const result: Alignment = { roll: value, residual: 0, source: 'manual', verified: false };
    go({ ...PISA_REFERENCE_POSE, roll: value }, 0);
    setAlignment(result);
    setCalibration({ stage: 'verify', points: [], result, waiting: true });
    whenSettled(() => setCalibration({ stage: 'verify', points: [], result }));
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await appRef.current?.requestFullscreen();
    } catch {
      setToast('Fullscreen is unavailable in this browser.');
    }
  };

  const resetCamera = () => {
    stopWaiting();
    setTouring(false);
    setMode('normal');
    setCalibration(null);
    setAlignment(null);
    if (walking) { setWalkRoll(0); leaveWalk(false); }
    go({ ...landmark.preset, roll: 0 });
  };

  const enterWalk = async () => {
    if (walking) { leaveWalk(); return; }
    if (!ready || walkLoading) return;
    stopWaiting();
    setTouring(false);
    setCalibration(null);
    setAlignment(null);
    setWalkLoading(true);
    const scene = landmark;
    try {
      const [network, manifest] = await Promise.all([loadWalkNetwork(scene.id), loadManifest()]);
      const entry = manifest.scenes.find(item => item.id === scene.id);
      if (!entry) throw new Error('Scene origin missing.');
      if (LANDMARKS[snapshot.current.index].id !== scene.id) return;
      const origin = { longitude: entry.origin[0], latitude: entry.origin[1], height: entry.origin[2] };
      const current = currentPose();
      const local = geoToLocal(origin, current.target);
      const start = entryPoint(network, local.x, local.y, current.heading);
      // Use the roll the camera is heading for, not one caught mid-transition.
      const startRoll = mode === 'pisa' ? 0 : intended.current.roll;
      if (mode === 'pisa') setMode('normal');
      setWalkRoll(startRoll);
      setWalk({ network, origin, start, feed: new WalkFeed(), onReport: setWalkState });
      setToast(`Walking ${scene.name}. W/S to walk, drag to look, G to leave.`);
    } catch {
      setToast('The walkable paths could not be loaded for this scene.');
    } finally {
      setWalkLoading(false);
    }
  };

  const cycleWeather = () => {
    const next = WEATHER_IDS[(WEATHER_IDS.indexOf(settings.weather) + 1) % WEATHER_IDS.length];
    updateSettings({ weather: next });
    setToast(`Weather: ${computeAtmosphere(landmark, settings.lighting, next).label.split(' · ')[1]}`);
  };

  const enterPhotoMode = () => {
    stopWaiting();
    setTouring(false);
    setCalibration(null);
    setPanel(null);
    // Photo mode hides the toolbars; a still-focused hidden button would otherwise swallow Enter.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setPhotoMode(true);
  };

  const capture = async () => {
    if (photoBusy || !view.current) return;
    setPhotoBusy(true);
    try {
      const main = await view.current.capture();
      // If the comparison pane cannot deliver a frame, still save the main view rather than nothing.
      const companion = comparison && companionView.current ? await companionView.current.capture().catch(() => undefined) : undefined;
      const panels: PhotoPanel[] = companion
        ? [{ canvas: companion, label: 'NORMAL WORLD', value: '0°' }, { canvas: main, label: 'YOUR PERSPECTIVE', value: formatRoll(roll) }]
        : [{ canvas: main }];
      const partial = comparison && !companion;
      setShutter(value => value + 1);
      const image = composePhoto(panels, settings.photoCaption ? {
        title: landmark.name,
        detail: `${landmark.city}, ${landmark.country} · roll ${formatRoll(roll)} · ${atmosphere.label}${walking ? ' · on foot' : ''}`,
      } : undefined);
      const result = await savePhoto(image, photoName(landmark.id));
      setToast(!result.saved ? 'Photo not saved.'
        : `Photo saved${result.path ? ` to ${result.path}` : ''}.${partial ? ' The comparison view was not ready, so only your perspective was captured.' : ''}`);
    } catch {
      setToast('The photo could not be captured. Try again once the scene has settled.');
    } finally {
      setPhotoBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.altKey || event.ctrlKey || event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key === ' ' && event.target instanceof HTMLElement && event.target.closest('button,a')) return;
      if (key === 'enter' && event.target instanceof HTMLElement && event.target.closest('button,a')) return;
      const arrows = key === 'arrowleft' || key === 'arrowright';
      if (['h', 'n', 'p', 'r', 'f', 'g', 'l', 'e', 'c', ' ', 'escape'].includes(key) || (arrows && !walking) || (key === 'enter' && photoMode))
        event.preventDefault();
      if (photoMode) {
        if (key === 'enter') void capture();
        if (key === 'escape' || key === 'c') setPhotoMode(false);
        if (key === 'h') changeMode('hawking');
        if (key === 'n') changeMode('normal');
        if (key === 'e') cycleWeather();
        if (key === 'f') void toggleFullscreen();
        return;
      }
      if (key === 'h') changeMode('hawking');
      if (key === 'n') changeMode('normal');
      if (key === 'p' && landmark.id === 'pisa' && ready && !walking) alignPisa();
      if (key === 'r') resetCamera();
      if (arrows && !walking) selectLandmark(wrapIndex(index, key === 'arrowleft' ? -1 : 1, LANDMARKS.length));
      if (key === ' ' && ready && !reducedMotion.current && !walking) toggleTour();
      if (key === 'f') void toggleFullscreen();
      if (key === 'g') void enterWalk();
      if (key === 'l') setPanel(current => current === 'atmosphere' ? null : 'atmosphere');
      if (key === 'e') cycleWeather();
      if (key === 'c') enterPhotoMode();
      if (key === 'escape') {
        stopWaiting();
        if (panel || calibration) { setPanel(null); setCalibration(null); }
        else if (walking) leaveWalk();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Cinematic tour: hold, ease into the Hawking roll, drift around the landmark, then travel on.
  useEffect(() => {
    if (!touring || status.phase !== 'ready' || reducedMotion.current) return;
    let frame = 0, last = 0;
    const step = (now: number) => {
      if (last) tourElapsed.current += Math.max(0, (now - last) / 1000);
      last = now;
      const elapsed = tourElapsed.current;
      const progress = elapsed / snapshot.current.tourSeconds;
      setTourProgress(Math.min(1, progress));
      if (progress >= 1) { selectLandmark(wrapIndex(snapshot.current.index, 1, LANDMARKS.length)); return; }
      const preset = LANDMARKS[snapshot.current.index].preset;
      const t = Math.min(1, Math.max(0, (elapsed - 2) / 7));
      const eased = t * t * (3 - 2 * t);
      go({ ...preset, heading: preset.heading + Math.max(0, elapsed - 3) * 1.1, roll: snapshot.current.hawkingRoll * eased }, 0);
      setMode(elapsed > 2 ? 'hawking' : 'normal');
      frame = requestAnimationFrame(step);
    };
    const pause = () => { last = 0; };
    document.addEventListener('visibilitychange', pause);
    frame = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', pause); };
  }, [touring, status.phase, index, settings.tourSeconds, go, selectLandmark]);

  useEffect(() => { if (status.phase === 'error') setTouring(false); }, [status.phase]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => () => { if (waitTimer.current) clearTimeout(waitTimer.current); }, []);
  useEffect(() => {
    const onResize = () => {
      stopWaiting();
      setCalibration(null);
      setAlignment(current => current ? { ...current, verified: false } : null);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Hawking view follows the configured angle when it changes.
  useEffect(() => {
    if (mode !== 'hawking' || touring) return;
    if (walking) setWalkRoll(settings.hawkingRoll);
    else go({ ...currentPose(), roll: settings.hawkingRoll }, 0);
  }, [settings.hawkingRoll]);

  const onPose = useCallback((next: CameraPose) => {
    setPose(next);
    if (!nearReference(next)) setAlignment(null);
  }, []);

  const setRollFromSlider = (value: number) => {
    stopWaiting();
    setTouring(false);
    setMode('custom');
    setAlignment(null);
    setCalibration(null);
    if (walking) setWalkRoll(value);
    else go({ ...currentPose(), roll: value }, 0);
  };

  const companionFeed = walking ? walk!.feed : null;
  const companionPose = useMemo(() => ({ ...pose, target: { ...pose.target }, roll: 0 }), [pose]);

  return (
    <div className={`app ${comparison ? 'comparison' : ''} ${photoMode ? 'photo-mode' : ''} ${walking ? 'walking' : ''}`} ref={appRef}>
      <div className="world-grid">
        {comparison && (
          <div className="view-pane companion">
            <WorldView ref={companionView} landmark={landmark} quality={settings.quality} pose={companionPose}
              duration={0} atmosphere={atmosphere} interactive={false} companion follow={companionFeed} onStatus={setCompanionStatus} />
            <span className="view-label">NORMAL WORLD <b>0°</b></span>
            {companionStatus.phase !== 'ready' && <div className="comparison-status" role="status">{companionStatus.message}</div>}
          </div>
        )}
        <div className="view-pane primary">
          <WorldView key={retryKey} ref={view} landmark={landmark} quality={settings.quality} pose={command.pose}
            duration={command.duration} atmosphere={atmosphere} onPose={onPose} onStatus={setStatus}
            interactive={!aligning && !calibration} walk={walk} walkRoll={walkRoll}
            onPoint={calibration && calibration.stage !== 'done' ? calibrationPoint : undefined} />
          {comparison && <span className="view-label">YOUR PERSPECTIVE <b>{formatRoll(roll)}</b></span>}
          {calibration?.points.map((point, i) => (
            <span key={i} className="calibration-point" style={{ left: point.x, top: point.y }} aria-hidden="true"><Crosshair size={24} /></span>
          ))}
        </div>
      </div>
      <div className="scene-vignette" />

      <header className="topbar">
        <button className="brand" aria-label="About The World Through Hawking’s Eyes" onClick={() => setPanel(panel === 'info' ? null : 'info')}>
          <span className="brand-mark"><Compass size={23} strokeWidth={1.2} /></span>
          <span>
            <strong>THE WORLD THROUGH<br />HAWKING’S EYES</strong>
            <small>A different angle on the world</small>
          </span>
        </button>
        <span className="exhibition-label">AN INTERACTIVE EXHIBITION <span>EST. 2026</span></span>
        <nav className="header-actions" aria-label="View tools">
          <button className={`location-button ${panel === 'destinations' ? 'active' : ''}`} aria-expanded={panel === 'destinations'}
            onClick={() => setPanel(panel === 'destinations' ? null : 'destinations')}>
            <span className="status-dot" /><span>{landmark.city}, {landmark.country}</span><ChevronDown size={14} />
          </button>
          <button className="icon-button" aria-label="Toggle fullscreen" onClick={() => void toggleFullscreen()}><Maximize2 size={17} /></button>
          <button className={`icon-button ${panel === 'settings' ? 'active' : ''}`} aria-label="Settings"
            onClick={() => setPanel(panel === 'settings' ? null : 'settings')}><Settings2 size={18} /></button>
        </nav>
      </header>

      <aside className="side-rail" aria-label="Experience tools">
        <span className="rail-line" />
        <button className={`rail-button ${comparison ? 'active' : ''}`} aria-label="Toggle split-screen comparison" aria-pressed={comparison}
          title="Split-screen comparison"
          onClick={() => { stopWaiting(); setComparison(value => !value); setCalibration(null); setAlignment(current => current ? { ...current, verified: false } : null); }}>
          <SquareSplitHorizontal size={19} />
        </button>
        <button className={`rail-button ${walking ? 'active' : ''}`} aria-label="Walk the streets" aria-pressed={walking} title="Walk the streets (G)"
          disabled={!ready && !walking} onClick={() => void enterWalk()}>
          {walkLoading ? <LoaderCircle size={19} className="spin" /> : <Footprints size={19} />}
        </button>
        <button className={`rail-button ${panel === 'atmosphere' ? 'active' : ''}`} aria-label="Light and weather" title="Light & weather (L)"
          onClick={() => setPanel(panel === 'atmosphere' ? null : 'atmosphere')}><CloudSun size={19} /></button>
        <button className="rail-button" aria-label="Photo mode" title="Photo mode (C)" onClick={enterPhotoMode}><Camera size={19} /></button>
        <button className="rail-button" aria-label="About this experience" onClick={() => setPanel(panel === 'info' ? null : 'info')}><Info size={19} /></button>
        <span className="rail-caption">EXPLORE DIFFERENTLY</span>
      </aside>

      {status.phase === 'loading' && (
        <div className="loading-overlay" role="status">
          <div className="loading-orbit"><LoaderCircle size={30} /></div>
          <span className="eyebrow">TRAVELLING TO {landmark.city.toUpperCase()}</span>
          <h2>Finding a new perspective.</h2>
          <p>{status.message}</p>
          {status.pending !== undefined && <small>{status.pending} requests · {status.processing ?? 0} tiles processing</small>}
          <span className="loading-line" />
        </div>
      )}
      {status.phase === 'error' && (
        <div className="error-overlay" role="alert">
          <div className="error-icon"><Compass size={28} strokeWidth={1} /></div>
          <span className="eyebrow">THE SCENE IS UNAVAILABLE</span>
          <h2>The scene could not load.</h2>
          <p>{status.message}</p>
          <div className="error-actions">
            <button className="primary-button" onClick={() => {
              setStatus({ phase: 'loading', message: 'Retrying the scene…' });
              setWalk(null);
              setRetryKey(value => value + 1);
            }}>Retry scene <RotateCcw size={14} /></button>
            <button className="quiet-button" onClick={() => setPanel('destinations')}>Choose a destination</button>
          </div>
          <small>All {LANDMARKS.length} scenes are included with the app.</small>
        </div>
      )}

      {panel === 'destinations' && <DestinationsPanel selected={landmark.id} onSelect={selectLandmark} onClose={() => setPanel(null)} />}
      {panel === 'info' && <InfoPanel landmark={landmark} onClose={() => setPanel(null)} />}
      {panel === 'settings' && <SettingsPanel settings={settings} onChange={updateSettings} onClose={() => setPanel(null)} onAbout={() => setPanel('info')} />}
      {panel === 'atmosphere' && (
        <AtmospherePanel landmark={landmark} lighting={settings.lighting} weather={settings.weather}
          onLighting={lighting => updateSettings({ lighting })} onWeather={weather => updateSettings({ weather })} onClose={() => setPanel(null)} />
      )}
      {calibration && (
        <CalibrationPanel state={calibration} onClose={() => { stopWaiting(); setCalibration(null); }} onAdjust={fineAdjust}
          onRestart={startCalibration}
          onSave={() => {
            const saved = saveCalibration(calibration.result!, PISA_REFERENCE_POSE, view.current?.aspect() ?? 1);
            setCalibration(null);
            setToast(saved ? 'Calibration saved for this reference view and window shape.' : 'This browser blocked calibration storage. The current alignment still works.');
          }} />
      )}
      {walk && <WalkHud network={walk.network} state={walkState} onExit={() => leaveWalk()} />}

      <div className="bottom-area">
        <section className="landmark-card" aria-label="Current landmark">
          <div className="landmark-index">
            <span>{String(index + 1).padStart(2, '0')}</span>
            <span className="tiny-line" />
            <span>{String(LANDMARKS.length).padStart(2, '0')} / THE COLLECTION</span>
          </div>
          <h2>{landmark.name}</h2>
          <p className="landmark-place">{landmark.city.toUpperCase()} <span> / </span> {landmark.country.toUpperCase()}</p>
          <p className="landmark-description">{landmark.description}</p>
          <div className="coordinates">
            <Crosshair size={12} />
            {Math.abs(landmark.coordinates.latitude).toFixed(4)}° {landmark.coordinates.latitude >= 0 ? 'N' : 'S'} <span>·</span>{' '}
            {Math.abs(landmark.coordinates.longitude).toFixed(4)}° {landmark.coordinates.longitude >= 0 ? 'E' : 'W'}
          </div>
        </section>
        <div className="bottom-controls">
          <div className="perspective-controls" aria-label="Perspective controls">
            <button aria-pressed={mode === 'normal'} className={mode === 'normal' ? 'active' : ''} onClick={() => changeMode('normal')}>
              <span className="mode-glyph normal-glyph" />Normal View<kbd>N</kbd>
            </button>
            <button aria-pressed={mode === 'hawking'} className={mode === 'hawking' ? 'active' : ''} onClick={() => changeMode('hawking')}>
              <span className="mode-glyph tilted-glyph" />Hawking View<kbd>H</kbd>
            </button>
            {landmark.id === 'pisa' && (
              <button disabled={!ready || walking} aria-pressed={mode === 'pisa'} className={mode === 'pisa' ? 'active pisa-button' : 'pisa-button'} onClick={alignPisa}>
                <SlidersHorizontal size={15} />Make Pisa Straight
              </button>
            )}
            <button className="reset-button" aria-label="Reset camera" onClick={resetCamera}><RotateCcw size={16} /></button>
          </div>
          <div className="tour-controls">
            <button className="icon-button" aria-label="Previous landmark" onClick={() => selectLandmark(wrapIndex(index, -1, LANDMARKS.length))}><ChevronLeft size={16} /></button>
            <button className="tour-toggle" disabled={!ready || reducedMotion.current || walking}
              aria-label={touring ? 'Pause cinematic tour' : 'Play cinematic tour'} onClick={toggleTour}>
              {touring ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
              <span>{touring ? 'PAUSE TOUR' : 'CINEMATIC TOUR'}</span>
            </button>
            <button className="icon-button" aria-label="Next landmark" onClick={() => selectLandmark(wrapIndex(index, 1, LANDMARKS.length))}><ChevronRight size={16} /></button>
            <span className="tour-separator" />
            <span className="tour-counter">{String(index + 1).padStart(2, '0')} <span>/ {String(LANDMARKS.length).padStart(2, '0')}</span></span>
            <div className="tour-progress"><span style={{ width: `${touring ? tourProgress * 100 : 0}%` }} /></div>
          </div>
        </div>
        <section className="angle-card" aria-label="Camera roll">
          <div className="angle-heading">
            <span className="eyebrow">CAMERA ROLL</span>
            <span className="angle-value" data-testid="roll-value">{formatRoll(roll)}</span>
          </div>
          <input aria-label="Camera roll angle" type="range" min={-90} max={90} step={0.1} value={roll}
            onChange={event => setRollFromSlider(Number(event.target.value))} />
          <div className="angle-scale"><span>−90°</span><span>0°</span><span>+90°</span></div>
          <div className="zoom-controls">
            <span>{walking ? 'W/S TO WALK · DRAG TO LOOK' : 'DRAG TO ORBIT · SCROLL TO ZOOM'}</span>
            <button aria-label="Zoom out" disabled={!!calibration || aligning || walking}
              onClick={() => go({ ...currentPose(), distance: Math.min(landmark.maxDistance, currentPose().distance * 1.2) }, 350)}><Minus size={14} /></button>
            <button aria-label="Zoom in" disabled={!!calibration || aligning || walking}
              onClick={() => go({ ...currentPose(), distance: Math.max(landmark.minDistance, currentPose().distance / 1.2) }, 350)}><Plus size={14} /></button>
          </div>
        </section>
      </div>

      {alignment && !calibration && (
        <div className="alignment-note" role="status" data-residual={alignment.residual} data-verified={alignment.verified}>
          <span>
            {alignment.source === 'reference' ? 'Original model alignment' : 'Manual calibration'} · {formatRoll(alignment.roll)}
            {alignment.verified ? ` · residual ${alignment.residual.toFixed(2)}°` : ' · visually unverified'}
          </span>
          <button onClick={() => { setMode('normal'); go({ ...PISA_REFERENCE_POSE, roll: 0 }); }}>Before</button>
          <button onClick={() => { setMode('pisa'); go({ ...PISA_REFERENCE_POSE, roll: alignment.roll }); }}>After</button>
          <button disabled={!ready || comparison} onClick={startCalibration}>Refine</button>
        </div>
      )}

      <footer className="app-footer">
        <span>
          <span className={`status-dot ${ready ? 'online' : ''}`} />
          {ready ? 'ORIGINAL 3D SCENERY' : status.phase === 'error' ? 'SCENE NEEDS ATTENTION' : 'PREPARING ORIGINAL SCENERY'}
          <button className="atmosphere-chip" onClick={() => setPanel(panel === 'atmosphere' ? null : 'atmosphere')}>{atmosphere.label.toUpperCase()}</button>
        </span>
        <span className="artistic-note">An artistic interpretation of perspective</span>
        <button onClick={() => setPanel('info')}>ABOUT THE EXPERIENCE <ArrowRight size={11} /></button>
      </footer>

      {photoMode && (
        <PhotoOverlay guides={settings.photoGuides} caption={settings.photoCaption} busy={photoBusy} flashKey={shutter}
          onGuides={() => updateSettings({ photoGuides: !settings.photoGuides })}
          onCaption={() => updateSettings({ photoCaption: !settings.photoCaption })}
          onCapture={() => void capture()} onExit={() => setPhotoMode(false)} />
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
