// Runs the same checks the desktop shell runs at startup, plus full SHA-256 verification of every scene model.
import { fileURLToPath } from 'node:url';
import { validateBundle } from '../electron/assets.mjs';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const started = Date.now();
const { manifest } = await validateBundle(dist, { verifyHashes: true });
console.log(`Bundle verified: ${manifest.scenes.length} scenes, hashes checked in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
