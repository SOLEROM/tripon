/**
 * UUID v4 that also works in insecure contexts (plain-http LAN origins,
 * e.g. run.sh --dev viewed from another device): crypto.randomUUID exists
 * only in secure contexts, but crypto.getRandomValues is always available.
 */
export function randomId(): string {
  const c = crypto as Crypto & { randomUUID?: () => string }
  if (c.randomUUID) return c.randomUUID()
  const bytes = c.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40 // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80 // variant 10xx
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
  return (
    hex.slice(0, 4).join('') +
    '-' +
    hex.slice(4, 6).join('') +
    '-' +
    hex.slice(6, 8).join('') +
    '-' +
    hex.slice(8, 10).join('') +
    '-' +
    hex.slice(10).join('')
  )
}
