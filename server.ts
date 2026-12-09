import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseAppletConfig {
  authDomain?: string;
  projectId?: string;
}

function loadUpstreamAuthOrigin(): string {
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    const authDomain = (parsed.authDomain || '').trim();
    if (authDomain) {
      return `https://${authDomain}`;
    }
    if (parsed.projectId) {
      return `https://${parsed.projectId}.firebaseapp.com`;
    }
  } catch (err) {
    console.warn('Could not read firebase-applet-config.json for auth proxy:', err);
  }
  return 'https://speedy-tooling-v2w8r.firebaseapp.com';
}

const UPSTREAM_AUTH_ORIGIN = loadUpstreamAuthOrigin();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'accept-encoding',
]);

const STRIPPED_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-encoding',
  'content-length',
  'strict-transport-security',
]);

async function proxyFirebaseAuthHelper(req: Request, res: Response): Promise<void> {
  const upstreamUrl = new URL(req.originalUrl, UPSTREAM_AUTH_ORIGIN);

  const forwardHeaders = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_REQUEST_HEADERS.has(lower) || value === undefined) {
      continue;
    }
    if (Array.isArray(value)) {
      for (const v of value) {
        forwardHeaders.append(key, v);
      }
    } else {
      forwardHeaders.set(key, value);
    }
  }

  const method = req.method.toUpperCase();
  const hasBody = method !== 'GET' && method !== 'HEAD';
  const bodyBuffer =
    hasBody && Buffer.isBuffer(req.body) && req.body.length > 0 ? req.body : undefined;

  try {
    const upstreamResponse = await fetch(upstreamUrl.toString(), {
      method,
      headers: forwardHeaders,
      body: bodyBuffer ? new Uint8Array(bodyBuffer) : undefined,
      redirect: 'manual',
    });

    res.status(upstreamResponse.status);

    upstreamResponse.headers.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (STRIPPED_RESPONSE_HEADERS.has(lower)) {
        return;
      }
      res.setHeader(key, value);
    });

    const getSetCookie = (upstreamResponse.headers as Headers & { getSetCookie?: () => string[] })
      .getSetCookie;
    if (typeof getSetCookie === 'function') {
      const cookies = getSetCookie.call(upstreamResponse.headers);
      if (cookies.length > 0) {
        res.setHeader('set-cookie', cookies);
      }
    }

    if (method === 'HEAD') {
      res.end();
      return;
    }

    const payload = Buffer.from(await upstreamResponse.arrayBuffer());
    res.send(payload);
  } catch (err) {
    console.error(`Firebase Auth helper proxy failed for ${req.originalUrl}:`, err);
    res.status(502).type('text/plain').send('Upstream Firebase Auth helper proxy error.');
  }
}

async function startServer(): Promise<void> {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', true);

  // CRITICAL: Reverse-proxy /__/auth/* BEFORE Vite middleware, static assets, or SPA fallback.
  app.use(
    '/__/auth',
    express.raw({ type: '*/*', limit: '256kb' }),
    (req: Request, res: Response) => {
      void proxyFirebaseAuthHelper(req, res);
    }
  );

  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const ngAllowedHosts = (process.env.NG_ALLOWED_HOSTS || '')
      .split(',')
      .map((host) => host.trim())
      .filter(Boolean);
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        ...(ngAllowedHosts.length > 0 ? { allowedHosts: ngAllowedHosts } : {}),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');

    app.use(express.static(distDir, { index: false }));

    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/__/auth/') || req.path === '/__/auth' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  httpServer.listen(PORT, HOST, () => {
    console.log(
      `Server listening on http://${HOST}:${PORT} (mode=${isProduction ? 'production' : 'development'}, authProxy=${UPSTREAM_AUTH_ORIGIN})`
    );
  });
}

void startServer();
