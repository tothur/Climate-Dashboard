import type { PointerEvent } from "react";
import type { EnergyHistoryPoint, EnergySnapshot, LoadForecastPoint } from "../data/energy-source";
import { Chart, CHART_WIDTH } from "../overview/Chart";
import { clamp, linePath, spread, TWILIGHT_OFFSETS, type XY } from "../overview/geometry";
import type { OverviewFormat } from "../overview/model";
import { hideTip, showTip } from "../overview/tooltip";
import type { EnergyCopy } from "./copy";
import { forecastWindow, POWER_SOURCES, powerBalance, quarterHour, stackNodes, type FlowNode } from "./energy";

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

// ---------- everything entering and leaving the grid ----------

/** Where the flows enter, meet and leave; `gap` parts them, and `row` is the room a label needs. */
interface FlowFrame {
  width: number;
  height: number;
  /** Height shared by the flows and the gaps between them. */
  room: number;
  middle: number;
  left: number;
  grid: number;
  right: number;
  bar: number;
  gap: [number, number];
  row: number;
}
const WIDE_FLOWS: FlowFrame = { width: CHART_WIDTH, height: 600, room: 530, middle: 312, left: 330, grid: 726, right: 1090, bar: 14, gap: [12, 12], row: 27 };
/** Names stand over their values on the left; on the right they lie in the bands and the gaps below them. */
const narrowFlows = (width: number): FlowFrame => {
  const [left, right] = [116, width - 20];
  return { width, height: 536, room: 488, middle: 264, left, grid: left + (right - left) * 0.4, right, bar: 8, gap: [21, 28], row: 29 };
};

export function FlowChart({ snapshot, mix, copy, format, narrow }: Shared & { snapshot: EnergySnapshot; mix: EnergyHistoryPoint }) {
  const { into, out, total } = powerBalance(snapshot, mix);
  const frame = narrow ? narrowFlows(narrow) : WIDE_FLOWS;
  const { bar, middle: centre } = frame;
  const scale = (frame.room - Math.max(frame.gap[0] * (into.length - 1), frame.gap[1] * (out.length - 1))) / total;
  const left = stackNodes(into, scale, frame.gap[0], centre);
  const right = stackNodes(out, scale, frame.gap[1], centre);
  const mw = (value: number) => `${format.number(value, 0)} MW`;
  const name = (node: FlowNode) => {
    if (node.kind === "source") return copy.sources[node.key as keyof typeof copy.sources];
    if (node.kind === "import") return copy.from(copy.countries[node.key] ?? node.key);
    if (node.kind === "export") return copy.to(copy.countries[node.key] ?? node.key);
    return node.kind === "used" ? copy.used : copy.difference;
  };
  const paint = (node: FlowNode) => (node.kind === "import" || node.kind === "export" ? "import" : node.kind === "source" ? node.key : node.kind);
  const tip = (node: FlowNode) => {
    const border = node.kind === "import" || node.kind === "export" ? snapshot.flows.find((flow) => flow.code === node.key) : null;
    if (!border) {
      return {
        title: name(node),
        note: node.kind === "difference" ? copy.differenceNote : undefined,
        rows: [{ color: node.kind === "used" ? "#17153a" : `var(--power-${paint(node)})`, label: `${format.number((node.mw / total) * 100, 0)}%`, value: mw(node.mw) }],
      };
    }
    return {
      title: copy.countries[border.code] ?? border.code,
      rows: [
        { color: "var(--power-import)", label: copy.measured, value: copy.way(format.number(Math.abs(border.mw), 0), border.mw >= 0) },
        { color: "transparent", label: copy.scheduled, value: copy.way(format.number(Math.abs(border.scheduledMW), 0), border.scheduledMW >= 0) },
      ],
    };
  };

  const side = (nodes: typeof left, inward: boolean) => {
    const outerX = inward ? frame.left : frame.right;
    const [from, to] = inward ? [outerX + bar, frame.grid] : [frame.grid + bar, outerX];
    const labels = spread(nodes.map((node) => node.outer + node.size / 2), frame.row);
    return nodes.map((node, i) => {
      const [a, b] = inward ? [node.outer, node.grid] : [node.grid, node.outer];
      const bend = (to - from) * 0.5;
      const band = `M${from},${a}C${from + bend},${a} ${to - bend},${b} ${to},${b}V${b + node.size}C${to - bend},${b + node.size} ${from + bend},${a + node.size} ${from},${a + node.size}Z`;
      const middle = node.outer + node.size / 2;
      const big = node.kind === "used";
      const lead = Math.abs(labels[i] - middle) > 3;
      const textX = narrow ? outerX - (inward ? 10 : 5) : inward ? outerX - 30 : outerX + bar + 30;
      const value = format.number(node.mw, 0);
      return (
        <g
          key={node.key}
          className={`ov-flow is-${node.kind}`}
          onPointerDown={(event: PointerEvent) => showTip(event.clientX, event.clientY, tip(node))}
          onPointerMove={(event: PointerEvent) => showTip(event.clientX, event.clientY, tip(node))}
          onPointerLeave={(event: PointerEvent) => event.pointerType === "mouse" && hideTip()}
        >
          <path className="ov-flow-band" d={band} style={{ fill: fill(paint(node)) }} />
          <rect x={outerX} y={node.outer} width={bar} height={Math.max(1.5, node.size)} style={{ fill: `var(--power-${paint(node)})` }} />
          {lead && (inward || !narrow) ? <path className="ov-flow-lead" d={`M${inward ? outerX - 3 : outerX + bar + 4},${middle}L${inward ? textX + (narrow ? 2 : 6) : textX - 6},${labels[i]}`} /> : null}
          {narrow ? (
            <NarrowFlowLabel
              x={textX}
              y={inward ? labels[i] : big ? middle : node.outer + node.size + 15}
              name={node.kind === "import" ? copy.countries[node.key] ?? node.key : node.kind === "export" ? `→ ${copy.countries[node.key] ?? node.key}` : node.kind === "difference" ? copy.differenceShort : name(node)}
              value={big ? mw(node.mw) : value}
              stacked={inward || big}
              big={big}
            />
          ) : (
            <>
          <text x={textX} y={labels[i] + (big ? -4 : 6)} textAnchor={inward ? "end" : "start"} className={big ? "ov-flow-used" : undefined}>
            {name(node)}
            {big ? null : <tspan className="ov-flow-value" dx={10}>{value}</tspan>}
          </text>
          {big ? (
            <text x={textX} y={labels[i] + 28} className="ov-flow-total">
              {mw(node.mw)}
            </text>
          ) : null}
            </>
          )}
        </g>
      );
    });
  };

  const list = (nodes: FlowNode[]) => nodes.map((node) => `${name(node)} ${mw(node.mw)}`).join(", ");
  const height = total * scale;
  const top = centre - height / 2;
  return (
    <Chart width={frame.width} height={frame.height} label={`${copy.now}. ${list(into)}. → ${list(out)}.`} className="is-power is-flows">
      <ImportPattern />
      {side(left, true)}
      {side(right, false)}
      <rect className="ov-flow-grid" x={frame.grid} y={top} width={bar} height={height} rx={2} />
      <text className="ov-strong" x={narrow ? frame.grid : frame.grid + bar / 2} y={top - (narrow ? 34 : 14)} textAnchor={narrow ? "start" : "middle"}>
        {copy.grid}
      </text>
    </Chart>
  );
}

/** On a phone a flow's name and value stand over each other, or share a line under the band. */
function NarrowFlowLabel({ x, y, name, value, stacked, big }: { x: number; y: number; name: string; value: string; stacked: boolean; big: boolean }) {
  return stacked ? (
    <>
      <text x={x} y={y - 3} textAnchor="end" className={big ? "ov-flow-used" : undefined}>
        {name}
      </text>
      <text x={x} y={y + (big ? 18 : 12)} textAnchor="end" className={big ? "ov-flow-total" : "ov-flow-value"}>
        {value}
      </text>
    </>
  ) : (
    <text x={x + 13} y={y} textAnchor="end">
      {name}
      <tspan className="ov-flow-value" dx={6}>
        {value}
      </tspan>
    </text>
  );
}
