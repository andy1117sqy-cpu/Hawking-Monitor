import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow, Sun, X } from 'lucide-react';
import type { Landmark } from '../data/landmarks';
import { WEATHER_IDS, type LightingTime, type WeatherId } from '../settings';
import { formatSolarTime, solarPosition, seasonalDeclination, WEATHER_LABELS } from '../viewer/atmosphere';

const WEATHER_ICONS = { clear: Sun, overcast: Cloud, fog: CloudFog, rain: CloudRain, snow: CloudSnow, storm: CloudLightning };
const MOMENTS: Array<[string, number]> = [['Dawn', 6.25], ['Morning', 9], ['Noon', 12], ['Golden hour', 18.25], ['Dusk', 19.75], ['Night', 21]];

type Props = {
  landmark: Landmark;
  lighting: LightingTime;
  weather: WeatherId;
  onLighting: (lighting: LightingTime) => void;
  onWeather: (weather: WeatherId) => void;
  onClose: () => void;
};

export function AtmospherePanel({ landmark, lighting, weather, onLighting, onWeather, onClose }: Props) {
  const hour = lighting === 'studio' ? 12 : lighting;
  const sun = solarPosition(landmark.coordinates.latitude, hour, seasonalDeclination(landmark.coordinates.latitude));
  return (
    <section className="popover atmosphere-panel" aria-label="Light and weather">
      <div className="panel-header">
        <div>
          <span className="eyebrow">LIGHT &amp; WEATHER</span>
          <h2>Change the sky.</h2>
        </div>
        <button className="icon-button" aria-label="Close light and weather" onClick={onClose}><X size={18} /></button>
      </div>
      <div className="segmented" role="radiogroup" aria-label="Lighting mode">
        <button role="radio" aria-checked={lighting === 'studio'} className={lighting === 'studio' ? 'active' : ''}
          onClick={() => onLighting('studio')}>Exhibition light</button>
        <button role="radio" aria-checked={lighting !== 'studio'} className={lighting !== 'studio' ? 'active' : ''}
          onClick={() => onLighting(lighting === 'studio' ? 17.5 : lighting)}>Time of day</button>
      </div>
      <label className="setting-label" htmlFor="time-of-day">
        Local solar time <span className="setting-value">{lighting === 'studio' ? '—' : formatSolarTime(lighting)}</span>
      </label>
      <input id="time-of-day" className="setting-range" type="range" min={5} max={21} step={0.05} value={hour}
        disabled={lighting === 'studio'} onChange={event => onLighting(Number(event.target.value))} />
      <div className="moment-row">
        {MOMENTS.map(([label, value]) => (
          <button key={label} className={lighting === value ? 'active' : ''} onClick={() => onLighting(value)}>{label}</button>
        ))}
      </div>
      <p className="panel-footnote">
        {lighting === 'studio'
          ? 'The original exhibition light: a warm sun over your shoulder, chosen for each landmark.'
          : `Sun ${sun.elevation > 0 ? `${sun.elevation.toFixed(0)}° high` : 'below the horizon'} in ${landmark.city}, `
            + `${sun.elevation > 0 ? `bearing ${sun.azimuth.toFixed(0)}°` : 'lit by twilight and moonlight'}, on a late-spring day.`}
      </p>
      <span className="setting-label">Weather</span>
      <div className="weather-grid" role="radiogroup" aria-label="Weather">
        {WEATHER_IDS.map(id => {
          const Icon = WEATHER_ICONS[id];
          return (
            <button key={id} role="radio" aria-checked={weather === id} className={weather === id ? 'active' : ''}
              onClick={() => onWeather(id)}>
              <Icon size={17} strokeWidth={1.5} /><span>{WEATHER_LABELS[id]}</span>
            </button>
          );
        })}
      </div>
      <p className="panel-footnote">Press E to cycle weather. Storms flash with lightning; reduced motion softens it to a faint glow.</p>
    </section>
  );
}
