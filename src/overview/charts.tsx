import { useMemo } from "react";
import { axisDayFromIsoDate, type DailyContextData } from "../charts/dailyContext";
import type { DailyPoint, EnsoCondition } from "../domain/model";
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
        <g key={value}>
          <line className="ov-grid" x1={left} x2={right} y1={y(value)} y2={y(value)} />
          <text className="ov-axis" x={frame.inset} y={y(value) + (narrow ? 5 : -7)}>
            {format.number(value, 1, true)}
            {narrow ? null : ` ${unit}`}
          </text>
        </g>
      ))}
      <path d={`${linePath(line)}L${right},${floor}L${line[0][0]},${floor}Z`} fill="url(#ov-year-fill)" />
      <path d={linePath(line)} fill="none" stroke="url(#ov-year-line)" strokeWidth={narrow ? 2 : 3} strokeLinejoin="round" />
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

// ---------- this season: Niño 3.4, then the odds ahead ----------

export const SEASON_EDGE = 864;

/** Where the measured days are drawn. On wide windows the odds follow on the same drawing. */
interface SeasonFrame {
  width: number;
  left: number;
  edge: number;
  top: number;
  rise: number;
  axis: number;
  /** Top of the strip of record days. */
  strip: number;
  /** Text sizes that labels along the lines keep clear. */
  names: [number, number];
}
const WIDE_SEASON: SeasonFrame = { width: CHART_WIDTH, left: 84, edge: SEASON_EDGE, top: 44, rise: 420, axis: 492, strip: 516, names: [26, 14] };
const narrowSeason = (width: number): SeasonFrame => ({ width, left: 38, edge: width - 14, top: 24, rise: 250, axis: 298, strip: 316, names: [21, 12] });

/** Where the odds are drawn: the ground's left edge, then the first and last season. */
interface OddsFrame {
  width: number;
  left: number;
  first: number;
  last: number;
  top: number;
  bottom: number;
  sizes: number[];
}
const WIDE_ODDS: OddsFrame = { width: CHART_WIDTH, left: SEASON_EDGE + 40, first: 958, last: 1370, top: 74, bottom: 464, sizes: [30, 19, 16] };
const narrowOdds = (width: number): OddsFrame => ({ width, left: 0, first: 28, last: width - 28, top: 34, bottom: 264, sizes: [22, 16, 13] });
const PAST_COLORS = ["var(--past-3)", "var(--past-2)", "var(--past-1)"];
const ENSO_COLORS: Record<EnsoCondition, string> = { el_nino: "#f4502c", neutral: "#6f6bb8", la_nina: "#a9bbff" };
const share = (season: OverviewData["enso"]["seasons"][number], condition: EnsoCondition) =>
  condition === "el_nino" ? season.elNino : condition === "la_nina" ? season.laNina : season.neutral;

/**
 * Finds room for a line's direct label: the spot along it with the most space
 * above or below, away from other lines and from labels already placed.
 */
function labelSpot(line: XY[], others: XY[][], placed: XY[], size: number, bounds: [number, number]): XY {
  let best: { score: number; at: XY } = { score: -Infinity, at: line[line.length - 1] };
  for (let share = 0.06; share <= 0.92; share += 0.02) {
    const x = line[0][0] + (line[line.length - 1][0] - line[0][0]) * share;
    for (const side of [-1, 1]) {
      const near = [-34, -17, 0, 17, 34].map((dx) => valueAt(line, x + dx)).filter((y): y is number => y != null);
      const base = side < 0 ? Math.min(...near) : Math.max(...near);
      const centre = base + side * (size * 0.5 + 9);
      if (centre < bounds[0] + size || centre > bounds[1] - size) continue;
      const gaps = others.flatMap((other) => [-34, 0, 34].map((dx) => valueAt(other, x + dx)).filter((y): y is number => y != null).map((y) => Math.abs(y - centre)));
      const labels = placed.map(([px, py]) => Math.hypot((px - x) * 0.5, py - centre) - 20);
      const score = Math.min(60, ...gaps, ...labels) - Math.abs(share - 0.55) * 6;
      if (score > best.score) best = { score, at: [x, centre + size * 0.36] };
    }
  }
  return best.at;
}

interface SeasonProps extends Shared {
  nino: NonNullable<OverviewData["nino"]>;
  enso: OverviewData["enso"];
}

/** The measured days and the odds ahead: side by side, or on a narrow page two charts under each other. */
export function SeasonChart({ nino, enso, copy, format, narrow }: SeasonProps) {
  const { metric, unit } = nino.reading;
  const frame = useMemo(() => (narrow ? narrowSeason(narrow) : WIDE_SEASON), [narrow]);
  const model = useMemo(() => buildSeasonModel(metric.points, nino.context, frame), [metric.points, nino.context, frame]);
  const { seasons, conditionLabel, seasonLabel } = enso;
  if (!model) return null;
  const odds = seasons.length ? oddsModel(enso, narrow ? narrowOdds(narrow) : WIDE_ODDS) : null;
  const { from, days, x, y, current, past } = model;
  const { left, edge } = frame;

  const readDay = (at: number) => {
    const day = clamp(Math.round(((at - left) / (edge - left)) * (days - 1)), 0, days - 1);
    const iso = isoAt(time(from) + day * DAY_MS);
    const rows = [
      { color: "var(--hot)", label: iso.slice(0, 4), value: current.values.get(day) },
      ...past.map((entry, i) => ({ color: PAST_COLORS[i], label: String(Number(iso.slice(0, 4)) - entry.shift), value: entry.values.get(day) })),
    ].filter((row): row is { color: string; label: string; value: number } => row.value != null);
    if (!rows.length) return null;
    return {
      x: x(day),
      dots: rows.map((row) => ({ y: y(row.value), color: row.color })),
      tip: { title: format.day(iso), rows: rows.map((row) => ({ ...row, value: `${format.number(row.value, 2, true)} ${unit}` })) },
    };
  };
  const readOdds = (at: number) => {
    if (!odds) return null;
    const { first, last } = odds.frame;
    const i = clamp(Math.round(((at - first) / (last - first)) * (seasons.length - 1)), 0, seasons.length - 1);
    return {
      x: odds.x(i),
      tip: {
        title: seasonLabel(seasons[i], true),
        rows: (["el_nino", "neutral", "la_nina"] as const).map((condition) => ({ color: ENSO_COLORS[condition], label: conditionLabel[condition], value: `${share(seasons[i], condition)}%` })),
      },
    };
  };

  const measuredLabel = `${nino.reading.title}: ${nino.reading.value} ${unit}, ${nino.reading.stamp.text}.`;
  const oddsTitle = odds ? copy.chanceBySeason(conditionLabel[odds.lead], seasonLabel(seasons[0], true), seasonLabel(seasons[seasons.length - 1], true)) : "";
  const oddsLabel = odds ? `${oddsTitle}: ${seasons.map((season) => `${share(season, odds.lead)}%`).join(", ")}.` : "";
  const step = ((edge - left) * 5) / (days - 1);
  const measured = <SeasonMarks model={model} copy={copy} format={format} narrow={narrow} />;

  if (!narrow) {
    return (
      <Chart
        height={540}
        edge={SEASON_EDGE}
        label={`${measuredLabel} ${oddsLabel} ${copy.scrubHint}`}
        scrub={{ from: left, to: CHART_WIDTH, step, bottom: 466, read: (at) => (at > SEASON_EDGE + 12 ? readOdds(at) : readDay(at)) }}
      >
        {measured}
        {odds ? (
          <>
            <text className="ov-night" x={970} y={28}>
              {oddsTitle}
            </text>
            <OddsMarks model={odds} enso={enso} narrow={narrow} />
          </>
        ) : null}
      </Chart>
    );
  }
  return (
    <>
      <Chart width={narrow} height={model.records.length ? 334 : 310} label={`${measuredLabel} ${copy.scrubHint}`} scrub={{ from: left, to: edge, step, bottom: frame.top + frame.rise, read: readDay }}>
        {measured}
      </Chart>
      {odds ? (
        <>
          <p className="ov-odds-title">{oddsTitle}</p>
          <Chart
            width={narrow}
            height={odds.frame.bottom + 44}
            className="is-odds"
            label={`${oddsLabel} ${copy.scrubHint}`}
            scrub={{ from: odds.frame.first, to: odds.frame.last, step: (odds.frame.last - odds.frame.first) / Math.max(1, seasons.length - 1), bottom: odds.frame.bottom, read: readOdds }}
          >
            <OddsMarks model={odds} enso={enso} narrow={narrow} />
          </Chart>
        </>
      ) : null}
    </>
  );
}

function SeasonMarks({ model, copy, format, narrow }: Shared & { model: NonNullable<ReturnType<typeof buildSeasonModel>> }) {
  const { frame, from, days, x, y, ticks, current, past, band, records, year } = model;
  const { left, edge, top, rise, names } = frame;
  const bottom = top + rise;
  const zero = clamp(y(0), 8, bottom + 2);
  const lines = [current.line, ...past.map((entry) => entry.line)];
  const placed: XY[] = [];
  const currentLabel = labelSpot(current.line, past.map((entry) => entry.line), placed, names[0], [top - 14, bottom - 4]);
  placed.push(currentLabel);
  const pastLabels = past.map((entry) => {
    const spot = labelSpot(entry.line, lines.filter((line) => line !== entry.line), placed, names[1], [top - 24, bottom + 2]);
    placed.push(spot);
    return spot;
  });
  return (
    <>
      <defs>
        <linearGradient id="ov-nino-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e2381c" stopOpacity=".55" />
          <stop offset="1" stopColor="#fb9a74" stopOpacity=".07" />
        </linearGradient>
        <clipPath id="ov-nino-above">
          <rect x={left} y={0} width={edge - left} height={zero} />
        </clipPath>
      </defs>
      <path d={band} style={{ fill: "var(--band)" }} />
      {ticks.map((value) => (
        <g key={value}>
          <line className={`ov-grid${value === 0 ? " is-zero" : ""}`} x1={left} x2={edge} y1={y(value)} y2={y(value)} />
          <text className="ov-axis" x={left - (narrow ? 7 : 12)} y={y(value) + 5} textAnchor="end">
            {format.number(value, 0, true)}
          </text>
        </g>
      ))}
      {[0.5, -0.5].map((value) => (
        <line key={value} className="ov-threshold" x1={left} x2={edge} y1={y(value)} y2={y(value)} />
      ))}
      <path d={`${linePath(current.line)}L${edge},${zero}L${current.line[0][0]},${zero}Z`} fill="url(#ov-nino-fill)" clipPath="url(#ov-nino-above)" />
      {past.map((entry, i) => (
        <path key={entry.shift} d={linePath(entry.line)} fill="none" style={{ stroke: PAST_COLORS[i] }} strokeWidth={narrow ? 1.2 : 1.5} strokeLinejoin="round" />
      ))}
      <path d={linePath(current.line)} fill="none" style={{ stroke: "var(--hot)" }} strokeWidth={narrow ? 2.6 : 3.6} strokeLinejoin="round" />
      {past.map((entry, i) => (
        <text key={entry.shift} className="ov-direct" x={pastLabels[i][0]} y={pastLabels[i][1]} textAnchor="middle">
          {year - entry.shift}
        </text>
      ))}
      <text className="ov-direct is-current" x={currentLabel[0]} y={currentLabel[1]} textAnchor="middle">
        {year}
      </text>
      {monthTicks(from, days, x, format, frame.width < PHONE ? 3 : 1).map((tick) => (
        <text key={tick.x} className="ov-axis" x={tick.x} y={frame.axis} textAnchor="middle">
          {tick.text}
        </text>
      ))}
      {records.length ? (
        <>
          <text className="ov-axis" x={left} y={frame.strip + 10}>
            {copy.dailyRecord}
          </text>
          {records.map(([a, b]) => (
            <rect key={a} x={Math.max(x(a - 0.5), left)} y={frame.strip} width={Math.max(2, Math.min(x(b + 0.5), edge) - Math.max(x(a - 0.5), left))} height={9} style={{ fill: "var(--hot)" }} />
          ))}
        </>
      ) : null}
    </>
  );
}

/** Stacked shares: El Niño on top, neutral between, La Niña at the bottom. */
function oddsModel({ seasons, conditionLabel }: OverviewData["enso"], frame: OddsFrame) {
  const { width, left, first, last, top, bottom } = frame;
  const lead = (["el_nino", "neutral", "la_nina"] as const).reduce((best, condition) => (share(seasons[0], condition) > share(seasons[0], best) ? condition : best), "neutral" as EnsoCondition);
  const x = (i: number) => first + (i * (last - first)) / Math.max(1, seasons.length - 1);
  const y = (percent: number) => bottom - (percent / 100) * (bottom - top);
  const extended = (values: number[]): XY[] => [[left, y(values[0])], ...values.map((value, i) => [x(i), y(value)] as XY), [width, y(values[values.length - 1])]];
  const ninoEdge = extended(seasons.map((season) => 100 - season.elNino));
  const ninaEdge = extended(seasons.map((season) => season.laNina));
  // Each condition is named where its area is tallest across the whole width of the name, or not at all.
  const flat = (at: number): XY[] => [[left, at], [width, at]];
  const areaLabels = (["el_nino", "neutral", "la_nina"] as const).flatMap((condition) => {
    const upper = condition === "el_nino" ? flat(top) : condition === "neutral" ? ninoEdge : ninaEdge;
    const lower = condition === "el_nino" ? ninoEdge : condition === "neutral" ? ninaEdge : flat(bottom);
    for (const size of frame.sizes) {
      const half = conditionLabel[condition].length * size * 0.34 + 6;
      let best = { room: size * 1.5, x: 0, y: 0 };
      for (let at = left + half; at <= width - 14 - half; at += 6) {
        const across = [-1, -0.5, 0, 0.5, 1].map((step) => at + step * half);
        const ceiling = Math.max(...across.map((px) => valueAt(upper, px) ?? bottom));
        const floor = Math.min(...across.map((px) => valueAt(lower, px) ?? top));
        if (floor - ceiling > best.room + 0.5) best = { room: floor - ceiling, x: at, y: (floor + ceiling) / 2 };
      }
      if (best.x) return [{ condition, x: best.x, y: best.y, size }];
    }
    return [];
  });
  return { frame, lead, x, ninoEdge, ninaEdge, areaLabels };
}

function OddsMarks({ model, enso, narrow }: { model: ReturnType<typeof oddsModel>; enso: OverviewData["enso"]; narrow: number | null }) {
  const { frame, lead, x, ninoEdge, ninaEdge, areaLabels } = model;
  const { width, left, top, bottom } = frame;
  const { seasons, conditionLabel, seasonLabel } = enso;
  return (
    <>
      <rect x={left} y={top} width={width - left} height={bottom - top} style={{ fill: ENSO_COLORS.neutral }} />
      <path d={`${smoothPath(ninoEdge)}L${width},${top}L${left},${top}Z`} style={{ fill: ENSO_COLORS.el_nino }} />
      <path d={`${smoothPath(ninaEdge)}L${width},${bottom}L${left},${bottom}Z`} style={{ fill: ENSO_COLORS.la_nina }} />
      {seasons.map((season, i) => {
        const [first, last] = seasonLabel(season).split("–");
        return (
          <g key={`${season.season}-${season.year}`}>
            <line className="ov-tick" x1={x(i)} x2={x(i)} y1={top} y2={bottom} />
            {/* Neighbouring seasons share months, so a phone labels every other one. */}
            {width < PHONE && i % 2 ? null : (
              <>
                <text className="ov-night is-strong" x={x(i)} y={top - (narrow ? 10 : 14)} textAnchor="middle">
                  {share(season, lead)}%
                </text>
                <text className="ov-axis is-night" x={x(i)} y={bottom + (narrow ? 19 : 24)} textAnchor="middle">
                  {last ? `${first}–` : first}
                </text>
                <text className="ov-axis is-night" x={x(i)} y={bottom + (narrow ? 34 : 41)} textAnchor="middle">
                  {last}
                </text>
              </>
            )}
          </g>
        );
      })}
      {areaLabels.map((entry) => (
        <text
          key={entry.condition}
          className={`ov-area-label${entry.condition === "neutral" ? "" : " is-ink"}`}
          x={entry.x}
          y={entry.y + entry.size * 0.35}
          textAnchor="middle"
          style={{ fontSize: entry.size }}
        >
          {conditionLabel[entry.condition]}
        </text>
      ))}
    </>
  );
}

function buildSeasonModel(points: DailyPoint[], context: DailyContextData, frame: SeasonFrame) {
  const latest = context.latest;
  if (!latest) return null;
  const values = new Map(points.filter((point) => Number.isFinite(point.value)).map((point) => [point.date, point.value]));
  const year = Number(latest.date.slice(0, 4));
  // Early in the year there is little to show, so the window opens a year sooner.
  const opensThisYear = time(latest.date) - Date.UTC(year, 0, 1) >= 120 * DAY_MS;
  const from = `${opensThisYear ? year : year - 1}-01-01`;
  const days = Math.round((time(latest.date) - time(from)) / DAY_MS) + 1;
  const x = (day: number) => frame.left + (day / (days - 1)) * (frame.edge - frame.left);
  const dates = Array.from({ length: days }, (_, day) => isoAt(time(from) + day * DAY_MS));
  const shifted = (iso: string, shift: number) => `${Number(iso.slice(0, 4)) - shift}${iso.slice(4)}`;
  const collect = (shift: number) => {
    const series = new Map<number, number>();
    dates.forEach((iso, day) => {
      const value = values.get(shifted(iso, shift));
      if (value != null) series.set(day, value);
    });
    return series;
  };
  const currentValues = collect(0);
  if (currentValues.size < 2) return null;
  const pastValues = [3, 2, 1].map((shift) => ({ shift, values: collect(shift) })).filter((entry) => entry.values.size > days * 0.8);
  const normals = dates.map((iso) => context.normal.get(axisDayFromIsoDate(iso) ?? -1) ?? null);

  const all = [...currentValues.values(), ...pastValues.flatMap((entry) => [...entry.values.values()]), ...normals.flatMap((normal) => (normal ? [normal.low, normal.high] : []))];
  const low = Math.min(-1, Math.min(...all) - 0.2);
  const high = Math.max(1, Math.max(...all) + 0.45);
  const y = (value: number) => frame.top + ((high - value) / (high - low)) * frame.rise;
  const step = high - low > 4 ? 2 : 1;
  const ticks: number[] = [];
  for (let value = Math.ceil(low / step) * step; value <= high; value += step) ticks.push(value === 0 ? 0 : value);
  const line = (series: Map<number, number>) => [...series].map(([day, value]) => [x(day), y(value)] as XY);

  const upper = normals.flatMap((normal, day) => (normal ? [[x(day), y(normal.high)] as XY] : []));
  const lower = normals.flatMap((normal, day) => (normal ? [[x(day), y(normal.low)] as XY] : []));

  // A day is a record when it tops the same date in every earlier year.
  const firstYear = Number(points[0].date.slice(0, 4));
  const records: Array<[number, number]> = [];
  dates.forEach((iso, day) => {
    const value = currentValues.get(day);
    if (value == null) return;
    let earlier = 0;
    for (let shift = 1; Number(iso.slice(0, 4)) - shift >= firstYear; shift += 1) {
      const before = values.get(shifted(iso, shift));
      if (before == null) continue;
      if (before >= value) return;
      earlier += 1;
    }
    if (earlier < 10) return;
    const run = records[records.length - 1];
    if (run && run[1] === day - 1) run[1] = day;
    else records.push([day, day]);
  });

  return {
    frame,
    year,
    from,
    days,
    x,
    y,
    ticks,
    current: { values: currentValues, line: line(currentValues) },
    past: pastValues.map((entry) => ({ ...entry, line: line(entry.values) })),
    band: upper.length ? `${linePath([...upper, ...lower.reverse()])}Z` : "",
    records,
  };
}

// ---------- this year ----------

export const YEAR_EDGE = 634;

interface YearFrame {
  width: number;
  height: number;
  left: number;
  edge: number;
  top: number;
  rise: number;
  /** Where the lines ahead start; the what-if marker stands before them. */
  levels: number;
  marker: number;
}
const WIDE_YEAR: YearFrame = { width: CHART_WIDTH, height: 470, left: 84, edge: YEAR_EDGE, top: 40, rise: 380, levels: 740, marker: 716 };
/** The lines ahead need room for their names only: their values stand in the text below. */
const narrowYear = (width: number): YearFrame => {
  const edge = width - Math.max(136, width * 0.32);
  const night = nightFrom(edge, width);
  return { width, height: 322, left: 40, edge, top: 26, rise: 258, levels: night + 24, marker: night + 14 };
};
export const yearMean = (data: OverviewYearEnd, restOfYear: number) =>
  data.recordValue + ((restOfYear - data.requiredAverage) * data.remainingDays) / data.totalDays;

export function YearChart({ data, unit, whatIf, label, copy, format, narrow }: Shared & { data: OverviewYearEnd; unit: string; whatIf: number; label: string }) {
  const frame = narrow ? narrowYear(narrow) : WIDE_YEAR;
  const { width, left, edge } = frame;
  const measured = data.months.filter((month) => !month.needed);
  const values = measured.map((month) => month.value);
  const low = Math.floor((Math.min(...values, data.recordValue - 0.35, data.projected - 0.35, data.requiredAverage - 0.1) - 0.02) * 5) / 5;
  const high = Math.ceil((Math.max(...values, data.requiredAverage, data.recordValue, whatIfRange(data)[1]) + 0.06) * 5) / 5;
  const y = (value: number) => frame.top + ((high - value) / (high - low)) * frame.rise;
  const step = high - low > 1.7 ? 0.4 : 0.2;
  const grid: number[] = [];
  for (let value = low; value <= high + 1e-9; value += step) grid.push(Math.round(value * 10) / 10);
  const slot = (edge - left) / (measured.length + (data.latestMonthComplete ? 0 : -0.4));
  const x = (i: number) => left + slot * (i + 0.5);
  const phone = width < PHONE;
  const needed = `${format.number(data.requiredAverage, 2, true)} ${unit}`;
  const neededText = copy.needed(needed).length * 7 > edge - left ? copy.neededShort(needed) : copy.needed(needed);
  const axisY = y(low) + (narrow ? 22 : 24);
  const mark = narrow ? 7 : 10;
  const monthName = (month: number) => format.month(`${data.year}-${String(month).padStart(2, "0")}-01`);
  const need = y(data.requiredAverage);
  const crowded = measured.slice(0, Math.ceil(measured.length * 0.6)).some((month) => y(month.value) < need + 6 && y(month.value) > need - 34);
  const latest = measured[measured.length - 1];
  const [upper, lower] = data.recordValue >= data.projected ? (["record", "projected"] as const) : (["projected", "record"] as const);
  const named = (name: string, value: number) => (phone ? name : `${name}: ${format.number(value, 2, true)} ${unit}`);
  const level = {
    record: { y: y(data.recordValue), text: named(copy.record(data.recordYear), data.recordValue), className: "" },
    projected: { y: y(data.projected), text: named(copy.projected(data.year), data.projected), className: " is-projected" },
  };
  return (
    <Chart width={width} height={frame.height} edge={edge} label={label}>
      <defs>
        <linearGradient id="ov-record-glow" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#e2381c" stopOpacity=".95" />
          <stop offset="1" stopColor="#e2381c" stopOpacity="0" />
        </linearGradient>
      </defs>
      {grid.map((value) => (
        <g key={value}>
          <line className="ov-grid" x1={left} x2={edge} y1={y(value)} y2={y(value)} />
          <text className="ov-axis" x={left - (narrow ? 7 : 12)} y={y(value) + 5} textAnchor="end">
            {format.number(value, 1)}
          </text>
        </g>
      ))}
      {measured.map((month, i) => {
        const isLatest = month === latest && !data.latestMonthComplete;
        if (isLatest) return null;
        return (
          <g key={month.month}>
            <line className="ov-stem" x1={x(i)} x2={x(i)} y1={y(month.value) + mark / 2} y2={y(low)} />
            <rect x={x(i) - Math.min(17, slot * 0.38)} y={y(month.value) - mark / 2} width={Math.min(34, slot * 0.76)} height={mark} fill={heat(0.45 + (0.55 * (month.value - low)) / (high - low))}>
              <title>{`${monthName(month.month)}: ${format.number(month.value)} ${unit}`}</title>
            </rect>
            {phone && (i % 3 || x(i) > edge - 46) ? null : (
              <text className="ov-axis" x={x(i)} y={axisY} textAnchor="middle">
                {monthName(month.month)}
              </text>
            )}
          </g>
        );
      })}
      <rect x={nightFrom(edge, width)} y={0} width={width} height={Math.max(0, need)} fill="url(#ov-record-glow)" />
      <line className="ov-need" x1={left} x2={edge} y1={need} y2={need} />
      <text className="ov-need-label" x={left + (narrow ? 2 : 4)} y={crowded ? need + 22 : need - 10}>
        {neededText}
      </text>
      {!data.latestMonthComplete ? (
        <>
          <circle cx={edge} cy={y(latest.value)} r={narrow ? 7 : 9} style={{ fill: "var(--heat-4)", stroke: "var(--day)" }} strokeWidth={3} />
          <text className="ov-strong" x={edge - (narrow ? 10 : 16)} y={y(latest.value) - (narrow ? 11 : 14)} textAnchor="end">
            {copy.soFar(monthName(latest.month), format.number(latest.value))}
          </text>
          <text className="ov-axis" x={edge - 6} y={axisY} textAnchor="end">
            {monthName(latest.month)}
          </text>
        </>
      ) : null}
      {(["record", "projected"] as const).map((key) => (
        <g key={key}>
          <line className={`ov-level${level[key].className}`} x1={frame.levels} x2={width} y1={level[key].y} y2={level[key].y} />
          <text className={`ov-night${level[key].className}`} x={frame.levels} y={key === upper ? level[upper].y - (narrow ? 8 : 12) : level[lower].y + (narrow ? 18 : 24)}>
            {level[key].text}
          </text>
        </g>
      ))}
      <g className="ov-what-line" style={{ transform: `translateY(${y(whatIf)}px)` }}>
        <line x1={nightFrom(edge, width)} x2={frame.marker} y1={0} y2={0} />
        <circle cx={frame.marker} cy={0} r={narrow ? 6 : 7} />
      </g>
    </Chart>
  );
}

export function whatIfRange(data: OverviewYearEnd): [number, number] {
  const anchors = [data.requiredAverage, data.latestMonthMean, data.recordValue];
  return [Math.floor((Math.min(...anchors) - 0.4) * 10) / 10, Math.ceil((Math.max(...anchors) + 0.05) * 10) / 10];
}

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
const WIDE_CENTURY: CenturyFrame = { width: CHART_WIDTH, height: 640, left: 64, right: 1236, base: 500, rise: 460, axis: 524, stripes: [540, 56], row: 22 };
/** The lines end in their values; a key under the chart names them. */
const narrowCentury = (width: number): CenturyFrame => ({ width, height: 384, left: 34, right: width - 54, base: 292, rise: 268, axis: 314, stripes: [330, 40], row: 17 });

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
        <text className="ov-axis" x={left} y={620}>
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
          <text className="ov-strong" x={meanLabel[0] + 34} y={meanLabel[1] + 44}>
            {copy.average}
          </text>
          <text className="ov-axis" x={meanLabel[0] + 34} y={meanLabel[1] + 64}>
            {copy.annualBehind}
          </text>
        </>
      ) : null}
      {[...lines].reverse().map(({ scenario, color, path }) => (
        <g className="ov-pathway" key={scenario.key}>
          <path d={path} fill="none" stroke="transparent" strokeWidth={16} />
          <path d={path} fill="none" stroke={color} strokeWidth={narrow ? 2.6 : scenario === ordered[0] ? 4 : 3.2} />
          <text className="ov-night" x={narrow ? right + 8 : 1240} y={labelY[ordered.indexOf(scenario)]}>
            {narrow ? null : `${scenario.label} `}
            <tspan className="is-strong">{format.number(scenario.end, 2, true)}</tspan>
          </text>
        </g>
      ))}
      {crossings.map((scenario) => (
        <circle key={scenario.key} cx={x(scenario.crossing!)} cy={y(2)} r={narrow ? 4.5 : 6} style={{ fill: "var(--night)" }} stroke={PATHWAY_COLORS[scenario.key]} strokeWidth={3} />
      ))}
      {/* On a narrow page the text below names these years. */}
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
