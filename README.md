# Fathom

**Fathom** is a bioluminescent deep-sea maze chase that runs entirely in the
browser. You are a small glowing forager threading the flooded corridors of a
pitch-dark trench, grazing drifting plankton while three very different
predators hunt you. The trench is dark: you only know what your own light has
touched or what a sonar pulse has revealed, so the game is as much about
*sensing* where the danger is as about outrunning it.

Fathom is built with Vite, TypeScript, and the Canvas 2D API. The maze,
predator AI, fog-of-war visibility system, and tile-locked movement are all
implemented from scratch on top of the provided sprite art.

## Quick start

```bash
# 1. Install dependencies (also installs Playwright for verification)
npm install

# 2. Start the development server with HMR
npm run dev
# -> open http://localhost:8080/

# 3. Build the static production site
npm run build
# -> produces dist/ — an index.html at the root, plus assets/.

# 4. Preview the production build locally
npm run preview
# -> serves dist/ at http://localhost:8080/
```

The static site in `dist/` is the finished game. It is a self-contained
folder of `index.html`, `assets/index-*.js`, `assets/index-*.css`, and one
PNG per sprite frame. No backend, no network calls, no API keys.

## Controls

| Action | Key |
| --- | --- |
| Move | `Arrow keys` or `W` `A` `S` `D` |
| Sonar pulse (reveal around corners) | `Space` |
| Ink (blind sight-based predators) | `Shift` |
| Pause | `Esc` or `P` |
| Menu select / confirm | `Enter` or `Space` |
| Menu back | `Esc` |
| Mute / unmute audio | `M` |

## How the game is wired

- **Fixed-timestep simulation.** The engine runs at 120 Hz decoupled from
  rendering (`src/game.ts` / `FIXED_DT`). Movement, AI, sensing, and
  cooldowns all tick on the simulation; rendering interpolates a frame at
  the browser's requestAnimationFrame cadence.
- **Tile-locked movement.** The forager and all three predators move along
  the center line of corridors at a constant speed, turning at tile
  centers, with the desired direction buffered and reverses allowed at any
  time (`src/game.ts` / `updateForager`).
- **Fog of war.** Each tile is `unrevealed` / `remembered` / `lit`. Walls
  and plankton are remembered for the rest of the trench once revealed;
  predators and the bonus drifter are **never** remembered and only
  rendered while currently lit or sonar-marked (`src/game.ts` /
  `recomputeVisibility`).
- **Sensing.** Passive vision is line-of-sight (no seeing around corners)
  with a brightness-dependent radius (96–160 px). Sonar pulses flood
  through corridors out to 9 tiles, mark predators for 1.5 s, and strongly
  attract the Listener. Ink blinds sight-based predators for as long as
  they are in or behind the cloud.
- **Predators.** Three AI behaviors share the corridor graph: the **Lure**
  tracks your brightness in line of sight, the **Listener** hunts on sonar
  pings and overshoots junctions when too fast, and the **Flarefish** only
  acquires you when its own flare bloom catches you.
- **Wrap tunnel.** A single horizontal wrap pierces the left and right
  border at a mid-height row, joining the two edges into one corridor.
- **Depth.** Predator speeds scale `1 + 0.08·(d−1)` capped at 1.40, and
  sonar range shrinks one tile per depth (floor 5).

## Project layout

```
src/
  main.ts          - entry point
  game.ts          - state machine, simulation, AI, input
  renderer.ts      - Canvas 2D drawing
  maze.ts          - maze generation + tile-level helpers
  state.ts         - GameState and entity types
  constants.ts     - palette, dimensions, tuning values
  assets.ts        - Vite import.meta.glob over assets/**.png
  input.ts         - keyboard handling
  audio.ts         - Web Audio API synthesis
  style.css        - body / canvas styles

assets/            - the provided sprite art (do not edit)
specs/             - the design specification this build implements
proof/             - the proof-of-implementation screenshots and clips
scripts/
  verify.mjs       - boots a static server, opens the build in Playwright,
                     captures title.png / gameplay.png / game-over.png /
                     sonar.webm / hunt.webm under proof/, and asserts no
                     console errors and no failed requests.
  smoke.mjs        - a 30-second gameplay smoke test
```

## Building and verifying the production site

```bash
# Build
npm run build

# Verify (Playwright, headless Chromium, no-sandbox)
node scripts/verify.mjs
```

`scripts/verify.mjs` boots a tiny static server that serves `dist/` under a
non-root sub-path (`/sub/path/fathom/`), then drives the game with
Playwright to:

1. Capture the title screen, an in-trench gameplay frame with multiple
   predators lit, and the game-over screen.
2. Record two short `.webm` clips — one of a sonar pulse, one of a
   predator hunt.
3. Assert no console errors and no 4xx/5xx responses.

The output lands in `proof/` at the exact paths required by
`specs/proof.md`.

## Maze generation

The maze is generated procedurally per depth (`src/maze.ts` /
`generateMaze`):

1. A randomized DFS carves a spanning tree of corridor tiles over the
   **left half** of the grid (18 × 18 tiles).
2. Loops are added by opening extra wall tiles, with a guard that refuses
   to create any 2 × 2 open block.
3. Dead-end tiles (degree-1) are extended by opening one additional
   closed neighbor, again without creating 2 × 2 blocks.
4. The left half is mirrored to the right half for left/right symmetry.
5. The seam between col 17 and col 18 is opened at a few rows (den gate,
   wrap row, and a couple of bridges) so the two halves form one connected
   region.
6. A 4 × 4 den chamber is carved at the center, with walls around it and
   a single gate on the top edge.
7. A solid border is re-imposed on all four sides, except at one chosen
   row which becomes the **wrap tunnel** between the left and right
   borders.

## How the art is loaded

Every sprite frame in `assets/<folder>/<n>.png` is enumerated at build
time by Vite's `import.meta.glob`, which returns page-relative URLs that
the runtime loads with `new Image()`. The whole build uses relative paths
throughout (`vite.config.ts` sets `base: './'`) so the game runs at any
base path, including per-run sub-paths.

## Audio

SFX are synthesized with the Web Audio API (`src/audio.ts`): short
cues for eating, sonar, ink, the Listener's pulse, the Flarefish's
flare, being caught, and descending a depth. Audio does not start until
the player makes their first input (browsers block autoplay), and `M`
toggles mute at any time.

## Out of scope

- Network / online multiplayer
- Touch or gamepad input (keyboard only)
- Predators that can be eaten
- Persistent scores or settings

## License

The provided sprite art under `assets/` is part of the Fathom starter
project and is reused as-is. The source code in `src/` is part of this
build's implementation.
