'use strict';
// BELATTE store: one Node process, no packages to install.
//   npm start      (or: node server.js)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`This store needs Node.js 22.13 or newer (you have ${process.versions.node}).`);
  process.exit(1);
}
// node:sqlite prints an "experimental" notice on some Node versions; hide just that one.
const emitWarning = process.emitWarning;
process.emitWarning = (warning, ...rest) => {
  if (String(warning).includes('SQLite')) return;
  return emitWarning.call(process, warning, ...rest);
};

const config = require('./config');
const api = require('./lib/api');

const PUBLIC = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
};

function serveFile(res, file, req) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'Content-Type': TYPES[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': ext === '.jpg' || ext === '.png' ? 'public, max-age=86400' : 'no-cache',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; " +
    "connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");

  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch {
    res.writeHead(400); return res.end('Bad request');
  }
  if (url.pathname.startsWith('/api/')) return api.handle(req, res, url);

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end('Method not allowed');
  }

  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { pathname = '/'; }
  // Files with an extension are served from /public; everything else is a page of the app.
  if (path.extname(pathname)) {
    const file = path.normalize(path.join(PUBLIC, pathname));
    if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
    return serveFile(res, file, req);
  }
  const page = pathname === '/admin' || pathname.startsWith('/admin/') ? 'admin.html' : 'index.html';
  return serveFile(res, path.join(PUBLIC, page), req);
});

api.ensureOwner().then(() => {
  server.listen(config.port, config.host, () => {
    const shown = config.host === '127.0.0.1' || config.host === '0.0.0.0' ? 'localhost' : config.host;
    console.log(`\n  BELATTE store is running:   http://${shown}:${config.port}`);
    console.log(`  Owner dashboard:             http://${shown}:${config.port}/admin`);
    const rel = path.relative(process.cwd(), config.dbFile);
    console.log(`  Database file:               ${rel && !rel.startsWith('..') ? rel : config.dbFile}`);
    console.log('\n  Press Ctrl+C to stop.\n');
  });
}).catch((err) => { console.error(err); process.exit(1); });

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. Start on another port with:  PORT=3001 npm start`);
    process.exit(1);
  }
  throw err;
});
