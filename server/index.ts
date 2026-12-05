import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { config } from './config.js';
import { authRoutes } from './routes/auth.js';
import { playlistRoutes } from './routes/playlists.js';
import { resolveRoutes } from './routes/resolve.js';

const app = new Hono();

// Healthcheck endpoint for Dokploy zero-downtime deploys
app.get('/healthz', (c) => c.text('ok\n'));

// API routes
app.route('/api/auth', authRoutes);
app.route('/api/playlists', playlistRoutes);
app.route('/api', resolveRoutes);

// Serve built Vite React client in production
const clientDist = path.resolve(process.cwd(), 'dist/client');
if (fs.existsSync(clientDist)) {
  app.use('/*', serveStatic({ root: './dist/client' }));
  app.get('*', (c) => {
    const indexHtml = fs.readFileSync(path.join(clientDist, 'index.html'), 'utf-8');
    return c.html(indexHtml);
  });
}

const hostname = config.isProd ? '0.0.0.0' : '127.0.0.1';

serve(
  {
    fetch: app.fetch,
    hostname,
    port: config.serverPort,
  },
  (info) => {
    console.log(
      `[yt-to-spotify] API ready on http://${hostname}:${info.port} (APP_URL=${config.appUrl})`
    );
  }
);
