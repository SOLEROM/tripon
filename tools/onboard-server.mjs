import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'

/**
 * TripOn phone-onboarding helper. Serves the mkcert root CA plus a one-page
 * install guide so each family phone can start trusting the HTTPS app.
 *
 *   node tools/onboard-server.mjs --ca=certs/rootCA.pem \
 *     --app-url=https://192.168.1.20:4173 [--port=8080]
 *
 * Deliberately plain HTTP: a phone cannot fetch anything over HTTPS from this
 * server until the CA it downloads *here* is installed. Only the public CA
 * certificate crosses this channel — never the private key.
 */

function parseArgs(argv) {
  const out = {}
  for (const a of argv) {
    const m = a.match(/^--([a-z-]+)=(.+)$/)
    if (m) out[m[1]] = m[2]
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
const port = Number(args.port ?? 8080)
const caPath = args.ca
const appUrl = args['app-url']
if (!caPath || !appUrl) {
  console.error(
    'usage: node tools/onboard-server.mjs --ca=<rootCA.pem> --app-url=<https url> [--port=8080]',
  )
  process.exit(1)
}
const caPem = readFileSync(caPath)

const esc = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TripOn — set up this phone</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 34rem; margin: 2rem auto; padding: 0 1rem; background: #f6efe3; color: #2b241c; }
  h1 { font-size: 1.4rem; }
  ol { padding-left: 1.2rem; }
  li { margin: 0.8rem 0; }
  a.btn { display: inline-block; background: #c05a34; color: #fff; padding: 0.6rem 1.1rem; border-radius: 999px; text-decoration: none; font-weight: 600; }
  details { margin: 0.4rem 0 0; }
  code { background: #efe6d5; padding: 0 0.3rem; border-radius: 4px; }
</style>
</head>
<body>
<h1>Set up TripOn on this phone</h1>
<ol>
  <li>
    <a class="btn" href="/rootCA.pem">1 · Download the family certificate</a>
    <details><summary>Install it on <b>Android</b></summary>
      Open <b>Settings</b> → search "<b>CA certificate</b>" → Install a certificate →
      CA certificate → <i>Install anyway</i> → pick the downloaded <code>rootCA.pem</code>.
    </details>
    <details><summary>Install it on <b>iPhone / iPad</b></summary>
      Safari asks to allow a configuration profile — allow it, then
      <b>Settings</b> → <i>Profile Downloaded</i> → Install.
      Finally <b>Settings → General → About → Certificate Trust Settings</b>
      and switch the certificate <b>on</b> (full trust).
    </details>
  </li>
  <li>
    <a class="btn" href="${esc(appUrl)}">2 · Open the trip app</a><br>
    The address bar must show a <b>padlock</b> ("connection is secure").
    A warning page instead means step 1 isn't done yet — redo it.
  </li>
  <li>
    In the browser's <b>⋮ menu</b> choose <b>Install app</b> — on newer
    Chrome it's under <i>Add to Home screen</i>, which then offers two
    choices: pick <b>Install</b>, <u>not</u> "Create shortcut" (a shortcut
    only opens a browser tab and won't work offline).
  </li>
  <li>Open the new icon once while online — it should fill the screen with
    no browser bar; after that it works in airplane mode.
    Something off? In the app: <b>Settings → Install on this phone</b>
    shows exactly which step is missing.</li>
</ol>
</body>
</html>
`

const server = createServer((req, res) => {
  if (req.url === '/rootCA.pem') {
    res.writeHead(200, {
      'Content-Type': 'application/x-x509-ca-cert',
      'Content-Disposition': 'attachment; filename="rootCA.pem"',
    })
    res.end(caPem)
    return
  }
  res.writeHead(req.url === '/' ? 200 : 404, {
    'Content-Type': 'text/html; charset=utf-8',
  })
  res.end(page)
})

server.listen(port, '0.0.0.0', () => {
  console.log(`[onboard] phone setup page on http://<lan-ip>:${port} (plain HTTP on purpose)`)
})
