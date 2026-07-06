import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import {
  compileTripDir,
  readHeroManifest,
  HERO_MANIFEST_FILE,
  type HeroManifest,
} from './compile'
import { DEFAULT_TRIP, resolveTripDir } from './tripDir'

/**
 * Hero-photo fetcher for a trip package (runs with the map fetch inside the
 * compile step). Downloads one scenic photo of the trip's `destination` into
 * data/<trip>/images/hero.<ext> — the home screen's hero card renders it
 * behind the "Trip starts in N days" heading. Idempotent and best-effort
 * like the basemap: the artifact is committed with the package, an offline
 * rebuild reuses it, and any network trouble keeps whatever already exists.
 *
 *   npm run fetch-hero -- --trip=<name> [--force] [--query="…"]
 *
 * Photo lookup chain (all Wikimedia — no API keys):
 *   Wikipedia page for the destination → its Wikidata item → the item's
 *   illustrative image (P18) when it is a real photo, else the Wikivoyage
 *   page banner (P948, a wide scenic strip) → a ~1920px thumb from
 *   Wikimedia Commons, plus artist/license for the credit line.
 * The manifest (images/hero.json) records what was fetched; the compiler
 * bakes it into trip.json unless trip.yaml sets its own heroImage.
 */

export const HERO_IMAGE_BASE = 'images/hero'

/** The article's illustrative image (P18) crops best into the hero card —
 *  but only when it is a real photo (see isScenicName); the 7:1 Wikivoyage
 *  banner (P948) is the fallback. */
const WIKIDATA_IMAGE_PROPS = ['P18', 'P948'] as const

/** Whether a Wikidata-claimed image sounds like scenery rather than the
 *  flags, locator maps, satellite shots and emblems many country items
 *  carry as their P18. */
export function isScenicName(fileName: string): boolean {
  if (/\.svg$/i.test(fileName)) return false
  return !/satellite|locator|\bmaps?\b|flag|coat of arms|montage|collage|emblem|insignia|seal of/i.test(
    fileName,
  )
}

const USER_AGENT = 'TripOn-build/0.1 (self-hosted offline family trip PWA)'
const FETCH_TIMEOUT_MS = 15_000
const THUMB_WIDTH = 1920

type Logger = (message: string) => void

export type HeroResult =
  | { status: 'no-destination' }
  | { status: 'explicit'; heroImage: string }
  | { status: 'up-to-date'; manifest: HeroManifest }
  | { status: 'written'; manifest: HeroManifest }
  | { status: 'not-found'; query: string }
  | { status: 'offline' }

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    return await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetchWithTimeout(url)
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
  return res.json()
}

// ---------- Wikimedia lookups ----------

interface WikiPage {
  pageprops?: { wikibase_item?: string }
  imageinfo?: {
    thumburl?: string
    url?: string
    descriptionshorturl?: string
    extmetadata?: Record<string, { value?: string }>
  }[]
}

/** The single page of a MediaWiki `action=query` response, if any. */
function firstPage(raw: unknown): WikiPage | null {
  const pages = (raw as { query?: { pages?: Record<string, WikiPage> } })
    ?.query?.pages
  const page = pages ? Object.values(pages)[0] : undefined
  return page ?? null
}

/** Wikidata item id (Q…) of the destination's Wikipedia article. */
async function wikidataItemOf(query: string): Promise<string | null> {
  const raw = await fetchJson(
    `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(query)}&prop=pageprops&redirects=1&format=json`,
  )
  return firstPage(raw)?.pageprops?.wikibase_item ?? null
}

/** First image filename claimed on the Wikidata item for the given property. */
async function claimedImageOf(
  entity: string,
  property: string,
): Promise<string | null> {
  const raw = await fetchJson(
    `https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${entity}&property=${property}&format=json`,
  )
  const claims = (
    raw as {
      claims?: Record<
        string,
        { mainsnak?: { datavalue?: { value?: unknown } } }[]
      >
    }
  )?.claims
  const value = claims?.[property]?.[0]?.mainsnak?.datavalue?.value
  return typeof value === 'string' && value.length > 0 ? value : null
}

export interface CommonsImage {
  /** direct image URL (sized thumb when available) */
  imageUrl: string
  /** attribution line for the hero card, e.g. "Photo: X · CC BY 3.0 · Wikimedia Commons" */
  credit: string
  /** the photo's description page on Commons */
  pageUrl?: string
}

/** Commons extmetadata values arrive as HTML (artist links etc.) — the hero
 *  credit is plain text. */
export function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Commons artist fields are sometimes just a profile link whose text is
 *  the URL itself — shorten those to the bare user name. */
export function artistName(artist: string): string {
  if (!/^https?:\/\/\S+$/.test(artist)) return artist
  const tail = decodeURIComponent(
    artist.split('/').filter(Boolean).pop() ?? '',
  )
  return tail.replace(/^User:/, '') || artist
}

export function creditLine(artist: string, license: string): string {
  const parts = [artistName(artist), license, 'Wikimedia Commons'].filter(
    Boolean,
  )
  return `Photo: ${parts.join(' · ')}`
}

/** Sized thumb URL + attribution of a Commons file. */
async function commonsImageOf(fileName: string): Promise<CommonsImage | null> {
  const raw = await fetchJson(
    `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(`File:${fileName}`)}&prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=${THUMB_WIDTH}&format=json`,
  )
  const info = firstPage(raw)?.imageinfo?.[0]
  const imageUrl = info?.thumburl ?? info?.url
  if (!imageUrl) return null
  const meta = info?.extmetadata ?? {}
  return {
    imageUrl,
    credit: creditLine(
      stripHtml(meta.Artist?.value ?? ''),
      stripHtml(meta.LicenseShortName?.value ?? ''),
    ),
    pageUrl: info?.descriptionshorturl,
  }
}

// ---------- artifact ----------

/** images/hero.<ext> for an image URL; Commons thumbs are jpg/png/webp. */
export function heroFileFor(imageUrl: string): string {
  const path = new URL(imageUrl).pathname.toLowerCase()
  const ext = path.endsWith('.png')
    ? 'png'
    : path.endsWith('.webp')
      ? 'webp'
      : 'jpg'
  return `${HERO_IMAGE_BASE}.${ext}`
}

/** Drop hero.* siblings of the file just written (a banner that switched
 *  from jpg to png must not leave the old artifact behind). */
function pruneStaleHeroImages(tripDir: string, keep: string): void {
  const imagesDir = join(tripDir, 'images')
  if (!existsSync(imagesDir)) return
  for (const name of readdirSync(imagesDir)) {
    if (/^hero\.(jpg|png|webp)$/.test(name) && `images/${name}` !== keep) {
      rmSync(join(imagesDir, name), { force: true })
    }
  }
}

export interface HeroOptions {
  /** override the lookup text (default: trip.destination in trip.yaml) */
  query?: string
  /** refetch even when the artifact already matches the destination */
  force?: boolean
  log?: Logger
}

/** Make data/<trip>/images/hero.* match the trip's destination. Never throws
 *  for network trouble — an unreachable Wikimedia keeps the previous photo
 *  (or the app's gradient placeholder) in place. */
export async function ensureHero(
  tripDir: string,
  options: HeroOptions = {},
): Promise<HeroResult> {
  const log = options.log ?? console.log
  const trip = compileTripDir(tripDir).trip
  const existing = readHeroManifest(tripDir)

  // trip.yaml pinning its own photo turns the fetch off entirely
  if (trip.trip.heroImage && trip.trip.heroImage !== existing?.file) {
    log(
      `[fetch-hero] trip.yaml sets heroImage: ${trip.trip.heroImage} — not fetching`,
    )
    return { status: 'explicit', heroImage: trip.trip.heroImage }
  }

  const query = (options.query ?? trip.trip.destination)?.trim()
  if (!query) {
    log(
      '[fetch-hero] no trip.destination in trip.yaml — add one (e.g. "Thailand") to get a hero photo',
    )
    return { status: 'no-destination' }
  }

  if (
    !options.force &&
    existing &&
    existing.query === query &&
    existsSync(join(tripDir, existing.file))
  ) {
    log(`[fetch-hero] hero photo up to date (${existing.file}, "${query}")`)
    return { status: 'up-to-date', manifest: existing }
  }

  try {
    const entity = await wikidataItemOf(query)
    if (!entity) {
      log(
        `[fetch-hero] Wikipedia has no page for "${query}" — use the country/region's common English name`,
      )
      return { status: 'not-found', query }
    }

    let fileName: string | null = null
    for (const property of WIKIDATA_IMAGE_PROPS) {
      const claimed = await claimedImageOf(entity, property)
      if (claimed && (property !== 'P18' || isScenicName(claimed))) {
        fileName = claimed
        break
      }
    }
    const image = fileName ? await commonsImageOf(fileName) : null
    if (!fileName || !image) {
      log(`[fetch-hero] no usable photo on Wikidata for "${query}" (${entity})`)
      return { status: 'not-found', query }
    }

    const res = await fetchWithTimeout(image.imageUrl)
    if (!res.ok) throw new Error(`HTTP ${res.status} downloading the photo`)
    const bytes = Buffer.from(await res.arrayBuffer())

    const file = heroFileFor(image.imageUrl)
    mkdirSync(join(tripDir, 'images'), { recursive: true })
    writeFileSync(join(tripDir, file), bytes)
    pruneStaleHeroImages(tripDir, file)

    const manifest: HeroManifest = {
      version: 1,
      query,
      file,
      commonsFile: `File:${fileName}`,
      credit: image.credit,
      pageUrl: image.pageUrl,
    }
    writeFileSync(
      join(tripDir, HERO_MANIFEST_FILE),
      JSON.stringify(manifest, null, 2) + '\n',
    )
    log(
      `[fetch-hero] wrote ${file} (${Math.round(bytes.length / 1024)} kB, ${manifest.commonsFile}) — commit images/ with the package`,
    )
    return { status: 'written', manifest }
  } catch (e) {
    log(
      `[fetch-hero] could not fetch a hero photo (${(e as Error).message}) — keeping what the package has`,
    )
    return { status: 'offline' }
  }
}

// ---------- CLI ----------

const isCliRun = process.argv[1]?.endsWith('fetch-hero.ts')

if (isCliRun) {
  const argv = process.argv.slice(2)
  const tripName =
    argv.map((a) => a.match(/^(?:--)?trip=(.+)$/)?.[1]).find(Boolean) ??
    process.env.TRIP ??
    DEFAULT_TRIP
  if (!/^[a-z0-9][a-z0-9-]*$/.test(tripName)) {
    console.error(`[fetch-hero] invalid trip name "${tripName}"`)
    process.exit(1)
  }
  const tripDir = resolveTripDir(join(import.meta.dirname, '..'), tripName)
  if (!existsSync(tripDir)) {
    console.error(
      `[fetch-hero] no trip package "${tripName}" (data/${tripName} or ${tripName})`,
    )
    process.exit(1)
  }
  const query = argv
    .map((a) => a.match(/^--query=(.+)$/)?.[1])
    .find(Boolean)

  try {
    const result = await ensureHero(tripDir, {
      query,
      force: argv.includes('--force'),
    })
    if (
      (result.status === 'offline' || result.status === 'not-found') &&
      readHeroManifest(tripDir) === null
    ) {
      process.exit(1)
    }
  } catch (e) {
    console.error(`[fetch-hero] failed: ${(e as Error).message}`)
    process.exit(1)
  }
}
