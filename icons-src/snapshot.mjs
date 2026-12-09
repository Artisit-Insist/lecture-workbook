// Renders chosen frames of an animation into one PNG so you can look at what you made.
// Usage: node snapshot.mjs <file.lottie|file.json> [frames=0,10,20] [out.png]
//        WIDTH=1800 node snapshot.mjs ...  a wider sheet (default 1100 px), so thin lines can be judged
//        RAW=1 node snapshot.mjs file 0 frame0.png   one frame at the animation's own size, nothing else in the
//                                                     image (compare it with a reference using compare.py)
//        RAW=32 node snapshot.mjs icon.lottie 0 at32.png   the same, scaled to 32 px wide: the size an icon is really used at
//        BG=white node snapshot.mjs ...   renders on a light background (default is black)
// Serves this folder for a moment, opens preview.html in headless Chrome, and saves a screenshot.
// The file must sit in this folder, next to preview.html.
// Needs Chrome or Chromium, plus network access for the player. Set CHROME to point at another browser.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { extname, join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const [file, frames = '0,10,20', out = 'snapshot.png'] = process.argv.slice(2);
if (!file) { console.error('usage: node snapshot.mjs <file> [frames] [out.png]'); process.exit(1); }

const dir = fileURLToPath(new URL('.', import.meta.url));
const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => p && existsSync(p));
if (!chrome) { console.error('Chrome not found. Set CHROME=/path/to/chrome'); process.exit(1); }

const TYPES = { '.html': 'text/html', '.json': 'application/json', '.lottie': 'application/zip', '.mjs': 'text/javascript' };
const server = createServer(async (req, res) => {
  const name = basename(decodeURIComponent(new URL(req.url, 'http://x').pathname)); // files in this folder only
  let body;
  try { body = await readFile(join(dir, name)); } catch { res.writeHead(404).end(); return; } // e.g. the favicon
  res.writeHead(200, { 'content-type': TYPES[extname(name)] ?? 'application/octet-stream' }).end(body);
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));

const count = frames.split(',').length, cols = Math.min(count, 4), rows = Math.ceil(count / cols);
const raw = !!process.env.RAW, rawW = +process.env.RAW > 1 ? +process.env.RAW : 0, sheetW = +process.env.WIDTH || 1100;
// the animation's own size, needed to size the window for a raw frame
const size = () => {
  const text = file.endsWith('.lottie')
    ? execFileSync('unzip', ['-p', resolve(dir, basename(file)), execFileSync('unzip', ['-Z1', resolve(dir, basename(file))]).toString().split('\n').find(e => /^a(nimations)?\/.+\.json$/.test(e))], { maxBuffer: 1 << 28 }).toString()
    : readFileSync(resolve(dir, basename(file)), 'utf8');
  const d = JSON.parse(text); return rawW ? [rawW, Math.round(d.h * rawW / d.w)] : [d.w, d.h];
};
const url = `http://127.0.0.1:${server.address().port}/preview.html?sheetonly=1&cols=${raw ? 1 : cols}&f=${encodeURIComponent(basename(file))}&frames=${raw ? frames.split(',')[0] : frames}`
  + (process.env.BG ? `&bg=${encodeURIComponent(process.env.BG)}` : '') + (raw ? `&raw=${rawW || 1}` : `&width=${sheetW}`);
// Chrome must run asynchronously (this process is also the server it loads from), and with its own
// profile folder (the default one is locked whenever the user's Chrome is open).
const profile = mkdtempSync(join(tmpdir(), 'lottie-snapshot-'));
try {
  await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${profile}`,
    ...(raw ? [`--window-size=${size().join(',')}`, '--force-device-scale-factor=1'] : [`--window-size=${sheetW + 100},${rows * (Math.ceil(sheetW / cols) + 30) + 50}`]),
    '--virtual-time-budget=9000', `--screenshot=${resolve(out)}`, url], { timeout: 60000 });
  console.log(resolve(out));
} finally { server.close(); rmSync(profile, { recursive: true, force: true }); }
