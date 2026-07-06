import { deflateSync, crc32 } from 'node:zlib'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import QRCode from 'qrcode'

/**
 * One-shot generator for binary fixture assets that can't live in source:
 * app icons (PNG), the sample flight QR ticket (PNG), the sample hotel
 * confirmation (PDF) and a sample static map image (SVG).
 * Idempotent — safe to re-run.
 */

const repoRoot = resolve(import.meta.dirname, '..')

// The trip package dir is derived from a param, never hardcoded: default demo1
// (committed template at the repo root), or --trip=<name>/TRIP for a real trip
// under data/<name> (data/ is gitignored). Mirrors tools/tripDir.ts, which the
// tsx-run tools import — this generator is plain .mjs so it can't import it.
const tripName =
  process.argv
    .slice(2)
    .map((a) => a.match(/^(?:--)?trip=(.+)$/)?.[1])
    .find(Boolean) ??
  process.env.TRIP ??
  'demo1'
const inData = join(repoRoot, 'data', tripName)
const tripDir = existsSync(inData) ? inData : join(repoRoot, tripName)

function write(path, data) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, data)
  console.log(`wrote ${path}`)
}

// ---------- minimal PNG encoder (solid shapes, no deps) ----------

function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])) >>> 0)
  return Buffer.concat([len, typeBuf, data, crcBuf])
}

/** pixelFn(x01, y01) → [r,g,b,a] with coords normalized to 0..1 */
function encodePng(size, pixelFn) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1))
  let off = 0
  for (let y = 0; y < size; y++) {
    raw[off++] = 0 // filter: none
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixelFn(x / size, y / size)
      raw[off++] = r
      raw[off++] = g
      raw[off++] = b
      raw[off++] = a
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

/** App icon: sky→indigo gradient with a white map pin. */
function iconPixel(x, y) {
  const top = [56, 132, 255]
  const bottom = [30, 27, 75]
  const r = Math.round(top[0] + (bottom[0] - top[0]) * y)
  const g = Math.round(top[1] + (bottom[1] - top[1]) * y)
  const b = Math.round(top[2] + (bottom[2] - top[2]) * y)

  const cx = 0.5
  const cy = 0.4
  const rad = 0.2
  const dx = x - cx
  const dy = y - cy
  const inHead = dx * dx + dy * dy <= rad * rad
  const tipY = 0.82
  const inTail =
    y > cy && y <= tipY && Math.abs(dx) <= rad * (1 - (y - cy) / (tipY - cy))
  const inHole = dx * dx + dy * dy <= 0.07 * 0.07
  if ((inHead || inTail) && !inHole) return [255, 255, 255, 255]
  return [r, g, b, 255]
}

write(join(repoRoot, 'app/public/icons/icon-192.png'), encodePng(192, iconPixel))
write(join(repoRoot, 'app/public/icons/icon-512.png'), encodePng(512, iconPixel))

// ---------- favicon (SVG) ----------

write(
  join(repoRoot, 'app/public/favicon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#3884ff"/><stop offset="1" stop-color="#1e1b4b"/>
  </linearGradient></defs>
  <rect width="100" height="100" rx="22" fill="url(#g)"/>
  <circle cx="50" cy="40" r="20" fill="#fff"/>
  <path d="M30 40 L50 82 L70 40 Z" fill="#fff"/>
  <circle cx="50" cy="40" r="7" fill="#1e1b4b"/>
</svg>
`,
)

// ---------- sample flight QR ticket (PNG via qrcode) ----------

mkdirSync(join(tripDir, 'tickets'), { recursive: true })
await QRCode.toFile(
  join(tripDir, 'tickets/flight-tlv-bkk-qr.png'),
  'M1COHEN/FAMILY  TLV-BKK LY081 04AUG26 SEAT 23A-23D GRP4',
  { type: 'png', width: 640, margin: 2 },
)
console.log(`wrote ${join(tripDir, 'tickets/flight-tlv-bkk-qr.png')}`)

// ---------- sample hotel confirmation (hand-built minimal PDF) ----------

function buildPdf(lines) {
  const content = [
    'BT /F1 16 Tf 50 780 Td',
    ...lines.map((l, i) =>
      i === 0 ? `(${l}) Tj` : `0 -24 Td (${l}) Tj`,
    ),
    'ET',
  ].join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = []
  objects.forEach((obj, i) => {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`
  })
  const xrefStart = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

write(
  join(tripDir, 'documents/hotel-bangkok-confirmation.pdf'),
  buildPdf([
    'RIVA SURYA BANGKOK - BOOKING CONFIRMATION',
    '',
    'Confirmation: RSB-88412',
    'Guests: Cohen family, 2 adults + 2 children',
    'Room: Family Suite, river view',
    'Check-in:  Tue 04 Aug 2026, from 14:00',
    'Check-out: Fri 07 Aug 2026, until 12:00',
    'Address: 23 Phra Arthit Road, Bangkok',
    'Breakfast included. Late arrival noted (night flight).',
  ]),
)

// ---------- sample static map image (SVG, decision #8) ----------

write(
  join(tripDir, 'maps/bkk-airport-arrivals-map.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500" font-family="sans-serif">
  <rect width="800" height="500" fill="#eef2f7"/>
  <text x="24" y="40" font-size="26" fill="#111">Suvarnabhumi (BKK) - Arrivals, Level 2</text>
  <rect x="40" y="80" width="720" height="300" rx="12" fill="#dbe6f4" stroke="#9db4d0"/>
  <rect x="70" y="110" width="180" height="80" fill="#ffffff" stroke="#9db4d0"/>
  <text x="85" y="155" font-size="18" fill="#333">Passport control</text>
  <rect x="300" y="110" width="180" height="80" fill="#ffffff" stroke="#9db4d0"/>
  <text x="325" y="155" font-size="18" fill="#333">Baggage belts</text>
  <rect x="530" y="110" width="200" height="80" fill="#fff4d6" stroke="#d0b46a"/>
  <text x="545" y="145" font-size="18" fill="#333">Meeting point /</text>
  <text x="545" y="168" font-size="18" fill="#333">hotel taxi desk</text>
  <path d="M160 190 L160 260 L390 260 L390 190 M390 260 L630 260 L630 190"
        fill="none" stroke="#e11d48" stroke-width="5" stroke-dasharray="12 8"/>
  <text x="60" y="420" font-size="18" fill="#555">Exit B is closest to the taxi stand. Family with stroller: use lift next to belt 12.</text>
  <text x="60" y="450" font-size="18" fill="#888">Static map screenshot - works offline</text>
</svg>
`,
)

console.log('fixture assets generated')
