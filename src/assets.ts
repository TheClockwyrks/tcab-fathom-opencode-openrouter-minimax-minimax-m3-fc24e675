// Asset loader. Uses Vite's import.meta.glob to enumerate every PNG in the
// assets directory and resolve them to page-relative URLs at build time. The
// resulting `assets/` URLs are emitted by Vite into dist/ unchanged, so they
// resolve from wherever the page is served (the spec requires this).

// We import each frame as a URL, with a `?url` query so Vite returns the
// emitted asset URL rather than inlining the data. `eager: true` makes the
// import synchronous (we await AssetLoader.load() before starting the game).
// The glob `as: 'url'` form is the recommended way to get URLs.

export interface AssetBundle {
  forager: HTMLImageElement[]; // 8 frames
  lure: HTMLImageElement[]; // 16 frames
  listener: HTMLImageElement[]; // 8 frames
  flarefish: HTMLImageElement[]; // 8 frames
  sonar: HTMLImageElement[]; // 8 frames
  flareBloom: HTMLImageElement[]; // 8 frames
  walls: HTMLImageElement[]; // 19 frames (0-15 autotile, 16 floor, 17 fog, 18 den gate)
}

function importFrames(folder: string): string[] {
  // Vite glob: each PNG in the folder becomes { default: url }
  // Vite requires the glob pattern to be a literal string, so we dispatch
  // by the (small, fixed) set of asset folders.
  let modules: Record<string, string>;
  switch (folder) {
    case 'glimmerfin':
      modules = (import.meta as any).glob('../assets/glimmerfin/*.png', {
        eager: true, query: '?url', import: 'default',
      });
      break;
    case 'lanternjaw':
      modules = (import.meta as any).glob('../assets/lanternjaw/*.png', {
        eager: true, query: '?url', import: 'default',
      });
      break;
    case 'gloamfin':
      modules = (import.meta as any).glob('../assets/gloamfin/*.png', {
        eager: true, query: '?url', import: 'default',
      });
      break;
    case 'flarefish':
      modules = (import.meta as any).glob('../assets/flarefish/*.png', {
        eager: true, query: '?url', import: 'default',
      });
      break;
    case 'sonar-pulse':
      modules = (import.meta as any).glob('../assets/sonar-pulse/*.png', {
        eager: true, query: '?url', import: 'default',
      });
      break;
    case 'flare-bloom':
      modules = (import.meta as any).glob('../assets/flare-bloom/*.png', {
        eager: true, query: '?url', import: 'default',
      });
      break;
    case 'trench-walls':
      modules = (import.meta as any).glob('../assets/trench-walls/*.png', {
        eager: true, query: '?url', import: 'default',
      });
      break;
    default:
      throw new Error('unknown asset folder: ' + folder);
  }

  // Build a name -> url map and sort by filename (e.g. "0.png" < "1.png" < "10.png")
  // Sort lexicographically should give us 0,1,10,11,... — we want numeric order.
  const entries = Object.entries(modules).map(([path, url]) => {
    const name = path.split('/').pop() || '';
    const idx = parseInt(name.split('.')[0], 10);
    return { idx, url };
  });
  entries.sort((a, b) => a.idx - b.idx);
  return entries.map((e) => e.url);
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error('Failed to load ' + url + ': ' + e));
    img.src = url;
  });
}

async function loadFrames(urls: string[]): Promise<HTMLImageElement[]> {
  return Promise.all(urls.map(loadImage));
}

export async function loadAssets(): Promise<AssetBundle> {
  const [
    foragerUrls,
    lureUrls,
    listenerUrls,
    flarefishUrls,
    sonarUrls,
    flareBloomUrls,
    wallUrls,
  ] = await Promise.all([
    Promise.resolve(importFrames('glimmerfin')),
    Promise.resolve(importFrames('lanternjaw')),
    Promise.resolve(importFrames('gloamfin')),
    Promise.resolve(importFrames('flarefish')),
    Promise.resolve(importFrames('sonar-pulse')),
    Promise.resolve(importFrames('flare-bloom')),
    Promise.resolve(importFrames('trench-walls')),
  ]);

  const [forager, lure, listener, flarefish, sonar, flareBloom, walls] = await Promise.all([
    loadFrames(foragerUrls),
    loadFrames(lureUrls),
    loadFrames(listenerUrls),
    loadFrames(flarefishUrls),
    loadFrames(sonarUrls),
    loadFrames(flareBloomUrls),
    loadFrames(wallUrls),
  ]);

  return { forager, lure, listener, flarefish, sonar, flareBloom, walls };
}
