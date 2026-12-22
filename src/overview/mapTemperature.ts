/**
 * Reads temperatures back from the Climate Reanalyzer temperature maps. Unlike
 * the anomaly maps (climateMapGrid.ts), their colour bars are dithered: each
 * step mixes a few palette colours, and neighbouring steps share some. A
 * single pixel therefore says little, so a value is the bar step that best
 * explains a small patch of pixels. Where none explains it well, along
 * coastlines and borders for example, the grid fills in from the neighbours.
 */
import type { MapLayer } from "./mapScale";
import { colorAt, forEachGlobePixel, gridFromPixels, LAND, LAND_COLOR, loadMapPixels, NOTHING, VALUE, type ClimateMapGrid, type PixelSource } from "./climateMapGrid";

/** Where each published bar starts and ends, the °C its steps stand for, and how many steps off makes a reading stray. */
const BARS: Record<MapLayer, { steps: number; first: number; size: number; left: number; right: number; stray: number }> = {
  air: { steps: 112, first: -61, size: 1, left: 12, right: 1091, stray: 8 },
  ocean: { steps: 78, first: -2, size: 0.5, left: 10.7, right: 1090, stray: 4 },
};
const BAR_TOP = 754;
const BAR_BOTTOM = 766;
const PATCH = 2;
const OWN_WEIGHT = 6;
/** Out of the patch's 25 pixels plus the weight of its own. */
const MIN_KNOWN = 14;
const STRAY_REACH = 8;
const STRAY_STRIDE = 2;
const RARE = 1e-3;
const UNLIKELY = -4.5;
const MIN_FIT = -3;

/** °C at a position along the bar, as the grid stores it. */
export const temperatureAt = (layer: MapLayer, position: number) => BARS[layer].first + position * BARS[layer].size;

/** How well each colour fits each step of the bar (log likelihood), and the steps' average colours. */
function readBar(source: PixelSource, layer: MapLayer) {
  const { steps, left, right } = BARS[layer];
  if (source.width !== 1100 || source.height <= BAR_BOTTOM) throw new Error("Unexpected map size");
  const shares = new Map<number, Float32Array>();
  const colors: number[] = [];
  const stepWidth = (right - left) / steps;
  for (let step = 0; step < steps; step += 1) {
    const from = Math.ceil(left + step * stepWidth + 1.5);
    const to = Math.floor(left + (step + 1) * stepWidth - 1.5);
    const count = (to - from + 1) * (BAR_BOTTOM - BAR_TOP + 1);
    const sum = [0, 0, 0];
    for (let y = BAR_TOP; y <= BAR_BOTTOM; y += 1) {
      for (let x = from; x <= to; x += 1) {
        const color = colorAt(source, x, y);
        let share = shares.get(color);
        if (!share) shares.set(color, (share = new Float32Array(steps)));
        share[step] += 1 / count;
        sum[0] += color >> 16;
        sum[1] += (color >> 8) & 255;
        sum[2] += color & 255;
      }
    }
    const [r, g, b] = sum.map((channel) => Math.round(channel / count));
    colors.push((r << 16) | (g << 8) | b);
  }
  // Without a real bar there are hardly any colours to tell the steps apart.
  if (shares.size < 40) throw new Error("Unexpected map colour bar");
  // The air map draws a white line along 0 °C, and white is also the bar's coldest step: it proves nothing.
  if (layer === "air") shares.delete(0xffffff);
  const fits = new Map<number, Float32Array>();
  for (const [color, share] of shares) fits.set(color, share.map((value) => Math.max(UNLIKELY, Math.log(value + RARE))));
  return { steps, colors, fits };
}

export interface TemperatureGrid {
  grid: ClimateMapGrid;
  /** One colour per step of the bar; grid positions count these steps. */
  colors: number[];
}

/** The whole map as a grid. Every pixel is read with its surroundings, the pixel itself weighing most. */
export function buildTemperatureGrid(source: PixelSource, layer: MapLayer): TemperatureGrid {
  const { steps, colors, fits } = readBar(source, layer);
  const { width } = source;
  const height = BAR_TOP;
  // Each pixel as an index into the bar's colours; 0 is anything else, or outside the globe.
  const palette = [...fits.values()];
  const indexOf = new Map([...fits.keys()].map((color, i) => [color, i + 1]));
  const pixels = new Uint16Array(width * height);
  const land = new Uint8Array(width * height);
  forEachGlobePixel((x, y) => {
    const color = colorAt(source, x, y);
    pixels[y * width + x] = indexOf.get(color) ?? 0;
    if (color === LAND_COLOR) land[y * width + x] = 1;
  });

  // Sums over the patch around every pixel, kept up to date while moving down and right.
  const best = new Float32Array(width * height).fill(-Infinity);
  const bestStep = new Uint8Array(width * height);
  const totals = new Float32Array(width * height);
  const sumPatches = (weights: Float32Array) => {
    const columns = new Float32Array(width);
    const reach = PATCH;
    const span = 2 * reach + 1;
    for (let y = 0; y < height; y += 1) {
      const enter = (y + reach) * width;
      const leave = (y - reach - 1) * width;
      if (y + reach < height) for (let x = 0; x < width; x += 1) columns[x] += weights[pixels[enter + x]];
      if (leave >= 0) for (let x = 0; x < width; x += 1) columns[x] -= weights[pixels[leave + x]];
      let total = 0;
      for (let x = 0; x < width; x += 1) {
        total += columns[x];
        if (x >= span) total -= columns[x - span];
        const index = y * width + x - reach;
        if (x >= reach) totals[index] = total + OWN_WEIGHT * weights[pixels[index]];
      }
    }
  };
  for (let step = 0; step < steps; step += 1) {
    sumPatches(Float32Array.from([0, ...palette.map((fit) => fit[step])]));
    for (let index = 0; index < totals.length; index += 1) {
      if (pixels[index] && totals[index] > best[index]) {
        best[index] = totals[index];
        bestStep[index] = step;
      }
    }
  }
  sumPatches(Float32Array.from([0, ...palette.map(() => 1)]));
  const known = totals;
  const isRead = (index: number) => pixels[index] > 0 && known[index] >= MIN_KNOWN && best[index] / known[index] >= MIN_FIT;
  // Coastline shades can pass for a temperature. A reading far from the middle of those around it is dropped.
  const whole = (2 * PATCH + 1) ** 2 + OWN_WEIGHT;
  const around: number[] = [];
  const isStray = (x: number, y: number) => {
    if (known[y * width + x] === whole) return false;
    around.length = 0;
    for (let dy = -STRAY_REACH; dy <= STRAY_REACH; dy += STRAY_STRIDE) {
      for (let dx = -STRAY_REACH; dx <= STRAY_REACH; dx += STRAY_STRIDE) {
        const index = (y + dy) * width + x + dx;
        if (isRead(index)) around.push(bestStep[index]);
      }
    }
    around.sort((a, b) => a - b);
    return Math.abs(bestStep[y * width + x] - around[around.length >> 1]) > BARS[layer].stray;
  };

  const grid = gridFromPixels(
    source,
    (x, y, out) => {
      const index = y * width + x;
      if (land[index]) return LAND;
      if (!isRead(index) || isStray(x, y)) return NOTHING;
      out[0] = bestStep[index] + 0.5;
      return VALUE;
    },
    steps / 2
  );
  return { grid, colors };
}

const cache = new Map<string, Promise<TemperatureGrid>>();

/** Loads and reads a same-origin temperature map, away from the main thread: it takes most of a second. */
export function loadTemperatureGrid(url: string, layer: MapLayer): Promise<TemperatureGrid> {
  let pending = cache.get(url);
  if (!pending) {
    pending = loadMapPixels(url).then((source) => readInWorker(source, layer).catch(() => buildTemperatureGrid(source, layer)));
    pending.catch(() => cache.delete(url));
    cache.set(url, pending);
  }
  return pending;
}

function readInWorker(source: PixelSource, layer: MapLayer): Promise<TemperatureGrid> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./mapTemperature.worker.ts", import.meta.url), { type: "module" });
    const finish = (settle: () => void) => {
      worker.terminate();
      settle();
    };
    worker.onmessage = (event: MessageEvent<TemperatureGrid | null>) =>
      finish(() => (event.data ? resolve(event.data) : reject(new Error("The map could not be read"))));
    worker.onerror = () => finish(() => reject(new Error("Worker unavailable")));
    worker.postMessage({ source: { data: source.data, width: source.width, height: source.height }, layer });
  });
}
