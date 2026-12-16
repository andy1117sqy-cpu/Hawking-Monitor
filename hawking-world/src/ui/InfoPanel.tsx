import { X } from 'lucide-react';
import type { Landmark } from '../data/landmarks';
import { useSceneEntry } from '../data/manifest';

const SHORTCUTS: Array<[string, string]> = [
  ['H', 'Hawking view'], ['N', 'Normal view'], ['P', 'Pisa alignment'], ['R', 'Reset camera'],
  ['← →', 'Change landmark'], ['Space', 'Play / pause tour'], ['G', 'Walk the streets'], ['L', 'Light & weather'],
  ['E', 'Next weather'], ['C', 'Photo mode'], ['F', 'Fullscreen'], ['Esc', 'Close / exit'],
];

export function InfoPanel({ landmark, onClose }: { landmark: Landmark; onClose: () => void }) {
  const scene = useSceneEntry(landmark.id);
  return (
    <section className="popover information" aria-label="About the experience">
      <div className="panel-header">
        <span className="eyebrow">A DIFFERENT ANGLE</span>
        <button className="icon-button" onClick={onClose} aria-label="Close information"><X size={18} /></button>
      </div>
      <h2>Change your perspective.<br /><em>Keep your curiosity.</em></h2>
      <p>
        This exhibition is an artistic interpretation inspired by Stephen Hawking’s characteristic head posture.
        It is not a verified reconstruction of his visual perception.
      </p>
      <div className="info-rule" />
      <h3>Inside {landmark.name}</h3>
      {scene ? (
        <>
          <ul className="scene-features">{scene.features.map(feature => <li key={feature}>{feature}</li>)}</ul>
          <p>{scene.referenceAccuracy} Every scene is bundled locally and free to explore.</p>
          <details className="scene-sources">
            <summary>Real-site references</summary>
            <ul>{scene.sources.map(source => (
              <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.title} ↗</a></li>
            ))}</ul>
          </details>
        </>
      ) : <p>Loading scene notes…</p>}
      <h3>The camera, not the city</h3>
      <p>Roll rotates the camera around its forward axis. Heading, pitch, target, distance, and the original geometry stay intact.</p>
      <h3>Why Pisa is different</h3>
      <p>
        A 45° artistic roll does not straighten a tower leaning by only a few degrees. Pisa alignment returns to a stable
        reference view and projects the original model’s exact central axis. The applied angle is then checked in the
        rendered view; manual calibration is also available.
      </p>
      <h3>Walk, light and weather</h3>
      <p>
        Walk mode puts you at eye height on the scene’s authored paths and streets, with your current roll applied.
        Light follows local solar time on a late-spring day, and weather adds fog, rain, snow or a thunderstorm.
        Photo mode saves the view, or the side-by-side comparison, as a PNG.
      </p>
      <h3>Find your way</h3>
      <div className="shortcut-grid">
        {SHORTCUTS.map(([key, label]) => <div key={key}><kbd>{key}</kbd><span>{label}</span></div>)}
      </div>
      <p className="panel-footnote">
        Drag to orbit · Shift + drag to explore nearby streets · scroll or pinch to zoom. On the focused canvas, W/A/S/D
        orbit and +/− zoom. While walking, W/S or ↑/↓ walk, A/D step aside, ←/→ or drag to look, and Shift jogs. In
        comparison, navigate the right-hand view; both cameras stay synchronized.
      </p>
    </section>
  );
}
