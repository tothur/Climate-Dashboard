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
    pending = loadMapPixels(url).then((source) => readInWorker(source, kind).catch(() => buildMap(source, kind)));
    pending.catch(() => cache.delete(url));
    cache.set(url, pending);
  }
  return pending;
}

function readInWorker(source: PixelSource, kind: MapKind): Promise<MapReading> {
  return new Promise((resolve, reject) => {
    const worker = new MapReaderWorker();
    const finish = (settle: () => void) => {
      worker.terminate();
      settle();
    };
    worker.onmessage = (event: MessageEvent<MapReading | null>) =>
      finish(() => (event.data ? resolve(event.data) : reject(new Error("The map could not be read"))));
    worker.onerror = () => finish(() => reject(new Error("Worker unavailable")));
    worker.postMessage({ source: { data: source.data, width: source.width, height: source.height }, kind });
  });
}
