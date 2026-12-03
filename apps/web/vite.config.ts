import { defineConfig } from 'vite';

// base './' so the build runs from any folder or static host (and later inside Capacitor).
// three.js alone is ~550 kB minified; it loads only when a hole opens (dynamic import in main.ts).
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 700 } });
