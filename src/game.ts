// Main game engine. Owns the GameState, runs the fixed-timestep simulation,
// calls the renderer, dispatches input to game logic.

import {
  STAGE_W,
  STAGE_H,
  MAZE_X0,
  MAZE_Y0,
  GRID_COLS,
  GRID_ROWS,
  TILE,
  FORAGER_SPEED,
  FIXED_DT,
  VISION_BASE,
  VISION_GAIN,
  BRIGHTNESS_PER_EAT,
  BRIGHTNESS_HALF_LIFE,
  SONAR_COOLDOWN,
  SONAR_MIN_RANGE_TILES,
  SONAR_MARK_TIME,
  SONAR_PULSE_DURATION,
  INK_COOLDOWN,
  INK_RADIUS,
  INK_LIFETIME,
  LURE_SPEED,
  LURE_LINGER,
  LURE_TELL_RANGE,
  LURE_DET_BASE,
  LURE_DET_GAIN,
  LISTENER_PATROL,
  LISTENER_TOP,
  LISTENER_ACCEL,
  LISTENER_TURN_MAX,
  LISTENER_HEAR_RANGE,
  LISTENER_HUNT_TIME,
  LISTENER_PULSE_INTERVAL,
  LISTENER_PULSE_DURATION,
  FLAREFISH_SPEED,
  FLAREFISH_FLARE_INTERVAL,
  FLAREFISH_FLARE_CHARGE,
  FLAREFISH_FLARE_BLOOM,
  FLAREFISH_FLARE_FADE,
  FLAREFISH_FLARE_RADIUS,
  FLAREFISH_HUNT_TIME,
  DRIFTER_SPAWN_INTERVAL,
  DRIFTER_SPEED,
  DRIFTER_LIFETIME,
  DRIFTER_SCORE,
  PLANKTON_SCORE,
  TRENCH_CLEAR_BONUS,
  START_LIVES,
  DEPTH_SPEED_PER_LEVEL,
  DEPTH_SPEED_CAP,
  PALETTE,
  DIRECTIONS,
  dirIndex,
  opposite,
  tileCenter,
  inGrid,
  pointToTile,
} from './constants.js';
import { generateMaze, canPass, tileToPixel, isInDen, denCenter, applyWrap, wrapRowY } from './maze.js';
import type { Maze } from './maze.js';
import { loadAssets } from './assets.js';
import type { AssetBundle } from './assets.js';
import {
  type GameState,
  type Forager,
  type Predator,
  type Plankton,
  type Drifter,
  type InkCloud,
  type ActiveSonar,
  type SonarMark,
  type ListenerPulse,
  type MenuItem,
  type Screen,
  type Facing,
  makeVisibility,
  makeVisibilityEver,
  visSet,
} from './state.js';
import { Input } from './input.js';
import { AudioBus } from './audio.js';
import {
  fitCanvas,
  applyTransform,
  drawTrenchBase,
  drawForagerLight,
  drawForager,
  drawPredators,
  drawPlankton,
  drawDrifter,
  drawSonarEffect,
  drawListenerPulses,
  drawFlarefishCharges,
  drawInkClouds,
  drawSonarMarks,
  drawHUD,
  drawTitleScreen,
  drawHowToPlay,
  drawGameOver,
  drawPauseMenu,
  drawDiveCountdown,
  drawTrenchCleared,
} from './renderer.js';

const MAX_FRAME_DT = 1 / 20; // cap to keep simulation stable when tab is backgrounded

export class Game {
  state: GameState;
  input: Input;
  audio: AudioBus;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  fit: { scale: number; ox: number; oy: number } = { scale: 1, ox: 0, oy: 0 };
  acc = 0;
  last = 0;
  raf = 0;
  booted = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('no 2d context');
    this.ctx = ctx;
    this.input = new Input();
    this.audio = new AudioBus();
    this.state = this.makeEmptyState();
  }

  makeEmptyState(): GameState {
    return {
      assets: undefined as unknown as AssetBundle,
      screen: 'title',
      prevScreen: 'title',
      maze: null,
      visibility: makeVisibility(),
      visibilityEver: makeVisibilityEver(),
      forager: {
        x: 0,
        y: 0,
        facing: 'down',
        moving: false,
        moveAnim: 0,
        tileC: 0,
        tileR: 0,
        desired: null,
        currentDir: null,
        bump: 0,
      },
      predators: [],
      plankton: [],
      drifter: null,
      inkClouds: [],
      activeSonar: null,
      sonarMarks: [],
      listenerPulses: [],
      score: 0,
      lives: START_LIVES,
      depth: 1,
      sonarCooldownLeft: 0,
      inkCooldownLeft: 0,
      brightnessG: 0,
      visionRadius: VISION_BASE,
      simTime: 0,
      diveCountdown: 0,
      clearedTimer: 0,
      muted: false,
      menuItems: [
        { label: 'DIVE', action: 'dive' },
        { label: 'HOW TO PLAY', action: 'howto' },
      ],
      menuIndex: 0,
      modeLabel: 'TRENCH',
      desiredDir: null,
      drifterTimer: 5,
      audio: null,
      planktonAlpha: 1,
    };
  }

  async boot() {
    this.state.assets = await loadAssets();
    this.input.attach(this.canvas);
    this.handleResize();
    window.addEventListener('resize', this.handleResize);
    this.booted = true;
    this.last = performance.now();
    this.loop();
  }

  handleResize = () => {
    this.fit = fitCanvas(this.canvas);
  };

  loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    if (!this.booted) return;
    const now = performance.now();
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > MAX_FRAME_DT) dt = MAX_FRAME_DT;
    this.acc += dt;
    // Fixed-timestep simulation
    while (this.acc >= FIXED_DT) {
      this.update(FIXED_DT);
      this.acc -= FIXED_DT;
    }
    this.render();
    this.input.endFrame();
  };

  // ---- state transitions ----

  startNewGame() {
    this.state.score = 0;
    this.state.lives = START_LIVES;
    this.state.depth = 1;
    this.startTrench();
    this.state.screen = 'dive';
    this.state.diveCountdown = 2.5;
  }

  startTrench() {
    // Build maze (use depth as seed for variety)
    const seed = (this.state.depth * 7919) ^ 12345;
    const maze = generateMaze(seed);
    this.state.maze = maze;
    this.state.visibility = makeVisibility();
    // NOTE: visibilityEver is per-trench, per spec ("once a tile is revealed
    // by any source, it stays remembered for the rest of the current trench")
    this.state.visibilityEver = makeVisibilityEver();
    this.state.predators = [];
    this.state.plankton = [];
    this.state.inkClouds = [];
    this.state.activeSonar = null;
    this.state.sonarMarks = [];
    this.state.listenerPulses = [];
    this.state.drifter = null;
    this.state.drifterTimer = DRIFTER_SPAWN_INTERVAL;
    this.state.sonarCooldownLeft = 0;
    this.state.inkCooldownLeft = 0;
    this.state.brightnessG = 0;
    this.state.visionRadius = VISION_BASE;
    this.state.simTime = 0;

    // Place forager
    const sc = maze.spawn.c;
    const sr = maze.spawn.r;
    const center = tileCenter(sc, sr);
    this.state.forager = {
      x: center.x,
      y: center.y,
      facing: 'left',
      moving: false,
      moveAnim: 0,
      tileC: sc,
      tileR: sr,
      desired: null,
      currentDir: null,
      bump: 0,
    };

    // Plankton on every open tile except the den and the wrap edge tiles
    for (let r = 0; r < maze.rows; r++) {
      for (let c = 0; c < maze.cols; c++) {
        if (maze.cells[r][c] !== 1) continue;
        if (isInDen(maze, c, r)) continue;
        // skip wrap edge tiles (so wrap doesn't strand food)
        if (r === maze.wrapRow && (c === 0 || c === maze.cols - 1)) continue;
        const cc = tileCenter(c, r);
        this.state.plankton.push({ c, r, x: cc.x, y: cc.y, eaten: false });
      }
    }

    // Place predators in the den
    const speedMul = depthSpeedMul(this.state.depth);
    const dc = denCenter(maze);
    const lurePos = tileCenter(dc.c, dc.r);
    const listenerPos = tileCenter(dc.c, dc.r);
    const flarePos = tileCenter(dc.c, dc.r);
    this.state.predators = [
      makePredator('lure', lurePos.x, lurePos.y, dc.c, dc.r, speedMul, 0),
      makePredator('listener', listenerPos.x, listenerPos.y, dc.c, dc.r, speedMul, 5.0),
      makePredator('flarefish', flarePos.x, flarePos.y, dc.c, dc.r, speedMul, 10.0),
    ];
  }

  descend() {
    this.state.score += TRENCH_CLEAR_BONUS;
    this.audio.descend();
    this.state.depth++;
    this.state.clearedTimer = 1.8;
    this.state.screen = 'cleared';
  }

  loseLife() {
    this.audio.caught();
    this.state.lives--;
    if (this.state.lives <= 0) {
      this.state.screen = 'gameover';
      this.state.menuIndex = 0;
      return;
    }
    // Reset forager and predators
    const maze = this.state.maze!;
    const sc = maze.spawn.c;
    const sr = maze.spawn.r;
    const center = tileCenter(sc, sr);
    this.state.forager = {
      x: center.x,
      y: center.y,
      facing: 'left',
      moving: false,
      moveAnim: 0,
      tileC: sc,
      tileR: sr,
      desired: null,
      currentDir: null,
      bump: 0,
    };
    this.state.inkClouds = [];
    this.state.activeSonar = null;
    this.state.sonarMarks = [];
    this.state.listenerPulses = [];
    this.state.drifter = null;
    this.state.sonarCooldownLeft = 0;
    this.state.inkCooldownLeft = 0;
    this.state.brightnessG = 0;
    this.state.visionRadius = VISION_BASE;
    this.state.desiredDir = null;
    this.state.drifterTimer = 5;
    // Re-release predators with same schedule
    const speedMul = depthSpeedMul(this.state.depth);
    const dc = denCenter(maze);
    for (const p of this.state.predators) {
      const pos = tileCenter(dc.c, dc.r);
      p.x = pos.x;
      p.y = pos.y;
      p.tileC = dc.c;
      p.tileR = dc.r;
      p.inDen = true;
      p.state = 'patrol';
      p.currentDir = null;
      p.desired = null;
      p.moving = false;
      p.linger = 0;
      p.huntTimer = 0;
      p.listenerSpeed = LISTENER_PATROL * speedMul;
      p.flareState = 'idle';
      p.flareElapsed = 0;
      p.flareTimer = 0;
      p.speedMul = speedMul;
      if (p.kind === 'lure') p.releaseAt = 0;
      else if (p.kind === 'listener') p.releaseAt = 5.0;
      else p.releaseAt = 10.0;
    }
    this.state.screen = 'dive';
    this.state.diveCountdown = 2.0;
  }

  // ---- update ----

  update(dt: number) {
    this.handleInput();
    switch (this.state.screen) {
      case 'title':
        this.updateTitle(dt);
        break;
      case 'howto':
        this.updateHowTo(dt);
        break;
      case 'trench':
        this.updateTrench(dt);
        break;
      case 'dive':
        this.updateDive(dt);
        break;
      case 'paused':
        this.updatePaused(dt);
        break;
      case 'cleared':
        this.updateCleared(dt);
        break;
      case 'gameover':
        this.updateGameOver(dt);
        break;
    }
  }

  handleInput() {
    const inp = this.input;
    // Movement input -> desired direction
    let dir: Facing | null = null;
    if (inp.held.has('ArrowUp') || inp.held.has('w') || inp.held.has('W')) dir = 'up';
    else if (inp.held.has('ArrowDown') || inp.held.has('s') || inp.held.has('S')) dir = 'down';
    else if (inp.held.has('ArrowLeft') || inp.held.has('a') || inp.held.has('A')) dir = 'left';
    else if (inp.held.has('ArrowRight') || inp.held.has('d') || inp.held.has('D')) dir = 'right';
    this.state.desiredDir = dir;
  }

  updateTitle(_dt: number) {
    const inp = this.input;
    if (inp.consume('ArrowDown') || inp.consume('s') || inp.consume('S') || inp.consume('ArrowUp') || inp.consume('w') || inp.consume('W')) {
      this.state.menuIndex = (this.state.menuIndex + 1) % this.state.menuItems.length;
    }
    if (inp.consume('Enter') || inp.consume(' ')) {
      this.audio.resume();
      this.runMenuAction(this.state.menuItems[this.state.menuIndex].action);
    }
    if (inp.consume('m') || inp.consume('M')) {
      this.state.muted = !this.state.muted;
      this.audio.setMuted(this.state.muted);
    }
  }

  updateHowTo(_dt: number) {
    if (this.input.consume('Escape') || this.input.consume('Backspace')) {
      this.state.screen = 'title';
    }
  }

  runMenuAction(action: MenuItem['action']) {
    switch (action) {
      case 'dive':
        this.startNewGame();
        break;
      case 'howto':
        this.state.screen = 'howto';
        break;
      case 'menu':
        this.state.screen = 'title';
        break;
      case 'resume':
        this.state.screen = 'trench';
        break;
      case 'restart':
        this.state.score = 0;
        this.state.lives = START_LIVES;
        this.state.depth = 1;
        this.startNewGame();
        break;
      case 'playagain':
        this.state.score = 0;
        this.state.lives = START_LIVES;
        this.state.depth = 1;
        this.startNewGame();
        break;
    }
  }

  updateDive(dt: number) {
    this.state.diveCountdown -= dt;
    // Tiles get dimly lit so the player can see the maze
    this.recomputeVisibility();
    if (this.state.diveCountdown <= 0) {
      this.state.screen = 'trench';
    }
  }

  updateCleared(dt: number) {
    this.state.clearedTimer -= dt;
    if (this.state.clearedTimer <= 0) {
      this.startTrench();
      this.state.screen = 'dive';
      this.state.diveCountdown = 2.0;
    }
  }

  updatePaused(_dt: number) {
    const inp = this.input;
    if (inp.consume('ArrowDown') || inp.consume('s') || inp.consume('S')) {
      this.state.menuIndex = (this.state.menuIndex + 1) % 3;
    } else if (inp.consume('ArrowUp') || inp.consume('w') || inp.consume('W')) {
      this.state.menuIndex = (this.state.menuIndex + 2) % 3;
    }
    if (inp.consume('Enter') || inp.consume(' ')) {
      const items: ('resume' | 'restart' | 'menu')[] = ['resume', 'restart', 'menu'];
      this.runMenuAction(items[this.state.menuIndex]);
    }
    if (inp.consume('Escape') || inp.consume('p') || inp.consume('P')) {
      this.state.screen = 'trench';
    }
  }

  updateGameOver(_dt: number) {
    const inp = this.input;
    if (inp.consume('ArrowDown') || inp.consume('s') || inp.consume('S')) {
      this.state.menuIndex = (this.state.menuIndex + 1) % 2;
    } else if (inp.consume('ArrowUp') || inp.consume('w') || inp.consume('W')) {
      this.state.menuIndex = (this.state.menuIndex + 1) % 2;
    }
    if (inp.consume('Enter') || inp.consume(' ')) {
      if (this.state.menuIndex === 0) {
        // play again
        this.state.score = 0;
        this.state.lives = START_LIVES;
        this.state.depth = 1;
        this.startNewGame();
      } else {
        this.state.screen = 'title';
      }
    }
    if (inp.consume('Escape')) {
      this.state.screen = 'title';
    }
  }

  updateTrench(dt: number) {
    const state = this.state;
    state.simTime += dt;

    // Pause check
    if (this.input.consume('Escape') || this.input.consume('p') || this.input.consume('P')) {
      state.screen = 'paused';
      state.menuIndex = 0;
      return;
    }
    if (this.input.consume('m') || this.input.consume('M')) {
      state.muted = !state.muted;
      this.audio.setMuted(state.muted);
    }

    // Sonar
    if (this.input.consume(' ') && state.sonarCooldownLeft <= 0) {
      this.fireSonar();
    }

    // Ink
    if ((this.input.consume('Shift') || this.input.consume('ShiftLeft') || this.input.consume('ShiftRight')) && state.inkCooldownLeft <= 0) {
      this.fireInk();
    }

    // Cooldowns
    state.sonarCooldownLeft = Math.max(0, state.sonarCooldownLeft - dt);
    state.inkCooldownLeft = Math.max(0, state.inkCooldownLeft - dt);

    // Brightness decay
    state.brightnessG = state.brightnessG * Math.pow(0.5, dt / BRIGHTNESS_HALF_LIFE);
    if (state.brightnessG < 0.001) state.brightnessG = 0;
    state.visionRadius = VISION_BASE + VISION_GAIN * state.brightnessG;

    // Forager movement
    this.updateForager(dt);

    // Eat plankton
    for (const p of state.plankton) {
      if (p.eaten) continue;
      const dx = p.x - state.forager.x;
      const dy = p.y - state.forager.y;
      if (dx * dx + dy * dy < 18 * 18) {
        p.eaten = true;
        state.score += PLANKTON_SCORE;
        state.brightnessG = Math.min(1, state.brightnessG + BRIGHTNESS_PER_EAT);
        this.audio.eat();
      }
    }

    // Drifter update / spawn
    this.updateDrifter(dt);

    // Predators
    this.updatePredators(dt);

    // Active sonar / marks
    if (state.activeSonar) {
      state.activeSonar.elapsed += dt;
      if (state.activeSonar.elapsed >= state.activeSonar.duration) state.activeSonar = null;
    }
    for (let i = state.sonarMarks.length - 1; i >= 0; i--) {
      const m = state.sonarMarks[i];
      m.elapsed += dt;
      if (m.elapsed >= m.duration) state.sonarMarks.splice(i, 1);
    }
    for (let i = state.listenerPulses.length - 1; i >= 0; i--) {
      const p = state.listenerPulses[i];
      p.elapsed += dt;
      if (p.elapsed >= p.duration) state.listenerPulses.splice(i, 1);
    }

    // Ink clouds
    for (let i = state.inkClouds.length - 1; i >= 0; i--) {
      const c = state.inkClouds[i];
      c.elapsed += dt;
      if (c.elapsed >= c.lifetime) state.inkClouds.splice(i, 1);
    }

    // Visibility recompute
    this.recomputeVisibility();

    // Contact check
    for (const p of state.predators) {
      if (p.inDen) continue;
      const dx = p.x - state.forager.x;
      const dy = p.y - state.forager.y;
      if (dx * dx + dy * dy < 18 * 18) {
        this.loseLife();
        return;
      }
    }

    // Check trench cleared
    if (state.plankton.every((p) => p.eaten) && state.screen === 'trench') {
      this.descend();
    }
  }

  updateForager(dt: number) {
    const f = this.state.forager;
    const desired = this.state.desiredDir;
    f.desired = desired;

    // Reversing is allowed at any time
    if (desired && f.currentDir && opposite(f.currentDir) === desired) {
      f.currentDir = desired;
      f.facing = desired;
    }

    // If we have a desired direction, try to apply it at the next tile center
    if (f.currentDir == null && desired != null) {
      // Check if we can start in that direction
      const dir = DIRECTIONS[dirIndex(desired)];
      const tc = f.tileC + dir.x;
      const tr = f.tileR + dir.y;
      const m = this.state.maze!;
      if (canPass(m, f.tileC, f.tileR, tc, tr)) {
        f.currentDir = desired;
        f.facing = desired;
      }
    } else if (f.currentDir != null && desired != null) {
      // At tile center, try to switch
      const center = tileCenter(f.tileC, f.tileR);
      const dx = center.x - f.x;
      const dy = center.y - f.y;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
        // At center, try to switch to desired
        if (f.currentDir !== desired) {
          const dir = DIRECTIONS[dirIndex(desired)];
          const tc = f.tileC + dir.x;
          const tr = f.tileR + dir.y;
          const m = this.state.maze!;
          if (canPass(m, f.tileC, f.tileR, tc, tr)) {
            f.currentDir = desired;
            f.facing = desired;
          }
        }
      }
    }

    // Move
    f.moving = f.currentDir != null;
    if (f.currentDir) {
      const dir = DIRECTIONS[dirIndex(f.currentDir)];
      const dist = FORAGER_SPEED * dt;
      let nx = f.x + dir.x * dist;
      let ny = f.y + dir.y * dist;
      // Check if we've crossed a tile boundary
      const newTile = pointToTile(nx, ny);
      if (newTile.c !== f.tileC || newTile.r !== f.tileR) {
        // We must have moved exactly one tile in the current direction
        const expectedC = f.tileC + dir.x;
        const expectedR = f.tileR + dir.y;
        // We can only cross if the new tile is open
        const m = this.state.maze!;
        if (!inGrid(newTile.c, newTile.r) || m.cells[newTile.r][newTile.c] !== 1) {
          // Also check wrap tunnel
          if (
            !(f.currentDir === 'left' && f.tileC === 0 && f.tileR === m.wrapRow) &&
            !(f.currentDir === 'right' && f.tileC === m.cols - 1 && f.tileR === m.wrapRow)
          ) {
            // hit a wall — stop at the center of the current tile
            f.x = f.tileC * TILE + TILE / 2 + MAZE_X0;
            f.y = f.tileR * TILE + TILE / 2 + MAZE_Y0;
            f.currentDir = null;
            f.moving = false;
            return;
          }
        }
        f.tileC = newTile.c;
        f.tileR = newTile.r;
      }
      f.x = nx;
      f.y = ny;
      // Wrap horizontal at left/right edges
      if (f.x < MAZE_X0 - TILE / 2) {
        f.x += TILE * this.state.maze!.cols;
      } else if (f.x > MAZE_X0 + TILE * this.state.maze!.cols - TILE / 2) {
        f.x -= TILE * this.state.maze!.cols;
      }
      // Animation
      f.moveAnim += dt * 8;
      if (f.moveAnim > 1) f.moveAnim -= 1;
    } else {
      f.moveAnim = 0;
    }
  }

  fireSonar() {
    const state = this.state;
    state.sonarCooldownLeft = SONAR_COOLDOWN;
    state.activeSonar = {
      x: state.forager.x,
      y: state.forager.y,
      tiles: sonarRangeTiles(state.depth),
      duration: SONAR_PULSE_DURATION,
      elapsed: 0,
      tint: PALETTE.sonar,
    };
    this.audio.sonar();
    // Flood through corridors
    const flooded = floodTiles(state.maze!, state.forager.tileC, state.forager.tileR, sonarRangeTiles(state.depth));
    for (const [c, r] of flooded) {
      // Reveal and remember
      visSet(state.visibility, c, r, 2);
      state.visibilityEver[r * GRID_COLS + c] = 1;
    }
    // Mark predators in flooded set
    for (const p of state.predators) {
      if (p.inDen) continue;
      const isMarked = flooded.some(([c, r]) => c === p.tileC && r === p.tileR);
      if (isMarked) {
        const idx = state.sonarMarks.findIndex((m) => m.c === p.tileC && m.r === p.tileR);
        if (idx < 0) {
          state.sonarMarks.push({
            x: p.x,
            y: p.y,
            c: p.tileC,
            r: p.tileR,
            duration: SONAR_MARK_TIME,
            elapsed: 0,
            kind: p.kind,
          });
        }
        // Listener is strongly attracted: hunt timer refreshed
        if (p.kind === 'listener') {
          p.state = 'hunt';
          p.fixC = state.forager.tileC;
          p.fixR = state.forager.tileR;
          p.huntTimer = LISTENER_HUNT_TIME;
        } else {
          // Lure / Flarefish: alert (not full hunt, just awareness)
          if (p.kind === 'lure') {
            // alert
          }
        }
      }
    }
    // Drifter in flooded set
    if (state.drifter) {
      const isMarked = flooded.some(([c, r]) => c === state.drifter!.c && r === state.drifter!.r);
      if (isMarked) {
        state.sonarMarks.push({
          x: state.drifter.x,
          y: state.drifter.y,
          c: state.drifter.c,
          r: state.drifter.r,
          duration: SONAR_MARK_TIME,
          elapsed: 0,
          kind: 'drifter',
        });
      }
    }
  }

  fireInk() {
    const state = this.state;
    state.inkCooldownLeft = INK_COOLDOWN;
    state.inkClouds.push({
      x: state.forager.x,
      y: state.forager.y,
      radius: INK_RADIUS,
      lifetime: INK_LIFETIME,
      elapsed: 0,
    });
    this.audio.ink();
  }

  updateDrifter(dt: number) {
    const state = this.state;
    state.drifterTimer -= dt;
    if (!state.drifter && state.drifterTimer <= 0 && state.plankton.some((p) => !p.eaten)) {
      // Spawn at den gate
      const maze = state.maze!;
      const g = maze.den.gate;
      const center = tileCenter(g.c, g.r);
      state.drifter = {
        c: g.c,
        r: g.r,
        x: center.x,
        y: center.y,
        currentDir: 'up',
        life: DRIFTER_LIFETIME,
        alive: true,
      };
      state.drifterTimer = DRIFTER_SPAWN_INTERVAL;
    }
    if (state.drifter) {
      const d = state.drifter;
      d.life -= dt;
      if (d.life <= 0) {
        state.drifter = null;
      } else {
        // Move slowly
        if (!d.currentDir) d.currentDir = randomDir(state.maze!, d.c, d.r);
        const dir = DIRECTIONS[dirIndex(d.currentDir)];
        const dist = DRIFTER_SPEED * dt;
        const nx = d.x + dir.x * dist;
        const ny = d.y + dir.y * dist;
        const newTile = pointToTile(nx, ny);
        if (newTile.c !== d.c || newTile.r !== d.r) {
          // check passable
          if (!canPass(state.maze!, d.c, d.r, newTile.c, newTile.r)) {
            // pick a new direction at the center
            d.x = d.c * TILE + TILE / 2 + MAZE_X0;
            d.y = d.r * TILE + TILE / 2 + MAZE_Y0;
            d.currentDir = randomDirExcluding(state.maze!, d.c, d.r, opposite(d.currentDir));
          } else {
            d.c = newTile.c;
            d.r = newTile.r;
            d.x = nx;
            d.y = ny;
            // if at junction, pick a new direction
            const nbrs = openNeighbors(state.maze!, d.c, d.r);
            if (nbrs.length > 2) {
              d.currentDir = randomDirExcluding(state.maze!, d.c, d.r, opposite(d.currentDir));
            }
          }
        } else {
          d.x = nx;
          d.y = ny;
        }
        // Eat drifter if forager overlaps
        const ddx = d.x - state.forager.x;
        const ddy = d.y - state.forager.y;
        if (ddx * ddx + ddy * ddy < 18 * 18) {
          d.alive = false;
          state.drifter = null;
          state.score += DRIFTER_SCORE;
          this.audio.eat();
        }
      }
    }
  }

  updatePredators(dt: number) {
    const state = this.state;
    for (const p of state.predators) {
      // Manage release from den
      if (p.inDen) {
        if (state.simTime >= p.releaseAt) {
          p.inDen = false;
          // place at the den gate
          const g = state.maze!.den.gate;
          const center = tileCenter(g.c, g.r);
          p.x = center.x;
          p.y = center.y;
          p.tileC = g.c;
          p.tileR = g.r;
          p.currentDir = 'up';
          p.facing = 'up';
          p.moving = true;
        } else {
          continue;
        }
      }

      // Run AI
      switch (p.kind) {
        case 'lure':
          this.aiLure(p, dt);
          break;
        case 'listener':
          this.aiListener(p, dt);
          break;
        case 'flarefish':
          this.aiFlarefish(p, dt);
          break;
      }

      // Update lit flag
      const v = state.visibility[p.tileR][p.tileC];
      const marked = state.sonarMarks.some((m) => m.c === p.tileC && m.r === p.tileR);
      p.lit = v === 2 || marked;
    }
  }

  aiLure(p: Predator, dt: number) {
    const state = this.state;
    const maze = state.maze!;
    const blinded = this.isBlinded(p);

    // Lure's sense: line of sight, range based on G
    const detRange = LURE_DET_BASE + LURE_DET_GAIN * state.brightnessG;
    if (!blinded) {
      const fc = state.forager.tileC;
      const fr = state.forager.tileR;
      if (lineOfSight(maze, p.tileC, p.tileR, fc, fr) && chebyshev(p.tileC, p.tileR, fc, fr) * TILE <= detRange) {
        p.state = 'hunt';
        p.fixC = fc;
        p.fixR = fr;
        p.linger = LURE_LINGER;
      } else {
        if (p.state === 'hunt') {
          p.linger -= dt;
          if (p.linger <= 0) p.state = 'patrol';
        }
      }
    } else {
      p.state = 'patrol';
    }

    // Move
    if (p.state === 'hunt') {
      this.moveToward(p, dt, p.fixC, p.fixR, LURE_SPEED * p.speedMul);
      p.moving = true;
    } else {
      this.wander(p, dt, LURE_SPEED * p.speedMul);
      p.moving = p.currentDir != null;
    }
    if (!p.moving) {
      p.bobAnim = (p.bobAnim + dt * 4) % 1;
    } else {
      p.moveAnim = (p.moveAnim + dt * 6) % 1;
    }
  }

  aiListener(p: Predator, dt: number) {
    const state = this.state;
    const maze = state.maze!;
    // Listener hears if forager is within range
    const hearDist = chebyshev(p.tileC, p.tileR, state.forager.tileC, state.forager.tileR) * TILE;
    if (hearDist <= LISTENER_HEAR_RANGE) {
      p.state = 'hunt';
      p.fixC = state.forager.tileC;
      p.fixR = state.forager.tileR;
      p.huntTimer = LISTENER_HUNT_TIME;
    } else if (p.state === 'hunt' && p.huntTimer > 0) {
      p.huntTimer -= dt;
      if (p.huntTimer <= 0) p.state = 'patrol';
    }

    // Speed: accelerate while hunting
    const targetSpeed = p.state === 'hunt' ? LISTENER_TOP * p.speedMul : LISTENER_PATROL * p.speedMul;
    if (p.listenerSpeed < targetSpeed) {
      p.listenerSpeed = Math.min(targetSpeed, p.listenerSpeed + LISTENER_ACCEL * dt);
    } else if (p.listenerSpeed > targetSpeed) {
      p.listenerSpeed = Math.max(targetSpeed, p.listenerSpeed - LISTENER_ACCEL * dt);
    }

    // Direction
    if (p.state === 'hunt') {
      this.moveToward(p, dt, p.fixC, p.fixR, p.listenerSpeed);
    } else {
      this.wander(p, dt, p.listenerSpeed);
    }
    p.moving = p.currentDir != null;
    if (p.moving) {
      p.moveAnim = (p.moveAnim + dt * 6) % 1;
    }

    // Periodic pulse
    p.flareTimer += dt;
    if (p.flareTimer >= LISTENER_PULSE_INTERVAL) {
      p.flareTimer = 0;
      state.listenerPulses.push({
        x: p.x,
        y: p.y,
        tiles: sonarRangeTiles(state.depth),
        duration: LISTENER_PULSE_DURATION,
        elapsed: 0,
      });
      this.audio.listenerPing();
      // The listener's pulse also floods
      const flooded = floodTiles(maze, p.tileC, p.tileR, sonarRangeTiles(state.depth));
      for (const [c, r] of flooded) {
        visSet(state.visibility, c, r, Math.max(state.visibility[r][c], 2));
        state.visibilityEver[r * GRID_COLS + c] = 1;
      }
    }
  }

  aiFlarefish(p: Predator, dt: number) {
    const state = this.state;
    const maze = state.maze!;
    const blinded = this.isBlinded(p);

    // Move (patrol unless hunting)
    if (p.state === 'hunt') {
      p.huntTimer -= dt;
      if (p.huntTimer <= 0) p.state = 'patrol';
      this.moveToward(p, dt, p.fixC, p.fixR, FLAREFISH_SPEED * p.speedMul);
    } else {
      this.wander(p, dt, FLAREFISH_SPEED * p.speedMul);
    }
    p.moving = p.currentDir != null;
    if (p.moving) p.moveAnim = (p.moveAnim + dt * 6) % 1;

    // Flare state machine
    if (p.flareState === 'idle') {
      p.flareTimer += dt;
      if (p.flareTimer >= FLAREFISH_FLARE_INTERVAL) {
        p.flareState = 'charging';
        p.flareTimer = 0;
        p.flareElapsed = 0;
      }
    } else if (p.flareState === 'charging') {
      p.flareElapsed += dt;
      if (p.flareElapsed >= FLAREFISH_FLARE_CHARGE) {
        // Begin bloom
        p.flareState = 'blooming';
        p.flareElapsed = 0;
        // Check if forager is in lit radius
        if (!blinded) {
          const ddx = p.x - state.forager.x;
          const ddy = p.y - state.forager.y;
          if (ddx * ddx + ddy * ddy <= FLAREFISH_FLARE_RADIUS * FLAREFISH_FLARE_RADIUS) {
            p.state = 'hunt';
            p.fixC = state.forager.tileC;
            p.fixR = state.forager.tileR;
            p.huntTimer = FLAREFISH_HUNT_TIME;
          }
        }
        // Reveal the area to the player
        this.floodReveal(p.x, p.y, FLAREFISH_FLARE_RADIUS);
        this.audio.flare();
      }
    } else if (p.flareState === 'blooming') {
      p.flareElapsed += dt;
      if (p.flareElapsed >= FLAREFISH_FLARE_BLOOM) {
        p.flareState = 'fading';
        p.flareElapsed = 0;
      }
    } else if (p.flareState === 'fading') {
      p.flareElapsed += dt;
      if (p.flareElapsed >= FLAREFISH_FLARE_FADE) {
        p.flareState = 'idle';
        p.flareElapsed = 0;
        p.flareTimer = 0;
      }
    }
  }

  // Reveal all tiles within `radius` of (x, y) in a Euclidean sense
  floodReveal(x: number, y: number, radius: number) {
    const maze = this.state.maze!;
    for (let r = 0; r < maze.rows; r++) {
      for (let c = 0; c < maze.cols; c++) {
        const cx = MAZE_X0 + c * TILE + TILE / 2;
        const cy = MAZE_Y0 + r * TILE + TILE / 2;
        const dx = cx - x;
        const dy = cy - y;
        if (dx * dx + dy * dy <= radius * radius) {
          visSet(this.state.visibility, c, r, 2);
          this.state.visibilityEver[r * GRID_COLS + c] = 1;
        }
      }
    }
  }

  isBlinded(p: Predator): boolean {
    // The forager or the line between them is obscured by an ink cloud
    if (p.kind === 'listener') return false; // Listener is immune
    for (const c of this.state.inkClouds) {
      // Inside the cloud?
      const dx = c.x - p.x;
      const dy = c.y - p.y;
      if (dx * dx + dy * dy <= c.radius * c.radius) return true;
      // Or line from predator to forager passes through the cloud
      if (segmentIntersectsCircle(p.x, p.y, this.state.forager.x, this.state.forager.y, c.x, c.y, c.radius)) {
        return true;
      }
    }
    return false;
  }

  moveToward(p: Predator, dt: number, tc: number, tr: number, speed: number) {
    const maze = this.state.maze!;
    const dir = DIRECTIONS[dirIndex(p.currentDir ?? 'down')];
    // Decide whether we can keep going in the current direction
    let canKeep = false;
    if (p.currentDir) {
      const nbrC = p.tileC + DIRECTIONS[dirIndex(p.currentDir)].x;
      const nbrR = p.tileR + DIRECTIONS[dirIndex(p.currentDir)].y;
      if (canPass(maze, p.tileC, p.tileR, nbrC, nbrR)) canKeep = true;
    }

    // At tile center, pick a new direction
    const center = tileCenter(p.tileC, p.tileR);
    const atCenter = Math.abs(center.x - p.x) < 0.5 && Math.abs(center.y - p.y) < 0.5;

    // Listener cannot turn if faster than TURN_MAX
    const canTurn = !(p.kind === 'listener' && p.listenerSpeed > LISTENER_TURN_MAX * p.speedMul) || !p.currentDir;

    if (atCenter && canTurn) {
      // Greedy toward target
      const nbrs = openNeighbors(maze, p.tileC, p.tileR);
      let bestDir: Facing | null = null;
      let bestDist = Infinity;
      for (const n of nbrs) {
        const nd = DIRECTIONS[dirIndex(n)];
        const d = chebyshev(p.tileC + nd.x, p.tileR + nd.y, tc, tr);
        if (d < bestDist) {
          bestDist = d;
          bestDir = n;
        }
      }
      if (bestDir) {
        p.currentDir = bestDir;
        p.facing = bestDir;
      } else if (p.currentDir == null) {
        p.currentDir = 'down';
        p.facing = 'down';
      }
    } else if (!canKeep) {
      // hit a wall — stop
      p.currentDir = null;
      p.x = p.tileC * TILE + TILE / 2 + MAZE_X0;
      p.y = p.tileR * TILE + TILE / 2 + MAZE_Y0;
      return;
    } else if (!p.currentDir) {
      // pick a direction
      const nbrs = openNeighbors(maze, p.tileC, p.tileR);
      if (nbrs.length > 0) {
        p.currentDir = nbrs[Math.floor(Math.random() * nbrs.length)];
        p.facing = p.currentDir;
      }
    }

    if (!p.currentDir) return;
    const d = DIRECTIONS[dirIndex(p.currentDir)];
    const dist = speed * dt;
    let nx = p.x + d.x * dist;
    let ny = p.y + d.y * dist;
    const newTile = pointToTile(nx, ny);
    if (newTile.c !== p.tileC || newTile.r !== p.tileR) {
      if (!canPass(maze, p.tileC, p.tileR, newTile.c, newTile.r)) {
        // stop
        p.x = p.tileC * TILE + TILE / 2 + MAZE_X0;
        p.y = p.tileR * TILE + TILE / 2 + MAZE_Y0;
        p.currentDir = null;
        return;
      }
      p.tileC = newTile.c;
      p.tileR = newTile.r;
    }
    p.x = nx;
    p.y = ny;
    // wrap
    if (p.x < MAZE_X0 - TILE / 2) p.x += TILE * maze.cols;
    else if (p.x > MAZE_X0 + TILE * maze.cols - TILE / 2) p.x -= TILE * maze.cols;
  }

  wander(p: Predator, dt: number, speed: number) {
    const maze = this.state.maze!;
    // If at center and have a currentDir, keep it; otherwise pick
    const center = tileCenter(p.tileC, p.tileR);
    const atCenter = Math.abs(center.x - p.x) < 0.5 && Math.abs(center.y - p.y) < 0.5;
    let canKeep = false;
    if (p.currentDir) {
      const nd = DIRECTIONS[dirIndex(p.currentDir)];
      const nbrC = p.tileC + nd.x;
      const nbrR = p.tileR + nd.y;
      if (canPass(maze, p.tileC, p.tileR, nbrC, nbrR)) canKeep = true;
    }
    if (atCenter) {
      const nbrs = openNeighbors(maze, p.tileC, p.tileR);
      // Filter out immediate reverse
      const filtered = p.currentDir ? nbrs.filter((n) => n !== opposite(p.currentDir!)) : nbrs;
      const candidates = filtered.length > 0 ? filtered : nbrs;
      if (candidates.length > 0) {
        p.currentDir = candidates[Math.floor(Math.random() * candidates.length)];
        p.facing = p.currentDir;
      }
    } else if (!canKeep) {
      // stop and pick
      p.x = p.tileC * TILE + TILE / 2 + MAZE_X0;
      p.y = p.tileR * TILE + TILE / 2 + MAZE_Y0;
      p.currentDir = null;
    }

    if (!p.currentDir) return;
    const d = DIRECTIONS[dirIndex(p.currentDir)];
    const dist = speed * dt;
    const nx = p.x + d.x * dist;
    const ny = p.y + d.y * dist;
    const newTile = pointToTile(nx, ny);
    if (newTile.c !== p.tileC || newTile.r !== p.tileR) {
      if (!canPass(maze, p.tileC, p.tileR, newTile.c, newTile.r)) {
        p.x = p.tileC * TILE + TILE / 2 + MAZE_X0;
        p.y = p.tileR * TILE + TILE / 2 + MAZE_Y0;
        p.currentDir = null;
        return;
      }
      p.tileC = newTile.c;
      p.tileR = newTile.r;
    }
    p.x = nx;
    p.y = ny;
    if (p.x < MAZE_X0 - TILE / 2) p.x += TILE * maze.cols;
    else if (p.x > MAZE_X0 + TILE * maze.cols - TILE / 2) p.x -= TILE * maze.cols;
  }

  recomputeVisibility() {
    const state = this.state;
    const m = state.maze;
    if (!m) return;
    // Dim all revealed to remembered first
    for (let r = 0; r < m.rows; r++) {
      for (let c = 0; c < m.cols; c++) {
        if (state.visibilityEver[r * GRID_COLS + c]) {
          state.visibility[r][c] = 1;
        } else {
          state.visibility[r][c] = 0;
        }
      }
    }
    // Lit by passive vision (line of sight)
    const f = state.forager;
    const radius = state.visionRadius;
    // Find tiles within the radius
    for (let dr = -Math.ceil(radius / TILE); dr <= Math.ceil(radius / TILE); dr++) {
      for (let dc = -Math.ceil(radius / TILE); dc <= Math.ceil(radius / TILE); dc++) {
        const c = f.tileC + dc;
        const r = f.tileR + dr;
        if (!inGrid(c, r)) continue;
        if (m.cells[r][c] === 0) continue;
        const cx = MAZE_X0 + c * TILE + TILE / 2;
        const cy = MAZE_Y0 + r * TILE + TILE / 2;
        const dx = cx - f.x;
        const dy = cy - f.y;
        if (dx * dx + dy * dy <= radius * radius) {
          if (lineOfSight(m, f.tileC, f.tileR, c, r)) {
            state.visibility[r][c] = 2;
            state.visibilityEver[r * GRID_COLS + c] = 1;
          }
        }
      }
    }
  }

  // ---- render ----

  render() {
    const ctx = this.ctx;
    applyTransform(ctx, this.fit);
    // Clear letterbox area (background)
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#02050a';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    applyTransform(ctx, this.fit);

    switch (this.state.screen) {
      case 'title':
        drawTitleScreen(ctx, this.state, this.state.assets);
        break;
      case 'howto':
        drawHowToPlay(ctx);
        break;
      case 'trench':
      case 'paused':
      case 'dive':
        this.renderTrench();
        if (this.state.screen === 'paused') drawPauseMenu(ctx, this.state);
        else if (this.state.screen === 'dive') drawDiveCountdown(ctx, this.state);
        drawHUD(ctx, this.state);
        break;
      case 'cleared':
        this.renderTrench();
        drawTrenchCleared(ctx, this.state);
        drawHUD(ctx, this.state);
        break;
      case 'gameover':
        drawGameOver(ctx, this.state);
        break;
    }
  }

  renderTrench() {
    const ctx = this.ctx;
    const state = this.state;
    drawTrenchBase(ctx, state, state.assets);
    // Inks (drawn over the maze)
    drawInkClouds(ctx, state);
    // Sonar effect
    drawSonarEffect(ctx, state, state.assets);
    // Flarefish charges/flare
    drawFlarefishCharges(ctx, state, state.assets);
    // Listener pulses
    drawListenerPulses(ctx, state, state.assets);
    // Plankton
    drawPlankton(ctx, state);
    // Drifter
    drawDrifter(ctx, state);
    // Forager light
    drawForagerLight(ctx, state);
    // Sonar marks (predator outlines)
    drawSonarMarks(ctx, state);
    // Forager + predators on top
    drawPredators(ctx, state, state.assets);
    drawForager(ctx, state, state.assets);
  }
}

// ---- helpers ----

function makePredator(
  kind: Predator['kind'],
  x: number,
  y: number,
  c: number,
  r: number,
  speedMul: number,
  releaseAt: number,
): Predator {
  return {
    kind,
    x,
    y,
    facing: 'up',
    moving: false,
    moveAnim: 0,
    bobAnim: 0,
    tileC: c,
    tileR: r,
    currentDir: null,
    desired: null,
    state: 'patrol',
    fixC: c,
    fixR: r,
    huntTimer: 0,
    speedMul,
    listenerSpeed: LISTENER_PATROL * speedMul,
    flareState: 'idle',
    flareTimer: 0,
    flareElapsed: 0,
    linger: 0,
    inDen: true,
    releaseAt,
    lit: false,
    litTimer: 0,
  };
}

function chebyshev(c1: number, r1: number, c2: number, r2: number): number {
  return Math.max(Math.abs(c1 - c2), Math.abs(r1 - r2));
}

function openNeighbors(m: Maze, c: number, r: number): Facing[] {
  const out: Facing[] = [];
  if (canPass(m, c, r, c, r - 1)) out.push('up');
  if (canPass(m, c, r, c + 1, r)) out.push('right');
  if (canPass(m, c, r, c, r + 1)) out.push('down');
  if (canPass(m, c, r, c - 1, r)) out.push('left');
  return out;
}

function randomDir(m: Maze, c: number, r: number): Facing {
  const n = openNeighbors(m, c, r);
  if (n.length === 0) return 'down';
  return n[Math.floor(Math.random() * n.length)];
}

function randomDirExcluding(m: Maze, c: number, r: number, excluded: Facing | null): Facing {
  const n = openNeighbors(m, c, r);
  const filtered = excluded ? n.filter((x) => x !== excluded) : n;
  if (filtered.length === 0) return randomDir(m, c, r);
  return filtered[Math.floor(Math.random() * filtered.length)];
}

function depthSpeedMul(depth: number): number {
  return Math.min(DEPTH_SPEED_CAP, 1 + DEPTH_SPEED_PER_LEVEL * (depth - 1));
}

function sonarRangeTiles(depth: number): number {
  return Math.max(SONAR_MIN_RANGE_TILES, 9 - (depth - 1));
}

function floodTiles(m: Maze, sc: number, sr: number, range: number): [number, number][] {
  const visited = new Set<number>();
  const queue: { c: number; r: number; d: number }[] = [{ c: sc, r: sr, d: 0 }];
  const out: [number, number][] = [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const key = cur.r * m.cols + cur.c;
    if (visited.has(key)) continue;
    visited.add(key);
    if (m.cells[cur.r][cur.c] !== 1) continue;
    out.push([cur.c, cur.r]);
    if (cur.d >= range) continue;
    // four neighbors via canPass (which knows seam/wrap)
    const nbrs: [number, number][] = [
      [cur.c, cur.r - 1],
      [cur.c + 1, cur.r],
      [cur.c, cur.r + 1],
      [cur.c - 1, cur.r],
    ];
    for (const [nc, nr] of nbrs) {
      if (nc < 0 || nc >= m.cols) continue;
      if (nr < 0 || nr >= m.rows) continue;
      if (canPass(m, cur.c, cur.r, nc, nr)) {
        queue.push({ c: nc, r: nr, d: cur.d + 1 });
      }
    }
  }
  return out;
}

// True if the straight line from (c1, r1) to (c2, r2) is not blocked by a wall.
// We do this by checking a few sample points along the line and seeing if any
// hits a wall.
function lineOfSight(m: Maze, c1: number, r1: number, c2: number, r2: number): boolean {
  const x1 = MAZE_X0 + c1 * TILE + TILE / 2;
  const y1 = MAZE_Y0 + r1 * TILE + TILE / 2;
  const x2 = MAZE_X0 + c2 * TILE + TILE / 2;
  const y2 = MAZE_Y0 + r2 * TILE + TILE / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  const steps = Math.max(2, Math.ceil(dist / 4));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = x1 + dx * t;
    const y = y1 + dy * t;
    const c = Math.floor((x - MAZE_X0) / TILE);
    const r = Math.floor((y - MAZE_Y0) / TILE);
    if (!inGrid(c, r)) return false;
    if (m.cells[r][c] === 0) return false;
  }
  return true;
}

function segmentIntersectsCircle(
  ax: number, ay: number, bx: number, by: number, cx: number, cy: number, r: number,
): boolean {
  // Distance from c to segment ab
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = 0;
  if (len2 > 0) t = ((cx - ax) * dx + (cy - ay) * dy) / len2;
  if (t < 0) t = 0;
  if (t > 1) t = 1;
  const px = ax + dx * t;
  const py = ay + dy * t;
  const ddx = px - cx;
  const ddy = py - cy;
  return ddx * ddx + ddy * ddy <= r * r;
}
