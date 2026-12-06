import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  main: {
    // Workspace-Pakete (TS-Quellen) und reine ESM-Pakete mitbündeln, übrige npm-Pakete extern lassen
    plugins: [externalizeDepsPlugin({ exclude: ['@smartscan/core', '@smartscan/api', 'archiver', 'chokidar'] })],
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    envDir: resolve(__dirname, '../..'),
    build: { rollupOptions: { input: resolve(__dirname, 'src/renderer/index.html') } },
    plugins: [react()],
  },
});
