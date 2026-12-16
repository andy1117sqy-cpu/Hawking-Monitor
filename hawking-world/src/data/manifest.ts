import { useEffect, useState } from 'react';
import type { SceneId } from './landmarks';

export type SceneSource = { title: string; url: string };
export type SceneManifestEntry = {
  id: SceneId;
  origin: [number, number, number];
  features: string[];
  sources: SceneSource[];
  referenceAccuracy: string;
  /** Extent of the authored scenery in local east-north-up metres. */
  bounds?: { min: [number, number, number]; max: [number, number, number] };
};
export type SceneManifest = { version: number; scenes: SceneManifestEntry[] };

let pending: Promise<SceneManifest> | undefined;

/** The scene manifest is the single source for per-scene facts; the desktop shell validates the same file at startup. */
export function loadManifest(): Promise<SceneManifest> {
  pending ??= fetch('/scenes/manifest.json').then(response => {
    if (!response.ok) throw new Error(`Scene manifest request failed (${response.status}).`);
    return response.json() as Promise<SceneManifest>;
  }).catch(error => { pending = undefined; throw error; });
  return pending;
}

export function useSceneEntry(id: SceneId) {
  const [manifest, setManifest] = useState<SceneManifest>();
  useEffect(() => {
    let live = true;
    loadManifest().then(value => { if (live) setManifest(value); }).catch(() => {});
    return () => { live = false; };
  }, []);
  return manifest?.scenes.find(scene => scene.id === id);
}
