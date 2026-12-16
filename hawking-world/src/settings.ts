import { useEffect, useState } from 'react';
import { clamp } from './viewer/pose';

export type Quality = 'performance' | 'balanced' | 'high';
export type WeatherId = 'clear' | 'overcast' | 'fog' | 'rain' | 'snow' | 'storm';
/** 'studio' keeps the original camera-relative light; a number is local solar time in hours. */
export type LightingTime = 'studio' | number;

export type Settings = {
  quality: Quality;
  tourSeconds: 16 | 24 | 40;
  hawkingRoll: number;
  landmarkIndex: number;
  lighting: LightingTime;
  weather: WeatherId;
  photoGuides: boolean;
  photoCaption: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  quality: 'balanced', tourSeconds: 24, hawkingRoll: 45, landmarkIndex: 0,
  lighting: 'studio', weather: 'clear', photoGuides: true, photoCaption: true,
};

export const WEATHER_IDS: readonly WeatherId[] = ['clear', 'overcast', 'fog', 'rain', 'snow', 'storm'];
const STORAGE_KEY = 'hawking-world:settings';
const VERSION = 1;

/** Accepts anything previously stored and returns a complete, valid settings object. */
export function migrateSettings(raw: unknown, landmarkCount: number): Settings {
  const stored = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const pick = <T,>(value: unknown, allowed: readonly T[], fallback: T) => allowed.includes(value as T) ? value as T : fallback;
  const number = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  const lighting = stored.lighting === 'studio' ? 'studio'
    : typeof stored.lighting === 'number' && Number.isFinite(stored.lighting) ? clamp(stored.lighting, 5, 21) : DEFAULT_SETTINGS.lighting;
  const index = Math.trunc(number(stored.landmarkIndex, 0));
  return {
    quality: pick(stored.quality, ['performance', 'balanced', 'high'] as const, DEFAULT_SETTINGS.quality),
    tourSeconds: pick(stored.tourSeconds, [16, 24, 40] as const, DEFAULT_SETTINGS.tourSeconds),
    hawkingRoll: clamp(number(stored.hawkingRoll, DEFAULT_SETTINGS.hawkingRoll), 15, 60),
    landmarkIndex: index >= 0 && index < landmarkCount ? index : 0,
    lighting,
    weather: pick(stored.weather, WEATHER_IDS, DEFAULT_SETTINGS.weather),
    photoGuides: typeof stored.photoGuides === 'boolean' ? stored.photoGuides : DEFAULT_SETTINGS.photoGuides,
    photoCaption: typeof stored.photoCaption === 'boolean' ? stored.photoCaption : DEFAULT_SETTINGS.photoCaption,
  };
}

function readSettings(landmarkCount: number): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) as { version?: number; settings?: unknown } : undefined;
    return migrateSettings(parsed?.settings, landmarkCount);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function useSettings(landmarkCount: number) {
  const [settings, setSettings] = useState(() => readSettings(landmarkCount));
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: VERSION, settings })); } catch { /* storage blocked: settings last this session */ }
  }, [settings]);
  const update = (patch: Partial<Settings>) => setSettings(current => ({ ...current, ...patch }));
  return [settings, update] as const;
}
