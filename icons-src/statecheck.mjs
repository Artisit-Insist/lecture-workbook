// Hovers and presses a .lottie in headless Chrome and prints which state each step lands in.
// Usage: node statecheck.mjs <file.lottie> "enter 0.5,0.5; wait 700; down 0.5,0.5; wait 3000; move 0.02,0.02"
//   enter|move|down x,y   pointer at that point of the canvas, as 0-1 fractions (down = press and release)
//   leave                 pointer leaves the canvas
//   fire <event>          what the page sends with stateMachineFireEvent
//   set <input>=<value>   true, false or a number
//   wait <ms>             real time: playback has to actually run before OnComplete arrives
// The file must sit in this folder. Needs Chrome or Chromium (set CHROME to point at another browser) and network access.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const [file, script = ''] = process.argv.slice(2);
if (!file) { console.error('usage: node statecheck.mjs <file.lottie> "enter 0.5,0.5; wait 700; down 0.5,0.5; wait 3000"'); process.exit(1); }
const steps = script.split(';').map(s => s.trim()).filter(Boolean);
const dir = fileURLToPath(new URL('.', import.meta.url));
const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => p && existsSync(p));
if (!chrome) { console.error('Chrome not found. Set CHROME=/path/to/chrome'); process.exit(1); }

const html = `<!doctype html><meta charset="utf-8"><canvas id="c" style="width:300px;aspect-ratio:1;display:block"></canvas>
<script type="module">
import { DotLottie } from 'https://cdn.jsdelivr.net/npm/@lottiefiles/dotlottie-web@0.83.2/+esm';
const c = document.getElementById('c'), lines = [], wait = ms => new Promise(r => setTimeout(r, ms));
const done = () => fetch('/done', { method: 'POST', body: lines.join('\\n') });
const p = new DotLottie({ canvas: c, src: ${JSON.stringify(basename(file))}, renderConfig: { autoResize: true } });
let state = '(none)';
p.addEventListener('stateMachineStateEntered', e => { state = e.state; });
p.addEventListener('loadError', () => { lines.push('could not load the file'); done(); });
const ev = (type, x, y) => { const r = c.getBoundingClientRect(); c.dispatchEvent(new PointerEvent(type, { clientX: r.left + x * r.width, clientY: r.top + y * r.height, bubbles: true, pointerType: 'mouse' })); };
const run = {
  enter: (x, y) => { ev('pointerenter', x, y); ev('pointermove', x, y); }, move: (x, y) => ev('pointermove', x, y),
  down: (x, y) => { ev('pointerdown', x, y); ev('pointerup', x, y); ev('click', x, y); }, leave: () => ev('pointerleave', -1, -1),
  fire: name => p.stateMachineFireEvent(name),
  set: pair => { const [name, v] = pair.split('='); v === 'true' || v === 'false' ? p.stateMachineSetBooleanInput(name, v === 'true') : p.stateMachineSetNumericInput(name, Number(v)); },
  wait: ms => wait(Number(ms)),
};
p.addEventListener('load', async () => {
  const { width, height } = p.animationSize(); c.style.aspectRatio = width + '/' + height;
  await new Promise(requestAnimationFrame); p.resize();
  const id = p.manifest?.stateMachines?.[0]?.id;
  if (!id || !p.stateMachineLoad(id) || !p.stateMachineStart()) { lines.push('no state machine could be started'); return done(); }
  await wait(300); lines.push('start'.padEnd(22) + '-> ' + state + ' (frame ' + Math.round(p.currentFrame) + ')');
  for (const step of ${JSON.stringify(steps)}) {
    const [verb, arg = ''] = step.split(/\\s+/);
    if (!run[verb]) { lines.push(step + ': unknown step'); continue; }
    await run[verb](...(/^[\\d.,-]+$/.test(arg) && verb !== 'wait' ? arg.split(',').map(Number) : [arg])); await wait(60);
    lines.push(step.padEnd(22) + '-> ' + state + ' (frame ' + Math.round(p.currentFrame) + ')');
  }
  done();
});
</script>`;
let finished = false;
const server = createServer(async (req, res) => {
  const name = new URL(req.url, 'http://x').pathname;
  if (name === '/done') { let body = ''; for await (const chunk of req) body += chunk; console.log(body); res.end(); finished = true; child.kill(); return; }
  if (name === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(html);
  try { const body = await readFile(join(dir, basename(decodeURIComponent(name)))); res.writeHead(200, { 'content-type': 'application/zip' }).end(body); } catch { res.writeHead(404).end(); }
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const profile = mkdtempSync(join(tmpdir(), 'lottie-statecheck-'));
const budget = 30000 + steps.reduce((ms, s) => ms + (s.startsWith('wait') ? Number(s.split(/\s+/)[1]) : 0), 0);
const child = execFile(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`, '--window-size=400,400', `http://127.0.0.1:${server.address().port}/`],
  { timeout: budget }, err => { server.close(); rmSync(profile, { recursive: true, force: true }); if (!finished) console.error('Chrome exited before the check finished' + (err ? ': ' + err.message : '')); });
