import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { tripDevPlugin } from './tools/vite-trip-plugin'

// One compiled PWA per trip: tools/build-trip.ts injects the trip's name/id
// via env so the manifest is trip-specific (chat0 §12). Dev mode uses a
// generic dev identity and serves data/$TRIP live via tripDevPlugin.
const tripName = process.env.TRIP ?? 'thailand-family-2026'
const manifestName = process.env.TRIP_NAME ?? 'TripOn (dev)'
const shortName =
  process.env.TRIP_SHORT_NAME ??
  (manifestName.length > 12 ? manifestName.slice(0, 12) : manifestName)

export default defineConfig({
  root: 'app',
  publicDir: 'public',
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
  },
  server: { host: true },
  preview: { host: true },
  plugins: [
    react(),
    tripDevPlugin(resolve(__dirname, 'data', tripName)),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon-192.png', 'icons/icon-512.png', 'favicon.svg'],
      manifest: {
        name: manifestName,
        short_name: shortName,
        description: 'Offline family trip helper',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        background_color: '#10141f',
        theme_color: '#10141f',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        // precache the whole trip package (trip.json, documents, tickets,
        // maps, images) so the app works in airplane mode
        globPatterns: [
          '**/*.{js,css,html,svg,png,jpg,jpeg,webp,gif,ico,json,pdf,webmanifest,txt}',
        ],
        maximumFileSizeToCacheInBytes: 30 * 1024 * 1024,
        navigateFallback: 'index.html',
      },
      devOptions: { enabled: false },
    }),
  ],
})
