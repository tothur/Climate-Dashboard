import { Chart, CHART_WIDTH } from "../overview/Chart";
import { FULL_NIGHT, heat, PATHWAY_COLORS, yearMean } from "../overview/charts";
import type { OverviewCopy } from "../overview/copy";
import { clamp, linePath, smoothPath, spread, TWILIGHT_OFFSETS, type XY } from "../overview/geometry";
import type { OverviewData, OverviewFormat, OverviewYearEnd } from "../overview/model";
import type { ProjectionsCopy } from "./copy";
import { packBubbles, tickStep, type YearEstimate } from "./projections";

type Century = NonNullable<OverviewData["century"]>;
interface Shared {
  copy: ProjectionsCopy;
  words: OverviewCopy;
  format: OverviewFormat;
  unit: string;
}

// ---------- the record so far, then how this year could end ----------

export const RECORD_EDGE = 790;

/** Where the record is drawn. On wide windows the possible outcomes follow on the same drawing. */
interface RecordFrame {
  left: number;
  edge: number;
  base: number;
  /** Height of the whole scale. */
  rise: number;
  /** Thickness of a year's mark. */
  mark: number;
  /** Years between labels. */
  every: number;
}
const WIDE_RECORD: RecordFrame = { left: 92, edge: RECORD_EDGE, base: 440, rise: 400, mark: 9, every: 20 };
const narrowRecord = (width: number): RecordFrame => ({ left: 44, edge: width - 20, base: 262, rise: 240, mark: 5, every: width < 560 ? 40 : 20 });

/** Where the outcomes are drawn: the scale's two ends, then the heights of its parts. */
interface OutcomeFrame {
  span: [number, number];
  from: number;
  width: number;
  top: number;
  base: number;
  centre: number;
  radius: [number, number];
  ticks: number;
}
const WIDE_OUTCOME: OutcomeFrame = { span: [920, 1376], from: RECORD_EDGE + FULL_NIGHT + 20, width: CHART_WIDTH, top: 36, base: 404, centre: 236, radius: [21, 46], ticks: 6 };
const narrowOutcome = (width: number): OutcomeFrame => ({ span: [36, width - 36], from: 0, width, top: 26, base: 288, centre: 170, radius: [16, 31], ticks: 4 });

interface RecordProps extends Shared {
  century: Century;
  yearEnd: OverviewYearEnd | null;
  estimate: YearEstimate | null;
  dark: boolean;
}

/** The record and the outcomes: side by side, or on a narrow page two charts under each other. */
export function RecordChart({ narrow, ...props }: RecordProps & { narrow: number | null }) {
  const { yearEnd, estimate, copy, words, format, unit } = props;
  const record = recordModel(props, narrow ? narrowRecord(narrow) : WIDE_RECORD);
  const outcomes = yearEnd && estimate ? outcomeModel(yearEnd, estimate, narrow ? narrowOutcome(narrow) : WIDE_OUTCOME) : null;
  const signed = (value: number) => `${format.number(value, 2, true)} ${unit}`;

  const readOutcome = (at: number, atY?: number) => {
    if (!outcomes) return null;
    const near = (bubble: (typeof outcomes.bubbles)[number]) => Math.hypot(bubble.x - at, atY == null ? 0 : bubble.y - atY);
    const bubble = outcomes.bubbles.reduce((best, candidate) => (near(candidate) < near(best) ? candidate : best));
    return { x: bubble.x, tip: { title: copy.followed(bubble.year), rows: [{ color: bubble.value > yearEnd!.recordValue ? "#ff7a55" : "#b9b8e2", label: String(yearEnd!.year), value: signed(bubble.value) }] } };
  };

  const pastLabel = `${copy.everyYear(props.century.pathways.firstYear)}: ${signed(record.coolest)} – ${signed(record.warmest)}.`;
  const outcomeLabel =
    yearEnd && estimate
      ? `${words.projected(yearEnd.year)}: ${signed(yearEnd.projected)}. ${copy.range(signed(estimate.low), signed(estimate.high))} ${copy.analogTitle(yearEnd.year)}: ${estimate.analogs.map((analog) => `${analog.year} ${signed(analog.value)}`).join(", ")}.`
      : "";
  const { left, edge, base } = record.frame;
  const past = <RecordMarks {...props} model={record} />;
  const ahead = outcomes ? <OutcomeMarks {...props} model={outcomes} yearEnd={yearEnd!} estimate={estimate!} narrow={narrow != null} /> : null;

  if (!narrow) {
    return (
      <Chart
        height={500}
        edge={RECORD_EDGE}
        label={`${pastLabel} ${outcomeLabel} ${words.scrubHint}`}
        scrub={{ from: left, to: CHART_WIDTH, step: record.slot, bottom: base, read: (at, atY) => (at > RECORD_EDGE + 20 ? readOutcome(at, atY) : record.read(at)) }}
      >
        {past}
        {ahead}
      </Chart>
    );
  }
  return (
    <>
      <Chart width={narrow} height={300} label={`${pastLabel} ${words.scrubHint}`} scrub={{ from: left, to: edge, step: record.slot, bottom: base, read: record.read }}>
        {past}
      </Chart>
      {ahead ? (
        <Chart width={narrow} height={364} className="is-outcome" label={`${outcomeLabel} ${words.scrubHint}`} scrub={{ from: 0, to: narrow, step: narrow / 16, bottom: 288, read: readOutcome }}>
          {ahead}
        </Chart>
      ) : null}
    </>
  );
}

function recordModel({ century, estimate, words, format, unit, dark }: RecordProps, frame: RecordFrame) {
  const { observed, runningMean, firstYear, latest } = century.pathways;
  const complete = century.partialLatest ? observed.slice(0, -1) : observed;
  const mean = century.partialLatest ? runningMean.slice(0, -1) : runningMean;
  const last = century.partialLatest ? latest.year : latest.year + 1;
  const slot = (frame.edge - frame.left) / (last - firstYear);
  const x = (year: number) => frame.left + (year - firstYear) * slot;
  const values = complete.map(([, value]) => value);
  const [coolest, warmest] = [Math.min(...values), Math.max(...values)];
  const low = Math.min(0, coolest - 0.08);
  const high = Math.max(warmest, estimate?.high ?? 0) + 0.16;
  const y = (value: number) => frame.base - ((value - low) / (high - low)) * frame.rise;
  // The hottest reds are too dark to see on dark ground.
  const color = (value: number) => heat(((value - coolest) / (warmest - coolest || 1)) * (dark ? 0.86 : 1));
  const years: number[] = [];
  // The last label leaves room for this year's own.
  for (let year = Math.ceil(firstYear / frame.every) * frame.every; year <= last - frame.every * 0.45; year += frame.every) years.push(year);
  const signed = (value: number) => `${format.number(value, 2, true)} ${unit}`;
  const read = (at: number) => {
    const year = clamp(Math.round(firstYear + (at - frame.left) / slot), firstYear, last);
    const value = complete.find((entry) => entry[0] === year)?.[1];
    if (value == null) return null;
    const average = mean.find((entry) => entry[0] === year)?.[1];
    return {
      x: x(year),
      dots: [{ y: y(value), color: "var(--hot)" }],
      tip: {
        title: String(year),
        rows: [
          { color: color(value), label: words.annual, value: signed(value) },
          ...(average != null ? [{ color: "var(--ink)", label: words.average, value: signed(average) }] : []),
        ],
      },
    };
  };
  return { frame, complete, mean, slot, x, y, color, coolest, warmest, years, record: complete.find(([, value]) => value === warmest)!, read };
}

function RecordMarks({ model, yearEnd, copy, words, format }: RecordProps & { model: ReturnType<typeof recordModel> }) {
  const { frame, complete, mean, x, y, color, years, record } = model;
  const { left, edge, base, mark } = frame;
  const wide = frame === WIDE_RECORD;
  const axisY = base + (wide ? 26 : 22);
  const named = mean.length > 30 ? mean[Math.floor(mean.length * 0.62)] : null;
  return (
    <>
      {[0, 0.5, 1, 1.5].map((value) => (
        <g key={value}>
          <line className={value === 1.5 ? "ov-need" : "ov-grid"} x1={left} x2={edge} y1={y(value)} y2={y(value)} />
          <text className="ov-axis" x={left - (wide ? 12 : 7)} y={y(value) + 5} textAnchor="end">
            {format.number(value, 1, true)}
          </text>
        </g>
      ))}
      {complete.map(([year, value]) => (
        <g key={year}>
          <line className="ov-stem" x1={x(year)} x2={x(year)} y1={y(value) + mark / 2} y2={base} />
          <circle className="ov-year-dot" cx={x(year)} cy={y(value)} r={mark / 2} fill={color(value)} />
        </g>
      ))}
      <path d={linePath(mean.map(([year, value]) => [x(year), y(value)] as XY))} fill="none" style={{ stroke: "var(--ink)" }} strokeWidth={wide ? 3 : 2.2} strokeLinejoin="round" strokeLinecap="round" />
      {named ? (
        <text className="ov-strong is-over" x={x(named[0]) + (wide ? 26 : 12)} y={y(named[1]) + (wide ? 46 : 32)}>
          {words.average}
        </text>
      ) : null}
      <text className="ov-strong" x={x(record[0]) - (wide ? 14 : 8)} y={y(record[1]) - (wide ? 12 : 8)} textAnchor="end">
        {copy.recordShort(record[0])}: {format.number(record[1], 2, true)}
      </text>
      {years.map((year) => (
        <text key={year} className="ov-axis" x={x(year)} y={axisY} textAnchor="middle">
          {year}
        </text>
      ))}
      {yearEnd ? (
        <>
          <circle cx={edge} cy={y(yearEnd.projected)} r={wide ? 8 : 6} style={{ fill: "var(--day)", stroke: "var(--hot)" }} strokeWidth={wide ? 3.5 : 3} />
          <text className="ov-axis" x={wide ? edge - 4 : edge + 8} y={axisY} textAnchor="end">
            {yearEnd.year}
          </text>
        </>
      ) : null}
    </>
  );
}

function outcomeModel(yearEnd: OverviewYearEnd, estimate: YearEstimate, frame: OutcomeFrame) {
  const pace = yearMean(yearEnd, yearEnd.latestMonthMean);
  const all = [...estimate.analogs.map((analog) => analog.value), yearEnd.recordValue, yearEnd.projected, pace];
  const span = Math.max(Math.max(...all) - Math.min(...all), 0.02);
  const from = Math.min(...all) - span * 0.12;
  const to = Math.max(...all) + span * 0.12;
  const x = (value: number) => frame.span[0] + ((value - from) / (to - from)) * (frame.span[1] - frame.span[0]);
  const step = tickStep(to - from, frame.ticks);
  const ticks: number[] = [];
  for (let k = Math.ceil(from / step); k * step <= to; k += 1) ticks.push(k * step);
  return {
    frame,
    x,
    pace,
    ticks,
    // The two labels stand on opposite sides, each facing away from the other line.
    recordSide: yearEnd.recordValue >= yearEnd.projected ? 1 : -1,
    bubbles: packBubbles(estimate.analogs, x, frame.centre, frame.radius),
  };
}

function OutcomeMarks({ model, yearEnd, estimate, narrow, copy, format }: Shared & { model: ReturnType<typeof outcomeModel>; yearEnd: OverviewYearEnd; estimate: YearEstimate; narrow: boolean }) {
  const { frame, x, pace, ticks, recordSide, bubbles } = model;
  const { from, width, top, base } = frame;
  const record = x(yearEnd.recordValue);
  const projected = x(yearEnd.projected);
  const recordText = `${copy.recordShort(yearEnd.recordYear)}: ${format.number(yearEnd.recordValue, 2, true)}`;
  const estimateText = `${copy.estimate}: ${format.number(yearEnd.projected, 2, true)}`;
  const paceText = `${copy.atPace}: ${format.number(pace, 2, true)}`;
  // On a narrow page each label has a row of its own above its line, kept inside the drawing.
  const inside = (at: number, text: string) => clamp(at, text.length * 3.8 + 10, width - text.length * 3.8 - 10);
  // Otherwise it stands beside its line, on the other side where it would run out of the drawing.
  const away = record + 10 + recordText.length * 9 > width ? -1 : recordSide;
  const beside = (at: number, side: number) => ({ x: at + side * 10, textAnchor: side > 0 ? ("start" as const) : ("end" as const) });
  return (
    <>
      <defs>
        <linearGradient id="ov-outcome-glow" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#e2381c" stopOpacity=".55" />
          <stop offset="1" stopColor="#e2381c" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="ov-outcome-rise" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" />
        </linearGradient>
        <mask id="ov-outcome-mask" maskContentUnits="objectBoundingBox">
          <rect width="1" height="1" fill="url(#ov-outcome-rise)" />
        </mask>
      </defs>
      {/* Warmer than the record: it rises out of the ground and has no edges of its own. */}
      <rect x={record} y={top} width={width - record} height={base - top} fill="url(#ov-outcome-glow)" mask="url(#ov-outcome-mask)" />
      <rect className="ov-likely" x={x(estimate.low)} y={base - 4} width={Math.max(8, x(estimate.high) - x(estimate.low))} height={8} rx={4} />
      {ticks.map((value) => (
        <text key={value} className="ov-axis is-night" x={x(value)} y={base + (narrow ? 22 : 26)} textAnchor="middle">
          {format.number(value, 2, true)}
        </text>
      ))}
      <line className="ov-grid is-night" x1={from} x2={width} y1={base} y2={base} />
      <line className="ov-level" x1={record} x2={record} y1={top} y2={base} />
      <line className="ov-level is-projected" x1={projected} x2={projected} y1={top + 26} y2={base} />
      <text className="ov-night ov-outcome-name" y={narrow ? 18 : 48} {...(narrow ? { x: inside(record, recordText), textAnchor: "middle" as const } : beside(record, away))}>
        {recordText}
      </text>
      {bubbles.map((bubble) => (
        <g key={bubble.year}>
          <circle className={`ov-analog${bubble.value > yearEnd.recordValue ? " is-record" : ""}`} cx={bubble.x} cy={bubble.y} r={bubble.r} />
          <text className="ov-analog-year" x={bubble.x} y={bubble.y + (narrow ? 4 : 5)} textAnchor="middle">
            {bubble.year}
          </text>
        </g>
      ))}
      <text className="ov-night is-projected ov-outcome-name" y={narrow ? 44 : 74} {...(narrow ? { x: inside(projected, estimateText), textAnchor: "middle" as const } : beside(projected, -recordSide))}>
        {estimateText}
      </text>
      <path className="ov-pace" d={`M${x(pace)},${base + (narrow ? 32 : 36)}l7,12h-14Z`} />
      <text className="ov-night" x={narrow ? inside(x(pace), paceText) : clamp(x(pace), frame.span[0], frame.span[1] - 60)} y={base + (narrow ? 62 : 70)} textAnchor="middle">
        {paceText}
      </text>
    </>
  );
}

// ---------- the pathways ----------

export const CENTURY_RIGHT = 1180;

interface CenturyFrame {
  width: number;
  height: number;
  left: number;
  right: number;
  /** The first year. The Overview shows the whole record; here the future gets the room. */
  from: number;
  base: number;
  rise: number;
  /** Years between labels, and the room a pathway's label needs. */
  every: number;
  row: number;
}
const WIDE_CENTURY: CenturyFrame = { width: CHART_WIDTH, height: 510, left: 82, right: CENTURY_RIGHT, from: 1990, base: 470, rise: 440, every: 20, row: 22 };
/** The lines end in their values only: the coloured buttons above the chart name them. */
const narrowCentury = (width: number): CenturyFrame => ({ width, height: 350, left: 32, right: width - 54, from: 1960, base: 312, rise: 286, every: width < 560 ? 40 : 20, row: 17 });
const edgeOf = (frame: CenturyFrame, { latest, endYear }: Century["pathways"]) => frame.left + ((latest.year - frame.from) / (endYear - frame.from)) * (frame.right - frame.left);
export const pathwayEdge = (pathways: Century["pathways"]) => edgeOf(WIDE_CENTURY, pathways);

export const warmingAt = (scenario: Century["pathways"]["scenarios"][number], year: number) =>
  scenario.values.find((entry) => entry[0] === year)?.[1] ?? scenario.end;

export function PathwayChart({ century, chosen, year: chosenYear, onChoose, copy, words, format, unit, narrow }: Shared & { century: Century; chosen: string; year: number; narrow: number | null; onChoose: (key: string) => void }) {
  const { pathways, partialLatest } = century;
  const { latest, endYear, scenarios } = pathways;
  const frame = narrow ? narrowCentury(narrow) : WIDE_CENTURY;
  const { width, height, left, right, from, base } = frame;
  const edge = edgeOf(frame, pathways);
  const night = edge + (TWILIGHT_OFFSETS[3] * width) / 100;
  const perYear = (right - left) / (endYear - from);
  const x = (year: number) => left + (year - from) * perYear;
  const recent = (series: Array<[number, number]>) => (partialLatest ? series.slice(0, -1) : series).filter(([year]) => year >= from);
  const observed = recent(pathways.observed);
  const high = Math.max(3.6, ...scenarios.map((scenario) => scenario.peak.value + 0.14));
  const y = (value: number) => base - (value / high) * frame.rise;
  const ordered = [...scenarios].sort((a, b) => b.end - a.end);
  const start = (scenario: (typeof scenarios)[number]) => warmingAt(scenario, latest.year);
  const lines = ordered.map((scenario) => ({
    scenario,
    color: PATHWAY_COLORS[scenario.key] ?? "#cfd0ff",
    path: smoothPath([[edge, y(start(scenario))], ...scenario.anchors.filter(([year]) => year > latest.year).map(([year, value]) => [x(year), y(value)] as XY)]),
  }));
  const labelY = spread(ordered.map((scenario) => y(scenario.end) + (narrow ? 5 : 6)), frame.row);
  const current = lines.find(({ scenario }) => scenario.key === chosen) ?? lines[0];
  const level = warmingAt(current.scenario, chosenYear);
  const signed = (value: number) => `${format.number(value, 2, true)} ${unit}`;
  const years: number[] = [];
  for (let year = 2000; year <= endYear; year += frame.every) years.push(year);
  const flip = x(chosenYear) > right - (narrow ? 24 : 120);

  const read = (at: number) => {
    const year = clamp(Math.round(from + (at - left) / perYear), from, endYear);
    if (year <= latest.year) {
      const value = pathways.observed.find((entry) => entry[0] === year)?.[1];
      if (value == null) return null;
      return { x: x(year), dots: [{ y: y(value), color: "var(--dusk-3)" }], tip: { title: String(year), rows: [{ color: "#8d8bcb", label: partialLatest && year === latest.year ? words.yearToDate : words.annual, value: signed(value) }] } };
    }
    const rows = lines.map(({ scenario, color }) => ({ color, label: scenario.label, value: warmingAt(scenario, year) }));
    return { x: x(year), dots: rows.map((row) => ({ y: y(row.value), color: row.color })), tip: { title: String(year), rows: rows.map((row) => ({ ...row, value: signed(row.value) })) } };
  };

  return (
    <Chart
      width={width}
      height={height}
      edge={edge}
      above="night"
      className="is-century"
      label={`${century.title}. ${endYear}: ${ordered.map((scenario) => `${scenario.label} ${signed(scenario.end)}`).join(", ")}. ${words.scrubHint}`}
      scrub={{ from: left, to: right, step: perYear, bottom: base, read }}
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
        {narrow ? words.parisShort : words.paris}
      </text>
      <path d={linePath(observed.map(([year, value]) => [x(year), y(value)] as XY))} fill="none" stroke="#8d8bcb" strokeWidth={1.8} strokeLinejoin="round" />
      <path d={linePath(recent(pathways.runningMean).map(([year, value]) => [x(year), y(value)] as XY))} fill="none" style={{ stroke: "var(--ink)" }} strokeWidth={narrow ? 3 : 4} strokeLinecap="round" strokeLinejoin="round" />
      <text className="ov-strong" x={narrow ? left + 4 : x(2004)} y={narrow ? y(1) - 7 : y(0.62)}>
        {words.average}
      </text>
      {narrow ? null : (
        <text className="ov-axis" x={x(2004)} y={y(0.62) + 20}>
          {words.annualBehind}
        </text>
      )}
      {[...lines].reverse().map(({ scenario, color, path }) => (
        <g className={`ov-choice${scenario === current.scenario ? " is-chosen" : ""}`} key={scenario.key} onClick={() => onChoose(scenario.key)}>
          <path d={path} fill="none" stroke="transparent" strokeWidth={16} />
          <path d={path} fill="none" stroke={color} strokeWidth={(scenario === current.scenario ? 5 : 2.6) * (narrow ? 0.8 : 1)} />
          <text className="ov-night" x={right + (narrow ? 8 : 14)} y={labelY[ordered.indexOf(scenario)]}>
            {narrow ? null : `${scenario.label} `}
            <tspan className="is-strong">{format.number(scenario.end, 2, true)}</tspan>
          </text>
        </g>
      ))}
      <g className="ov-chosen">
        <line x1={x(chosenYear)} x2={x(chosenYear)} y1={y(level)} y2={base + 6} />
        <circle cx={x(chosenYear)} cy={y(level)} r={narrow ? 7 : 9} style={{ stroke: current.color }} />
        <text className="ov-night ov-chosen-value" x={x(chosenYear) + (flip ? -14 : 0)} y={y(level) - (narrow ? 14 : 20)} textAnchor={flip ? "end" : "middle"}>
          {format.number(level, 2, true)}
        </text>
      </g>
      {years.map((year) => (
        <text key={year} className={`ov-axis${x(year) > edge ? " is-night" : ""}`} x={x(year)} y={base + (narrow ? 22 : 24)} textAnchor="middle">
          {year}
        </text>
      ))}
    </Chart>
  );
}
