import type { PixelSource } from "./climateMapGrid";
import { buildMap, type MapKind } from "./mapReader";
import type { MapReading } from "./climateMapGrid";

const port = self as unknown as { onmessage: (event: MessageEvent<{ source: PixelSource; kind: MapKind }>) => void; postMessage: (message: MapReading | null, transfer?: Transferable[]) => void };

port.onmessage = ({ data: { source, kind } }) => {
  try {
    const result = buildMap(source, kind);
    port.postMessage(result, [result.grid.buffer as ArrayBuffer]);
  } catch {
    port.postMessage(null);
  }
};
