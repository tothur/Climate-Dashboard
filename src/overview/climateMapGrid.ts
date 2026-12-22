/**
 * Reads the daily Climate Reanalyzer anomaly maps (PNG, Winkel tripel, 1100 px
 * wide) back into a latitude/longitude grid, so the Overview can draw them on a
 * globe.
 *
 * The maps colour temperature in 34 equal cells of a colour bar printed under
 * the globe. A pixel is trusted only when it matches a bar colour exactly;
 * coastlines, borders and labels never do, and are filled from their
 * neighbours. The grid holds positions along the bar (0–34, 17 = no anomaly)
 * rather than degrees: the bar's cells are uneven in degrees, and in bar units
 * every band edge stays exactly where the source draws it.
 */

export const GRID_WIDTH = 720;
export const GRID_HEIGHT = 360;
export const SCALE_CENTRE = 17;

const SOURCE_WIDTH = 1100;
const SCALE_CELLS = 34;
const BAR_LEFT = 11;
const BAR_WIDTH = 1079;
const BAR_ROW = 760;
export const LAND_COLOR = 0x757575;
const WHITE = 0xffffff;
// The globe's centre and half-extents in source pixels, checked against known capes.
const CENTRE_X = 550.2;
const CENTRE_Y = 393.4;
const HALF_WIDTH = 544;
const HALF_HEIGHT = 332.4;
const FIRST_ROW = 56;
const LAST_ROW = 732;
const OUTLINE_MARGIN = 2;
const FILL_PASSES = 14;

/** Interleaved [bar position, land share] per cell; row 0 is the north, column 0 starts at 180° W. */
export type ClimateMapGrid = Float32Array;

/** A map in its published colours: grid positions count the steps of `colors` (0xRRGGBB). */
export interface MapReading {
  grid: ClimateMapGrid;
  colors: number[];
}

export interface PixelSource {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/** A pixel's colour as 0xRRGGBB. */
export function colorAt({ data, width }: PixelSource, x: number, y: number): number {
  const i = (y * width + x) * 4;
  return (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
}

/** [bar position, land share] of the grid cell at a place, in degrees. */
export function gridAt(grid: ClimateMapGrid, lon: number, lat: number): [number, number] {
  const column = Math.min(GRID_WIDTH - 1, Math.max(0, Math.floor(((lon + 180) / 360) * GRID_WIDTH)));
  const row = Math.min(GRID_HEIGHT - 1, Math.max(0, Math.floor(((90 - lat) / 180) * GRID_HEIGHT)));
  const cell = (row * GRID_WIDTH + column) * 2;
  return [grid[cell], grid[cell + 1]];
}

/** Winkel tripel, scaled so both axes run from −1 to 1. */
export function projectWinkelTripel(lon: number, lat: number): [number, number] {
  const cosPhi1 = 2 / Math.PI;
  const alpha = Math.acos(Math.min(1, Math.max(-1, Math.cos(lat) * Math.cos(lon / 2))));
  const sinc = alpha < 1e-9 ? 1 : Math.sin(alpha) / alpha;
  const x = 0.5 * (lon * cosPhi1 + (2 * Math.cos(lat) * Math.sin(lon / 2)) / sinc);
  const y = 0.5 * (lat + Math.sin(lat) / sinc);
  return [x / ((Math.PI * cosPhi1 + Math.PI) / 2), y / (Math.PI / 2)];
}

export function mapPixel(lon: number, lat: number): [number, number] {
  const [x, y] = projectWinkelTripel(lon, lat);
  return [CENTRE_X + x * HALF_WIDTH - 0.5, CENTRE_Y - y * HALF_HEIGHT - 0.5];
}

/** The longitude and latitude (radians) drawn at a source pixel, or null outside the globe. */
export function mapPosition(pixelX: number, pixelY: number): [number, number] | null {
  const x = (pixelX + 0.5 - CENTRE_X) / HALF_WIDTH;
  const y = (CENTRE_Y - pixelY - 0.5) / HALF_HEIGHT;
  let lon = x * Math.PI;
  let lat = (y * Math.PI) / 2;
  // Newton's method; Winkel tripel has no closed inverse.
  for (let step = 0; step < 25; step += 1) {
    const [px, py] = projectWinkelTripel(lon, lat);
    const ex = px - x;
    const ey = py - y;
    if (Math.abs(ex) + Math.abs(ey) < 1e-7) break;
    const h = 1e-5;
    const [lonX, lonY] = projectWinkelTripel(lon + h, lat);
    const [latX, latY] = projectWinkelTripel(lon, lat + h);
    const a = (lonX - px) / h;
    const b = (latX - px) / h;
    const c = (lonY - py) / h;
    const d = (latY - py) / h;
    const det = a * d - b * c;
    if (Math.abs(det) < 1e-9) return null;
    lon -= (d * ex - b * ey) / det;
    lat -= (a * ey - c * ex) / det;
    if (!(Math.abs(lon) < 4 && Math.abs(lat) < 2)) return null;
  }
  const [px, py] = projectWinkelTripel(lon, lat);
  if (Math.abs(px - x) + Math.abs(py - y) > 1e-4) return null;
  return Math.abs(lon) <= Math.PI && Math.abs(lat) <= Math.PI / 2 ? [lon, lat] : null;
}

/** Half-width of the globe's outline for each source row. */
function outlineHalfWidths(rows: number): Float32Array {
  const widths = new Float32Array(rows).fill(-1);
  for (let step = 0; step <= 4000; step += 1) {
    const [x, y] = mapPixel(Math.PI, (0.5 - step / 4000) * Math.PI);
    const row = Math.round(y);
    if (row >= 0 && row < rows) widths[row] = Math.max(widths[row], x - CENTRE_X);
  }
  return widths;
}

/** The colour bar's cells, from cold to warm. */
const barColors = (source: PixelSource): number[] =>
  Array.from({ length: SCALE_CELLS }, (_, cell) => colorAt(source, Math.floor(BAR_LEFT + ((cell + 0.5) * BAR_WIDTH) / SCALE_CELLS), BAR_ROW));

function readScale(source: PixelSource): Map<number, number> {
  const seen = new Map<number, number>();
  const repeated = new Set<number>();
  for (const [cell, color] of barColors(source).entries()) {
    const centreCell = cell === SCALE_CENTRE - 1 || cell === SCALE_CENTRE;
    if (centreCell !== (color === WHITE)) throw new Error("Unexpected map colour bar");
    if (centreCell) continue;
    // Both ends of the bar share one colour, which therefore says nothing.
    if (seen.has(color)) repeated.add(color);
    seen.set(color, cell + 0.5);
  }
  for (const color of repeated) seen.delete(color);
  if (seen.size < SCALE_CELLS - 6) throw new Error("Unexpected map colour bar");
  seen.set(WHITE, SCALE_CENTRE);
  return seen;
}

/** Gaussian blur of a plane, in place, small enough to keep weather-scale detail. */
function blur(plane: Float32Array, width: number, height: number): void {
  const kernel = [0.44, 0.24, 0.04];
  const pass = (stride: number, count: number, lineStride: number, lines: number) => {
    const line = new Float32Array(count);
    for (let l = 0; l < lines; l += 1) {
      const start = l * lineStride;
      for (let i = 0; i < count; i += 1) line[i] = plane[start + i * stride];
      for (let i = 0; i < count; i += 1) {
        let sum = line[i] * kernel[0];
        for (let k = 1; k < 3; k += 1) sum += (line[Math.max(0, i - k)] + line[Math.min(count - 1, i + k)]) * kernel[k];
        plane[start + i * stride] = sum;
      }
    }
  };
  pass(1, width, width, height);
  pass(width, height, 1, width);
}

/** Per-pixel readings of a source map, for the rows from FIRST_ROW on. */
interface MapPlanes {
  value: Float32Array;
  land: Float32Array;
  /** 0 nothing read, 1 a value, 2 land. */
  known: Uint8Array;
}
export const NOTHING = 0;
export const VALUE = 1;
export const LAND = 2;

/**
 * Reads every pixel inside the globe with `read`, which returns NOTHING, VALUE
 * or LAND and leaves the value in `out[0]`, and turns the result into a grid.
 */
export function gridFromPixels(source: PixelSource, read: (x: number, y: number, out: Float32Array) => number, resting: number): ClimateMapGrid {
  const { width } = source;
  const rows = LAST_ROW - FIRST_ROW;
  const planes: MapPlanes = { value: new Float32Array(width * rows).fill(resting), land: new Float32Array(width * rows), known: new Uint8Array(width * rows) };
  const out = new Float32Array(1);
  let inside = 0;
  let trusted = 0;
  forEachGlobePixel((x, y) => {
    const index = (y - FIRST_ROW) * width + x;
    const state = read(x, y, out);
    inside += 1;
    if (state === NOTHING) return;
    trusted += 1;
    planes.known[index] = state;
    if (state === VALUE) planes.value[index] = out[0];
    else planes.land[index] = 1;
  });
  if (trusted < inside * 0.6) throw new Error("Map colours do not match the colour bar");
  return projectPlanes(planes, width, rows);
}

/** Visits the source pixels safely inside the globe's outline. */
export function forEachGlobePixel(visit: (x: number, y: number) => void): void {
  const outline = outlineHalfWidths(LAST_ROW);
  for (let y = FIRST_ROW; y < LAST_ROW; y += 1) {
    const reach = Math.min(outline[y - OUTLINE_MARGIN], outline[y], outline[y + OUTLINE_MARGIN] ?? -1) - OUTLINE_MARGIN;
    if (!(reach > 0)) continue;
    for (let x = Math.ceil(CENTRE_X - reach); x <= CENTRE_X + reach; x += 1) visit(x, y);
  }
}

export function buildClimateMapGrid(source: PixelSource): ClimateMapGrid {
  if (source.width !== SOURCE_WIDTH || source.height < BAR_ROW + 8) throw new Error("Unexpected map size");
  const scale = readScale(source);
  return gridFromPixels(
    source,
    (x, y, out) => {
      const color = colorAt(source, x, y);
      const position = scale.get(color);
      if (position == null) return color === LAND_COLOR ? LAND : NOTHING;
      out[0] = position;
      return VALUE;
    },
    SCALE_CENTRE
  );
}

export const buildAnomalyMap = (source: PixelSource): MapReading => ({ grid: buildClimateMapGrid(source), colors: barColors(source) });

function projectPlanes({ value, land, known }: MapPlanes, width: number, rows: number): ClimateMapGrid {
  // Line work, and a rim past the outline, take the mean of their known
  // neighbours. Land on the ocean maps has no value, so values also grow a few
  // pixels inland to keep them clean along the coast.
  let pending: number[] = [];
  for (let index = width + 1; index < value.length - width - 1; index += 1) if (known[index] !== 1) pending.push(index);
  const neighbours = [-1, 1, -width, width, -width - 1, -width + 1, width - 1, width + 1];
  for (let passIndex = 0; passIndex < FILL_PASSES && pending.length; passIndex += 1) {
    const filled: Array<[number, number, number]> = [];
    const next: number[] = [];
    for (const index of pending) {
      let values = 0;
      let valueCount = 0;
      let landSum = 0;
      let landCount = 0;
      for (const step of neighbours) {
        const state = known[index + step];
        if (state === 0) continue;
        landSum += land[index + step];
        landCount += 1;
        if (state === 1) {
          values += value[index + step];
          valueCount += 1;
        }
      }
      if (valueCount) filled.push([index, values / valueCount, known[index] === 2 ? 1 : landSum / landCount]);
      else {
        if (landCount && known[index] === 0) filled.push([index, Number.NaN, landSum / landCount]);
        next.push(index);
      }
    }
    for (const [index, mean, landShare] of filled) {
      land[index] = landShare;
      if (Number.isNaN(mean)) known[index] = 2;
      else {
        value[index] = mean;
        known[index] = 1;
      }
    }
    pending = next;
  }
  blur(value, width, rows);
  blur(land, width, rows);

  const grid = new Float32Array(GRID_WIDTH * GRID_HEIGHT * 2);
  for (let j = 0; j < GRID_HEIGHT; j += 1) {
    const lat = (0.5 - (j + 0.5) / GRID_HEIGHT) * Math.PI;
    for (let i = 0; i < GRID_WIDTH; i += 1) {
      const [px, py] = mapPixel(((i + 0.5) / GRID_WIDTH - 0.5) * 2 * Math.PI, lat);
      const x0 = Math.floor(px);
      const y0 = Math.min(rows - 2, Math.max(0, Math.floor(py) - FIRST_ROW));
      const fx = px - x0;
      const fy = Math.min(1, Math.max(0, py - FIRST_ROW - y0));
      const at = y0 * width + x0;
      const sample = (plane: Float32Array) =>
        (plane[at] * (1 - fx) + plane[at + 1] * fx) * (1 - fy) + (plane[at + width] * (1 - fx) + plane[at + width + 1] * fx) * fy;
      const cell = (j * GRID_WIDTH + i) * 2;
      grid[cell] = sample(value);
      grid[cell + 1] = sample(land);
    }
    smoothRow(grid, j, lat);
  }
  return grid;
}

/** Joins the map's two edges at 180° and evens out the stretched rows near the poles. */
function smoothRow(grid: Float32Array, j: number, lat: number): void {
  const polar = Math.min(GRID_WIDTH / 2, Math.round(0.9 / Math.max(Math.cos(lat), 0.002)));
  const start = j * GRID_WIDTH * 2;
  for (let channel = 0; channel < 2; channel += 1) {
    const row = new Float32Array(GRID_WIDTH);
    for (let i = 0; i < GRID_WIDTH; i += 1) row[i] = grid[start + i * 2 + channel];
    for (let i = 0; i < GRID_WIDTH; i += 1) {
      const seam = Math.min(i, GRID_WIDTH - 1 - i);
      const radius = Math.max(Math.abs(lat) > 1.05 ? polar : 0, seam < 4 ? 4 - seam : 0);
      if (!radius) continue;
      let sum = 0;
      for (let k = -radius; k <= radius; k += 1) sum += row[(i + k + GRID_WIDTH * 2) % GRID_WIDTH];
      grid[start + i * 2 + channel] = sum / (radius * 2 + 1);
    }
  }
}

/** The pixels of a same-origin map image. */
export async function loadMapPixels(url: string): Promise<PixelSource> {
  // index.html may already have asked for this one.
  const early = (window as { __climateMap?: HTMLImageElement }).__climateMap;
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = early?.src === new URL(url, window.location.href).href ? early : new Image();
    if (element.complete && element.naturalWidth) return resolve(element);
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error(`Could not load ${url}`));
    if (element !== early || element.complete) element.src = url;
  });
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas unavailable");
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}
