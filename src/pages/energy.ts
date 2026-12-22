import type { EnergyHistoryPoint, EnergySnapshot, LoadForecastPoint } from "../data/energy-source";
import type { Tone } from "../overview/model";

export type SourceKey = "nuclear" | "fossil" | "renewable" | "solar" | "other";

/** What makes the power, in stacking order. MAVIR's small "other" and "not itemised" plants share one band. */
export const POWER_SOURCES: Array<{ key: SourceKey; mw: (point: EnergyHistoryPoint) => number }> = [
  { key: "nuclear", mw: (point) => point.nuclearMW },
  { key: "fossil", mw: (point) => point.fossilMW },
  { key: "renewable", mw: (point) => point.renewableMW },
  { key: "solar", mw: (point) => point.solarMW },
  { key: "other", mw: (point) => point.otherMW + point.unallocatedMW },
];

const MINUTE = 60_000;

/** MAVIR completes a reading about half an hour after it was taken, so up to an hour is on time. */
export function energyTone(measuredAt: string, now: number): Tone {
  const age = (now - Date.parse(measuredAt)) / MINUTE;
  return age > 120 ? "stale" : age > 60 ? "warning" : "fresh";
}

/** A forecast is not good to the minute: its times are given to the quarter hour. */
export const quarterHour = (time: number) => Math.round(time / (15 * MINUTE)) * 15 * MINUTE;

/** The forecast for the hours a chart shows, and the highest point that is still to come `now`. */
export function forecastWindow(forecast: LoadForecastPoint[], measuredAt: string, hours: number, now: number) {
  const end = Date.parse(measuredAt) + hours * 60 * MINUTE;
  const points = forecast.filter((point) => Date.parse(point.time) <= end);
  const coming = points.filter((point) => Date.parse(point.time) >= now);
  const peak = coming.length ? coming.reduce((best, point) => (point.mw > best.mw ? point : best)) : null;
  return { points, peak };
}

export interface FlowNode {
  key: string;
  kind: "source" | "import" | "used" | "export" | "difference";
  mw: number;
}

/**
 * Everything entering the grid and everything leaving it. The two are metered
 * separately, so the shorter side is topped up with the difference.
 */
export function powerBalance(snapshot: Pick<EnergySnapshot, "system" | "flows">, mix: EnergyHistoryPoint): { into: FlowNode[]; out: FlowNode[]; total: number } {
  const byBorder = [...snapshot.flows].sort((a, b) => Math.abs(b.mw) - Math.abs(a.mw));
  const into: FlowNode[] = [
    ...POWER_SOURCES.map((source) => ({ key: source.key, kind: "source" as const, mw: Math.max(0, source.mw(mix)) })),
    ...byBorder.filter((flow) => flow.mw > 0).map((flow) => ({ key: flow.code, kind: "import" as const, mw: flow.mw })),
  ].filter((node) => node.mw > 0);
  const out: FlowNode[] = [
    { key: "used", kind: "used", mw: snapshot.system.consumptionMW },
    ...byBorder.filter((flow) => flow.mw < 0).map((flow) => ({ key: flow.code, kind: "export" as const, mw: -flow.mw })),
  ];
  const sum = (nodes: FlowNode[]) => nodes.reduce((total, node) => total + node.mw, 0);
  const difference = sum(into) - sum(out);
  if (Math.abs(difference) >= 1) (difference > 0 ? out : into).push({ key: "difference", kind: "difference", mw: Math.abs(difference) });
  return { into, out, total: sum(into) };
}

/** Stacks one side of the flow chart around `middle`; `grid` is where each band meets the grid's bar. */
export function stackNodes(nodes: FlowNode[], scale: number, gap: number, middle: number) {
  const height = nodes.reduce((sum, node) => sum + node.mw * scale, 0);
  let outer = middle - (height + gap * (nodes.length - 1)) / 2;
  let inner = middle - height / 2;
  return nodes.map((node) => {
    const size = node.mw * scale;
    const placed = { ...node, size, outer, grid: inner };
    outer += size + gap;
    inner += size;
    return placed;
  });
}
