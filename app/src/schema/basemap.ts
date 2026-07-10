import { z } from 'zod'

/**
 * Schema of the destination-map artifact (`maps/basemap/map.json`) that the
 * compile step generates into a trip package. The app fetches it at boot,
 * lays the pre-downloaded tiles out as a grid and projects activity markers
 * onto it at runtime — no network, the whole basemap is precached like every
 * other package asset.
 */

export const BASEMAP_VERSION = 1

export const basemapSchema = z
  .object({
    version: z.literal(BASEMAP_VERSION),
    /** single Web Mercator zoom level all tiles were fetched at */
    zoom: z.number().int().min(0).max(19),
    /** tile edge in px (OSM standard 256) */
    tileSize: z.number().int().positive(),
    /** inclusive tile-index range of the grid: tiles/<zoom>/<x>/<y>.<ext> */
    minX: z.number().int().min(0),
    maxX: z.number().int().min(0),
    minY: z.number().int().min(0),
    maxY: z.number().int().min(0),
    /** shown on the map — required by the tile provider's license */
    attribution: z.string(),
    /** which tile provider generated the artifact (absent in pre-satellite
     *  artifacts, where `placeholder` was the only distinction) */
    source: z.enum(['osm', 'street', 'satellite', 'placeholder']).optional(),
    /** tile file extension — satellite imagery comes as JPEG, the rest PNG */
    ext: z.enum(['png', 'jpg']).default('png'),
    /** true when the tiles are generated offline placeholders, not fetched */
    placeholder: z.boolean().default(false),
  })
  .refine((m) => m.maxX >= m.minX && m.maxY >= m.minY, {
    message: 'tile range is empty',
  })

export type Basemap = z.infer<typeof basemapSchema>
