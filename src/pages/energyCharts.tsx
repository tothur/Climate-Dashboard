import type { PointerEvent } from "react";
import type { EnergyHistoryPoint, EnergySnapshot, LoadForecastPoint } from "../data/energy-source";
import { Chart, CHART_WIDTH } from "../overview/Chart";
import { clamp, linePath, spread, TWILIGHT_OFFSETS, type XY } from "../overview/geometry";
import type { OverviewFormat } from "../overview/model";
import { hideTip, showTip } from "../overview/tooltip";
import type { EnergyCopy } from "./copy";
import { forecastWindow, POWER_SOURCES, quarterHour } from "./energy";

export interface EnergyTimes {
  clock: (time: number) => string;
  day: (time: number) => string;
  hour: (time: number) => number;
}
interface Shared {
  copy: EnergyCopy;
  format: OverviewFormat;
  /** The page's width where panes stack. */
  narrow: number | null;
}
const HOUR_MS = 3_600_000;
const fill = (key: string) => (key === "import" ? "url(#ov-import)" : `var(--power-${key})`);

/** Power from abroad is striped: it has no source colour, because its source is not known. */
function ImportPattern() {
  return (
    <defs>
      <pattern id="ov-import" width={9} height={9} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width={9} height={9} style={{ fill: "var(--power-import)" }} opacity={0.35} />
        <rect width={4} height={9} style={{ fill: "var(--power-import)" }} />
      </pattern>
    </defs>
  );
}

// ---------- the last 24 hours, then the next 12, on one time scale ----------

const HOURS_BACK = 24;
export const HOURS_AHEAD = 12;

interface DayFrame {
  width: number;
  height: number;
  left: number;
  /** Units per hour. */
  hour: number;
  base: number;
  /** Height of the tallest value, with some air above it. */
  rise: number;
  /** Hours between time labels, and the room each needs. */
  every: number;
  tickRoom: number;
  bandRoom: number;
}
const WIDE_DAY: DayFrame = { width: CHART_WIDTH, height: 500, left: 84, hour: 36.5, base: 452, rise: 420, every: 3, tickRoom: 62, bandRoom: 34 };
const narrowDay = (width: number): DayFrame => ({
  width,
  height: 344,
  left: 46,
  hour: (width - 46 - 10) / (HOURS_BACK + HOURS_AHEAD),
  base: 304,
  rise: 246,
  every: width < 560 ? 6 : 3,
  tickRoom: 44,
  bandRoom: 22,
});
const edgeOf = (frame: DayFrame) => frame.left + HOURS_BACK * frame.hour;
export const DAY_EDGE = edgeOf(WIDE_DAY);

export function DayChart({ history, forecast, measuredAt, now: present, times, copy, format, narrow }: Shared & { history: EnergyHistoryPoint[]; forecast: LoadForecastPoint[]; measuredAt: string; now: number; times: EnergyTimes }) {
  const frame = narrow ? narrowDay(narrow) : WIDE_DAY;
  const { width, height, left, hour: perHour, base } = frame;
  const edge = edgeOf(frame);
  const night = edge + (TWILIGHT_OFFSETS[3] * width) / 100;
  const axisY = base + (narrow ? 22 : 28);
  const now = Date.parse(measuredAt);
  const x = (time: number) => edge + ((time - now) / HOUR_MS) * perHour;
  const { points: ahead, peak } = forecastWindow(forecast, measuredAt, HOURS_AHEAD, present);
  const highest = Math.max(...history.map((point) => Math.max(point.loadMW, point.generationMW)), ...ahead.map((point) => point.mw));
  const top = highest * 1.09;
  const y = (mw: number) => base - (mw / top) * frame.rise;
  const at = history.map((point) => x(Date.parse(point.time)));
  const mw = (value: number) => `${format.number(value, 0)} MW`;

  // Each band sits on the ones below it.
  let floor = history.map(() => 0);
  const bands = POWER_SOURCES.map((source) => {
    const under = floor;
    floor = history.map((point, i) => under[i] + Math.max(0, source.mw(point)));
    return { key: source.key as string, under, over: floor };
  });
  bands.push({ key: "import", under: floor, over: history.map((point, i) => Math.max(point.loadMW, floor[i])) });
  const area = (under: number[], over: number[]) =>
    `${linePath(at.map((px, i) => [px, y(over[i])] as XY))}L${at.map((px, i) => `${px.toFixed(1)},${y(under[i]).toFixed(1)}`).reverse().join("L")}Z`;
  const load = history.map((point, i) => [at[i], y(point.loadMW)] as XY);
  const latest = history[history.length - 1];

  const ticks: Array<{ time: number; text: string; midnight: boolean }> = [];
  for (let time = Math.ceil((now - HOURS_BACK * HOUR_MS) / HOUR_MS) * HOUR_MS; time <= now + HOURS_AHEAD * HOUR_MS; time += HOUR_MS) {
    const hour = times.hour(time);
    if (hour % frame.every === 0) ticks.push({ time, text: hour ? times.clock(time) : times.day(time), midnight: hour === 0 });
  }
  const grid: number[] = [];
  for (let value = 0; value < top; value += 2000) grid.push(value);
  // Plan and estimate are two lines: they are different forecasts and do not meet.
  const forecastLine = (kind: LoadForecastPoint["kind"]) => ahead.filter((point) => point.kind === kind).map((point) => [x(Date.parse(point.time)), y(point.mw)] as XY);
  const plan = forecastLine("plan");
  const estimate = forecastLine("estimate");
  const first: XY[] = [load[load.length - 1]];

  const read = (position: number) => {
    if (position > edge + 6) {
      if (!ahead.length) return null;
      const near = (point: LoadForecastPoint) => Math.abs(x(Date.parse(point.time)) - position);
      const point = ahead.reduce((best, candidate) => (near(candidate) < near(best) ? candidate : best));
      const time = Date.parse(point.time);
      return {
        x: x(time),
        dots: [{ y: y(point.mw), color: "var(--hot-night)" }],
        tip: { title: `${times.day(time)} ${times.clock(time)}`, rows: [{ color: "#ff7a55", label: point.kind === "plan" ? copy.plan : copy.estimate, value: mw(point.mw) }] },
      };
    }
    const i = at.reduce((best, px, k) => (Math.abs(px - position) < Math.abs(at[best] - position) ? k : best), 0);
    const point = history[i];
    const time = Date.parse(point.time);
    return {
      x: at[i],
      dots: [{ y: y(point.loadMW), color: "var(--ink)" }],
      tip: {
        title: `${times.day(time)} ${times.clock(time)}`,
        rows: [
          { color: "#17153a", label: copy.consumption, value: mw(point.loadMW) },
          { color: "var(--power-import)", label: point.importMW < 0 ? copy.exported : copy.imported, value: mw(Math.abs(point.importMW)) },
          ...[...POWER_SOURCES].reverse().map((source) => ({ color: `var(--power-${source.key})`, label: copy.sources[source.key], value: mw(source.mw(point)) })),
        ],
      },
    };
  };

  /** Names the thick bands in place, where they are thickest near the left edge. */
  const bandLabel = (key: string, text: string) => {
    const band = bands.find((candidate) => candidate.key === key)!;
    const i = Math.min(6, history.length - 1);
    const [low, high] = [y(band.under[i]), y(band.over[i])];
    return low - high > frame.bandRoom ? (
      <text key={key} className={`ov-band-label is-${key}`} x={left + (narrow ? 8 : 18)} y={(low + high) / 2 + 6}>
        {text}
      </text>
    ) : null;
  };
  const peakX = peak ? x(Date.parse(peak.time)) : 0;
  const label = [
    `${copy.past}. ${copy.consumption}: ${mw(latest.loadMW)}, ${copy.generation}: ${mw(latest.generationMW)}.`,
    peak ? `${copy.peak}: ${mw(peak.mw)}, ${copy.peakAt(times.clock(quarterHour(Date.parse(peak.time))))}.` : copy.noForecast,
    copy.chartHint,
  ].join(" ");

  return (
    <Chart width={width} height={height} edge={edge} label={label} className="is-power" scrub={{ from: left, to: edge + HOURS_AHEAD * perHour, step: perHour / 2, bottom: base, read }}>
      <ImportPattern />
      {grid.map((value) => (
        <g key={value}>
          <line className="ov-grid" x1={left} x2={edge} y1={y(value)} y2={y(value)} />
          <line className="ov-grid is-night" x1={night} x2={width} y1={y(value)} y2={y(value)} />
          <text className="ov-axis" x={left - (narrow ? 7 : 12)} y={y(value) + 5} textAnchor="end">
            {format.number(value, 0)}
          </text>
        </g>
      ))}
      <text className="ov-axis" x={left - (narrow ? 7 : 12)} y={18} textAnchor="end">
        MW
      </text>
      {bands.map((band) => (
        <path key={band.key} className="ov-band" d={area(band.under, band.over)} style={{ fill: fill(band.key) }} />
      ))}
      <path d={linePath(load)} fill="none" style={{ stroke: "var(--ink)" }} strokeWidth={narrow ? 2.5 : 3.5} strokeLinejoin="round" />
      <text className="ov-strong" x={left + (narrow ? 8 : 18)} y={Math.min(...load.slice(0, 16).map((point) => point[1])) - 14}>
        {copy.consumption}
      </text>
      {bandLabel("nuclear", copy.sources.nuclear)}
      {bandLabel("fossil", copy.sources.fossil)}
      {bandLabel("import", copy.imported)}

      {plan.length ? <path className="ov-ahead" d={linePath([...first, ...plan])} /> : null}
      {estimate.length ? <path className="ov-ahead is-estimate" d={linePath(plan.length ? estimate : [...first, ...estimate])} /> : null}
      {narrow ? (
        <text className="ov-night is-strong" x={night + 6} y={22}>
          {copy.forecast}
        </text>
      ) : null}
      {ticks.map((tick) => {
        const later = tick.time > now;
        const px = x(tick.time);
        // The edge has its own time; a tick beside it would run into it.
        if (Math.abs(px - edge) < frame.tickRoom || px > width - 16) return null;
        return (
          <g key={tick.time}>
            {tick.midnight && later ? <line className="ov-midnight" x1={px} x2={px} y1={narrow ? 36 : 60} y2={base} /> : null}
            <text className={`ov-axis${later ? " is-night" : ""}`} x={px} y={axisY} textAnchor="middle">
              {tick.text}
            </text>
          </g>
        );
      })}
      <circle cx={edge} cy={y(latest.loadMW)} r={narrow ? 6 : 8} style={{ fill: "var(--day)", stroke: "var(--ink)" }} strokeWidth={3.5} />
      <text className="ov-strong" x={edge - 4} y={axisY} textAnchor="end">
        {times.clock(now)}
      </text>
      {/* Only a late reading leaves room between its own time and the present. */}
      {present - now > 1.5 * HOUR_MS && present < now + HOURS_AHEAD * HOUR_MS ? (
        <>
          <line className="ov-present" x1={x(present)} x2={x(present)} y1={narrow ? 36 : 60} y2={base} />
          <text className="ov-night is-strong" x={x(present)} y={base - 12} dx={8}>
            {copy.present}
          </text>
        </>
      ) : null}
      {peak ? (
        <>
          <circle cx={peakX} cy={y(peak.mw)} r={narrow ? 5 : 7} style={{ fill: "var(--hot-night)" }} />
          <text className="ov-night is-projected is-strong" x={narrow ? clamp(peakX, night + 38, width - 40) : clamp(peakX, edge + 110, width - 90)} y={y(peak.mw) - (narrow ? 12 : 18)} textAnchor="middle">
            {format.number(peak.mw, 0)} MW
          </text>
        </>
      ) : null}
    </Chart>
  );
}
