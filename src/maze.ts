// Maze generation and tile-based movement helpers.
//
// The maze is a 36 x 18 tile grid. Each tile is either a wall (rock, impassable)
// or open (corridor, passable). Corridors are exactly one tile wide.
//
// We carve a randomized DFS spanning tree directly on the LEFT half of the
// tile grid (cols 0..17). Every tile in the left half is visited by the tree,
// so every tile in the left half becomes open. The spanning tree gives exactly
// one path between any two open tiles — a perfect maze.
//
// We then mirror the left half onto the right half (cols 18..35). The seam
// between col 17 and col 18 is a wall by default; we open it at a few rows to
// bridge the two halves.
//
// Loops and dead-end elimination: the spanning tree has many dead ends. We
// open additional wall tiles (carefully, to avoid creating 2x2 open blocks)
// to give every open tile a degree of at least 2. Mirrored operations keep
// the maze left-right symmetric.

import { GRID_COLS, GRID_ROWS, MAZE_X0, MAZE_Y0, TILE } from './constants.js';

export type Cell = 0 | 1; // 0 wall, 1 open

export interface Maze {
  cells: Cell[][]; // cells[r][c]
  cols: number;
  rows: number;
  wrapRow: number;
  seamOpenRows: Set<number>;
  den: { c0: number; c1: number; r0: number; r1: number; gate: { c: number; r: number } };
  spawn: { c: number; r: number };
}

function makeCells(cols: number, rows: number, fill: Cell): Cell[][] {
  const out: Cell[][] = [];
  for (let r = 0; r < rows; r++) out.push(new Array<Cell>(cols).fill(fill));
  return out;
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0xffffffff;
  };
}

const DIRS = [
  { d: 'N' as const, dr: -1, dc: 0 },
  { d: 'E' as const, dr: 0, dc: 1 },
  { d: 'S' as const, dr: 1, dc: 0 },
  { d: 'W' as const, dr: 0, dc: -1 },
];

function oppositeDir(d: 'N' | 'E' | 'S' | 'W'): 'N' | 'E' | 'S' | 'W' {
  return d === 'N' ? 'S' : d === 'S' ? 'N' : d === 'E' ? 'W' : 'E';
}

// Check whether opening (nr, nc) would create a 2x2 open block anywhere in
// the 4-neighborhood of (nr, nc). A 2x2 block means two orthogonal neighbors
// of (nr, nc) are both open after the operation. (nr, nc) itself will be open.
function creates2x2(cells: Cell[][], nr: number, nc: number, cols: number, rows: number): boolean {
  const open = (r: number, c: number) =>
    r >= 0 && r < rows && c >= 0 && c < cols && cells[r][c] === 1;
  return (
    (open(nr - 1, nc) && open(nr, nc - 1)) ||
    (open(nr - 1, nc) && open(nr, nc + 1)) ||
    (open(nr + 1, nc) && open(nr, nc - 1)) ||
    (open(nr + 1, nc) && open(nr, nc + 1))
  );
}

function degreeOf(cells: Cell[][], c: number, r: number, cols: number, rows: number, seamOpenRows: Set<number>, wrapRow: number): number {
  let d = 0;
  if (r > 0 && cells[r - 1][c] === 1) d++;
  if (r < rows - 1 && cells[r + 1][c] === 1) d++;
  if (c > 0) {
    if (cells[r][c - 1] === 1) d++;
  } else if (r === wrapRow) d++;
  if (c < cols - 1) {
    if (cells[r][c + 1] === 1) d++;
  } else if (r === wrapRow) d++;
  if (c === 17 && seamOpenRows.has(r)) d++;
  if (c === 18 && seamOpenRows.has(r)) d++;
  return d;
}

// Add an open tile at (nr, nc) and its mirror, respecting 2x2 block avoidance
// and the seam.
function openWithMirror(
  cells: Cell[][],
  nr: number,
  nc: number,
  cols: number,
  rows: number,
  rng: () => number,
): boolean {
  if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) return false;
  if (cells[nr][nc] === 1) return false;
  if (creates2x2(cells, nr, nc, cols, rows)) return false;
  cells[nr][nc] = 1;
  const mc = cols - 1 - nc;
  if (mc !== nc) {
    if (!creates2x2(cells, nr, mc, cols, rows)) cells[nr][mc] = 1;
  }
  return true;
}

export function generateMaze(seed: number): Maze {
  const rng = makeRng(seed);
  const cols = GRID_COLS;
  const rows = GRID_ROWS;
  const halfWidth = cols / 2; // 18

  // Start with all walls
  const cells = makeCells(cols, rows, 0);

  // Randomized DFS spanning tree on the LEFT half.
  // Mark tiles as "open" as we visit them. The tree visits every tile in the
  // left half, so every tile there becomes a corridor tile.
  const sc = Math.floor(rng() * halfWidth);
  const sr = Math.floor(rng() * rows);
  cells[sr][sc] = 1;
  const stack: { c: number; r: number }[] = [{ c: sc, r: sr }];
  while (stack.length > 0) {
    const cur = stack[stack.length - 1];
    const candidates: { c: number; r: number }[] = [];
    if (cur.r > 0 && cells[cur.r - 1][cur.c] === 0) candidates.push({ c: cur.c, r: cur.r - 1 });
    if (cur.c < halfWidth - 1 && cells[cur.r][cur.c + 1] === 0) candidates.push({ c: cur.c + 1, r: cur.r });
    if (cur.r < rows - 1 && cells[cur.r + 1][cur.c] === 0) candidates.push({ c: cur.c, r: cur.r + 1 });
    if (cur.c > 0 && cells[cur.r][cur.c - 1] === 0) candidates.push({ c: cur.c - 1, r: cur.r });
    if (candidates.length === 0) {
      stack.pop();
      continue;
    }
    const next = candidates[Math.floor(rng() * candidates.length)];
    cells[next.r][next.c] = 1;
    stack.push(next);
  }

  // Mirror to the right half: col c in [0, halfWidth) -> col cols-1-c.
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < halfWidth; c++) {
      cells[r][cols - 1 - c] = cells[r][c];
    }
  }

  // Add loops by opening additional tiles (avoiding 2x2 blocks).
  // After mirroring, modifying the left half also opens the mirror on the right.
  for (let i = 0; i < 800; i++) {
    const c = Math.floor(rng() * cols);
    const r = Math.floor(rng() * rows);
    if (cells[r][c] !== 1) continue;
    // Pick a random wall neighbor
    const dirs = [...DIRS];
    for (let i = dirs.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [dirs[i], dirs[j]] = [dirs[j], dirs[i]];
    }
    for (const { dr, dc } of dirs) {
      const nr = r + dr;
      const nc = c + dc;
      if (openWithMirror(cells, nr, nc, cols, rows, rng)) break;
    }
  }

  // Eliminate dead ends (degree-1 open tiles) on the left half. For each
  // dead end, open one closed neighbor to bump degree to >= 2. The mirror
  // ensures symmetry.
  const seamOpenRows = new Set<number>();
  for (let pass = 0; pass < 30; pass++) {
    let fixed = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < halfWidth; c++) {
        if (cells[r][c] !== 1) continue;
        const deg = degreeOf(cells, c, r, cols, rows, seamOpenRows, -1);
        if (deg >= 2) continue;
        const dirs = [...DIRS];
        for (let i = dirs.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [dirs[i], dirs[j]] = [dirs[j], dirs[i]];
        }
        for (const { dr, dc } of dirs) {
          const nr = r + dr;
          const nc = c + dc;
          if (openWithMirror(cells, nr, nc, cols, rows, rng)) {
            fixed++;
            break;
          }
        }
      }
    }
    if (fixed === 0) break;
  }

  // Place the den: a 4x4 chamber at the center, with walls and a single gate.
  // The forager cannot enter; predators exit through the gate.
  const den = {
    c0: 16,
    c1: 19,
    r0: 6,
    r1: 9,
    gate: { c: 17, r: 5 },
  };
  for (let r = den.r0; r <= den.r1; r++) {
    for (let c = den.c0; c <= den.c1; c++) cells[r][c] = 1;
  }
  // Top wall row 5 with gate (col 17 and 18)
  for (let c = den.c0; c <= den.c1; c++) {
    cells[5][c] = c === den.gate.c || c === den.gate.c + 1 ? 1 : 0;
  }
  // Bottom wall row 10
  for (let c = den.c0; c <= den.c1; c++) cells[10][c] = 0;
  // Left wall col 15
  for (let r = den.r0; r <= den.r1; r++) cells[r][15] = 0;
  // Right wall col 20
  for (let r = den.r0; r <= den.r1; r++) cells[r][20] = 0;

  // Re-apply solid border on all four sides, except for the wrap row at the
  // left/right edges.
  for (let c = 0; c < cols; c++) {
    cells[0][c] = 0;
    cells[rows - 1][c] = 0;
  }
  for (let r = 0; r < rows; r++) {
    cells[r][0] = 0;
    cells[r][cols - 1] = 0;
  }

  // Choose a wrap row: a row where col 0 and col cols-1 are both open after
  // border re-application. Prefer rows in the lower half (rows 11..17) so the
  // forager spawn ends up in the lower half of the maze.
  let wrapRow = -1;
  for (const r of [12, 13, 11, 14, 15, 16, 10, 9, 17, 8, 7, 6, 5, 4, 3, 2, 1, 0]) {
    if (cells[r][1] === 1 && cells[r][cols - 2] === 1) {
      wrapRow = r;
      break;
    }
  }
  if (wrapRow < 0) {
    // Fallback: pick a row where col 0 is open (after we open it below)
    wrapRow = 12;
  }
  // Open the wrap edges
  cells[wrapRow][0] = 1;
  cells[wrapRow][cols - 1] = 1;

  // Add seam bridges: rows where col 17 and col 18 are both open get added
  // to seamOpenRows. We pick a few such rows.
  const candidates: number[] = [];
  for (let r = 0; r < rows; r++) {
    if (r === den.gate.r) continue;
    if (r >= den.r0 - 1 && r <= den.r1 + 1) continue;
    if (cells[r][17] === 1 && cells[r][18] === 1) candidates.push(r);
  }
  // Shuffle
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  for (let i = 0; i < Math.min(3, candidates.length); i++) {
    seamOpenRows.add(candidates[i]);
  }
  // Also open the seam at the den gate row
  seamOpenRows.add(den.gate.r);
  // And at the wrap row so the forager's spawn is reachable across the seam
  if (cells[wrapRow][17] === 1) seamOpenRows.add(wrapRow);

  // Forager spawn: on the centerline (col 17), on the wrap row
  const spawn = { c: 17, r: wrapRow };
  cells[spawn.r][spawn.c] = 1;
  cells[spawn.r][spawn.c + 1] = 1;
  if (cells[spawn.r][spawn.c] === 1 && cells[spawn.r][spawn.c + 1] === 1) {
    seamOpenRows.add(spawn.r);
  }

  return { cells, cols, rows, wrapRow, seamOpenRows, den, spawn };
}

export function tileToPixel(c: number, r: number): { x: number; y: number } {
  return { x: MAZE_X0 + c * TILE, y: MAZE_Y0 + r * TILE };
}

export function isInDen(m: Maze, c: number, r: number): boolean {
  return c >= m.den.c0 && c <= m.den.c1 && r >= m.den.r0 && r <= m.den.r1;
}

export function denCenter(m: Maze): { c: number; r: number } {
  return { c: Math.floor((m.den.c0 + m.den.c1) / 2), r: Math.floor((m.den.r0 + m.den.r1) / 2) };
}

// True if the forager/predator can move between two adjacent tiles.
export function canPass(m: Maze, c1: number, r1: number, c2: number, r2: number): boolean {
  if (c1 < 0 || c1 >= m.cols || r1 < 0 || r1 >= m.rows) return false;
  if (c2 < 0 || c2 >= m.cols || r2 < 0 || r2 >= m.rows) return false;
  if (m.cells[r1][c1] !== 1 || m.cells[r2][c2] !== 1) return false;
  const dc = c2 - c1;
  const dr = r2 - r1;
  if (Math.abs(dc) + Math.abs(dr) !== 1) return false;
  if (dr !== 0) return true;
  // horizontal move
  if (Math.abs(dc) === 1) {
    if ((c1 === 17 && c2 === 18) || (c1 === 18 && c2 === 17)) {
      return m.seamOpenRows.has(r1);
    }
    return true;
  }
  return false;
}

export function applyWrap(m: Maze, x: number, y: number): { x: number; y: number } {
  const { x: tlx, y: tly } = tileToPixel(0, m.wrapRow);
  const { x: trx } = tileToPixel(m.cols - 1, m.wrapRow);
  if (y < tly || y >= tly + TILE) return { x, y };
  if (x < tlx) return { x: trx + TILE - (tlx - x), y };
  if (x >= trx + TILE) return { x: tlx + (x - (trx + TILE)), y };
  return { x, y };
}

export function wrapRowY(m: Maze): number {
  return tileToPixel(0, m.wrapRow).y;
}
