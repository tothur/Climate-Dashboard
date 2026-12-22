import type { PixelSource } from "./climateMapGrid";
import type { MapLayer } from "./mapScale";
import { buildTemperatureGrid } from "./mapTemperature";

const port = self as unknown as { onmessage: (event: MessageEvent<{ source: PixelSource; layer: MapLayer }>) => void; postMessage: (message: unknown, transfer?: Transferable[]) => void };

port.onmessage = ({ data: { source, layer } }) => {
  try {
    const result = buildTemperatureGrid(source, layer);
    port.postMessage(result, [result.grid.buffer as ArrayBuffer]);
  } catch {
    port.postMessage(null);
  }
};
