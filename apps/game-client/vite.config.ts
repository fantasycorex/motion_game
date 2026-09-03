import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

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
  worker: {
    format: 'es',
  },
  plugins: [
    {
      name: 'serve-mediapipe-wasm',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url && req.url.startsWith('/mediapipe/')) {
            const cleanUrl = req.url.split('?')[0] ?? '';
            const filePath = path.join(__dirname, 'public', cleanUrl);
            if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
              if (filePath.endsWith('.js')) {
                res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
              } else if (filePath.endsWith('.wasm')) {
                res.setHeader('Content-Type', 'application/wasm');
              } else if (filePath.endsWith('.task')) {
                res.setHeader('Content-Type', 'application/octet-stream');
              }
              res.setHeader('Access-Control-Allow-Origin', '*');
              return fs.createReadStream(filePath).pipe(res);
            }
          }
          next();
        });
      },
    },
  ],
});
