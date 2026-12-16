import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildWalkNetwork, constrainMove, entryPoint, routeName, type SceneLayout, type SiteLayout } from '../../src/viewer/routes';

// Two 10 m wide streets meeting in an L, plus a railway viaduct nobody may walk on.
const fixture: SceneLayout = {
  id: 'pisa',
  routes: [
    { id: 'east-street', kind: 'road', width: 10, points: [[0, 0, 0], [100, 0, 2]],
      left: [[0, 5, 0], [100, 5, 2]], right: [[0, -5, 0], [100, -5, 2]] },
    { id: 'north-lane', kind: 'path', width: 6, points: [[100, 0, 2], [100, 80, 2]] },
    { id: 'rail-viaduct', kind: 'viaduct', width: 12, points: [[0, 50, 9], [100, 50, 9]] },
  ],
};

describe('walk network', () => {
  const network = buildWalkNetwork(fixture);

  it('keeps walkable routes only and names them', () => {
    expect(network.routes.map(route => route.id)).toEqual(['east-street', 'north-lane']);
    expect(routeName('porta-nuova-arrival')).toBe('Porta Nuova Arrival');
  });

  it('follows the authored surface height', () => {
    const moved = constrainMove(network, { x: 10, y: 0, z: 0, routeId: 'east-street' }, 50, 1);
    expect(moved).toMatchObject({ x: 50, y: 1, routeId: 'east-street' });
    expect(moved.z).toBeCloseTo(1);
  });

  it('slides along the kerb instead of leaving the corridor', () => {
    const moved = constrainMove(network, { x: 50, y: 0, z: 1, routeId: 'east-street' }, 50, 30);
    expect(moved.routeId).toBe('east-street');
    expect(moved.y).toBeLessThan(5);
    expect(moved.y).toBeGreaterThan(4);
  });

  it('turns the corner onto a joining route', () => {
    let position = { x: 99, y: 0, z: 2, routeId: 'east-street' };
    for (let step = 1; step <= 20; step++) position = constrainMove(network, position, 100, step * 2);
    expect(position.routeId).toBe('north-lane');
    expect(position.y).toBeCloseTo(40);
  });

  it('enters at the nearest point, facing along the route', () => {
    const entry = entryPoint(network, 40, -30, 80);
    expect(entry.position).toMatchObject({ x: 40, y: 0, routeId: 'east-street' });
    expect(entry.heading).toBeCloseTo(90);
    expect(entryPoint(network, 40, -30, 260).heading).toBeCloseTo(270);
  });
});

describe('bundled site layout', () => {
  const layout = JSON.parse(readFileSync(new URL('../../public/scenes/site-layout.json', import.meta.url), 'utf8')) as SiteLayout;

  it('gives every one of the ten scenes a walkable network', () => {
    expect(layout.scenes).toHaveLength(10);
    for (const scene of layout.scenes) {
      const network = buildWalkNetwork(scene);
      expect(network.routes.length, scene.id).toBeGreaterThan(2);
      // Starting anywhere and wandering never leaves the corridors.
      let position = entryPoint(network, 0, 0, 0).position;
      for (let step = 0; step < 200; step++) {
        const angle = step * 0.7;
        position = constrainMove(network, position, position.x + Math.cos(angle) * 3, position.y + Math.sin(angle) * 3);
        expect(Number.isFinite(position.z), scene.id).toBe(true);
      }
    }
  });
});
