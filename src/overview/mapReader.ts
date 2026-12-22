/** Loads the published maps and reads them away from the main thread, each once per visit. */
import { buildAnomalyMap, loadMapPixels, type MapReading, type PixelSource } from "./climateMapGrid";
import type { MapLayer } from "./mapScale";
import { buildTemperatureGrid } from "./mapTemperature";
// Inlined: as a file of its own it would queue behind the long data series.
import MapReaderWorker from "./mapReader.worker.ts?worker&inline";

/** The anomaly maps share one kind of colour bar; each temperature map has its own. */
export type MapKind = MapLayer | "anomaly";

export const buildMap = (source: PixelSource, kind: MapKind): MapReading => (kind === "anomaly" ? buildAnomalyMap(source) : buildTemperatureGrid(source, kind));

const cache = new Map<string, Promise<MapReading>>();

/** A same-origin map as a grid with its colours; rejects when it cannot be read. */
export function loadMap(url: string, kind: MapKind): Promise<MapReading> {
  let pending = cache.get(url);
  if (!pending) {
    pending = loadFile(url)
      .then((file) => readInWorker(file, kind))
      // Browsers without a canvas in workers read the picture here.
      .catch(() => loadMapPixels(url).then((source) => buildMap(source, kind)));
    pending.catch(() => cache.delete(url));
    cache.set(url, pending);
  }
  return pending;
}

async function loadFile(url: string): Promise<Blob> {
  // index.html may already have asked for this one.
  const early = (window as { __climateMap?: { url: string; file: Promise<Response> } }).__climateMap;
  const response = await (early?.url === new URL(url, window.location.href).href ? early.file : fetch(url));
  if (!response.ok) throw new Error(`Could not load ${url}`);
  return response.clone().blob();
}

function readInWorker(file: Blob, kind: MapKind): Promise<MapReading> {
  return new Promise((resolve, reject) => {
    const worker = new MapReaderWorker();
    const finish = (settle: () => void) => {
      worker.terminate();
      settle();
    };
    worker.onmessage = (event: MessageEvent<MapReading | null>) =>
      finish(() => (event.data ? resolve(event.data) : reject(new Error("The map could not be read"))));
    worker.onerror = () => finish(() => reject(new Error("Worker unavailable")));
    worker.postMessage({ file, kind });
  });
}
