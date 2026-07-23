import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 5183,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3011',
      },
      '/socket.io': {
        target: 'http://127.0.0.1:3011',
        ws: true,
      },
    },
  },
});
