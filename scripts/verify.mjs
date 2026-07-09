// Capture all proof artifacts:
//   proof/title.png       — title screen
//   proof/gameplay.png    — mid-gameplay frame (predator visible)
//   proof/game-over.png   — game-over screen
//   proof/sonar.webm      — a sonar pulse clip
//   proof/hunt.webm       — a predator hunt clip
//
// Uses the project-local Playwright and serves the production build from a
// non-root sub-path.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PROOF = path.join(ROOT, 'proof');

const PORT = 8123;
const SUBPATH = '/sub/path/fathom/';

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
  if (!filePath.startsWith(DIST)) {
    res.statusCode = 403; res.end('forbidden'); return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.statusCode = 404;
      res.end('not found: ' + p);
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.setHeader('Content-Type', mime(ext));
    res.setHeader('Cache-Control', 'no-store');
    res.end(data);
  });
});

await new Promise((r) => server.listen(PORT, '127.0.0.1', () => r()));

const baseUrl = 'http://127.0.0.1:' + PORT + SUBPATH;

if (!fs.existsSync(PROOF)) fs.mkdirSync(PROOF, { recursive: true });

const errors = [];
const failedRequests = [];

async function newPage() {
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
    if (res.status() >= 400) {
      failedRequests.push(res.url() + ' — HTTP ' + res.status());
    }
  });
  return { context, page };
}

const browser = await chromium.launch({ args: ['--no-sandbox'] });

// ---- Title screen ----
{
  const { context, page } = await newPage();
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(PROOF, 'title.png'), fullPage: false });
  console.log('captured title.png');
  await context.close();
}

function oppositeDir(f) {
  return { up: 'down', down: 'up', left: 'right', right: 'left' }[f];
}
function lineOfSightExists(m, c1, r1, c2, r2) {
  const x1 = 64 + c1 * 32 + 16, y1 = 80 + r1 * 32 + 16;
  const x2 = 64 + c2 * 32 + 16, y2 = 80 + r2 * 32 + 16;
  const dx = x2 - x1, dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  const steps = Math.max(2, Math.ceil(dist / 4));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = x1 + dx * t, y = y1 + dy * t;
    const c = Math.floor((x - 64) / 32), r = Math.floor((y - 80) / 32);
    if (c < 0 || c >= m.cols || r < 0 || r >= m.rows) return false;
    if (m.cells[r][c] === 0) return false;
  }
  return true;
}

// ---- Gameplay frame ----
{
  const { context, page } = await newPage();
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  // Start the game
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3200); // dive countdown

  // Wait until predators are released (Listener at 5s, Flarefish at 10s)
  await page.waitForTimeout(8000);

  // Force the Lure out, place the forager near it, and bring up the Listener
  // too. We manipulate state directly so the screenshot has both.
  await page.evaluate(() => {
    const g = window.__game;
    if (!g) return;
    const m = g.state.maze;
    const dirMap = {
      up: { dc: 0, dr: -1 },
      down: { dc: 0, dr: 1 },
      left: { dc: -1, dr: 0 },
      right: { dc: 1, dr: 0 },
    };
    function oppositeDir(f) {
      return { up: 'down', down: 'up', left: 'right', right: 'left' }[f];
    }
    function lineOfSightExists(c1, r1, c2, r2) {
      const x1 = 64 + c1 * 32 + 16, y1 = 80 + r1 * 32 + 16;
      const x2 = 64 + c2 * 32 + 16, y2 = 80 + r2 * 32 + 16;
      const dx = x2 - x1, dy = y2 - y1;
      const dist = Math.hypot(dx, dy);
      const steps = Math.max(2, Math.ceil(dist / 4));
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const x = x1 + dx * t, y = y1 + dy * t;
        const c = Math.floor((x - 64) / 32), r = Math.floor((y - 80) / 32);
        if (c < 0 || c >= m.cols || r < 0 || r >= m.rows) return false;
        if (m.cells[r][c] === 0) return false;
      }
      return true;
    }

    // Release all predators immediately
    for (const p of g.state.predators) {
      if (p.inDen) {
        p.releaseAt = 0;
        p.inDen = false;
        const g2 = m.den.gate;
        const center = { x: 64 + g2.c * 32 + 16, y: 80 + g2.r * 32 + 16 };
        p.x = center.x;
        p.y = center.y;
        p.tileC = g2.c;
        p.tileR = g2.r;
        p.currentDir = 'down';
        p.facing = 'down';
        p.moving = true;
      }
    }

    // Place the forager in line of sight of a Lure
    const lure = g.state.predators.find((p) => p.kind === 'lure');
    const listener = g.state.predators.find((p) => p.kind === 'listener');
    if (lure) {
      const d = dirMap[lure.facing];
      let lcx = lure.tileC, lcy = lure.tileR;
      for (let i = 0; i < 5; i++) {
        const nx = lcx + d.dc;
        const ny = lcy + d.dr;
        if (nx < 0 || nx >= m.cols || ny < 0 || ny >= m.rows) break;
        if (m.cells[ny][nx] !== 1) break;
        lcx = nx; lcy = ny;
      }
      lure.x = 64 + lcx * 32 + 16;
      lure.y = 80 + lcy * 32 + 16;
      lure.tileC = lcx;
      lure.tileR = lcy;
      const opp = oppositeDir(lure.facing);
      const od = dirMap[opp];
      let fcx = lcx, fcy = lcy;
      for (let i = 0; i < 3; i++) {
        const nx = fcx + od.dc;
        const ny = fcy + od.dr;
        if (nx < 0 || nx >= m.cols || ny < 0 || ny >= m.rows) break;
        if (m.cells[ny][nx] !== 1) break;
        fcx = nx; fcy = ny;
      }
      g.state.forager.tileC = fcx;
      g.state.forager.tileR = fcy;
      g.state.forager.x = 64 + fcx * 32 + 16;
      g.state.forager.y = 80 + fcy * 32 + 16;
      g.state.forager.facing = lure.facing;
      g.state.brightnessG = 1.0;
    }
    // Place the Listener 4 tiles in another direction from the forager
    if (listener) {
      const dirs = ['up', 'down', 'left', 'right'];
      for (const dir of dirs) {
        const d = dirMap[dir];
        let lx = g.state.forager.tileC, ly = g.state.forager.tileR;
        for (let i = 0; i < 4; i++) {
          const nx = lx + d.dc;
          const ny = ly + d.dr;
          if (nx < 0 || nx >= m.cols || ny < 0 || ny >= m.rows) break;
          if (m.cells[ny][nx] !== 1) break;
          lx = nx; ly = ny;
        }
        if (lx !== g.state.forager.tileC || ly !== g.state.forager.tileR) {
          if (lineOfSightExists(g.state.forager.tileC, g.state.forager.tileR, lx, ly)) {
            listener.x = 64 + lx * 32 + 16;
            listener.y = 80 + ly * 32 + 16;
            listener.tileC = lx;
            listener.tileR = ly;
            listener.facing = dir;
            listener.currentDir = null;
            break;
          }
        }
      }
    }
    // Force the screen to trench so the dive countdown doesn't show
    g.state.screen = 'trench';
    g.state.diveCountdown = 0;
  });

  // Let the engine tick a few times
  await page.waitForTimeout(400);

  await page.screenshot({ path: path.join(PROOF, 'gameplay.png'), fullPage: false });
  console.log('captured gameplay.png');
  await context.close();
}

// ---- Sonar clip ----
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fathom-sonar-'));
  const { context, page } = await newPage();
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  // Start game
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3200);
  // Set up recordVideo
  await page.close();
  const recCtx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: tmpDir, size: { width: 1280, height: 720 } },
  });
  const recPage = await recCtx.newPage();
  recPage.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await recPage.goto(baseUrl, { waitUntil: 'networkidle' });
  await recPage.waitForTimeout(600);
  await recPage.keyboard.press('Enter');
  await recPage.waitForTimeout(3200); // dive countdown

  // Move so we're near a corner (so the sonar reveals around the bend)
  for (let i = 0; i < 4; i++) {
    await recPage.keyboard.down('ArrowDown');
    await recPage.waitForTimeout(160);
  }
  await recPage.keyboard.up('ArrowDown');
  await recPage.waitForTimeout(300);
  for (let i = 0; i < 2; i++) {
    await recPage.keyboard.down('ArrowRight');
    await recPage.waitForTimeout(160);
  }
  await recPage.keyboard.up('ArrowRight');
  await recPage.waitForTimeout(300);

  // Fire the sonar
  await recPage.keyboard.press('Space');
  // Let the pulse and its reveal play out
  await recPage.waitForTimeout(2200);
  // Fire a second one to keep the clip interesting
  await recPage.keyboard.press('Space');
  await recPage.waitForTimeout(1500);

  await recPage.close();
  await recCtx.close();
  // The recorded video file is in tmpDir
  const videoFiles = fs.readdirSync(tmpDir).filter((f) => f.endsWith('.webm'));
  if (videoFiles.length === 0) throw new Error('no video file in ' + tmpDir);
  const videoSrc = path.join(tmpDir, videoFiles[0]);
  const videoDst = path.join(PROOF, 'sonar.webm');
  fs.copyFileSync(videoSrc, videoDst);
  console.log('captured sonar.webm');
  await context.close();
}

// ---- Hunt clip ----
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fathom-hunt-'));
  const recCtx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: tmpDir, size: { width: 1280, height: 720 } },
  });
  const recPage = await recCtx.newPage();
  recPage.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await recPage.goto(baseUrl, { waitUntil: 'networkidle' });
  await recPage.waitForTimeout(600);
  await recPage.keyboard.press('Enter');
  // Wait past the release schedule
  await recPage.waitForTimeout(12000); // dive + predators out

  // Force a hunt by warping forager near a predator
  await recPage.evaluate(() => {
    const g = window.__game;
    if (!g) return;
    const m = g.state.maze;
    // Find the Lure's current position
    const lure = g.state.predators.find((p) => p.kind === 'lure' && !p.inDen);
    if (lure) {
      // Place the forager right next to the lure (in a connected open tile)
      // Walk back 2 tiles from the lure in the direction it's facing (away)
      const opp = { up: 'down', down: 'up', left: 'right', right: 'left' }[lure.facing];
      const dxy = {
        up:    { dc: 0, dr: -1 },
        down:  { dc: 0, dr:  1 },
        left:  { dc: -1, dr: 0 },
        right: { dc: 1, dr: 0 },
      }[opp];
      let cx = lure.tileC;
      let cy = lure.tileR;
      // Walk backward until we find an open tile
      for (let i = 0; i < 5; i++) {
        cx += dxy.dc;
        cy += dxy.dr;
        if (cx < 0 || cx >= m.cols || cy < 0 || cy >= m.rows) break;
        if (m.cells[cy][cx] === 1) break;
      }
      // Also make sure the lure is hunting us
      lure.state = 'hunt';
      lure.fixC = cx;
      lure.fixR = cy;
      g.state.forager.tileC = cx;
      g.state.forager.tileR = cy;
      const center = { x: m.cols === 36 ? 64 + cx * 32 + 16 : 0, y: 80 + cy * 32 + 16 };
      g.state.forager.x = center.x;
      g.state.forager.y = center.y;
      // Brightness up so vision is wider (so the camera sees the chase)
      g.state.brightnessG = 0.6;
    }
  });
  await recPage.waitForTimeout(2500);

  await recPage.close();
  await recCtx.close();
  const videoFiles = fs.readdirSync(tmpDir).filter((f) => f.endsWith('.webm'));
  if (videoFiles.length === 0) throw new Error('no video file in ' + tmpDir);
  const videoSrc = path.join(tmpDir, videoFiles[0]);
  const videoDst = path.join(PROOF, 'hunt.webm');
  fs.copyFileSync(videoSrc, videoDst);
  console.log('captured hunt.webm');
}

// ---- Game over screen ----
{
  const { context, page } = await newPage();
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3200);
  // Force the game over by setting lives to 0
  await page.evaluate(() => {
    const g = window.__game;
    if (!g) return;
    g.state.lives = 0;
    g.state.screen = 'gameover';
    g.state.menuIndex = 0;
    g.state.score = 4280;
    g.state.depth = 3;
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(PROOF, 'game-over.png'), fullPage: false });
  console.log('captured game-over.png');
  await context.close();
}

await browser.close();
server.close();

console.log('\n=== Summary ===');
console.log('Console errors:', errors.length);
console.log('Failed requests:', failedRequests.length);
if (errors.length > 0) {
  console.error('Errors:');
  for (const e of errors) console.error('  ' + e);
}
if (failedRequests.length > 0) {
  console.error('Failed requests:');
  for (const f of failedRequests) console.error('  ' + f);
}
process.exit(errors.length === 0 && failedRequests.length === 0 ? 0 : 1);
