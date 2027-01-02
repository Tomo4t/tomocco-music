import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// (TEST_RELAY: the tests have a relay of their own, on the same machine)
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src tmlocal: 'self' https: data: blob:; connect-src 'self' https://lrclib.net wss://*.workers.dev" +
  (process.env.TEST_RELAY ? ' ' + process.env.TEST_RELAY : '') +
  "; font-src 'self' data:; media-src tmlocal: 'self'; object-src 'none'";

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'csp',
      apply: 'build',
      transformIndexHtml: (html) => html.replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
    },
  ],
  server: { port: 5173, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true, target: 'chrome120' },
});
