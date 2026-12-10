import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// В разработке API отвечает wrangler dev на 8787. Origin подменяем, чтобы прошла проверка источника запроса.
const api = {
  target: 'http://localhost:8787',
  changeOrigin: true,
  configure: (proxy: any) => proxy.on('proxyReq', (r: any) => r.getHeader('origin') && r.setHeader('origin', 'http://localhost:8787')),
};

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': api, '/tg': api },
  },
});
