import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [basicSsl()],
  server: {
    host: '0.0.0.0',
    port: 5184,
    strictPort: true,
    https: {},
    proxy: {
      '/socket.io': {
        target: 'http://127.0.0.1:3011',
        ws: true,
      },
    },
  },
});
