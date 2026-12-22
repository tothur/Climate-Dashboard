import type { MapReading } from "./climateMapGrid";
import { buildMap, type MapKind } from "./mapReader";

const port = self as unknown as { onmessage: (event: MessageEvent<{ file: Blob; kind: MapKind }>) => void; postMessage: (message: MapReading | null, transfer?: Transferable[]) => void };

port.onmessage = async ({ data: { file, kind } }) => {
  try {
    const image = await createImageBitmap(file);
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d", { willReadFrequently: true })!;
    context.drawImage(image, 0, 0);
    const result = buildMap(context.getImageData(0, 0, image.width, image.height), kind);
    port.postMessage(result, [result.grid.buffer as ArrayBuffer]);
  } catch {
    port.postMessage(null);
  }
};
