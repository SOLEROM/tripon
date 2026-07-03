import { createReadStream, existsSync, statSync } from 'node:fs'
import { join, normalize, resolve } from 'node:path'
import type { Plugin } from 'vite'
import { compileTripDir, TripCompileError } from './compile'

/**
 * Dev-mode trip data (stage 0 `run.sh --dev`): serves /trip/trip.json compiled
 * on-the-fly from data/<trip>/trip.yaml (parse → Zod validate → JSON) and the
 * package's asset folders as static files. Edits to trip.yaml hot-reload the
 * page. In production builds this plugin is inert — tools/build-trip.ts bakes
 * the same files into app/public/trip/ instead.
 */

const CONTENT_TYPES: Record<string, string> = {
  '.json': 'application/json',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.txt': 'text/plain; charset=utf-8',
}

export function tripDevPlugin(tripDir: string): Plugin {
  const root = resolve(tripDir)
  return {
    name: 'tripon-trip-data',
    apply: 'serve',
    configureServer(server) {
      server.watcher.add(join(root, 'trip.yaml'))
      server.watcher.on('change', (file) => {
        if (resolve(file) === join(root, 'trip.yaml')) {
          server.config.logger.info('trip.yaml changed — reloading')
          server.ws.send({ type: 'full-reload' })
        }
      })

      server.middlewares.use('/trip', (req, res, next) => {
        const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0])

        if (urlPath === '/trip.json' || urlPath === '/' || urlPath === '') {
          try {
            const { trip } = compileTripDir(root)
            res.setHeader('Content-Type', 'application/json')
            res.setHeader('Cache-Control', 'no-store')
            res.end(JSON.stringify(trip))
          } catch (e) {
            const message =
              e instanceof TripCompileError ? e.message : String(e)
            server.config.logger.error(`[trip-data] ${message}`)
            res.statusCode = 500
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: message }))
          }
          return
        }

        // static package assets: /trip/documents/x.pdf → data/<trip>/documents/x.pdf
        const filePath = normalize(join(root, urlPath))
        if (!filePath.startsWith(root + '/')) {
          res.statusCode = 403
          res.end('forbidden')
          return
        }
        if (!existsSync(filePath) || !statSync(filePath).isFile()) {
          next()
          return
        }
        const ext = filePath.slice(filePath.lastIndexOf('.')).toLowerCase()
        res.setHeader(
          'Content-Type',
          CONTENT_TYPES[ext] ?? 'application/octet-stream',
        )
        createReadStream(filePath).pipe(res)
      })
    },
  }
}
