import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/meals.mjs', ['meals.mjs', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json']],
  ['/assets/icon.svg', ['assets/icon.svg', 'image/svg+xml']],
  ['/assets/icon-192.png', ['assets/icon-192.png', 'image/png']],
  ['/assets/icon-512.png', ['assets/icon-512.png', 'image/png']],
]);

for (const [route, [file, type]] of assets) {
  assets.set(route, [await readFile(new URL(file, import.meta.url)), type]);
}

const headers = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; manifest-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cache-Control': 'no-cache',
};

const port = Number(process.env.PORT || 3100);
createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { ...headers, Allow: 'GET, HEAD' }).end();
    return;
  }
  const asset = assets.get(req.url?.split('?')[0]);
  if (!asset) {
    res.writeHead(404, headers).end();
    return;
  }
  const [body, type] = asset;
  res.writeHead(200, { ...headers, 'Content-Type': type, 'Content-Length': body.length });
  res.end(req.method === 'HEAD' ? undefined : body);
}).listen(port, '0.0.0.0', () => console.log(`Daily Fuel listening on port ${port}`));
