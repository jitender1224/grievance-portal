import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { Router, type Response } from 'express';
import { buildOpenApi } from '../docs/openapi.js';

/** Strict CSP for the docs page only (plan 05 K4): no inline scripts; inline styles are needed by Swagger UI. */
export const DOCS_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/** The only files served from swagger-ui-dist (no directory listing, no path input reaches the filesystem). */
const ASSETS: Record<string, string> = {
  'swagger-ui-bundle.js': 'application/javascript; charset=utf-8',
  'swagger-ui-standalone-preset.js': 'application/javascript; charset=utf-8',
  'swagger-ui.css': 'text/css; charset=utf-8',
  'favicon-32x32.png': 'image/png',
};

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Grievance Portal API (development)</title>
    <link rel="stylesheet" href="/api/docs/swagger-ui.css" />
    <link rel="icon" href="/api/docs/favicon-32x32.png" />
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="/api/docs/swagger-ui-bundle.js"></script>
    <script src="/api/docs/swagger-ui-standalone-preset.js"></script>
    <script src="/api/docs/init.js"></script>
  </body>
</html>
`;

/** "Try it out" with the browser session: same-origin cookies, plus a CSRF header on unsafe methods (plan 05 K5). */
const INIT = `'use strict';
(function () {
  var csrf = null;
  function token() {
    if (csrf) return Promise.resolve(csrf);
    return fetch('/api/auth/csrf', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (r) { return r.json(); })
      .then(function (b) { csrf = b.csrfToken; return csrf; });
  }
  window.addEventListener('load', function () {
    window.ui = SwaggerUIBundle({
      url: '/api/docs/openapi.json',
      dom_id: '#swagger-ui',
      deepLinking: true,
      withCredentials: true,
      presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
      layout: 'StandaloneLayout',
      requestInterceptor: function (req) {
        var m = (req.method || 'GET').toUpperCase();
        if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return req;
        return token().then(function (t) { req.headers['X-CSRF-Token'] = t; return req; });
      },
      responseInterceptor: function (res) {
        // The CSRF token is bound to the session: fetch a new one after the session changes.
        if (/\\/api\\/auth\\/(login|logout|refresh|password\\/(change|reset))$/.test(res.url || '')) csrf = null;
        return res;
      },
    });
  });
})();
`;

/**
 * /api/docs - Swagger UI and the OpenAPI document. Mounted only in development (plan 05 K1); swagger-ui-dist is a
 * devDependency resolved here, so production installs never need it.
 */
export function docsRouter(): Router {
  const require = createRequire(import.meta.url);
  const dist = (require('swagger-ui-dist') as { getAbsoluteFSPath: () => string }).getAbsoluteFSPath();
  const files = new Map(Object.entries(ASSETS).map(([name, type]) => [name, { type, body: readFileSync(join(dist, name)) }]));
  const spec = JSON.stringify(buildOpenApi());
  const noStore = (res: Response) => res.setHeader('Cache-Control', 'no-store');

  const router = Router();
  router.get('/', (req, res) => {
    if (!req.originalUrl.split('?')[0]!.endsWith('/')) return res.redirect(301, '/api/docs/');
    noStore(res);
    res.setHeader('Content-Security-Policy', DOCS_CSP);
    res.type('html').send(PAGE);
  });
  router.get('/openapi.json', (_req, res) => {
    noStore(res);
    res.type('application/json').send(spec);
  });
  router.get('/init.js', (_req, res) => {
    noStore(res);
    res.type('application/javascript').send(INIT);
  });
  router.get('/:asset', (req, res, next) => {
    const file = files.get(String(req.params.asset));
    if (!file) return next(); // falls through to the API's 404
    res.setHeader('Cache-Control', 'no-cache');
    res.type(file.type).send(file.body);
  });
  return router;
}
