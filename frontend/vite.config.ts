import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/admin/api': { target: 'http://127.0.0.1:11435', changeOrigin: false },
      '/api': { target: 'http://127.0.0.1:11435', changeOrigin: false },
      '/socket.io': { target: 'http://127.0.0.1:11435', ws: true, changeOrigin: false },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    emptyOutDir: true,
  },
});
