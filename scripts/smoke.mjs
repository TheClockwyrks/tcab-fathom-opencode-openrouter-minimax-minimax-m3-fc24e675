// Smoke test: play the game for ~30 seconds, exercise all systems, and check
// there are no console errors and no failed requests.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PORT = 8124;
const SUBPATH = '/sub/fathom/';

function mime(ext) {
  switch (ext) {
    case '.html': return 'text/html; charset=utf-8';
    case '.js':   return 'text/javascript; charset=utf-8';
    case '.css':  return 'text/css; charset=utf-8';
    case '.png':  return 'image/png';
    case '.json': return 'application/json; charset=utf-8';
    case '.webm': return 'video/webm';
    default:      return 'application/octet-stream';
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://localhost:' + PORT);
  let p = url.pathname;
  if (p.startsWith(SUBPATH)) p = p.slice(SUBPATH.length);
  else if (p.startsWith('/')) p = p.slice(1);
  if (p === '' || p === '/') p = 'index.html';
  const filePath = path.join(DIST, p);
  if (!filePath.startsWith(DIST)) { res.statusCode = 403; res.end('forbidden'); return; }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.statusCode = 404; res.end('not found: ' + p); return; }
    const ext = path.extname(filePath).toLowerCase();
    res.setHeader('Content-Type', mime(ext));
    res.setHeader('Cache-Control', 'no-store');
    res.end(data);
  });
});

await new Promise((r) => server.listen(PORT, '127.0.0.1', () => r()));
const baseUrl = 'http://127.0.0.1:' + PORT + SUBPATH;

const errors = [];
const failedRequests = [];

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('requestfailed', (req) => {
  failedRequests.push(req.url() + ' — ' + (req.failure()?.errorText || 'failed'));
});
page.on('response', (res) => {
  if (res.status() >= 400) failedRequests.push(res.url() + ' — HTTP ' + res.status());
});

await page.goto(baseUrl, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
await page.keyboard.press('Enter');
await page.waitForTimeout(3000);

// Play the game for 30 seconds, exercising all systems
for (let i = 0; i < 30; i++) {
  // Pick a random direction and press it
  const dirs = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  const dir = dirs[Math.floor(Math.random() * 4)];
  await page.keyboard.down(dir);
  await page.waitForTimeout(300 + Math.random() * 300);
  await page.keyboard.up(dir);
  // Occasionally fire sonar
  if (i % 5 === 0) {
    await page.keyboard.press(' ');
    await page.waitForTimeout(700);
  }
  // Occasionally drop ink
  if (i % 7 === 0) {
    await page.keyboard.press('Shift');
    await page.waitForTimeout(400);
  }
}

// Force into a state where all predators are visible to test
await page.evaluate(() => {
  const g = window.__game;
  if (!g) return;
  // Verify game state
  console.log('lives:', g.state.lives);
  console.log('depth:', g.state.depth);
  console.log('plankton remaining:', g.state.plankton.filter(p => !p.eaten).length);
  console.log('predators:', g.state.predators.length);
  console.log('maze size:', g.state.maze.cols, 'x', g.state.maze.rows);
});

await browser.close();
server.close();

console.log('errors:', errors.length);
console.log('failed requests:', failedRequests.length);
if (errors.length > 0) for (const e of errors) console.error('  ' + e);
if (failedRequests.length > 0) for (const f of failedRequests) console.error('  ' + f);
process.exit(errors.length === 0 && failedRequests.length === 0 ? 0 : 1);
