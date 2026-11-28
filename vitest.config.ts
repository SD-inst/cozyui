import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react-swc';
import { deepIconImports } from './scripts/deepIconImports';

// Separate config so that vitest does not load vite.config.ts
// (which shells out to git for the version string).
export default defineConfig({
    // Before react-swc: the icon imports it rewrites are still plain source.
    plugins: [deepIconImports(), react()],
    test: {
        globals: true,
        environment: 'jsdom',
        setupFiles: ['./src/testSetup.ts'],
    },
});
