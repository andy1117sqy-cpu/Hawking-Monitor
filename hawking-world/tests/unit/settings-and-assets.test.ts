import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, migrateSettings } from '../../src/settings';
// @ts-expect-error The desktop shell is plain JavaScript.
import { resolveAsset } from '../../electron/assets.mjs';

describe('settings migration', () => {
  it('fills a missing or corrupt store with defaults', () => {
    expect(migrateSettings(undefined, 10)).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings('garbage', 10)).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps valid values and repairs invalid ones', () => {
    const migrated = migrateSettings({ quality: 'high', tourSeconds: 99, hawkingRoll: 200, landmarkIndex: 12, lighting: 3, weather: 'hail', photoGuides: false }, 10);
    expect(migrated).toEqual({ ...DEFAULT_SETTINGS, quality: 'high', hawkingRoll: 60, lighting: 5, photoGuides: false });
  });
});

describe('game asset protocol', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'hawking-assets-'));
  mkdirSync(path.join(root, 'scenes'));
  writeFileSync(path.join(root, 'index.html'), '<!doctype html>');
  writeFileSync(path.join(root, 'scenes', 'manifest.json'), '{}');
  writeFileSync(path.join(path.dirname(root), 'outside-secret.txt'), 'secret');

  it('serves files inside the game folder', async () => {
    expect((await resolveAsset(root, 'hawking://app/')).type).toMatch(/text\/html/);
    expect((await resolveAsset(root, 'hawking://app/scenes/manifest.json')).type).toMatch(/json/);
  });

  it.each([
    ['hawking://app/../outside-secret.txt'],
    ['hawking://app/%2e%2e/outside-secret.txt'],
    ['hawking://app/scenes/%2e%2e%2f%2e%2e%2foutside-secret.txt'],
    ['hawking://app/%00index.html'],
    ['hawking://evil/index.html'],
    ['https://app/index.html'],
  ])('never serves %s', async address => {
    // URL parsing collapses a leading "/.." to "/", so some of these become harmless not-found requests (served as 404).
    await expect(resolveAsset(root, address)).rejects.toThrow();
  });
});
