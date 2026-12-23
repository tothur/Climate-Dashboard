import { useMemo } from "react";
import type { DailyPoint } from "../domain/model";
import { Chart, CHART_WIDTH } from "./Chart";
import { clamp, linePath, smoothPath, spread, TWILIGHT_OFFSETS, valueAt, type XY } from "./geometry";
import type { OverviewCopy } from "./copy";
import type { OverviewData, OverviewFormat, OverviewYearEnd } from "./model";

const DAY_MS = 86_400_000;
export const FULL_NIGHT = TWILIGHT_OFFSETS[3] * 14.4;
const time = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const isoAt = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const HEAT = ["#4a63e6", "#8fa3f6", "#cfd8fb", "#ffe0cd", "#ffb48c", "#fb7444", "#dd3420", "#820c28"];

export function heat(ratio: number): string {
  const at = clamp(ratio, 0, 1) * (HEAT.length - 1);
  const i = Math.min(Math.floor(at), HEAT.length - 2);
  const channel = (hex: string, k: number) => Number.parseInt(hex.slice(k, k + 2), 16);
  return `rgb(${[1, 3, 5].map((k) => Math.round(channel(HEAT[i], k) + (channel(HEAT[i + 1], k) - channel(HEAT[i], k)) * (at - i))).join(",")})`;
}

interface Shared {
  copy: OverviewCopy;
  format: OverviewFormat;
  /** The page's width where panes stack: the chart then draws itself for it (see useNarrowWidth). */
  narrow: number | null;
}
/** Below this page width, labels along an axis need thinning out. */
const PHONE = 560;
const nightFrom = (edge: number, width: number) => edge + (TWILIGHT_OFFSETS[3] * width) / 100;

/** Month names centred on the days they cover, every `every` months from January; slivers at either end are left out. */
function monthTicks(from: string, days: number, x: (day: number) => number, format: OverviewFormat, every = 1, minDays = 14) {
  const ticks: Array<{ x: number; text: string }> = [];
  const start = time(from);
  let day = 0;
  while (day < days) {
    const date = new Date(start + day * DAY_MS);
    const next = Math.round((Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) - start) / DAY_MS);
    const end = Math.min(next, days);
    if (end - day >= minDays && date.getUTCMonth() % every === 0) {
      const iso = isoAt(date.getTime());
      ticks.push({ x: x((day + end) / 2), text: format.month(iso, !ticks.length || date.getUTCMonth() === 0) });
    }
    day = next;
  }
  return ticks;
}

// ---------- the past 365 days ----------

interface LineFrame {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  base: number;
  /** Where the shading and the cursor end. */
  floor: number;
  axis: number;
  inset: number;
}
const WIDE_LINE: LineFrame = { width: CHART_WIDTH, height: 250, left: 0, right: 1330, top: 14, base: 210, floor: 222, axis: 242, inset: 48 };
const narrowLine = (width: number): LineFrame => ({ width, height: 212, left: 44, right: width - 58, top: 14, base: 170, floor: 180, axis: 202, inset: 10 });

export function YearLineChart({ points, unit, label, copy, format, narrow }: Shared & { points: DailyPoint[]; unit: string; label: string }) {
  const frame = useMemo(() => (narrow ? narrowLine(narrow) : WIDE_LINE), [narrow]);
  const { left, right, floor } = frame;
  const model = useMemo(() => {
    const latest = points[points.length - 1];
    if (!latest) return null;
    const end = time(latest.date);
    const from = end - 364 * DAY_MS;
    const recent = points.filter((point) => time(point.date) >= from && Number.isFinite(point.value));
    if (recent.length < 2) return null;
    const values = recent.map((point) => point.value);
    const low = Math.min(...values) - 0.12;
    const high = Math.max(...values) + 0.1;
    const y = (value: number) => frame.base - ((value - low) / (high - low)) * (frame.base - frame.top);
    const x = (day: number) => frame.left + (day / 364) * (frame.right - frame.left);
    const line = recent.map((point) => [x((time(point.date) - from) / DAY_MS), y(point.value)] as XY);
    const step = high - low > 1.8 ? 1 : 0.5;
    const grid: number[] = [];
    for (let value = Math.ceil(low / step) * step; value < high; value += step) grid.push(value);
    return { latest, from, recent, low, high, y, x, line, grid };
  }, [points, frame]);
  if (!model) return null;
  const { latest, from, recent, y, x, line, grid } = model;
  const read = (at: number) => {
    const target = from + Math.round(((at - left) / (right - left)) * 364) * DAY_MS;
    const i = recent.reduce((best, point, k) => (Math.abs(time(point.date) - target) < Math.abs(time(recent[best].date) - target) ? k : best), 0);
    return {
      x: line[i][0],
      dots: [{ y: line[i][1], color: "var(--hot)" }],
      tip: {
        title: format.date(recent[i].date),
        rows: [{ color: "var(--hot)", label: copy.anomaly, value: `${format.number(recent[i].value, 2, true)} ${unit}` }],
      },
    };
  };
  return (
    <Chart width={frame.width} height={frame.height} label={`${label}: ${format.number(latest.value)} ${unit}, ${format.date(latest.date)}. ${copy.scrubHint}`} scrub={{ from: left, to: right, step: (right - left) / 52, bottom: floor, read }}>
      <defs>
        <linearGradient id="ov-year-line" gradientUnits="userSpaceOnUse" x1={0} y1={frame.top} x2={0} y2={frame.base}>
          <stop offset="0" stopColor="var(--heat-4)" />
          <stop offset=".35" stopColor="var(--heat-3)" />
          <stop offset=".75" stopColor="#fb7444" />
          <stop offset="1" stopColor="#f79a78" />
        </linearGradient>
        <linearGradient id="ov-year-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fb7444" stopOpacity=".34" />
          <stop offset="1" stopColor="#fb7444" stopOpacity="0" />
        </linearGradient>
      </defs>
      {grid.map((value) => (
        <line key={value} className="ov-grid" x1={left} x2={right} y1={y(value)} y2={y(value)} />
      ))}
      <path d={`${linePath(line)}L${right},${floor}L${line[0][0]},${floor}Z`} fill="url(#ov-year-fill)" />
      <path d={linePath(line)} fill="none" stroke="url(#ov-year-line)" strokeWidth={narrow ? 2 : 3} strokeLinejoin="round" />
      {grid.map((value) => (
        <text key={value} className="ov-axis is-over" x={frame.inset} y={y(value) + (narrow ? 5 : -7)}>
          {format.number(value, 1, true)}
          {narrow ? null : ` ${unit}`}
        </text>
      ))}
      {monthTicks(isoAt(from), 365, x, format, frame.width < PHONE ? 3 : 1).map((tick) => (
        <text key={tick.x} className="ov-axis" x={tick.x} y={frame.axis} textAnchor="middle">
          {tick.text}
        </text>
      ))}
      <circle cx={right} cy={y(latest.value)} r={narrow ? 5 : 7} style={{ fill: "var(--heat-4)" }} />
      <text className="ov-value" x={right + (narrow ? 9 : 16)} y={y(latest.value) + 6}>
        {format.number(latest.value)}
      </text>
    </Chart>
  );
}

/** The year's average when its remaining days average this. */
export const yearMean = (data: OverviewYearEnd, restOfYear: number) => data.recordValue + ((restOfYear - data.requiredAverage) * data.remainingDays) / data.totalDays;

// ---------- this century ----------

export const PATHWAY_COLORS: Record<string, string> = { high: "#ff5a33", medium: "#ff9360", mediumLow: "#ffcf9f", low: "#cfd0ff", veryLow: "#8fa6ff" };

interface CenturyFrame {
  width: number;
  height: number;
  left: number;
  right: number;
  base: number;
  rise: number;
  axis: number;
  /** Top and height of the stripes. */
  stripes: [number, number];
  row: number;
}
const WIDE_CENTURY: CenturyFrame = { width: CHART_WIDTH, height: 516, left: 82, right: 1180, base: 402, rise: 382, axis: 426, stripes: [440, 44], row: 22 };
/** The lines end in their values; a key under the chart names them. */
const narrowCentury = (width: number): CenturyFrame => ({ width, height: 346, left: 34, right: width - 54, base: 260, rise: 240, axis: 282, stripes: [296, 36], row: 17 });

export function centuryEdge(pathways: NonNullable<OverviewData["century"]>["pathways"], { left, right } = WIDE_CENTURY): number {
  const { firstYear, endYear, latest } = pathways;
  return left + ((latest.year - firstYear) / (endYear - firstYear)) * (right - left);
}

export function CenturyChart({ data, projected, unit, copy, format, narrow }: Shared & { data: NonNullable<OverviewData["century"]>; projected: { year: number; value: number } | null; unit: string }) {
  const { pathways, partialLatest } = data;
  const { observed, runningMean, latest, firstYear, endYear, scenarios } = pathways;
  const frame = narrow ? narrowCentury(narrow) : WIDE_CENTURY;
  const { width, left, right, base } = frame;
  const edge = centuryEdge(pathways, frame);
  const night = nightFrom(edge, width);
  const stripe = (right - left) / (endYear - firstYear);
  const x = (year: number) => left + (year - firstYear) * stripe;
  const low = Math.min(0, Math.floor(Math.min(...observed.map(([, value]) => value)) * 10) / 10);
  const high = Math.max(3.6, ...scenarios.map((scenario) => scenario.peak.value + 0.14));
  const y = (value: number) => base - ((value - low) / (high - low)) * frame.rise;
  const complete = partialLatest ? observed.slice(0, -1) : observed;
  const measured = complete.map(([year, value]) => [x(year), y(value)] as XY);
  const mean = (partialLatest ? runningMean.slice(0, -1) : runningMean).map(([year, value]) => [x(year), y(value)] as XY);
  const span = complete.map(([, value]) => value);
  const coolest = Math.min(...span);
  const warmest = Math.max(...span);
  const ordered = [...scenarios].sort((a, b) => b.end - a.end);
  const lines = ordered.map((scenario) => ({
    scenario,
    color: PATHWAY_COLORS[scenario.key] ?? "#cfd0ff",
    path: smoothPath(scenario.anchors.filter(([year]) => year > latest.year).reduce<XY[]>((points, [year, value]) => [...points, [x(year), y(value)]], [[edge, y(valueAt(scenario.values, latest.year) ?? scenario.values[0][1])]])),
  }));
  const labelY = spread(ordered.map((scenario) => y(scenario.end) + (narrow ? 5 : 6)), frame.row);
  const crossings = ordered.filter((scenario) => scenario.crossing != null).sort((a, b) => a.crossing! - b.crossing!);
  const years: number[] = [];
  const every = width < PHONE ? 50 : 20;
  for (let year = Math.ceil(firstYear / every) * every; year <= endYear; year += every) years.push(year);
  const meanLabel = mean[Math.floor(mean.length * 0.62)];
  const marker = projected && projected.year === latest.year ? projected.value : null;

  const read = (at: number) => {
    const year = clamp(Math.round(firstYear + (at - left) / stripe), firstYear, endYear);
    const signed = (value: number) => `${format.number(value, 2, true)} ${unit}`;
    if (year <= latest.year) {
      const value = observed.find((entry) => entry[0] === year)?.[1];
      if (value == null) return null;
      const partial = partialLatest && year === latest.year;
      return { x: x(year), dots: [{ y: y(value), color: "var(--dusk-3)" }], tip: { title: String(year), rows: [{ color: "#8d8bcb", label: partial ? copy.yearToDate : copy.annual, value: signed(value) }] } };
    }
    const rows = lines.flatMap(({ scenario, color }) => {
      const value = scenario.values.find((entry) => entry[0] === year)?.[1];
      return value == null ? [] : [{ color, label: scenario.label, value }];
    });
    return { x: x(year), dots: rows.map((row) => ({ y: y(row.value), color: row.color })), tip: { title: String(year), rows: rows.map((row) => ({ ...row, value: signed(row.value) })) } };
  };

  const chart = (
    <Chart
      width={width}
      height={frame.height}
      edge={edge}
      className="is-century"
      label={`${data.title}. ${firstYear}–${latest.year}: ${format.number(coolest, 2, true)} – ${format.number(warmest, 2, true)} ${unit}. ${endYear}: ${ordered.map((scenario) => `${scenario.label} ${format.number(scenario.end, 2, true)} ${unit}`).join(", ")}. ${copy.scrubHint}`}
      scrub={{ from: left, to: right, step: stripe, bottom: base, read }}
    >
      {[0, 1, 2, 3].map((value) => (
        <g key={value}>
          <line className="ov-grid" x1={left} x2={edge} y1={y(value)} y2={y(value)} />
          <line className="ov-grid is-night" x1={night} x2={right} y1={y(value)} y2={y(value)} />
          <text className="ov-axis" x={left - (narrow ? 7 : 12)} y={y(value) + 5} textAnchor="end">
            {format.number(value, 0, true)}
          </text>
        </g>
      ))}
      <rect className="ov-paris" x={left} y={y(2)} width={edge - left} height={y(1.5) - y(2)} />
      <rect className="ov-paris" x={night} y={y(2)} width={right - night} height={y(1.5) - y(2)} />
      <text x={left + (narrow ? 4 : 12)} y={y(1.75) + 5}>
        {narrow ? copy.parisShort : copy.paris}
      </text>
      {complete.map(([year, value]) => (
        <rect key={year} x={x(year)} y={frame.stripes[0]} width={stripe + 0.3} height={frame.stripes[1]} fill={heat((value - coolest) / (warmest - coolest || 1))} />
      ))}
      {narrow ? (
        copy.stripesShort.map((line, i) => (
          <text key={line} className="ov-axis is-night" x={night + 8} y={frame.stripes[0] + 17 + i * 16}>
            {line}
          </text>
        ))
      ) : (
        <text className="ov-axis" x={left} y={frame.stripes[0] + frame.stripes[1] + 22}>
          {copy.stripes}
        </text>
      )}
      <path d={linePath(measured)} fill="none" stroke="#8d8bcb" strokeWidth={1.8} strokeLinejoin="round" />
      <path d={linePath(mean)} fill="none" style={{ stroke: "var(--ink)" }} strokeWidth={narrow ? 3 : 4} strokeLinecap="round" strokeLinejoin="round" />
      {narrow ? (
        <text className="ov-strong" x={left + 4} y={y(1) - 6}>
          {copy.average}
        </text>
      ) : meanLabel ? (
        <>
          <text className="ov-strong" x={meanLabel[0] + 34} y={meanLabel[1] + 32}>
            {copy.average}
          </text>
          <text className="ov-axis" x={meanLabel[0] + 34} y={meanLabel[1] + 51}>
            {copy.annualBehind}
          </text>
        </>
      ) : null}
      {[...lines].reverse().map(({ scenario, color, path }) => (
        <g className="ov-pathway" key={scenario.key}>
          <path d={path} fill="none" stroke="transparent" strokeWidth={16} />
          <path d={path} fill="none" stroke={color} strokeWidth={narrow ? 2.6 : scenario === ordered[0] ? 4 : 3.2} />
          <text className="ov-night" x={right + (narrow ? 8 : 14)} y={labelY[ordered.indexOf(scenario)]}>
            {narrow ? null : `${scenario.label} `}
            <tspan className="is-strong">{format.number(scenario.end, 2, true)}</tspan>
          </text>
        </g>
      ))}
      {crossings.map((scenario) => (
        <circle key={scenario.key} cx={x(scenario.crossing!)} cy={y(2)} r={narrow ? 4.5 : 6} style={{ fill: "var(--night)" }} stroke={PATHWAY_COLORS[scenario.key]} strokeWidth={3} />
      ))}
      {/* A narrow page has no room for these years between the edge and the lines. */}
      {crossings.length && !narrow ? (
        <text className="ov-night is-strong" x={x(crossings[0].crossing!) - 4} y={y(2) - 18} textAnchor="end">
          {crossings[0].crossing}
        </text>
      ) : null}
      {!narrow && crossings.length > 1 && crossings[crossings.length - 1].crossing !== crossings[0].crossing ? (
        <text className="ov-night is-strong" x={x(crossings[crossings.length - 1].crossing!)} y={y(2) + 46} textAnchor="middle">
          {crossings[crossings.length - 1].crossing}
        </text>
      ) : null}
      {marker != null && !narrow ? (
        <>
          <circle cx={edge} cy={y(marker)} r={7} style={{ fill: "var(--day)", stroke: "var(--hot)" }} strokeWidth={3} />
          <text className="ov-strong" x={edge - 14} y={y(marker) - 12} textAnchor="end">
            {copy.projectedDot(latest.year)}
          </text>
        </>
      ) : null}
      {years.map((year) => (
        <text key={year} className={`ov-axis${x(year) > edge ? " is-night" : ""}`} x={x(year)} y={frame.axis} textAnchor="middle">
          {year}
        </text>
      ))}
    </Chart>
  );
  if (!narrow) return chart;
  return (
    <>
      {chart}
      <ul className="ov-pathway-key" aria-hidden="true">
        {lines.map(({ scenario, color }) => (
          <li key={scenario.key}>
            <i style={{ background: color }} />
            {scenario.label}
          </li>
        ))}
      </ul>
    </>
  );
}
