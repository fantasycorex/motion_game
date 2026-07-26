import { createMotionServer } from './app.js';

const port = Number(process.env.PORT ?? 3011);
const { httpServer } = createMotionServer();
httpServer.listen(port, '0.0.0.0', () => {
  console.log(`Motion Game relay listening on http://127.0.0.1:${port}`);
});
