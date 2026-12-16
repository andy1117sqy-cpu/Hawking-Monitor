/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteStaticCopy } from 'vite-plugin-static-copy';

const cesiumBuild = 'node_modules/cesium/Build/Cesium';

export default defineConfig({
  plugins: [
    react(),
    {
      // Knockout (inside Cesium's widgets) finds the global object with eval("this") when bundled as a strict
      // module, which the desktop shell's Content-Security-Policy rightly blocks.
      name: 'knockout-without-eval',
      transform(code, id) {
        if (!id.includes('knockout-3.5.1')) return null;
        return code.replace(/\(0,\s*eval\)\(["']this["']\)/g, 'globalThis');
      },
    },
    viteStaticCopy({
      targets: ['Workers', 'ThirdParty', 'Assets', 'Widgets'].map(folder => ({
        src: `${cesiumBuild}/${folder}`,
        dest: 'cesium',
        // Drop node_modules/cesium/Build/Cesium so the folders land at /cesium/Workers etc.
        rename: { stripBase: 4 },
      })),
    }),
  ],
  // Cesium resolves its workers and textures from here; the desktop shell serves dist/ at hawking://app/.
  define: { CESIUM_BASE_URL: JSON.stringify('/cesium/') },
  build: { chunkSizeWarningLimit: 6000, assetsInlineLimit: 0 },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
