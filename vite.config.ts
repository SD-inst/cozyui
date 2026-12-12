import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { execSync } from 'child_process';
import { deepIconImports } from './scripts/deepIconImports';

process.env.VITE_APP_VERSION = execSync('git describe --tags --always --dirty')
    .toString('utf8')
    .replace(/^\s+|\s+$/g, '');

// The ComfyUI the dev server proxies to. Local by default: a backend behind a
// login would need the browser's cookies carried through the proxy, and the
// dev server does not have them. `COMFYUI_URL=http://host:port yarn dev` points
// it somewhere else without an edit.
const comfyui = process.env.COMFYUI_URL ?? 'http://127.0.0.1:8188';

// The app calls its backend `/cui/...` so a production deployment can mount it
// under a prefix; a ComfyUI of our own is served at the root, so the proxy
// takes the prefix off again.
const stripPrefix = (path: string) => path.replace(/^\/cui/, '');

// https://vite.dev/config/
export default defineConfig({
    // Before react-swc: the icon imports it rewrites are still plain source.
    plugins: [deepIconImports(), react()],
    base: './',
    server: {
        host: '0.0.0.0',
        proxy: {
            '/cui/ws': {
                target: comfyui.replace(/^http/, 'ws'),
                ws: true,
                rewrite: stripPrefix,
            },
            '/cui/api': {
                target: comfyui,
                rewrite: stripPrefix,
            },
            '/lora_previews': {
                target: comfyui,
            },
        },
    },
    build: {
        // 'hidden' writes the .map files without pointing at them from the
        // bundles, so no browser is told to fetch them; `scripts/
        // collect-sourcemaps.mjs` then moves them out of `dist` entirely,
        // because a published map is a published source. They stay on disk for
        // `yarn symbolicate`, which turns a phone's crash report back into
        // `src/...` positions.
        sourcemap: 'hidden',
        rollupOptions: {
            output: {
                manualChunks: {
                    react: ['react', 'react-dom'],
                    mui: [
                        '@mui/material',
                        '@mui/system',
                        '@mui/icons-material',
                        '@emotion/styled',
                        '@emotion/react',
                    ],
                    dexie: ['dexie', 'dexie-react-hooks'],
                },
            },
        },
    },
});
