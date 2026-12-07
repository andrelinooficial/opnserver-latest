import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'http://172.21.209.195:8000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
