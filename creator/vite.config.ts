import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
const creatorApiTarget = process.env.CREATOR_API_TARGET || 'http://127.0.0.1:5198';
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1', port: 5188, strictPort: true,
    proxy: {
      '/api/creator': { target: creatorApiTarget, changeOrigin: true },
      '/imports/dreamina': { target: creatorApiTarget, changeOrigin: true },
    },
  },
  build: { target: 'es2022' },
  experimental: {
    renderBuiltUrl(filename, { hostType }) {
      if (hostType === 'css' && filename.endsWith('.woff2')) return { relative: true };
    },
  },
});
