import tailwindcss from '@tailwindcss/vite';
import { fileRoutes } from 'filesystem-routing/vite';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import solid from '@solidjs/vite-plugin';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiProxyTarget = env.VITE_API_PROXY_TARGET?.trim();

  return {
    resolve: {
      alias: {
        '~': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    // Turnkey client mode: no index.html and no mount file — the plugin generates
    // the entries around src/App.jsx (wrapped in src/Document.jsx) and `vite build`
    // prerenders the shell into a purely static dist/client.
    plugins: [
      // `extensions` makes @solidjs/vite-plugin also compile the `?pick=` route
      // modules the fileRoutes plugin emits (their ids end in a query string).
      solid({ start: true, extensions: ['.jsx', '.tsx'], diagnostics: true }), // add `ssr: true` for streaming SSR
      fileRoutes({ types: true }),
      tailwindcss(),
    ],
    server: {
      port: 3000,
      ...(apiProxyTarget
        ? {
            proxy: {
              '/api': {
                target: apiProxyTarget,
                changeOrigin: true,
                secure: true,
              },
              '/health': {
                target: apiProxyTarget,
                changeOrigin: true,
                secure: true,
              },
            },
          }
        : {}),
    },
    test: {
      environment: 'jsdom',
      globals: false,
      setupFiles: ['./vitest-setup.js'],
      exclude: ['**/node_modules/**', '**/dist/**', '**/e2e/**'],
    },
    build: {
      target: 'esnext',
      assetsInlineLimit: 0,
    },
  };
});
