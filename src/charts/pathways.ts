import type { DailyPoint } from "../domain/model";

/** Warming pathways to 2100: the observed annual record with its 10-year mean, then each pathway's central estimate. */

const RUNNING_MEAN_YEARS = 10;
export const PATHWAY_CROSSING_LEVEL = 2;

export interface PathwayScenario {
  key: string;
  label: string;
  /** [year, warming] central-estimate anchors, interpolated linearly between. */
  anchors: Array<[number, number]>;
}

export interface PathwaysData {
  observed: Array<[number, number]>;
  /** Trailing 10-year mean of the observed annual values. */
  runningMean: Array<[number, number]>;
  latest: { year: number; value: number };
  firstYear: number;
  endYear: number;
  scenarios: Array<
    PathwayScenario & {
      /** Interpolated value for every year of the pathway. */
      values: Array<[number, number]>;
      end: number;
      peak: { year: number; value: number };
      /** First year at or above 2 °C, if the pathway gets there. */
      crossing: number | null;
    }
  >;
}

function interpolate(anchors: Array<[number, number]>, year: number): number | null {
  for (let index = 1; index < anchors.length; index += 1) {
    const [x0, v0] = anchors[index - 1];
    const [x1, v1] = anchors[index];
    if (year >= x0 && year <= x1) return v0 + ((v1 - v0) * (year - x0)) / (x1 - x0);
  }
  return null;
}

export function buildPathwaysData(observedPoints: DailyPoint[], scenarios: PathwayScenario[]): PathwaysData | null {
  const observed = observedPoints
    .map((point) => [Number(point.date.slice(0, 4)), point.value] as [number, number])
    .filter(([year, value]) => Number.isFinite(year) && Number.isFinite(value))
    .sort((a, b) => a[0] - b[0]);
  if (observed.length < 2 || !scenarios.length) return null;

  const runningMean: Array<[number, number]> = [];
  for (let index = RUNNING_MEAN_YEARS - 1; index < observed.length; index += 1) {
    const window = observed.slice(index - RUNNING_MEAN_YEARS + 1, index + 1);
    runningMean.push([observed[index][0], window.reduce((sum, [, value]) => sum + value, 0) / window.length]);
  }

  const built = scenarios.map((scenario) => {
    const anchors = [...scenario.anchors].sort((a, b) => a[0] - b[0]);
    const values: Array<[number, number]> = [];
    for (let year = anchors[0][0]; year <= anchors[anchors.length - 1][0]; year += 1) {
      const value = interpolate(anchors, year);
      if (value != null) values.push([year, Math.round(value * 1000) / 1000]);
    }
    const peak = values.reduce((best, [year, value]) => (value > best.value ? { year, value } : best), { year: values[0][0], value: values[0][1] });
    const crossing = values.find(([, value]) => value >= PATHWAY_CROSSING_LEVEL)?.[0] ?? null;
    return { ...scenario, anchors, values, end: values[values.length - 1][1], peak, crossing };
  });

  const [latestYear, latestValue] = observed[observed.length - 1];
  return {
    observed,
    runningMean,
    latest: { year: latestYear, value: latestValue },
    firstYear: observed[0][0],
    endYear: Math.max(...built.map((scenario) => scenario.values[scenario.values.length - 1][0])),
    scenarios: built,
  };
}
