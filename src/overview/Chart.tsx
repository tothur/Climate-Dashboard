import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { clamp, TWILIGHT_OFFSETS } from "./geometry";
import { hideTip, showTip, type TipContent } from "./tooltip";

/** On wide windows every chart is drawn 1440 units wide, the width of its pane. */
export const CHART_WIDTH = 1440;
/** As in the styles: below this, panes stack. */
const NARROW = "(max-width: 960px)";
export const TWILIGHT_FILLS = ["var(--dusk-1)", "var(--dusk-2)", "var(--dusk-3)", "var(--night)"];

export interface Reading {
  /** Where the cursor line snaps to, when not the pointer itself. */
  x?: number;
  tip: TipContent;
  dots?: Array<{ y: number; color: string }>;
}

/**
 * The page's width where panes stack, else null. A chart given this width draws itself for it, one unit to a
 * pixel, so that it fits a phone with text at its real size.
 */
export function useNarrowWidth() {
  const root = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const measure = () => setNarrow(window.matchMedia(NARROW).matches ? Math.max(280, Math.round(element.clientWidth)) : null);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { root, narrow };
}

/** The width of the element a chart stands in, for charts that are always drawn one unit to a pixel. 0 until measured. */
export function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(Math.round(element.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

type Ground = "day" | "night";
/** Room above and below a stacked chart in which its ground turns into the page's. */
const [SWEEP_TOP, SWEEP_BOTTOM] = [58, 50];

/** The dark side of a stacked chart: in from the pale page or out of the dark one, down along the edge, and out again. */
function groundPath(i: number, edge: number, width: number, height: number, above: Ground, below: Ground): string {
  const e = edge + (TWILIGHT_OFFSETS[i] * width) / 100;
  const [top, floor] = [-SWEEP_TOP, height + SWEEP_BOTTOM];
  const reach = (width - e) * 0.62;
  const enter = above === "day" ? `M${width + 1},${top + 3 + i * 4}C${width - reach},${top + 12 + i * 4} ${e},${top + 18 + i * 3} ${e},${top + 74}` : `M${width + 1},${top - 1}L-1,${top - 1}L-1,${top + 26 - i * 7}C${e * 0.6},${top + 34 - i * 7} ${e},${top + 32 - i * 4} ${e},${top + 78}`;
  const leave = below === "day" ? `L${e},${floor - 66}C${e},${floor - 20 - i * 3} ${width - reach},${floor - 14 - i * 4} ${width + 1},${floor - 4 - i * 4}Z` : `L${e},${floor - 66}C${e},${floor - 24 + i * 4} ${e * 0.5},${floor - 34 + i * 7} -1,${floor - 24 + i * 7}L-1,${floor + 1}L${width + 1},${floor + 1}Z`;
  return enter + leave;
}

interface ChartProps {
  height: number;
  /** Given when the chart is drawn for a narrow page. */
  width?: number;
  label: string;
  /** Position of today, for panes that cross from measured to projected. */
  edge?: number;
  /** Where panes stack: whether the page is pale or dark above and below the chart, whose own edge then flows into it. */
  above?: Ground;
  below?: Ground;
  className?: string;
  scrub?: { from: number; to: number; step: number; bottom: number; /** `y` is known for a pointer, not for the arrow keys. */ read: (x: number, y?: number) => Reading | null };
  children: ReactNode;
}

export function Chart({ height, width = CHART_WIDTH, label, edge, above = "day", below = "night", className = "", scrub, children }: ChartProps) {
  const crosses = edge != null && width !== CHART_WIDTH;
  const scroller = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const position = useRef(scrub?.to ?? 0);
  const [cursor, setCursor] = useState<{ x: number; dots: NonNullable<Reading["dots"]> } | null>(null);
  const [seen, setSeen] = useState(false);

  // Charts wipe in once, left to right, the first time they are on screen.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setSeen(true), { threshold: 0.2 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const clear = () => setCursor(null);
    window.addEventListener("scroll", clear, { passive: true });
    return () => window.removeEventListener("scroll", clear);
  }, []);

  const readAt = (x: number, clientY?: number) => {
    if (!scrub || !svg.current) return;
    position.current = clamp(x, scrub.from, scrub.to);
    const box = svg.current.getBoundingClientRect();
    const reading = scrub.read(position.current, clientY == null ? undefined : ((clientY - box.top) / box.width) * width);
    if (!reading) {
      setCursor(null);
      hideTip();
      return;
    }
    const at = reading.x ?? position.current;
    setCursor({ x: at, dots: reading.dots ?? [] });
    showTip(box.left + (at / width) * box.width, clientY ?? box.top + box.height * 0.4, reading.tip);
  };
  const leave = () => {
    setCursor(null);
    hideTip();
  };
  const point = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    readAt(((event.clientX - box.left) / box.width) * width, event.clientY);
  };
  const handlers = scrub
    ? {
        tabIndex: 0,
        onPointerDown: point,
        onPointerMove: point,
        // A tapped value stays until the next touch or until the page scrolls.
        onPointerLeave: (event: PointerEvent) => event.pointerType === "mouse" && leave(),
        onPointerCancel: leave,
        onBlur: leave,
        onKeyDown: (event: KeyboardEvent) => {
          const direction = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
          if (!direction) return;
          event.preventDefault();
          readAt(position.current + direction * scrub.step);
        },
      }
    : {};

  return (
    <div className="ov-scroll" ref={scroller}>
      <svg
        ref={svg}
        viewBox={crosses ? `0 ${-SWEEP_TOP} ${width} ${height + SWEEP_TOP + SWEEP_BOTTOM}` : `0 0 ${width} ${height}`}
        className={`ov-chart ${className}${width === CHART_WIDTH ? "" : " is-fit"}${seen ? " is-seen" : ""}`}
        role="img"
        aria-label={label}
        {...handlers}
      >
        {crosses ? TWILIGHT_FILLS.map((fill, i) => <path key={fill} style={{ fill }} d={groundPath(i, edge, width, height, above, below)} />) : null}
        {children}
        {cursor && scrub ? (
          <g className="ov-cursor">
            <line x1={cursor.x} x2={cursor.x} y1={8} y2={scrub.bottom} />
            {cursor.dots.map((dot, i) => (
              <circle key={i} cx={cursor.x} cy={dot.y} r={5.5} style={{ fill: dot.color }} />
            ))}
          </g>
        ) : null}
      </svg>
    </div>
  );
}

/**
 * The edge between measured and projected ground, drawn behind a pane: it
 * enters at `from`, leaves at `to` (percent of the width), and swings across
 * within the top `depth` percent of the height.
 */
export function Terminator({ from, to, depth, lead = 1 }: { from: number; to: number; depth: number; lead?: number }) {
  return (
    <svg className="ov-terminator" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {TWILIGHT_OFFSETS.map((offset, i) => {
        const reach = depth * (1 + lead * 0.2 * i);
        const u = from + offset;
        const v = to + offset;
        return (
          <path
            key={offset}
            style={{ fill: TWILIGHT_FILLS[i] }}
            d={`M101,-1L${u},-1L${u},0C${u},${reach * 0.62} ${v},${reach * 0.38} ${v},${reach}L${v},101L101,101Z`}
          />
        );
      })}
    </svg>
  );
}

/** The top of a dark block where panes stack: the same ground rising across the full width. */
export function Wave() {
  return (
    <svg className="ov-wave" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {[0, 14, 28, 44].map((y, i) => (
        <path key={y} style={{ fill: TWILIGHT_FILLS[i] }} d={`M-1,${y + 44}C22,${y + 66} 40,${y + 38} 58,${y + 16}S88,${y - 4} 101,${y + 12}L101,101L-1,101Z`} />
      ))}
    </svg>
  );
}
