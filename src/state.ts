// Core game state and types. Defines GameState (everything the engine needs
// to know) and the smaller entity types.

import type { Maze } from './maze.js';
import type { AssetBundle } from './assets.js';
import { GRID_COLS, GRID_ROWS } from './constants.js';

export type Screen = 'title' | 'howto' | 'trench' | 'dive' | 'paused' | 'cleared' | 'gameover';

export type Facing = 'up' | 'right' | 'down' | 'left';
export type DirName = Facing;

export interface Forager {
  x: number;
  y: number;
  facing: Facing;
  moving: boolean;
  moveAnim: number; // 0..1
  // Tile coords last passed through
  tileC: number;
  tileR: number;
  // Buffered desired direction
  desired: Facing | null;
  currentDir: Facing | null; // null = stopped
  // Wait counter after a wall bump
  bump: number;
}

export type PredatorKind = 'lure' | 'listener' | 'flarefish';
export type PredatorState = 'patrol' | 'hunt';

export interface Predator {
  kind: PredatorKind;
  x: number;
  y: number;
  facing: Facing;
  moving: boolean;
  moveAnim: number;
  bobAnim: number; // lure bob phase
  tileC: number;
  tileR: number;
  currentDir: Facing | null;
  desired: Facing | null;
  // Patrol/Hunt state
  state: PredatorState;
  fixC: number;
  fixR: number;
  huntTimer: number; // counts down after losing sight
  speedMul: number; // 1.0 for patrol; flarefish uses its own
  listenerSpeed: number; // current speed for listener (varies with accel)
  // Flarefish flare
  flareState: 'idle' | 'charging' | 'blooming' | 'fading';
  flareTimer: number; // counts up between flares
  flareElapsed: number; // counts up during a flare
  // Linger
  linger: number;
  // In den
  inDen: boolean;
  releaseAt: number; // simulation time when predator should leave the den
  lit: boolean;
  litTimer: number; // counts down while marked-by-sonar
}

export interface Plankton {
  c: number;
  r: number;
  x: number;
  y: number;
  eaten: boolean;
}

export interface Drifter {
  c: number;
  r: number;
  x: number;
  y: number;
  currentDir: Facing | null;
  life: number;
  alive: boolean;
}

export interface InkCloud {
  x: number;
  y: number;
  radius: number;
  lifetime: number;
  elapsed: number;
}

export interface ActiveSonar {
  x: number;
  y: number;
  tiles: number;
  duration: number;
  elapsed: number;
  tint: string;
}

export interface SonarMark {
  x: number;
  y: number;
  c: number;
  r: number;
  duration: number;
  elapsed: number;
  kind: 'lure' | 'listener' | 'flarefish' | 'drifter';
}

export interface ListenerPulse {
  x: number;
  y: number;
  tiles: number;
  duration: number;
  elapsed: number;
}

export interface MenuItem {
  label: string;
  action: 'dive' | 'howto' | 'menu' | 'resume' | 'restart' | 'playagain';
}

export interface GameState {
  assets: AssetBundle;
  screen: Screen;
  prevScreen: Screen;
  maze: Maze | null;
  // visibility[r][c]: 0=unrevealed, 1=remembered, 2=lit
  visibility: number[][];
  visibilityEver: Uint8Array; // packed bool per tile; never resets on death
  // Entities
  forager: Forager;
  predators: Predator[];
  plankton: Plankton[];
  drifter: Drifter | null;
  inkClouds: InkCloud[];
  activeSonar: ActiveSonar | null;
  sonarMarks: SonarMark[];
  listenerPulses: ListenerPulse[];
  // Stats
  score: number;
  lives: number;
  depth: number;
  // Cooldowns
  sonarCooldownLeft: number;
  inkCooldownLeft: number;
  // Brightness
  brightnessG: number; // 0..1
  visionRadius: number;
  // Simulation
  simTime: number;
  // Dive countdown
  diveCountdown: number;
  // Trench clear timer
  clearedTimer: number;
  // Audio mute
  muted: boolean;
  // Menu
  menuItems: MenuItem[];
  menuIndex: number;
  modeLabel: string;
  // Input
  desiredDir: Facing | null;
  // Drifter timer
  drifterTimer: number;
  // Audio context (lazy)
  audio: AudioContext | null;
  // For dimness of remembered plankton
  planktonAlpha: number;
}

export function makeVisibility(): number[][] {
  const v: number[][] = [];
  for (let r = 0; r < GRID_ROWS; r++) {
    v.push(new Array<number>(GRID_COLS).fill(0));
  }
  return v;
}

export function makeVisibilityEver(): Uint8Array {
  return new Uint8Array(GRID_ROWS * GRID_COLS);
}

export function visGet(v: number[][], c: number, r: number): number {
  if (r < 0 || r >= v.length || c < 0 || c >= v[0].length) return 0;
  return v[r][c];
}

export function visSet(v: number[][], c: number, r: number, val: number) {
  if (r < 0 || r >= v.length || c < 0 || c >= v[0].length) return;
  v[r][c] = val;
}
