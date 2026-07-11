import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { DEFAULT_TRIP, resolveTripDir } from './tools/tripDir'
import { tripDevPlugin } from './tools/vite-trip-plugin'

// .env holds optional deploy config (SYNC_PORT/ONBOARD_PORT, …). run.sh
// exports it already; loading it here too keeps a direct `npm run build-trip`
// from baking the wrong ports. Variables already in the environment win.
try {
  process.loadEnvFile(resolve(__dirname, '.env'))
} catch {
  // no .env — defaults apply
}

// One compiled PWA per trip: tools/build-trip.ts injects the trip's name/id
// via env so the manifest is trip-specific (chat0 §12). Dev mode uses a
// generic dev identity and serves the resolved trip package live via
// tripDevPlugin (demo1 at the repo root, or data/$TRIP for a real trip).
const tripName = process.env.TRIP ?? DEFAULT_TRIP
const manifestName = process.env.TRIP_NAME ?? 'TripOn (dev)'

// Real PWA installs need a secure origin; run.sh sets TRIPON_HTTPS=1 when
// `./run.sh --https-setup` has produced certs/. Gated on the env var (not on
// certs/ existing) so the Playwright webServer stays plain-HTTP localhost.
const https =
  process.env.TRIPON_HTTPS === '1'
    ? {
        cert: readFileSync(resolve(__dirname, 'certs/cert.pem')),
        key: readFileSync(resolve(__dirname, 'certs/key.pem')),
      }
    : undefined
const shortName =
  process.env.TRIP_SHORT_NAME ??
  (manifestName.length > 12 ? manifestName.slice(0, 12) : manifestName)

export default defineConfig({
  root: 'app',
  publicDir: 'public',
  // One env var (SYNC_PORT, usually via .env → run.sh) moves both sides of
  // the relay: server.mjs binds it, this bake tells the app where to call.
  // ONBOARD_PORT likewise, for the install panel's setup-page link.
  define: {
    'import.meta.env.VITE_SYNC_PORT': JSON.stringify(
      process.env.SYNC_PORT ?? '',
    ),
    'import.meta.env.VITE_ONBOARD_PORT': JSON.stringify(
      process.env.ONBOARD_PORT ?? '',
    ),
  },
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
  },
  server: { host: true, https },
  preview: { host: true, https },
  plugins: [
    react(),
    tripDevPlugin(resolveTripDir(__dirname, tripName)),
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
        background_color: '#f6efe3',
        theme_color: '#f6efe3',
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
          '**/*.{js,css,html,svg,png,jpg,jpeg,webp,gif,ico,json,pdf,doc,docx,xls,xlsx,ods,odt,rtf,csv,webmanifest,txt,woff2,yaml}',
        ],
        maximumFileSizeToCacheInBytes: 30 * 1024 * 1024,
        navigateFallback: 'index.html',
      },
      devOptions: { enabled: false },
    }),
  ],
})
