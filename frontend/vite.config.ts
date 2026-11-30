import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';

/**
 * Strict CSP for the production page (S3, S4; security-audit vector 7). Injected only into `vite build` output, because
 * the dev server needs an inline React-refresh script. No inline scripts or styles exist in the build.
 * frame-ancestors cannot be set from a meta tag: the hosting layer must also send it as a header.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function productionCsp(): Plugin {
  return {
    name: 'production-csp',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
  };
}

/**
 * Dev and preview serve over HTTPS with the backend's self-signed cert (plan 04 J8), so the Secure auth cookies work, and
 * proxy /api to the backend so the cookies stay first-party. Production serves the build from the API's origin.
 */
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const keyPath = process.env.WEB_HTTPS_KEY ?? here('../backend/certs/localhost-key.pem');
const certPath = process.env.WEB_HTTPS_CERT ?? here('../backend/certs/localhost.pem');
const https = existsSync(keyPath) && existsSync(certPath) ? { key: readFileSync(keyPath), cert: readFileSync(certPath) } : undefined;
const proxy = { '/api': { target: process.env.API_TARGET ?? 'https://localhost:8443', secure: false } };

export default defineConfig({
  plugins: [react(), productionCsp()],
  resolve: { alias: { '@grievance/shared': here('../shared/src/index.ts') } },
  define: { __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)) },
  server: { port: Number(process.env.WEB_PORT ?? 5173), strictPort: true, https, proxy },
  preview: { port: Number(process.env.WEB_PORT ?? 4173), strictPort: true, https, proxy },
  build: { target: 'es2020', sourcemap: false },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['./test/setup.ts'],
    css: false,
  },
});
