import { useState } from 'react';
import { ArrowUpRight, Check, MapPin, X } from 'lucide-react';
import { LANDMARKS } from '../data/landmarks';

type Props = { selected: string; onSelect: (index: number) => void; onClose: () => void };

export function DestinationsPanel({ selected, onSelect, onClose }: Props) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase();
  const matches = LANDMARKS.map((landmark, index) => ({ landmark, index }))
    .filter(({ landmark }) => `${landmark.name} ${landmark.city} ${landmark.country}`.toLocaleLowerCase().includes(needle));
  return (
    <section className="popover destinations" aria-label="Choose a destination">
      <div className="panel-header">
        <div>
          <span className="eyebrow">THE COLLECTION</span>
          <h2>{LANDMARKS.length} places. A new perspective.</h2>
        </div>
        <button className="icon-button" onClick={onClose} aria-label="Close destinations"><X size={18} /></button>
      </div>
      <input className="destination-search" type="search" aria-label="Search destinations"
        placeholder="Search places, cities or countries" value={query} onChange={event => setQuery(event.target.value)} />
      <div className="destination-list">
        {matches.map(({ landmark, index }) => (
          <button key={landmark.id} className={`destination ${landmark.id === selected ? 'selected' : ''}`} onClick={() => onSelect(index)}>
            <span className="destination-number">{String(index + 1).padStart(2, '0')}</span>
            <span className="destination-icon"><MapPin size={17} /></span>
            <span className="destination-copy">
              <strong>{landmark.name}</strong>
              <small>{landmark.city}, {landmark.country}</small>
            </span>
            {landmark.id === selected ? <Check size={17} /> : <ArrowUpRight size={16} />}
          </button>
        ))}
        {matches.length === 0 && <p className="destination-empty" role="status">No matching places.</p>}
      </div>
      <p className="panel-footnote">
        Original architectural reconstructions, built locally in 3D. All {LANDMARKS.length} scenes are included. No account or API key is needed.
      </p>
    </section>
  );
}
