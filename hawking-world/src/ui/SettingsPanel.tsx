import { ArrowRight, X } from 'lucide-react';
import type { Quality, Settings } from '../settings';

type Props = { settings: Settings; onChange: (patch: Partial<Settings>) => void; onClose: () => void; onAbout: () => void };

export function SettingsPanel({ settings, onChange, onClose, onAbout }: Props) {
  return (
    <section className="popover settings-panel" aria-label="Settings">
      <div className="panel-header">
        <div>
          <span className="eyebrow">MAKE IT YOURS</span>
          <h2>Experience settings</h2>
        </div>
        <button className="icon-button" aria-label="Close settings" onClick={onClose}><X size={18} /></button>
      </div>
      <label className="setting-label" htmlFor="quality">Rendering quality</label>
      <select id="quality" value={settings.quality} onChange={event => onChange({ quality: event.target.value as Quality })}>
        <option value="performance">Performance · lighter GPU use</option>
        <option value="balanced">Balanced · recommended</option>
        <option value="high">High · sharper shadows</option>
      </select>
      <p className="panel-footnote">Comparison uses more graphics power. Performance reduces resolution, shadows and weather density; High gives sharper shadows.</p>
      <label className="setting-label" htmlFor="hawking-roll">
        Hawking view angle <span className="setting-value">{settings.hawkingRoll.toFixed(0)}°</span>
      </label>
      <input id="hawking-roll" className="setting-range" type="range" min={15} max={60} step={1} value={settings.hawkingRoll}
        onChange={event => onChange({ hawkingRoll: Number(event.target.value) })} />
      <p className="panel-footnote">The roll applied by Hawking View and the cinematic tour. The exhibition default is 45°.</p>
      <label className="setting-label" htmlFor="tour-speed">Time per destination</label>
      <select id="tour-speed" value={settings.tourSeconds}
        onChange={event => onChange({ tourSeconds: Number(event.target.value) as Settings['tourSeconds'] })}>
        <option value={16}>16 seconds · brisk</option>
        <option value={24}>24 seconds · unhurried</option>
        <option value={40}>40 seconds · lingering</option>
      </select>
      <p className="panel-footnote">Loading time is added automatically. Tour pauses on a scene failure. Reduced motion disables the moving tour.</p>
      <div className="setting-status"><span className="status-dot" />Original scenes · no API key needed · settings are remembered</div>
      <button className="setup-link quiet-button" onClick={onAbout}>About the original scenery <ArrowRight size={12} /></button>
    </section>
  );
}
