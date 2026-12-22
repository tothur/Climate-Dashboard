import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { EnergyHistoryPoint, EnergySnapshot } from "../data/energy-source";
import { Chart, CHART_WIDTH } from "../overview/Chart";
import { clamp, spread } from "../overview/geometry";
import type { OverviewFormat } from "../overview/model";
import { hideTip, showTip } from "../overview/tooltip";
import type { EnergyCopy } from "./copy";
import { pastBalance, pointAt, powerBalance, stackBands, type Band, type FlowNode, type Shown } from "./energy";

/*
 * Everything entering and leaving the grid, as moving currents. The time under
 * the title can be dragged or played through the last 24 hours, and the bands
 * grow and shrink with what was measured. SVG holds the text, the bars and what
 * the pointer touches; the currents are painted on a canvas behind it.
 */

/** Readings played per second: the day takes about 14 seconds. */
const PLAY_RATE = 7;
/** How quickly the bands follow a new reading, in seconds. */
const EASE = 0.14;
/** The first time it is seen, the power pours in from the left. */
const POUR = 1.7;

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

const paintOf = (node: FlowNode) => (node.kind === "import" || node.kind === "export" ? "import" : node.kind === "source" ? node.key : node.kind);

interface PowerFlowProps {
  snapshot: EnergySnapshot;
  copy: EnergyCopy;
  format: OverviewFormat;
  /** The page's width where panes stack. */
  narrow: number | null;
  stamp: (time: number) => string;
  /** The text above the chart, for the reading that is shown: null is the latest. */
  head: (past: EnergyHistoryPoint | null) => ReactNode;
}

export function PowerFlow({ snapshot, copy, format, narrow, stamp, head }: PowerFlowProps) {
  const history = snapshot.history24h;
  const last = history.length - 1;
  const [position, setPosition] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const live = position == null || position >= last;
  const past = live ? null : pointAt(history, position);

  const frame = useMemo(() => (narrow ? narrowFlows(narrow) : WIDE_FLOWS), [narrow]);
  // Every band that appears at some time of the day, and a scale that holds them all: a thicker band is always more power.
  const { into, out, scale } = useMemo(() => {
    const balances = [powerBalance(snapshot, history[last]), ...history.map(pastBalance)];
    const merge = (side: "into" | "out", order: FlowNode["kind"][]) => {
      const nodes = new Map<string, FlowNode>();
      for (const balance of balances) for (const node of balance[side]) if (!nodes.has(node.key)) nodes.set(node.key, node);
      return [...nodes.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
    };
    const gaps = Math.max(...balances.map((balance) => Math.max(frame.gap[0] * (balance.into.length - 1), frame.gap[1] * (balance.out.length - 1))));
    return {
      into: merge("into", ["source", "import", "difference"]),
      out: merge("out", ["used", "export", "difference"]),
      scale: (frame.room - gaps) / Math.max(...balances.map((balance) => balance.total)),
    };
  }, [snapshot, frame]);

  const target = useMemo(() => {
    const { into, out } = past ? pastBalance(past) : powerBalance(snapshot, history[last]);
    const values: Shown = new Map();
    for (const node of into) values.set(`in-${node.key}`, { mw: node.mw, on: 1 });
    for (const node of out) values.set(`out-${node.key}`, { mw: node.mw, on: 1 });
    return values;
  }, [snapshot, position]);

  const shown = useRef<Shown>(target);
  const [, redraw] = useState(0);
  const layout = useCallback(
    () => ({ left: stackBands(into, "in", shown.current, scale, frame.gap[0], frame.middle), right: stackBands(out, "out", shown.current, scale, frame.gap[1], frame.middle) }),
    [into, out, scale, frame]
  );
  const bands = layout();

  // ---------- the moving part ----------
  const canvas = useRef<HTMLCanvasElement>(null);
  const hovered = useRef<string | null>(null);
  const latest = useRef({ target, layout, frame, playing, position, last });
  latest.current = { target, layout, frame, playing, position, last };
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const painter = createPainter(element, context);
    let visible = false;
    let request = 0;
    let before = 0;
    let clock = 0;
    let poured = 0;
    const tick = (now: number) => {
      request = visible ? requestAnimationFrame(tick) : 0;
      const seconds = Math.min(0.05, (now - before) / 1000);
      before = now;
      const state = latest.current;
      if (state.playing) {
        const next = (state.position ?? 0) + seconds * PLAY_RATE;
        if (next >= state.last) setPlaying(false);
        setPosition(next >= state.last ? null : next);
      }
      if (follow(shown.current, state.target, calm.matches ? 1 : 1 - Math.exp(-seconds / EASE))) redraw((count) => count + 1);
      if (!calm.matches) clock += seconds;
      poured = calm.matches ? 1 : Math.min(1, poured + seconds / POUR);
      painter.paint(state.layout(), state.frame, clock, 1 - (1 - poured) ** 3, hovered.current, seconds);
    };
    const observer = new IntersectionObserver((entries) => {
      visible = entries[entries.length - 1].isIntersecting;
      if (visible && !request) {
        before = performance.now();
        request = requestAnimationFrame(tick);
      }
    }, { threshold: 0.05 });
    observer.observe(element);
    return () => {
      visible = false;
      observer.disconnect();
      cancelAnimationFrame(request);
    };
  }, []);

  // ---------- time ----------
  const play = () => {
    if (!playing && live) setPosition(0);
    setPlaying(!playing);
  };
  const moveTo = (value: number) => {
    setPlaying(false);
    setPosition(value >= last ? null : Math.max(0, value));
  };
  const at = position ?? last;
  const onKeyDown = (event: KeyboardEvent) => {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -4, PageUp: 4 };
    if (!(event.key in steps)) return;
    event.preventDefault();
    moveTo(Math.round(at) + steps[event.key]);
  };
  const time = stamp(Date.parse(live ? snapshot.measuredAt : history[Math.round(at)].time));

  // ---------- text ----------
  const mw = (value: number) => `${format.number(value, 0)}\u00a0MW`;
  const total = Math.max(1, bands.left.reduce((sum, band) => sum + band.mw, 0));
  const name = (node: FlowNode) => {
    if (node.kind === "source") return copy.sources[node.key as keyof typeof copy.sources];
    if (node.key === "abroad") return node.kind === "import" ? copy.fromAbroad : copy.toAbroad;
    if (node.kind === "import") return copy.from(copy.countries[node.key] ?? node.key);
    if (node.kind === "export") return copy.to(copy.countries[node.key] ?? node.key);
    return node.kind === "used" ? copy.used : copy.difference;
  };
  const shortName = (node: FlowNode) => {
    if (node.kind === "difference") return copy.differenceShort;
    if (node.kind === "used" && frame.width < 360) return copy.consumption;
    if (node.key === "abroad") return node.kind === "import" ? copy.abroad : `→ ${copy.abroad}`;
    if (node.kind === "import") return copy.countries[node.key] ?? node.key;
    return node.kind === "export" ? `→ ${copy.countries[node.key] ?? node.key}` : name(node);
  };
  const tip = (band: Band) => {
    const border = band.kind === "import" || band.kind === "export" ? snapshot.flows.find((flow) => flow.code === band.key) : null;
    if (!border) {
      return {
        title: name(band),
        note: band.kind === "difference" ? copy.differenceNote : undefined,
        rows: [{ color: band.kind === "used" ? "#17153a" : `var(--power-${paintOf(band)})`, label: `${format.number((band.mw / total) * 100, 0)}%`, value: mw(band.mw) }],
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

  const side = (list: Band[], inward: boolean) => {
    const { bar } = frame;
    const outerX = inward ? frame.left : frame.right;
    const [from, to] = inward ? [outerX + bar, frame.grid] : [frame.grid + bar, outerX];
    // Names that are leaving keep their place, and those that stay ignore them.
    const present = list.filter((band) => band.on > 0.02 && target.has(band.id));
    const heights = spread(present.map((band) => band.outer + band.size / 2), frame.row);
    return list.map((band) => {
      if (band.on <= 0.02) return null;
      const [a, b] = inward ? [band.outer, band.grid] : [band.grid, band.outer];
      const bend = (to - from) * 0.5;
      const middle = band.outer + band.size / 2;
      const place = present.indexOf(band);
      const label = place < 0 ? middle : heights[place];
      const big = band.kind === "used";
      const lead = Math.abs(label - middle) > 3;
      const textX = narrow ? outerX - (inward ? 10 : 5) : inward ? outerX - 30 : outerX + bar + 30;
      const value = format.number(band.mw, 0);
      return (
        <g
          key={band.id}
          className={`ov-flow is-${band.kind}`}
          onPointerDown={(event: PointerEvent) => showTip(event.clientX, event.clientY, tip(band))}
          onPointerMove={(event: PointerEvent) => {
            hovered.current = band.id;
            showTip(event.clientX, event.clientY, tip(band));
          }}
          onPointerLeave={(event: PointerEvent) => {
            hovered.current = null;
            if (event.pointerType === "mouse") hideTip();
          }}
        >
          <path className="ov-flow-hit" d={`M${from},${a}C${from + bend},${a} ${to - bend},${b} ${to},${b}V${b + band.size}C${to - bend},${b + band.size} ${from + bend},${a + band.size} ${from},${a + band.size}Z`} />
          <rect x={outerX} y={band.outer} width={bar} height={Math.max(1.5, band.size)} rx={Math.min(3, band.size / 2)} opacity={band.on} style={{ fill: `var(--power-${paintOf(band)})` }} />
          <g opacity={clamp(band.on * 2 - 1, 0, 1)}>
            {lead && (inward || !narrow) ? <path className="ov-flow-lead" d={`M${inward ? outerX - 3 : outerX + bar + 4},${middle}L${inward ? textX + (narrow ? 2 : 6) : textX - 6},${label}`} /> : null}
            {narrow ? (
              <NarrowFlowLabel x={textX} y={inward ? label : big ? middle : band.outer + band.size + 15} name={shortName(band)} value={big ? mw(band.mw) : value} stacked={inward || big} big={big} />
            ) : (
              <text x={textX} y={label + (big ? -4 : 6)} textAnchor={inward ? "end" : "start"} className={big ? "ov-flow-used" : undefined}>
                {name(band)}
                {big ? null : (
                  <tspan className="ov-flow-value" dx={10}>
                    {value}
                  </tspan>
                )}
              </text>
            )}
            {big && !narrow ? (
              <text x={textX} y={label + 28} className="ov-flow-total">
                {mw(band.mw)}
              </text>
            ) : null}
          </g>
        </g>
      );
    });
  };

  const list = (nodes: Band[]) => nodes.filter((band) => target.has(band.id)).map((band) => `${name(band)} ${mw(target.get(band.id)!.mw)}`).join(", ");
  const height = total * scale;
  const top = frame.middle - height / 2;
  return (
    <>
      {head(past)}
      {last > 0 ? (
        <div className="ov-flow-time">
          <button type="button" onClick={play}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              {playing ? <path d="M4 2.5h2.8v11H4zM9.2 2.5H12v11H9.2z" /> : <path d="M4.2 2.2 13.4 8l-9.2 5.8z" />}
            </svg>
            {/* Both are laid out, so that the slider keeps its length. */}
            <span>
              <span aria-hidden={playing || undefined}>{narrow && narrow < 600 ? copy.playShort : copy.play}</span>
              <span aria-hidden={!playing || undefined}>{copy.pause}</span>
            </span>
          </button>
          <input
            type="range"
            min={0}
            max={last}
            step={0.01}
            value={at}
            aria-label={copy.time}
            aria-valuetext={live ? `${copy.present}, ${time}` : time}
            style={{ "--fill": `${(at / last) * 100}%` } as CSSProperties}
            onChange={(event) => moveTo(Math.round(Number(event.target.value)))}
            onKeyDown={onKeyDown}
          />
          <p className={live ? "is-live" : undefined}>
            {live ? <b>{copy.present}</b> : null} {time}
          </p>
        </div>
      ) : null}
      <div className="ov-flow-stage">
        <canvas ref={canvas} aria-hidden="true" />
        <Chart width={frame.width} height={frame.height} label={`${copy.now}. ${time}. ${list(bands.left)}. → ${list(bands.right)}.`} className="is-power is-flows">
          {side(bands.left, true)}
          {side(bands.right, false)}
          <rect className="ov-flow-grid" x={frame.grid} y={top} width={frame.bar} height={height} rx={3} />
          <text className="ov-strong" x={narrow ? frame.grid : frame.grid + frame.bar / 2} y={top - (narrow ? 34 : 14)} textAnchor={narrow ? "start" : "middle"}>
            {copy.grid}
          </text>
        </Chart>
      </div>
    </>
  );
}

/** Moves the shown values some way towards the measured ones. False when they are there. */
function follow(shown: Shown, target: Shown, share: number): boolean {
  let moved = false;
  for (const id of new Set([...shown.keys(), ...target.keys()])) {
    const goal = target.get(id) ?? { mw: 0, on: 0 };
    const now = shown.get(id) ?? { mw: 0, on: 0 };
    if (now.mw === goal.mw && now.on === goal.on) continue;
    moved = true;
    const near = share >= 1 || (Math.abs(now.mw - goal.mw) < 0.4 && Math.abs(now.on - goal.on) < 0.01);
    shown.set(id, near ? goal : { mw: now.mw + (goal.mw - now.mw) * share, on: now.on + (goal.on - now.on) * share });
  }
  return moved;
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

// ---------- painting ----------

const PAINTS = ["nuclear", "fossil", "renewable", "solar", "other", "import", "used", "difference"];
/**
 * Evenly scattered, and adding one never moves the others: a growing band gains currents without disturbing them.
 * Each property of a current has its own step, or their patterns would line up.
 */
const [LANE, PACE, START] = [0.6180339887, 0.7548776662, 0.5698402911];
const scatter = (index: number, seed: number, step = LANE) => (seed + index * step) % 1;
const alpha = (hex: string, value: number) => `${hex}${Math.round(clamp(value, 0, 1) * 255).toString(16).padStart(2, "0")}`;

function createPainter(element: HTMLCanvasElement, context: CanvasRenderingContext2D) {
  let colors: Record<string, string> = {};
  let colorsAge = Infinity;
  const strength = new Map<string, number>();

  /** One current: a streak that fades towards its tail, repeating along the band. */
  const streak = (path: Path2D, color: string, width: number, length: number, period: number, headAt: number, opacity: number) => {
    context.strokeStyle = color;
    context.lineWidth = width;
    for (const [share, weight] of [[1, 0.14], [0.74, 0.18], [0.48, 0.24], [0.24, 0.34]]) {
      context.globalAlpha = opacity * weight;
      context.setLineDash([length * share, period - length * share]);
      context.lineDashOffset = length * share - headAt;
      context.stroke(path);
    }
  };

  return {
    paint({ left, right }: { left: Band[]; right: Band[] }, frame: FlowFrame, clock: number, poured: number, hovered: string | null, seconds: number) {
      const box = element.getBoundingClientRect();
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const [width, height] = [Math.round(box.width * ratio), Math.round(box.height * ratio)];
      if (!width || !height) return;
      if (element.width !== width || element.height !== height) {
        element.width = width;
        element.height = height;
      }
      // The theme can change while the page is open.
      colorsAge += seconds;
      if (colorsAge > 0.3) {
        const style = getComputedStyle(element);
        colors = Object.fromEntries(PAINTS.map((key) => [key, style.getPropertyValue(`--power-${key}`).trim()]));
        colorsAge = 0;
      }
      const small = frame.width < CHART_WIDTH;
      const unit = width / frame.width;
      context.setTransform(unit, 0, 0, unit, 0, 0);
      context.clearRect(0, 0, frame.width, frame.height);
      context.save();
      context.beginPath();
      context.rect(0, 0, frame.left + (frame.right + frame.bar - frame.left) * poured, frame.height);
      context.clip();
      context.lineCap = "round";

      // Behind the grid nobody can tell whose power is whose, so there the currents carry the whole mix.
      const total = left.reduce((sum, band) => sum + band.mw, 0) || 1;
      const mixAt = (share: number) => {
        let rest = share * total;
        for (const band of left) {
          rest -= band.mw;
          if (rest <= 0) return colors[paintOf(band)];
        }
        return colors.other;
      };

      const draw = (bands: Band[], inward: boolean) => {
        const [from, to] = inward ? [frame.left + frame.bar, frame.grid] : [frame.grid + frame.bar, frame.right];
        const bend = (to - from) * 0.5;
        const reach = (to - from) * 1.04;
        bands.forEach((band, order) => {
          if (band.size < 0.05) return;
          const wanted = !hovered ? 1 : hovered === band.id ? 1.25 : 0.4;
          const now = strength.get(band.id) ?? 1;
          const strong = now + (wanted - now) * Math.min(1, seconds * 9);
          strength.set(band.id, strong);
          const [a, b] = inward ? [band.outer, band.grid] : [band.grid, band.outer];
          // Both edges sway together, so the band stays as thick as the power it carries.
          const reachY = small ? 3 : 7;
          const phase = (a + b) * 0.006 + (inward ? 0 : 2);
          const [s1, s2] = [Math.sin(clock * 0.7 + phase) * reachY, Math.sin(clock * 0.55 + phase + 1.7) * reachY];
          const curve = (path: Path2D, down: number) => path.bezierCurveTo(from + bend, a + down + s1, to - bend, b + down + s2, to, b + down);

          const used = band.kind === "used";
          const color = colors[paintOf(band)];
          const shape = new Path2D();
          shape.moveTo(from, a);
          curve(shape, 0);
          shape.lineTo(to, b + band.size);
          shape.bezierCurveTo(to - bend, b + band.size + s2, from + bend, a + band.size + s1, from, a + band.size);
          shape.closePath();
          const wash = context.createLinearGradient(from, 0, to, 0);
          const [near, far] = used ? [0.14, 0.07] : inward ? [0.78, 0.46] : [0.46, 0.78];
          wash.addColorStop(0, alpha(color, near * strong));
          wash.addColorStop(1, alpha(color, far * strong));
          context.globalAlpha = 1;
          context.fillStyle = wash;
          context.fill(shape);

          const spacing = small ? 7 : used ? 6 : 8;
          const count = band.size / spacing;
          const seed = scatter(order + 1, inward ? 0.13 : 0.57);
          const edge = Math.min(0.3, 1.6 / band.size);
          for (let index = 0; index < count; index++) {
            const lane = scatter(index, seed);
            const own = scatter(index, seed * 7.3, PACE);
            const down = band.size * (edge + lane * (1 - 2 * edge));
            const path = new Path2D();
            path.moveTo(from, a + down);
            curve(path, down);
            const length = reach * (0.24 + own * 0.3);
            const period = reach * (0.72 + own * 0.5);
            const speed = (small ? 46 : 105) * (0.8 + own * 0.45);
            // The newest current of a growing band fades in.
            const opacity = Math.min(1, count - index) * Math.min(1, strong) * (used ? 1 : 0.85);
            streak(path, used ? mixAt(own) : "#ffffff", (small ? 1.2 : 2) + own * (small ? 0.9 : 1.8), length, period, clock * speed + scatter(index, seed * 3.1, START) * period, opacity);
          }
        });
      };
      draw(left, true);
      draw(right, false);
      context.restore();
      context.globalAlpha = 1;
    },
  };
}
