/** The canvas chart library, loaded on its own: only the Climate system page draws with it. */
let engine: Promise<typeof import("./echarts")> | null = null;

export function loadChartEngine() {
  engine ??= import("./echarts").catch((error) => {
    // Try again next time instead of keeping the failure.
    engine = null;
    throw error;
  });
  return engine;
}
