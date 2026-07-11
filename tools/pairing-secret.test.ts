import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'yaml'
import { afterEach, describe, expect, it } from 'vitest'
import { pairingSchema } from '../app/src/schema/trip'
import { ensurePairingSecret } from './pairing-secret'

describe('ensurePairingSecret', () => {
  let dir: string | null = null
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = null
  })

  const makePackage = (yaml: string): string => {
    dir = mkdtempSync(join(tmpdir(), 'tripon-pairing-'))
    writeFileSync(join(dir, 'trip.yaml'), yaml)
    return dir
  }

  it('appends a schema-valid pairing section once, then leaves it alone', () => {
    const pkg = makePackage('trip:\n  id: t1\n')
    expect(ensurePairingSecret(pkg)).toBe('created')

    const raw = parse(readFileSync(join(pkg, 'trip.yaml'), 'utf8')) as {
      trip: { id: string }
      pairing: unknown
    }
    expect(raw.trip.id).toBe('t1') // existing content untouched
    expect(pairingSchema.safeParse(raw.pairing).success).toBe(true)

    // second build: idempotent, the committed secret survives
    expect(ensurePairingSecret(pkg)).toBe('exists')
    const again = parse(readFileSync(join(pkg, 'trip.yaml'), 'utf8')) as {
      pairing: { secret: string }
    }
    expect(again.pairing).toEqual(raw.pairing)
  })

  it('appends cleanly to a file without a trailing newline', () => {
    const pkg = makePackage('trip:\n  id: t1')
    expect(ensurePairingSecret(pkg)).toBe('created')
    const raw = parse(readFileSync(join(pkg, 'trip.yaml'), 'utf8')) as {
      pairing: unknown
    }
    expect(pairingSchema.safeParse(raw.pairing).success).toBe(true)
  })

  it('respects a hand-authored pairing section', () => {
    const pkg = makePackage('pairing:\n  secret: my-own-secret-my-own-secret\n')
    expect(ensurePairingSecret(pkg)).toBe('exists')
  })

  it('generates a distinct secret per package', () => {
    const a = makePackage('trip:\n  id: a\n')
    ensurePairingSecret(a)
    const secretA = (
      parse(readFileSync(join(a, 'trip.yaml'), 'utf8')) as {
        pairing: { secret: string }
      }
    ).pairing.secret
    rmSync(a, { recursive: true, force: true })

    const b = makePackage('trip:\n  id: b\n')
    ensurePairingSecret(b)
    const secretB = (
      parse(readFileSync(join(b, 'trip.yaml'), 'utf8')) as {
        pairing: { secret: string }
      }
    ).pairing.secret
    expect(secretB).not.toBe(secretA)
  })

  it('leaves missing or unparseable trip.yaml for the compiler to report', () => {
    dir = mkdtempSync(join(tmpdir(), 'tripon-pairing-'))
    expect(ensurePairingSecret(dir)).toBe('exists')
    writeFileSync(join(dir, 'trip.yaml'), 'trip: [unclosed')
    expect(ensurePairingSecret(dir)).toBe('exists')
    expect(readFileSync(join(dir, 'trip.yaml'), 'utf8')).toBe('trip: [unclosed')
  })
})
