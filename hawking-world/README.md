# The World Through Hawking's Eyes — HawkingWorld 1.2

An offline desktop exhibition: ten original, CC0 3D reconstructions of world landmarks that you can view with a
camera roll inspired by Stephen Hawking's characteristic head posture. Version 1.1 is a source rebuild of the
1.0.4 release (which shipped only as a compiled app), with three new features:

- **Walk the streets** (`G`): first-person, eye-height strolls along each scene's authored paths and streets
  (`public/scenes/site-layout.json`), with the current roll applied. Pedestrians stay inside the route corridors,
  and the eye follows the real mesh height on bridges and stairs.
- **Light & weather** (`L`, `E`): the original exhibition light, or local solar time from 05:00 to 21:00 on a
  late-spring day (dawn, golden hour, dusk, moonlit night). Weather presets are Clear, Overcast, Fog, Rain, Snow
  and Storm (with lightning). Rain and snow fall along the world's vertical even when the camera is rolled.
- **Photo mode** (`C`, then `Enter`): hides the interface, adds thirds guides and an optional caption, and saves
  a PNG of the view, or of the Normal-vs-Hawking split. Photos go to `Pictures\HawkingWorld`.

Other changes from 1.0.4:
- An adjustable Hawking angle (15–60°).
- Settings are remembered between launches.
- Pisa calibrations survive small window resizes.
- A lighter comparison pane.
- The dead Google Maps code is gone.
- Scene notes come from `scenes/manifest.json` only.

## Scenery refinement (1.2)

The ten scenes in `public/scenes` are generated from the untouched 1.0.4 models in `assets-source/scenes-original`
by `node scripts/refine-scenes.mjs [scene ids…]` (about 3 minutes for all ten). The script:
- **Smooths curved forms** with crease-angle normals (42°). Columns, domes, shells and canopies shade smoothly, while
  box corners, roof ridges and octagonal towers stay crisp.
- **Bakes ambient occlusion** into vertex colours by ray tracing against the whole scene. The occlusion is relative
  to each material's typical openness and only darkens real enclosure: arcade backs, eaves, the feet of walls. Rays
  that start inside intersecting geometry are ignored, so kit-built walls don't go muddy.
- **Retunes the palette:** deeper greens, glossy water and glass, real metals, and no blown-out whites.

It rewrites the sizes and SHA-256 hashes in `manifest.json` and `site-layout.json`.

The renderer adds:
- A painted gradient sky with a glow around a low sun.
- Sky-and-ground fill light (spherical harmonics) instead of flat ambient.
- PBR Neutral filmic tone mapping and 4× MSAA.
- Shadow maps sized to each landmark's framing.
- Aerial haze, so each scene's ground dissolves into the horizon instead of ending at a hard edge.

Look-development helpers:
- `node scripts/shoot.mjs <dir> 0 4:18.25 3:studio:rain:45` renders scenes in the desktop app (index:time:weather:roll).
- `scripts/contact-sheet.ps1` tiles a folder of renders into one sheet.
- `node scripts/compare-normals.mjs <id>` compares a refined scene's normals and AO with the original.

## Develop

Requires Node.js 22 or later.

```bash
npm install
npm run build      # typecheck, bundle to dist/, and verify every scene (incl. SHA-256)
npm start          # run the desktop app from dist/
npm run dev        # renderer only, in a browser at http://localhost:5173
npm test           # unit tests (Vitest)
npm run test:e2e   # end-to-end smoke test of the Electron app (Playwright)
npm run dist       # package release/win-unpacked (the shippable folder)
npm run test:e2e   # with HAWKING_EXE=<path to packaged HawkingWorld.exe> to test the package itself
```

If the Electron download fails during `npm install`, set `ELECTRON_GET_USE_PROXY=1` and `GLOBAL_AGENT_HTTPS_PROXY`
when you use a local proxy. Or download `electron-v44.9.0-win32-x64.zip` yourself, check its SHA-256 against
`node_modules/electron/checksums.json`, unzip it into `node_modules/electron/dist`, and write `electron.exe` to
`node_modules/electron/path.txt`.

### Packaging

The package leaves the Electron executable byte-for-byte unmodified (`signAndEditExecutable: false`, no asar).
The exe is not code-signed, and any rewrite (icon, version info, asar integrity) makes it an unknown file that
Windows Smart App Control blocks. The window and taskbar icon still come from the app at runtime. A portable
single-file exe has the same problem, so it is not built.

Debugging startup: `node scripts/debug-console.mjs` prints the renderer console of the desktop app.

## Layout

| Path | What it is |
| --- | --- |
| `electron/main.mjs` | Desktop shell: `hawking://` protocol, CSP, single instance, logs, photo save dialog |
| `electron/assets.mjs` | Safe asset resolution and startup bundle validation |
| `electron/preload.cjs` | The only bridge to the page: `savePhoto` |
| `src/App.tsx` | Exhibition state: modes, tour, Pisa alignment, walk, photo |
| `src/viewer/` | Cesium viewer, orbit/walk cameras, scene loading, atmosphere, weather shader, photo composer |
| `src/pisa/calibration.ts` | Pisa reference geometry and calibration maths |
| `src/ui/` | Panels and overlays |
| `public/scenes/`, `public/fonts/` | The bundled scenes and fonts, unchanged from 1.0.4 |
