import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchUploadInfo, relayUrlFor, uploadDocument } from './syncClient'

describe('relayUrlFor', () => {
  it('uses a plain-http relay for an http page', () => {
    expect(relayUrlFor('http:', '192.168.1.20', null)).toBe(
      'http://192.168.1.20:8787',
    )
  })

  it('uses an https relay for an https page (mixed content is blocked)', () => {
    expect(relayUrlFor('https:', '192.168.1.20', null)).toBe(
      'https://192.168.1.20:8787',
    )
  })

  it('prefers an explicit ?relay= override verbatim', () => {
    expect(relayUrlFor('https:', 'ignored', 'http://other-host:9999')).toBe(
      'http://other-host:9999',
    )
  })

  it('falls back to http for non-web protocols', () => {
    expect(relayUrlFor('file:', 'localhost', null)).toBe(
      'http://localhost:8787',
    )
  })

  it('honours a non-default relay port (SYNC_PORT baked as VITE_SYNC_PORT)', () => {
    expect(relayUrlFor('https:', '192.168.1.20', null, 8788)).toBe(
      'https://192.168.1.20:8788',
    )
  })
})

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchUploadInfo', () => {
  it('reads enabled + folder from the relay', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ enabled: true, folder: '/srv/trip/documents' }))
    vi.stubGlobal('fetch', fetchMock)

    const info = await fetchUploadInfo('http://relay:8787/', 'my-trip')
    expect(info).toEqual({ enabled: true, folder: '/srv/trip/documents' })
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://relay:8787/upload-info?trip=my-trip',
    )
  })

  it('treats a malformed body as disabled with no folder', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ what: 1 })))
    const info = await fetchUploadInfo('http://relay:8787', 'my-trip')
    expect(info).toEqual({ enabled: false, folder: null })
  })

  it('throws on a non-OK response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, 401)))
    await expect(fetchUploadInfo('http://relay:8787', 'my-trip')).rejects.toThrow(
      'HTTP 401',
    )
  })
})

describe('uploadDocument', () => {
  it('POSTs the file with an encoded name and bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ ok: true, savedAs: 'קבלה.pdf', folder: '/srv/trip/documents' }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const file = new File(['%PDF-1.4'], 'קבלה.pdf', { type: 'application/pdf' })
    const out = await uploadDocument('http://relay:8787', 'my-trip', file, 's3cret')
    expect(out).toEqual({ savedAs: 'קבלה.pdf', folder: '/srv/trip/documents' })

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(
      `http://relay:8787/upload?trip=my-trip&name=${encodeURIComponent('קבלה.pdf')}`,
    )
    expect(init.method).toBe('POST')
    expect(init.body).toBe(file)
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer s3cret')
  })

  it('throws when the relay rejects the upload', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, 403)))
    const file = new File(['x'], 'a.txt')
    await expect(
      uploadDocument('http://relay:8787', 'my-trip', file),
    ).rejects.toThrow('HTTP 403')
  })

  it('throws on a malformed success body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ ok: true })))
    const file = new File(['x'], 'a.txt')
    await expect(
      uploadDocument('http://relay:8787', 'my-trip', file),
    ).rejects.toThrow('malformed relay response')
  })
})
