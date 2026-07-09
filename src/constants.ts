export const STAGE_W = 1280;
export const STAGE_H = 720;

export const TILE = 32;
export const GRID_COLS = 36;
export const GRID_ROWS = 18;
export const MAZE_X0 = 64;
export const MAZE_Y0 = 80;

export const HUD_TOP_H = 80;
export const HUD_BOT_H = STAGE_H - (MAZE_Y0 + GRID_ROWS * TILE); // 720 - 656 = 64

export const FORAGER_SPEED = 128; // px/s
export const FIXED_DT = 1 / 120;

export const VISION_BASE = 96;
export const VISION_GAIN = 64;
export const BRIGHTNESS_PER_EAT = 0.34;
export const BRIGHTNESS_HALF_LIFE = 0.9;

export const SONAR_COOLDOWN = 3.5;
export const SONAR_BASE_RANGE = 9;
export const SONAR_BASE_RANGE_TILES = 9;
export const SONAR_MIN_RANGE_TILES = 5;
export const SONAR_MARK_TIME = 1.5;
export const SONAR_PULSE_DURATION = 0.6;

export const INK_COOLDOWN = 8.0;
export const INK_RADIUS = 80;
export const INK_LIFETIME = 3.0;

export const LURE_SPEED = 116;
export const LURE_LINGER = 2.0;
export const LURE_TELL_RANGE = 96;
export const LURE_DET_BASE = 128;
export const LURE_DET_GAIN = 192;

export const LISTENER_PATROL = 120;
export const LISTENER_TOP = 184;
export const LISTENER_ACCEL = 50;
export const LISTENER_TURN_MAX = 130;
export const LISTENER_HEAR_RANGE = 64;
export const LISTENER_HUNT_TIME = 5.0;
export const LISTENER_PULSE_INTERVAL = 3.0;
export const LISTENER_PULSE_DURATION = 0.6;

export const FLAREFISH_SPEED = 116;
export const FLAREFISH_FLARE_INTERVAL = 7.0;
export const FLAREFISH_FLARE_CHARGE = 0.5;
export const FLAREFISH_FLARE_BLOOM = 1.0;
export const FLAREFISH_FLARE_FADE = 0.5;
export const FLAREFISH_FLARE_RADIUS = 192;
export const FLAREFISH_HUNT_TIME = 4.0;

export const DRIFTER_SPAWN_INTERVAL = 25.0;
export const DRIFTER_SPEED = 64;
export const DRIFTER_LIFETIME = 12.0;
export const DRIFTER_SCORE = 200;

export const PLANKTON_SCORE = 10;
export const TRENCH_CLEAR_BONUS = 500;

export const START_LIVES = 3;

export const DEPTH_SPEED_PER_LEVEL = 0.08;
export const DEPTH_SPEED_CAP = 1.40;

export const PALETTE = {
  fog: '#03060c',
  floor: '#0a1422',
  wall: '#16293d',
  wallEdge: '#24506b',
  forager: '#46f0e0',
  plankton: '#b8f5c8',
  sonar: '#5ef2ff',
  lure: '#ffd166',
  listener: '#c46bff',
  flarefish: '#ff7a59',
  ink: '#0b0a1f',
  text: '#e6edf3',
  textDim: '#8a94a6',
  textMuted: '#586170',
};

export const DIRECTIONS = [
  { x: 0, y: -1, name: 'up' as const },
  { x: 1, y: 0, name: 'right' as const },
  { x: 0, y: 1, name: 'down' as const },
  { x: -1, y: 0, name: 'left' as const },
];

export type DirName = 'up' | 'right' | 'down' | 'left';
export type Facing = DirName;

export function dirIndex(name: DirName): number {
  return DIRECTIONS.findIndex((d) => d.name === name);
}

export function opposite(name: DirName): DirName {
  const i = dirIndex(name);
  return DIRECTIONS[(i + 2) % 4].name;
}

export function tileCenter(c: number, r: number): { x: number; y: number } {
  return { x: MAZE_X0 + c * TILE + TILE / 2, y: MAZE_Y0 + r * TILE + TILE / 2 };
}

export function pointToTile(x: number, y: number): { c: number; r: number } {
  return { c: Math.floor((x - MAZE_X0) / TILE), r: Math.floor((y - MAZE_Y0) / TILE) };
}

export function inGrid(c: number, r: number): boolean {
  return c >= 0 && c < GRID_COLS && r >= 0 && r < GRID_ROWS;
}
