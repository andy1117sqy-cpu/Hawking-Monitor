# Hawking Monitor

**HawkingWorld 1.2** — an offline desktop exhibition of ten original, CC0 3D reconstructions of world landmarks, viewed through a camera roll inspired by Stephen Hawking's characteristic head posture.

![HawkingWorld 1.2](./HawkingWorld-1.2.0-look.png)

## Highlights

- **Ten landmarks** — Pisa, Statue of Liberty, Eiffel Tower, Big Ben, Colosseum, Tokyo, Burj Khalifa, Sydney Opera House, Giza and Fushimi Inari, each with its own manifest entry, checksums and authored walk routes.
- **Hawking camera roll** — an adjustable 15–60° lateral tilt, a Normal-vs-Hawking comparison pane and Pisa calibration that survives small window resizes.
- **Walk the streets** (`G`) — first-person, eye-height strolls along each scene's authored paths and streets, with the current roll applied.
- **Light & weather** (`L`, `E`) — the original exhibition light or local solar time from 05:00 to 21:00, plus Clear, Overcast, Fog, Rain, Snow and Storm presets.
- **Photo mode** (`C`, then `Enter`) — hides the interface, adds thirds guides and an optional caption, and saves a PNG to `Pictures\HawkingWorld`.
- **Refined scenery (1.2)** — smoothed crease-angle normals, ray-traced baked ambient occlusion, a calmer palette, painted gradient skies, sky-and-ground fill light, PBR Neutral tone mapping, 4× MSAA and aerial haze.

## Repository layout

| Path | What it is |
| --- | --- |
| `hawking-world/` | The full source project (Electron + React + CesiumJS + Three.js). See [`hawking-world/README.md`](hawking-world/README.md) for architecture, scripts, look-development tooling and packaging notes. |
| `hawking-world/public/scenes/` | The ten refined 3D scenes (GLB + tilesets), fonts and their manifest. |
| `hawking-world/assets-source/scenes-original/` | The untouched 1.0.4 models that the refined scenes are generated from by `scripts/refine-scenes.mjs`. |
| `hawking-world/tests/`, `hawking-world/scripts/` | Vitest unit tests, Playwright end-to-end smoke test, and build / verification / look-development scripts. |
| `HawkingWorld-1.2.0-look/`, `HawkingWorld-1.2.0-look.png` | Look-development renders of every scene and the hero screenshot above. |
| `.claude/launch.json` | Local preview configuration used during development. |

> **Not committed:** the compiled Windows build `HawkingWorld-1.2.0/` (~520 MB, including a 236 MB `HawkingWorld.exe`) is a build artifact and exceeds GitHub's 100 MB per-file limit. Rebuild it from source with `npm run dist` inside `hawking-world/`; dependencies (`node_modules/`) and test output (`test-results/`) are ignored as well.

## Quick start (from source)

Requires Node.js 22 or later.

```bash
cd hawking-world
npm install
npm run build      # typecheck, bundle to dist/, and verify every scene (incl. SHA-256)
npm start          # run the desktop app from dist/
```

Other scripts: `npm run dev` (renderer only, in a browser), `npm test` (Vitest), `npm run test:e2e` (Playwright) and `npm run dist` (package `release/win-unpacked`).

## Licensing

- Scene geometry and material textures in `hawking-world/public/scenes/`: **CC0 1.0 Universal** (see `public/scenes/LICENSE.txt`).
- Bundled fonts (DM Sans, Libre Caslon Display): **SIL Open Font License 1.1** (licenses alongside the font files).
- Third-party components: see [`hawking-world/THIRD-PARTY-NOTICES.txt`](hawking-world/THIRD-PARTY-NOTICES.txt).
