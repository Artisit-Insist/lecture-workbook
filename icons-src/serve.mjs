// Serves a folder over http://127.0.0.1 so viewer.html / preview.html can load the animations next to them,
// and prints the viewer URL for a file. No dependencies.
// Usage: node serve.mjs [folder=.] [port=4188] [file-to-open]
//   node serve.mjs . 4188 button.lottie   ->  http://127.0.0.1:4188/viewer.html?f=button.lottie
// Keeps running until stopped (Ctrl+C). If the port is taken, the next free one is used.
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';

const [folder = '.', portArg = '4188', file] = process.argv.slice(2);
const root = resolve(folder);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.lottie': 'application/zip', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.css': 'text/css' };

const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const full = join(root, path === sep ? 'viewer.html' : path);
  if (!full.startsWith(root)) { res.writeHead(403).end(); return; } // nothing outside the served folder
  try {
    if ((await stat(full)).isDirectory()) throw new Error('directory');
    const body = await readFile(full);
    res.writeHead(200, { 'content-type': TYPES[extname(full)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end(); }
});

// Another server can hold the port on IPv6 only (e.g. python -m http.server), and then "localhost" would reach it
// instead of us. So a port counts as free only if ::1 is free too.
// (binding ::1 can succeed next to another program's wildcard socket, so actually knock on the door instead)
const ipv6Taken = port => new Promise(ok => {
  const sock = connect({ host: '::1', port }).once('connect', () => { sock.destroy(); ok(true); }).once('error', () => ok(false));
  sock.setTimeout(800, () => { sock.destroy(); ok(false); });
});
const listen = port => server.listen(port, '127.0.0.1')
  .once('listening', async () => {
    if (await ipv6Taken(port)) { server.close(() => listen(port + 1)); return; }
    const base = `http://127.0.0.1:${server.address().port}`;
    console.log(`serving ${root}`);
    console.log(file ? `${base}/viewer.html?f=${encodeURIComponent(file)}` : `${base}/viewer.html`);
  })
  .once('error', e => { if (e.code === 'EADDRINUSE' && port < +portArg + 20) listen(port + 1); else throw e; });
listen(+portArg);
