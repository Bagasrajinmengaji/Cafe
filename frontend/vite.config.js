import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api/menus': 'http://127.0.0.1:3001',
      '/api/orders': 'http://127.0.0.1:3002',
      '/uploads': 'http://127.0.0.1:3001',
    },
  },
});
