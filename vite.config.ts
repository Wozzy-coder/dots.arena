import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react()],
  // The client and the server bundle live side by side in dist/, so neither build may empty the other's folder.
  build: isSsrBuild ? { target: 'node22', outDir: 'dist/server', copyPublicDir: false } : { outDir: 'dist/client', target: 'es2022', chunkSizeWarningLimit: 900 },
}));
