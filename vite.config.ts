import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

// The version the player sees comes from package.json, and each build stamps a
// different id. version.json sits next to the bundle, so a tab that has been
// open since the last deploy can ask whether a newer one is live.
const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8'));
const BUILD_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export default defineConfig(() => {
  return {
    define: {
      __APP_VERSION__: JSON.stringify(String(pkg.version)),
      __BUILD_ID__: JSON.stringify(BUILD_ID),
    },
    plugins: [react(), tailwindcss(), {
      name: 'stamp-version',
      // The version and the build id go into the HTML head. A tab that has
      // been open since the last deploy re-reads that page and learns both,
      // without a separate file for the CDN to cache behind our back.
      transformIndexHtml(html: string) {
        return html.replace(
          '</head>',
          `<meta name="app-version" content="${pkg.version}">\n`
          + `    <meta name="app-build" content="${BUILD_ID}">\n  </head>`,
        );
      },
    }, VitePWA({
      registerType: 'autoUpdate',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      manifest: {
        name: 'ODESA ГРА',
        short_name: 'ODESA ГРА',
        description: 'Грайте за Одесу',
        start_url: '/',
        display: 'standalone',
        background_color: '#0a0a0c',
        theme_color: '#0a0a0c',
        icons: [
          {src: '/dist/icons/icon-192.svg', sizes: '192x192', type: 'image/svg+xml'},
          {src: '/dist/icons/icon-512.svg', sizes: '512x512', type: 'image/svg+xml'},
          // TODO: replace these auto-generated PNGs with proper designed icons
          {src: '/dist/icons/icon-192.png', sizes: '192x192', type: 'image/png'},
          {src: '/dist/icons/icon-512.png', sizes: '512x512', type: 'image/png'},
          {src: '/dist/icons/icon-152.png', sizes: '152x152', type: 'image/png'},
          {src: '/dist/icons/icon-167.png', sizes: '167x167', type: 'image/png'},
          {src: '/dist/icons/icon-180.png', sizes: '180x180', type: 'image/png'},
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,mp3}', 'games/drones/audio/*.ogg'],
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
      },
    })],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
      dedupe: ['react', 'react-dom'],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      proxy: {
        '/api': 'http://localhost:3000',
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('pixi.js')) return 'vendor-pixi';
            if (id.includes('firebase/')) return 'vendor-firebase';
            if (id.includes('recharts')) return 'vendor-recharts';
            if (id.includes('motion')) return 'vendor-motion';
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'vendor-react';
          },
        },
      },
      chunkSizeWarningLimit: 500,
    },
  };
});
