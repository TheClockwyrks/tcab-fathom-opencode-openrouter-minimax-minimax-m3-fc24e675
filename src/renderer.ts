import {
  STAGE_W,
  STAGE_H,
  MAZE_X0,
  MAZE_Y0,
  GRID_COLS,
  GRID_ROWS,
  TILE,
  HUD_TOP_H,
  HUD_BOT_H,
  PALETTE,
} from './constants.js';
import type { Maze } from './maze.js';
import { tileToPixel, isInDen } from './maze.js';
import type { AssetBundle } from './assets.js';
import type { GameState } from './state.js';
import type { SonarMark } from './state.js';

// Compute the letterbox transform that maps the 1280x720 stage to the canvas
// while preserving 16:9 aspect ratio. We also set up the canvas backing store
// to match device pixel ratio.
export function fitCanvas(canvas: HTMLCanvasElement): { scale: number; ox: number; oy: number } {
  const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  const w = window.innerWidth;
  const h = window.innerHeight;
  const scale = Math.min(w / STAGE_W, h / STAGE_H) * dpr;
  canvas.width = STAGE_W * scale;
  canvas.height = STAGE_H * scale;
  canvas.style.width = STAGE_W * Math.min(w / STAGE_W, h / STAGE_H) + 'px';
  canvas.style.height = STAGE_H * Math.min(w / STAGE_W, h / STAGE_H) + 'px';
  const ox = (canvas.width - STAGE_W * scale) / 2;
  const oy = (canvas.height - STAGE_H * scale) / 2;
  return { scale, ox, oy };
}

export function applyTransform(ctx: CanvasRenderingContext2D, fit: { scale: number; ox: number; oy: number }) {
  ctx.setTransform(fit.scale, 0, 0, fit.scale, fit.ox, fit.oy);
}

export function drawTrenchBase(ctx: CanvasRenderingContext2D, state: GameState, assets: AssetBundle) {
  // Clear with fog
  ctx.fillStyle = PALETTE.fog;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  drawMazeTiles(ctx, state, assets);
}

function drawMazeTiles(ctx: CanvasRenderingContext2D, state: GameState, assets: AssetBundle) {
  // Disable smoothing for pixel-art tiles
  const wasSmoothing = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;

  const m = state.maze;
  if (!m) return;

  // Pass 1: floor (open) tiles for revealed cells — draw the floor sprite.
  for (let r = 0; r < m.rows; r++) {
    for (let c = 0; c < m.cols; c++) {
      const px = MAZE_X0 + c * TILE;
      const py = MAZE_Y0 + r * TILE;
      const isWall = m.cells[r][c] === 0;
      const vis = state.visibility[r][c];
      if (vis === 0) {
        // unrevealed: fog tile (or just background)
        drawTile(ctx, assets.walls[17], px, py);
        continue;
      }
      // revealed — floor or wall
      if (isWall) {
        // autotile frame
        const frame = wallAutotileFrame(m, c, r);
        drawTile(ctx, assets.walls[frame], px, py, vis === 2);
      } else {
        // floor
        drawTile(ctx, assets.walls[16], px, py, vis === 2);
      }
    }
  }

  // Pass 2: den gate (drawn over the wall, at lit brightness)
  if (m.den) {
    const g = m.den.gate;
    const gv = state.visibility[g.r][g.c];
    if (gv > 0) {
      const gx = MAZE_X0 + g.c * TILE;
      const gy = MAZE_Y0 + g.r * TILE;
      drawTile(ctx, assets.walls[18], gx, gy, gv === 2);
    }
    // Also draw the seam tile (col 18) at gate row, which is also open
    if (g.c + 1 < m.cols) {
      const gv2 = state.visibility[g.r][g.c + 1];
      if (gv2 > 0) {
        const gx = MAZE_X0 + (g.c + 1) * TILE;
        const gy = MAZE_Y0 + g.r * TILE;
        drawTile(ctx, assets.walls[18], gx, gy, gv2 === 2);
      }
    }
  }

  ctx.imageSmoothingEnabled = wasSmoothing;
}

function drawTile(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  lit: boolean = true,
) {
  if (lit) {
    ctx.drawImage(img, x, y);
  } else {
    // dimmed: draw with reduced alpha
    ctx.save();
    ctx.globalAlpha = 0.4;
    ctx.drawImage(img, x, y);
    ctx.restore();
  }
}

function wallAutotileFrame(m: Maze, c: number, r: number): number {
  // N=1, E=2, S=4, W=8
  let mask = 0;
  if (r > 0 && m.cells[r - 1][c] === 0) mask |= 1;
  if (c < m.cols - 1 && m.cells[r][c + 1] === 0) mask |= 2;
  if (r < m.rows - 1 && m.cells[r + 1][c] === 0) mask |= 4;
  if (c > 0 && m.cells[r][c - 1] === 0) mask |= 8;
  return mask;
}

export function drawForagerLight(ctx: CanvasRenderingContext2D, state: GameState) {
  const f = state.forager;
  const radius = state.visionRadius;
  // Big soft radial gradient
  const grad = ctx.createRadialGradient(f.x, f.y, 4, f.x, f.y, radius);
  const alphaCenter = 0.55;
  const alphaEdge = 0;
  grad.addColorStop(0, `rgba(70, 240, 224, ${alphaCenter})`);
  grad.addColorStop(0.5, `rgba(70, 240, 224, ${alphaCenter * 0.45})`);
  grad.addColorStop(1, `rgba(70, 240, 224, 0)`);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(f.x, f.y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawForager(ctx: CanvasRenderingContext2D, state: GameState, assets: AssetBundle) {
  const f = state.forager;
  // Pick frame pair for facing
  const baseIdx = facingBase(f.facing);
  const phase = Math.floor(f.moveAnim * 6) % 2; // 0 or 1
  const frame = assets.forager[baseIdx + phase] || assets.forager[baseIdx];
  // Forager sprite is 32x32, draw centered on the position
  ctx.drawImage(frame, f.x - 16, f.y - 16);
}

export function drawPredators(ctx: CanvasRenderingContext2D, state: GameState, assets: AssetBundle) {
  for (const p of state.predators) {
    if (p.inDen) continue;
    if (!p.lit) continue;
    const frames = p.kind === 'lure' ? assets.lure : p.kind === 'listener' ? assets.listener : assets.flarefish;
    let frameIdx: number;
    if (p.kind === 'lure') {
      // Lure uses lure-bob (frames 8..13) when not moving
      if (p.moving) {
        const base = facingBaseLure(p.facing);
        frameIdx = base + (Math.floor(p.moveAnim * 6) % 2);
      } else {
        // bob loop
        frameIdx = 8 + (Math.floor(p.bobAnim * 6) % 6);
      }
    } else {
      const base = facingBase(p.facing);
      frameIdx = base + (Math.floor(p.moveAnim * 6) % 2);
    }
    const img = frames[frameIdx] || frames[0];
    ctx.drawImage(img, p.x - 16, p.y - 16);
  }
}

function facingBase(f: 'up' | 'right' | 'down' | 'left'): number {
  switch (f) {
    case 'down': return 0;
    case 'up': return 2;
    case 'left': return 4;
    case 'right': return 6;
  }
}

function facingBaseLure(f: 'up' | 'right' | 'down' | 'left'): number {
  switch (f) {
    case 'down': return 0;
    case 'up': return 2;
    case 'left': return 4;
    case 'right': return 6;
  }
}

export function drawPlankton(ctx: CanvasRenderingContext2D, state: GameState) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of state.plankton) {
    const v = state.visibility[p.r][p.c];
    if (v === 0) continue;
    const x = p.x;
    const y = p.y;
    const lit = v === 2;
    ctx.fillStyle = lit ? PALETTE.plankton : `rgba(184, 245, 200, 0.25)`;
    // small mote: 6 px across, with a soft glow
    if (lit) {
      const grad = ctx.createRadialGradient(x, y, 0, x, y, 8);
      grad.addColorStop(0, 'rgba(184, 245, 200, 0.9)');
      grad.addColorStop(1, 'rgba(184, 245, 200, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function drawDrifter(ctx: CanvasRenderingContext2D, state: GameState) {
  if (!state.drifter) return;
  const d = state.drifter;
  const v = state.visibility[d.r][d.c];
  if (v === 0) return;
  const x = d.x;
  const y = d.y;
  const lit = v === 2;
  ctx.save();
  if (lit) {
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(x, y, 0, x, y, 22);
    grad.addColorStop(0, 'rgba(184, 245, 200, 0.9)');
    grad.addColorStop(0.5, 'rgba(184, 245, 200, 0.45)');
    grad.addColorStop(1, 'rgba(184, 245, 200, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(184, 245, 200, 0.25)';
    ctx.beginPath();
    ctx.arc(x, y, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawSonarEffect(ctx: CanvasRenderingContext2D, state: GameState, assets: AssetBundle) {
  if (!state.activeSonar) return;
  const s = state.activeSonar;
  const progress = s.elapsed / s.duration; // 0..1
  const idx = Math.min(7, Math.floor(progress * 8));
  const ringSize = 64 + progress * (s.tiles * TILE * 2); // grows
  const img = assets.sonar[idx];
  const tint = s.tint;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 1.0 - progress * 0.4;
  // tint by drawing the image then overlaying color via composite — use
  // drawImage with a colored overlay using source-atop? Simpler: pre-bake
  // a tinted version by drawing the grayscale ring into an offscreen, then
  // drawing the offscreen with multiply. Or use ctx.filter for simple tint.
  // We'll use a temporary canvas.
  tintedDraw(ctx, img, s.x - ringSize / 2, s.y - ringSize / 2, ringSize, ringSize, tint);
  ctx.restore();
}

export function drawListenerPulses(ctx: CanvasRenderingContext2D, state: GameState, assets: AssetBundle) {
  for (const p of state.listenerPulses) {
    const progress = p.elapsed / p.duration;
    const idx = Math.min(7, Math.floor(progress * 8));
    const ringSize = 64 + progress * (p.tiles * TILE * 2);
    const img = assets.sonar[idx];
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 1.0 - progress * 0.4;
    tintedDraw(ctx, img, p.x - ringSize / 2, p.y - ringSize / 2, ringSize, ringSize, PALETTE.listener);
    ctx.restore();
  }
}

export function drawFlarefishCharges(ctx: CanvasRenderingContext2D, state: GameState, assets: AssetBundle) {
  for (const p of state.predators) {
    if (p.kind !== 'flarefish') continue;
    if (p.flareState === 'idle') continue;
    if (p.inDen) continue;
    if (p.flareState === 'charging') {
      const idx = Math.min(2, Math.floor(p.flareElapsed * 6));
      const img = assets.flareBloom[idx];
      const size = 64 + p.flareElapsed * 60;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.5 + 0.5 * p.flareElapsed;
      // soft tint: charge is warm; we'll draw the bloom slightly enlarged
      ctx.drawImage(img, p.x - size / 2, p.y - size / 2, size, size);
      ctx.restore();
    } else if (p.flareState === 'blooming') {
      const t = p.flareElapsed / 1.0; // 0..1
      const idx = 3 + Math.min(2, Math.floor(t * 3));
      const img = assets.flareBloom[idx];
      const size = 96 + t * (192 - 96);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 1.0;
      ctx.drawImage(img, p.x - size / 2, p.y - size / 2, size, size);
      ctx.restore();
    } else if (p.flareState === 'fading') {
      const t = p.flareElapsed / 0.5;
      const idx = 6 + Math.min(1, Math.floor(t * 2));
      const img = assets.flareBloom[idx];
      const size = 192 * (1.0 - t * 0.3);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 1.0 - t;
      ctx.drawImage(img, p.x - size / 2, p.y - size / 2, size, size);
      ctx.restore();
    }
  }
}

export function drawInkClouds(ctx: CanvasRenderingContext2D, state: GameState) {
  for (const c of state.inkClouds) {
    const t = c.elapsed / c.lifetime;
    const alpha = 0.92 * (1 - t * 0.5);
    ctx.save();
    ctx.fillStyle = `rgba(11, 10, 31, ${alpha})`;
    // Big dark blob
    const grad = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.radius);
    grad.addColorStop(0, `rgba(11, 10, 31, ${alpha})`);
    grad.addColorStop(0.6, `rgba(11, 10, 31, ${alpha * 0.85})`);
    grad.addColorStop(1, `rgba(11, 10, 31, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.radius, 0, Math.PI * 2);
    ctx.fill();
    // Add a few darker blobs to break the silhouette
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + c.elapsed * 0.4;
      const ox = Math.cos(ang) * c.radius * 0.35;
      const oy = Math.sin(ang) * c.radius * 0.35;
      ctx.fillStyle = `rgba(11, 10, 31, ${alpha * 0.7})`;
      ctx.beginPath();
      ctx.arc(c.x + ox, c.y + oy, c.radius * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

export function drawSonarMarks(ctx: CanvasRenderingContext2D, state: GameState) {
  for (const m of state.sonarMarks) {
    const t = m.elapsed / m.duration;
    const alpha = 1 - t;
    // Mark is a small ring
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const kindColor = m.kind === 'lure' ? PALETTE.lure : m.kind === 'listener' ? PALETTE.listener : m.kind === 'flarefish' ? PALETTE.flarefish : PALETTE.text;
    ctx.strokeStyle = kindColor;
    ctx.globalAlpha = alpha * 0.85;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(m.x, m.y, 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

// Render a sprite tinted by a color. Implementation: copy the sprite to an
// offscreen canvas, then apply multiply with a solid color rectangle.
function tintedDraw(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  color: string,
) {
  // We need a one-time offscreen; but creating a canvas per draw is wasteful.
  // We'll just draw the image directly and rely on the 'lighter' composite
  // (additive) for a "glow" feel — the sonar ring is grayscale, so adding
  // it on top of the dark trench with 'lighter' brightens everything it
  // touches, which reads as a colored ring.
  //
  // To get a color tint, we'll draw the image, then on top draw a transparent
  // colored overlay with 'multiply' (in Canvas 2D, 'multiply' multiplies the
  // destination by the source). But our image is grayscale white-on-black,
  // so multiplying by a color tints it correctly.
  const wasSmoothing = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = true; // soft scale for effects
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.fillStyle = color;
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillRect(dx, dy, dw, dh);
  ctx.globalCompositeOperation = 'lighter'; // restore for next draws
  ctx.imageSmoothingEnabled = wasSmoothing;
}

export function drawHUD(ctx: CanvasRenderingContext2D, state: GameState) {
  ctx.save();
  // Top strip
  ctx.fillStyle = '#04080f';
  ctx.fillRect(0, 0, STAGE_W, HUD_TOP_H);

  // Score (large monospace digits)
  ctx.fillStyle = PALETTE.text;
  ctx.font = '600 48px ui-monospace, "Menlo", "Consolas", monospace';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const scoreText = String(state.score).padStart(5, '0');
  ctx.fillText(scoreText, 24, 16);

  // Mode label
  ctx.fillStyle = PALETTE.textDim;
  ctx.font = '500 18px ui-monospace, "Menlo", "Consolas", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(state.modeLabel, STAGE_W - 24, 28);

  // Bottom strip
  ctx.fillStyle = '#04080f';
  ctx.fillRect(0, STAGE_H - HUD_BOT_H, STAGE_W, HUD_BOT_H);

  // Lives
  for (let i = 0; i < state.lives; i++) {
    const lx = 24 + i * 28;
    const ly = STAGE_H - 30;
    ctx.fillStyle = PALETTE.forager;
    ctx.beginPath();
    ctx.arc(lx + 8, ly + 8, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sonar / Ink gauges
  const gaugeY = STAGE_H - 28;
  drawGauge(ctx, 'SONAR', 360, gaugeY, 140, state.sonarCooldownLeft / 3.5, PALETTE.sonar);
  drawGauge(ctx, 'INK', 540, gaugeY, 140, state.inkCooldownLeft / 8.0, PALETTE.listener);

  // Depth
  ctx.fillStyle = PALETTE.text;
  ctx.font = '600 22px ui-monospace, "Menlo", "Consolas", monospace';
  ctx.textAlign = 'right';
  ctx.fillText('DEPTH ' + state.depth, STAGE_W - 24, STAGE_H - 40);

  ctx.restore();
}

function drawGauge(
  ctx: CanvasRenderingContext2D,
  label: string,
  x: number,
  y: number,
  width: number,
  fillFrac: number,
  color: string,
) {
  ctx.font = '500 14px ui-monospace, "Menlo", "Consolas", monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.textDim;
  ctx.fillText(label, x, y);

  // Track
  ctx.fillStyle = '#1a2230';
  ctx.fillRect(x + 70, y - 4, width, 8);
  // Fill
  const f = Math.max(0, Math.min(1, 1 - fillFrac));
  ctx.fillStyle = color;
  ctx.fillRect(x + 70, y - 4, width * f, 8);
}

export function drawTitleScreen(ctx: CanvasRenderingContext2D, state: GameState, assets: AssetBundle) {
  ctx.fillStyle = PALETTE.fog;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);

  // Dim background maze slice
  drawAtmosphericBackdrop(ctx, state, assets);

  // Title
  ctx.save();
  ctx.fillStyle = PALETTE.forager;
  ctx.font = '700 110px ui-monospace, "Menlo", "Consolas", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = PALETTE.forager;
  ctx.shadowBlur = 30;
  ctx.fillText('FATHOM', STAGE_W / 2, STAGE_H / 2 - 100);
  ctx.shadowBlur = 0;

  // Tagline
  ctx.fillStyle = PALETTE.textDim;
  ctx.font = '500 22px ui-monospace, "Menlo", "Consolas", monospace';
  // Spread the tagline out with spacing
  const tagline = 'HUNT IN THE DARK';
  drawSpacedText(ctx, tagline, STAGE_W / 2, STAGE_H / 2 - 30, 16);

  // Menu
  const items = state.menuItems;
  const startY = STAGE_H / 2 + 30;
  for (let i = 0; i < items.length; i++) {
    const y = startY + i * 50;
    const selected = i === state.menuIndex;
    if (selected) {
      // arrows around
      ctx.fillStyle = PALETTE.forager;
      const text = items[i].label;
      ctx.font = '600 28px ui-monospace, "Menlo", "Consolas", monospace';
      const tw = ctx.measureText(text).width;
      // left arrow
      ctx.beginPath();
      ctx.moveTo(STAGE_W / 2 - tw / 2 - 28, y);
      ctx.lineTo(STAGE_W / 2 - tw / 2 - 18, y - 8);
      ctx.lineTo(STAGE_W / 2 - tw / 2 - 18, y + 8);
      ctx.closePath();
      ctx.fill();
      // right arrow
      ctx.beginPath();
      ctx.moveTo(STAGE_W / 2 + tw / 2 + 28, y);
      ctx.lineTo(STAGE_W / 2 + tw / 2 + 18, y - 8);
      ctx.lineTo(STAGE_W / 2 + tw / 2 + 18, y + 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = PALETTE.text;
    } else {
      ctx.fillStyle = PALETTE.textDim;
    }
    drawSpacedText(ctx, items[i].label, STAGE_W / 2, y, 12);
  }

  // Footer
  ctx.fillStyle = PALETTE.textDim;
  ctx.font = '500 14px ui-monospace, "Menlo", "Consolas", monospace';
  drawSpacedText(ctx, 'MOVE', 400, STAGE_H - 60, 12);
  drawSpacedText(ctx, 'ENTER SELECT', 620, STAGE_H - 60, 12);

  // Triangle marks above/below MOVE
  ctx.fillStyle = PALETTE.textDim;
  ctx.beginPath();
  ctx.moveTo(305, STAGE_H - 75);
  ctx.lineTo(315, STAGE_H - 65);
  ctx.lineTo(325, STAGE_H - 75);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(305, STAGE_H - 45);
  ctx.lineTo(315, STAGE_H - 55);
  ctx.lineTo(325, STAGE_H - 45);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawSpacedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  y: number,
  letterSpacing: number,
) {
  ctx.textAlign = 'left';
  const widths: number[] = [];
  let total = 0;
  for (const ch of text) {
    const w = ctx.measureText(ch).width;
    widths.push(w);
    total += w;
  }
  total += letterSpacing * (text.length - 1);
  let x = centerX - total / 2;
  for (let i = 0; i < text.length; i++) {
    ctx.fillText(text[i], x, y);
    x += widths[i] + letterSpacing;
  }
}

export function drawHowToPlay(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = PALETTE.fog;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  ctx.save();
  ctx.fillStyle = PALETTE.text;
  ctx.font = '600 64px ui-monospace, "Menlo", "Consolas", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('HOW TO PLAY', STAGE_W / 2, 80);

  const lines: { label: string; text: string; color?: string }[] = [
    { label: 'MOVE', text: 'ARROWS OR WASD' },
    { label: 'SONAR', text: 'SPACE — REVEAL AROUND CORNERS', color: PALETTE.sonar },
    { label: 'INK', text: 'SHIFT — BLIND THE LURE & FLAREFISH', color: PALETTE.listener },
    { label: 'PAUSE', text: 'ESC OR P' },
  ];
  ctx.textAlign = 'left';
  ctx.font = '500 22px ui-monospace, "Menlo", "Consolas", monospace';
  for (let i = 0; i < lines.length; i++) {
    const y = 180 + i * 50;
    ctx.fillStyle = lines[i].color || PALETTE.forager;
    drawSpacedText(ctx, lines[i].label, 200, y, 8);
    ctx.fillStyle = PALETTE.text;
    drawSpacedText(ctx, lines[i].text, 540, y, 4);
  }

  // Predator section
  ctx.fillStyle = PALETTE.text;
  ctx.font = '600 28px ui-monospace, "Menlo", "Consolas", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('THREE PREDATORS', STAGE_W / 2, 430);

  const preds: { name: string; desc: string; color: string }[] = [
    { name: 'THE LURE', desc: 'TRACKS YOUR LIGHT', color: PALETTE.lure },
    { name: 'THE LISTENER', desc: 'TRACKS YOUR SOUND', color: PALETTE.listener },
    { name: 'THE FLAREFISH', desc: 'TRACKS ITS OWN FLARE', color: PALETTE.flarefish },
  ];
  for (let i = 0; i < preds.length; i++) {
    const y = 490 + i * 50;
    ctx.textAlign = 'center';
    ctx.fillStyle = preds[i].color;
    drawSpacedText(ctx, preds[i].name, STAGE_W / 2 - 100, y, 8);
    ctx.fillStyle = PALETTE.text;
    ctx.font = '500 18px ui-monospace, "Menlo", "Consolas", monospace';
    drawSpacedText(ctx, preds[i].desc, STAGE_W / 2 + 130, y, 4);
    ctx.font = '500 22px ui-monospace, "Menlo", "Consolas", monospace';
  }

  ctx.fillStyle = PALETTE.textDim;
  ctx.font = '500 18px ui-monospace, "Menlo", "Consolas", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('LIGHT TRAVELS STRAIGHT — SOUND BENDS AROUND CORNERS', STAGE_W / 2, 660);
  ctx.fillText('ESC TO RETURN', STAGE_W / 2, 690);

  ctx.restore();
}

export function drawGameOver(ctx: CanvasRenderingContext2D, state: GameState) {
  // Dim background
  ctx.fillStyle = PALETTE.fog;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);

  // Atmospheric backdrop
  drawAtmosphericBackdrop(ctx, state, state.assets);

  ctx.save();
  // Centered panel
  const panelW = 540;
  const panelH = 380;
  const panelX = (STAGE_W - panelW) / 2;
  const panelY = (STAGE_H - panelH) / 2 - 30;
  ctx.fillStyle = 'rgba(13, 22, 35, 0.92)';
  roundRect(ctx, panelX, panelY, panelW, panelH, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(36, 80, 107, 0.5)';
  ctx.lineWidth = 1;
  roundRect(ctx, panelX, panelY, panelW, panelH, 8);
  ctx.stroke();

  // "LOST IN THE DARK" small caps
  ctx.fillStyle = PALETTE.textDim;
  ctx.font = '500 18px ui-monospace, "Menlo", "Consolas", monospace';
  ctx.textAlign = 'center';
  drawSpacedText(ctx, 'LOST IN THE DARK', STAGE_W / 2, panelY + 50, 12);

  // "GAME OVER"
  ctx.fillStyle = PALETTE.forager;
  ctx.font = '700 64px ui-monospace, "Menlo", "Consolas", monospace';
  drawSpacedText(ctx, 'GAME OVER', STAGE_W / 2, panelY + 105, 12);

  // Score
  ctx.fillStyle = PALETTE.text;
  ctx.font = '600 36px ui-monospace, "Menlo", "Consolas", monospace';
  drawSpacedText(ctx, 'SCORE', panelX + 100, panelY + 200, 8);
  ctx.fillText(String(state.score).padStart(5, '0'), panelX + 200, panelY + 200);

  // Reached Depth
  ctx.fillStyle = PALETTE.textDim;
  ctx.font = '500 18px ui-monospace, "Menlo", "Consolas", monospace';
  drawSpacedText(ctx, 'REACHED DEPTH ' + state.depth, STAGE_W / 2, panelY + 250, 8);

  // Menu items
  const items = ['PLAY AGAIN', 'MENU'];
  for (let i = 0; i < items.length; i++) {
    const y = panelY + 295 + i * 35;
    const selected = i === state.menuIndex;
    if (selected) {
      ctx.fillStyle = PALETTE.text;
      const text = items[i];
      ctx.font = '500 24px ui-monospace, "Menlo", "Consolas", monospace';
      const tw = ctx.measureText(text).width;
      // arrows
      ctx.fillStyle = PALETTE.forager;
      ctx.beginPath();
      ctx.moveTo(STAGE_W / 2 - tw / 2 - 26, y);
      ctx.lineTo(STAGE_W / 2 - tw / 2 - 16, y - 8);
      ctx.lineTo(STAGE_W / 2 - tw / 2 - 16, y + 8);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(STAGE_W / 2 + tw / 2 + 26, y);
      ctx.lineTo(STAGE_W / 2 + tw / 2 + 16, y - 8);
      ctx.lineTo(STAGE_W / 2 + tw / 2 + 16, y + 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = PALETTE.text;
    } else {
      ctx.fillStyle = PALETTE.textDim;
    }
    drawSpacedText(ctx, items[i], STAGE_W / 2, y, 6);
  }
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawAtmosphericBackdrop(ctx: CanvasRenderingContext2D, state: GameState, assets: AssetBundle) {
  // Draw a few small dim maze pockets behind the menu to give atmosphere.
  if (!state.maze) return;
  // Use a pre-cropped view: just draw a small portion of the maze somewhere
  // and dim it. Pick a few open tiles, draw them with their lit pocket.
  ctx.save();
  ctx.globalAlpha = 0.65;
  // top-left pocket
  drawMazePocket(ctx, state, assets, 0, 0, 8, 6, 200, 140, 320, 200);
  // top-right pocket
  drawMazePocket(ctx, state, assets, 18, 0, 8, 6, 880, 140, 320, 200);
  // bottom-left pocket
  drawMazePocket(ctx, state, assets, 0, 12, 8, 6, 200, 460, 320, 200);
  ctx.restore();
}

function drawMazePocket(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  assets: AssetBundle,
  c0: number,
  r0: number,
  cw: number,
  rh: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) {
  if (!state.maze) return;
  const wasSmoothing = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  // Clip
  ctx.save();
  roundRect(ctx, dx, dy, dw, dh, 80);
  ctx.clip();
  // Light gradient
  const grad = ctx.createRadialGradient(dx + dw / 2, dy + dh / 2, 0, dx + dw / 2, dy + dh / 2, dw / 1.5);
  grad.addColorStop(0, 'rgba(70, 240, 224, 0.18)');
  grad.addColorStop(1, 'rgba(70, 240, 224, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(dx, dy, dw, dh);
  // Tiles
  const sx = (cw * TILE) / dw;
  const sy = (rh * TILE) / dh;
  for (let r = r0; r < r0 + rh; r++) {
    for (let c = c0; c < c0 + cw; c++) {
      if (c < 0 || c >= state.maze.cols || r < 0 || r >= state.maze.rows) continue;
      const isWall = state.maze.cells[r][c] === 0;
      let frame: number;
      if (isWall) {
        let mask = 0;
        if (r > 0 && state.maze.cells[r - 1][c] === 0) mask |= 1;
        if (c < state.maze.cols - 1 && state.maze.cells[r][c + 1] === 0) mask |= 2;
        if (r < state.maze.rows - 1 && state.maze.cells[r + 1][c] === 0) mask |= 4;
        if (c > 0 && state.maze.cells[r][c - 1] === 0) mask |= 8;
        frame = mask;
      } else {
        frame = 16;
      }
      const img = assets.walls[frame];
      const tx = dx + (c - c0) * sx;
      const ty = dy + (r - r0) * sy;
      ctx.drawImage(img, tx, ty, sx + 1, sy + 1);
    }
  }
  // Plankton motes
  ctx.fillStyle = PALETTE.plankton;
  for (let i = 0; i < 5; i++) {
    const px = dx + Math.random() * dw;
    const py = dy + Math.random() * dh;
    ctx.beginPath();
    ctx.arc(px, py, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  // Small forager
  const fimg = assets.forager[0];
  const fx = dx + dw / 2;
  const fy = dy + dh / 2;
  ctx.drawImage(fimg, fx - 16, fy - 16);
  // Lure
  const limg = assets.lure[8];
  ctx.drawImage(limg, dx + dw * 0.7, dy + dh * 0.3);
  ctx.restore();
  ctx.imageSmoothingEnabled = wasSmoothing;
}

export function drawPauseMenu(ctx: CanvasRenderingContext2D, state: GameState) {
  ctx.save();
  ctx.fillStyle = 'rgba(3, 6, 12, 0.7)';
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);

  ctx.fillStyle = PALETTE.text;
  ctx.font = '700 64px ui-monospace, "Menlo", "Consolas", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PAUSED', STAGE_W / 2, STAGE_H / 2 - 80);

  const items = ['RESUME', 'RESTART', 'QUIT TO MENU'];
  for (let i = 0; i < items.length; i++) {
    const y = STAGE_H / 2 - 10 + i * 50;
    const selected = i === state.menuIndex;
    if (selected) {
      ctx.fillStyle = PALETTE.text;
      const text = items[i];
      ctx.font = '500 28px ui-monospace, "Menlo", "Consolas", monospace';
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = PALETTE.forager;
      ctx.beginPath();
      ctx.moveTo(STAGE_W / 2 - tw / 2 - 26, y);
      ctx.lineTo(STAGE_W / 2 - tw / 2 - 16, y - 8);
      ctx.lineTo(STAGE_W / 2 - tw / 2 - 16, y + 8);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(STAGE_W / 2 + tw / 2 + 26, y);
      ctx.lineTo(STAGE_W / 2 + tw / 2 + 16, y - 8);
      ctx.lineTo(STAGE_W / 2 + tw / 2 + 16, y + 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = PALETTE.text;
    } else {
      ctx.fillStyle = PALETTE.textDim;
    }
    drawSpacedText(ctx, items[i], STAGE_W / 2, y, 8);
  }
  ctx.restore();
}

export function drawDiveCountdown(ctx: CanvasRenderingContext2D, state: GameState) {
  ctx.save();
  ctx.fillStyle = 'rgba(3, 6, 12, 0.55)';
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  ctx.fillStyle = PALETTE.forager;
  ctx.font = '700 72px ui-monospace, "Menlo", "Consolas", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = PALETTE.forager;
  ctx.shadowBlur = 24;
  ctx.fillText('DIVE ' + Math.ceil(state.diveCountdown), STAGE_W / 2, STAGE_H / 2);
  ctx.restore();
}

export function drawTrenchCleared(ctx: CanvasRenderingContext2D, state: GameState) {
  ctx.save();
  ctx.fillStyle = 'rgba(3, 6, 12, 0.6)';
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  ctx.fillStyle = PALETTE.forager;
  ctx.font = '700 56px ui-monospace, "Menlo", "Consolas", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DEPTH ' + state.depth + ' CLEARED', STAGE_W / 2, STAGE_H / 2 - 20);
  ctx.fillStyle = PALETTE.text;
  ctx.font = '500 28px ui-monospace, "Menlo", "Consolas", monospace';
  ctx.fillText('+' + 500, STAGE_W / 2, STAGE_H / 2 + 30);
  ctx.restore();
}
