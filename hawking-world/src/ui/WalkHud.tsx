import { X } from 'lucide-react';
import type { WalkNetwork } from '../viewer/routes';
import type { WalkState } from '../viewer/WalkCamera';

const MAP_SIZE = 150;

export function WalkHud({ network, state, onExit }: { network: WalkNetwork; state?: WalkState; onExit: () => void }) {
  const { minX, minY, maxX, maxY } = network.bounds;
  const span = Math.max(maxX - minX, maxY - minY, 1);
  const pad = 10, scale = (MAP_SIZE - pad * 2) / span;
  const offsetX = pad + (MAP_SIZE - pad * 2 - (maxX - minX) * scale) / 2;
  const offsetY = pad + (MAP_SIZE - pad * 2 - (maxY - minY) * scale) / 2;
  // North is up on the map, so local y is flipped into screen space.
  const toMap = (x: number, y: number) => [offsetX + (x - minX) * scale, MAP_SIZE - (offsetY + (y - minY) * scale)];
  const current = state && network.routes.find(route => route.id === state.position.routeId);
  const here = state && toMap(state.position.x, state.position.y);
  return (
    <section className="walk-hud" aria-label="Walk mode">
      <div className="walk-hud-copy">
        <span className="eyebrow">ON FOOT · EYE HEIGHT 1.7 M</span>
        <strong data-testid="walk-route">{current?.name ?? 'Finding the path…'}</strong>
        <small>W/S walk · A/D step · ←/→ or drag to look · Shift jog</small>
        <button className="quiet-button walk-exit" onClick={onExit}><X size={13} /> Leave walk <kbd>G</kbd></button>
      </div>
      <svg className="walk-map" viewBox={`0 0 ${MAP_SIZE} ${MAP_SIZE}`} width={MAP_SIZE} height={MAP_SIZE} aria-hidden="true">
        {network.routes.map(route => (
          <polyline key={route.id} points={route.points.map(([x, y]) => toMap(x, y).join(',')).join(' ')}
            className={route.id === current?.id ? 'current' : ''} />
        ))}
        {here && state && (
          <g transform={`translate(${here[0]} ${here[1]}) rotate(${state.heading})`}>
            <path d="M0 -9 L5 3 L0 0 L-5 3 Z" className="walk-arrow" />
          </g>
        )}
      </svg>
    </section>
  );
}
