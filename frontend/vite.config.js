import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// In development the same Express API that Vercel runs is mounted inside the
// Vite dev server, so `npm run dev` serves the whole app on one origin.
function devApi() {
  return {
    name: 'rtc-dev-api',
    apply: 'serve',
    async configureServer(server) {
      const env = loadEnv('development', process.cwd(), '');
      for (const [k, v] of Object.entries(env)) if (process.env[k] === undefined) process.env[k] = v;
      const { default: app } = await import('./api/_lib/app.js');
      server.middlewares.use((req, res, next) => {
        if (req.url && req.url.startsWith('/api/')) return app(req, res, next);
        return next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), devApi()],
  server: { port: 5173 },
  build: {
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 700,
  },
});
