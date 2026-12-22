/** The numbers behind the Projections page. Free of imports with side effects, so the tests can load it alone. */

export type TippingSystem = "ice" | "circulation" | "life";
export type TippingState = "past" | "inside" | "below";

export interface TippingElement {
  key: string;
  label: string;
  category: string;
  system: TippingSystem;
  /** Warming in °C: the best estimate, and the range it is assessed to lie in. */
  central: number;
  min: number;
  max: number;
}

export interface YearEstimate {
  low: number;
  high: number;
  /** Chance of a record year, as text. */
  chanceRecord: string;
  /** What each similar past year implies for this one. */
  analogs: Array<{ year: number; value: number; weight: number }>;
}

const SYSTEMS: Record<string, TippingSystem> = {
  "Ice sheet": "ice",
  "Sea ice": "ice",
  Glaciers: "ice",
  Permafrost: "ice",
  "Ocean circulation": "circulation",
  Monsoon: "circulation",
  Ecosystem: "life",
};
export const tippingSystem = (categoryEn: string): TippingSystem => SYSTEMS[categoryEn] ?? "life";

export function tippingState(element: Pick<TippingElement, "central" | "min">, warming: number): TippingState {
  return warming >= element.central ? "past" : warming >= element.min ? "inside" : "below";
}

export function countStates(elements: TippingElement[], warming: number): Record<TippingState, number> {
  const counts = { past: 0, inside: 0, below: 0 };
  for (const element of elements) counts[tippingState(element, warming)] += 1;
  return counts;
}

export interface Bubble {
  year: number;
  value: number;
  x: number;
  y: number;
  r: number;
}

/** Circles at their values along x, moved up or down just enough not to overlap. Bigger means more weight. */
export function packBubbles(analogs: YearEstimate["analogs"], x: (value: number) => number, centre: number, radius: [number, number]): Bubble[] {
  const heaviest = Math.max(...analogs.map((analog) => analog.weight));
  const placed: Bubble[] = [];
  for (const { year, value, weight } of [...analogs].sort((a, b) => b.weight - a.weight)) {
    const bubble = { year, value, x: x(value), y: centre, r: radius[0] + (radius[1] - radius[0]) * Math.sqrt(weight / heaviest) };
    const clear = (y: number) => placed.every((other) => Math.hypot(other.x - bubble.x, other.y - y) >= other.r + bubble.r + 3);
    for (let step = 0; step < 400; step += 1) {
      const y = centre + Math.ceil(step / 2) * 2 * (step % 2 ? -1 : 1);
      if (!clear(y)) continue;
      bubble.y = y;
      break;
    }
    placed.push(bubble);
  }
  return placed;
}

/** A round step that gives at most `most` ticks across a span. */
export function tickStep(span: number, most: number): number {
  return [0.01, 0.02, 0.05, 0.1, 0.2, 0.5].find((step) => span / step <= most) ?? 1;
}
