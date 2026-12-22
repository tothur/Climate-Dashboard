import { useMemo } from "react";
import type { DailyPoint, EnsoCondition } from "../domain/model";
import { Chart, TWILIGHT_FILLS, useWidth, Wave } from "./Chart";
import type { OverviewCopy } from "./copy";
import { clamp, linePath, smoothPath, type XY } from "./geometry";
import type { OverviewData, OverviewFormat } from "./model";
import { Stamp } from "./Stamp";

/*
 * El Niño & La Niña: how the equatorial Pacific has swung over the last years
 * up to today, and beside it, on dark ground flowing in from the edge, what is
 * likely next.
 */

const DAY_MS = 86_400_000;
/** The line opens on 1 January this many years before the latest reading's year. */
const YEARS_BACK = 3;
/** Beyond this, warm is El Niño and cold is La Niña. */
const THRESHOLD = 0.5;
const time = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const CONDITIONS = ["el_nino", "neutral", "la_nina"] as const;
type Season = OverviewData["enso"]["seasons"][number];
const share = (season: Season, condition: EnsoCondition) => (condition === "el_nino" ? season.elNino : condition === "la_nina" ? season.laNina : season.neutral);
const leading = (season: Season) => CONDITIONS.reduce((best, condition) => (share(season, condition) > share(season, best) ? condition : best));

interface EnsoProps {
  data: Pick<OverviewData, "nino" | "enso">;
  ready: boolean;
  copy: OverviewCopy;
  format: OverviewFormat;
  onTopic: (topic: string) => void;
}

export function Enso({ data: { nino, enso }, ready, copy, format, onTopic }: EnsoProps) {
  const latest = ready ? nino?.context.latest : null;
  const rank = nino?.context.latestRank;
  return (
    <section className="ov-pane ov-enso" id="ov-enso">
      <Shore />
      <h2 className="ov-pane-title">{enso.title}</h2>
      <div className="ov-enso-body">
        <div className="ov-enso-now">
          {nino ? (
            <>
              <h3>{ready ? copy.phaseNow(enso.strength, enso.condition) : "–"}</h3>
              <p className={`ov-number${latest && latest.value < 0 ? " is-cold" : ""}`}>
                {latest ? format.number(latest.value, 2, true) : "–"}
                <small> {nino.reading.unit}</small>
              </p>
              <p className="ov-meta">
                {copy.ninoMeta} {latest ? <Stamp stamp={nino.reading.stamp} /> : null}
                {latest && rank?.rank === 1 ? <b>{copy.warmestDay(format.day(latest.date))}</b> : null}
              </p>
              <div className="ov-enso-line">{latest ? <SwingChart points={nino.reading.metric.points} label={nino.reading.title} unit={nino.reading.unit} copy={copy} format={format} /> : null}</div>
              <button type="button" className="ov-link" onClick={() => onTopic("enso")}>
                {copy.exploreVariability}
              </button>
            </>
          ) : (
            <p className="ov-fact">{copy.dataUnavailable}</p>
          )}
        </div>
        <div className="ov-enso-next">
          <Wave />
          <h3>{copy.whatNext}</h3>
          {ready ? (
            <>
              <p className="ov-enso-lead">{enso.facts[0] ?? enso.condition}</p>
              {enso.facts.length > 1 ? <p>{enso.facts.slice(1).join(" ")}</p> : null}
              {enso.seasons.length ? <SeasonStreams enso={enso} copy={copy} /> : null}
            </>
          ) : null}
          <p className="ov-meta">{enso.source}</p>
        </div>
      </div>
    </section>
  );
}

/** One line through the last years, red where the water is warmer than normal and blue where it is colder. */
function SwingChart({ points, label, unit, copy, format }: { points: DailyPoint[]; label: string; unit: string; copy: OverviewCopy; format: OverviewFormat }) {
  const { ref, width } = useWidth();
  const height = width < 520 ? 250 : 340;
  const frame = { left: 34, right: width - (width < 520 ? 14 : 20), top: 26, bottom: height - 30 };
  const model = useMemo(() => {
    const latest = points[points.length - 1];
    if (!latest || width < 1) return null;
    const from = Date.UTC(Number(latest.date.slice(0, 4)) - YEARS_BACK, 0, 1);
    const recent = points.filter((point) => time(point.date) >= from && Number.isFinite(point.value));
    if (recent.length < 2) return null;
    const days = Math.max(1, (time(latest.date) - from) / DAY_MS);
    const values = recent.map((point) => point.value);
    const low = Math.min(-1.5, Math.min(...values) - 0.3);
    const high = Math.max(1.5, Math.max(...values) + 0.3);
    const x = (date: string) => frame.left + ((time(date) - from) / DAY_MS / days) * (frame.right - frame.left);
    const y = (value: number) => frame.top + ((high - value) / (high - low)) * (frame.bottom - frame.top);
    const line = recent.map((point) => [x(point.date), y(point.value)] as XY);
    const ticks: number[] = [];
    for (let value = Math.ceil(low / 2) * 2; value <= high; value += 2) ticks.push(value === 0 ? 0 : value);
    const years = Array.from({ length: YEARS_BACK + 1 }, (_, i) => new Date(from).getUTCFullYear() + i).map((year) => ({ year, x: x(`${year}-01-01`) }));
    return { recent, line, x, y, ticks, years, low, high };
  }, [points, width, height]);

  const read = (at: number) => {
    if (!model) return null;
    const { recent, line, y } = model;
    const i = clamp(Math.round(((at - frame.left) / (frame.right - frame.left)) * (recent.length - 1)), 0, recent.length - 1);
    const { date, value } = recent[i];
    const color = value >= 0 ? "var(--hot)" : "var(--cold)";
    return { x: line[i][0], dots: [{ y: y(value), color }], tip: { title: format.date(date), rows: [{ color, label: copy.anomaly, value: `${format.number(value, 2, true)} ${unit}` }] } };
  };
  const latest = model?.recent[model.recent.length - 1];
  return (
    <div ref={ref} style={{ minHeight: height }}>
      {model && latest ? (
        <Chart
          width={width}
          height={height}
          label={`${label}: ${format.number(latest.value, 2, true)} ${unit}, ${format.date(latest.date)}. ${copy.scrubHint}`}
          scrub={{ from: frame.left, to: frame.right, step: (frame.right - frame.left) / 60, bottom: frame.bottom, read }}
        >
          <defs>
            {(["ov-swing-line", "ov-swing-fill"] as const).map((id) => {
              const at = (value: number) => (model.y(value) - frame.top) / (frame.bottom - frame.top);
              const fill = id === "ov-swing-fill";
              return (
                <linearGradient key={id} id={id} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={frame.top} y2={frame.bottom}>
                  <stop offset={0} style={{ stopColor: "var(--hot)" }} stopOpacity={fill ? 0.62 : 1} />
                  <stop offset={at(THRESHOLD)} style={{ stopColor: "var(--hot)" }} stopOpacity={fill ? 0.16 : 1} />
                  <stop offset={at(0)} style={{ stopColor: "var(--still)" }} stopOpacity={fill ? 0.06 : 1} />
                  <stop offset={at(-THRESHOLD)} style={{ stopColor: "var(--cold)" }} stopOpacity={fill ? 0.2 : 1} />
                  <stop offset={1} style={{ stopColor: "var(--cold)" }} stopOpacity={fill ? 0.55 : 1} />
                </linearGradient>
              );
            })}
          </defs>
          {model.ticks.map((value) => (
            <g key={value}>
              <line className={`ov-grid${value === 0 ? " is-zero" : ""}`} x1={frame.left} x2={frame.right} y1={model.y(value)} y2={model.y(value)} />
              <text className="ov-axis" x={frame.left - 8} y={model.y(value) + 4} textAnchor="end">
                {format.number(value, 0, true)}
              </text>
            </g>
          ))}
          <path d={`${linePath(model.line)}L${frame.right},${model.y(0)}L${model.line[0][0]},${model.y(0)}Z`} fill="url(#ov-swing-fill)" />
          <path d={linePath(model.line)} fill="none" stroke="url(#ov-swing-line)" strokeWidth={width < 520 ? 2 : 2.6} strokeLinejoin="round" />
          {model.years.map(({ year, x }, i) => {
            const end = model.years[i + 1]?.x ?? frame.right;
            return end - x < 34 ? null : (
              <text key={year} className="ov-axis" x={(x + end) / 2} y={height - 8} textAnchor="middle">
                {year}
              </text>
            );
          })}
          <circle cx={frame.right} cy={model.y(latest.value)} r={6} style={{ fill: latest.value >= 0 ? "var(--hot)" : "var(--cold)", stroke: "var(--day)" }} strokeWidth={2.5} />
        </Chart>
      ) : null}
    </div>
  );
}

/** The dark ground beside the graph: in from the right, down along the outlook and out at the bottom. */
function Shore() {
  return (
    <svg className="ov-shore" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {[0, 0.9, 1.9, 3.1].map((offset, i) => {
        const x = 53.4 + offset;
        const drop = 1.6 * i;
        return <path key={offset} style={{ fill: TWILIGHT_FILLS[i] }} d={`M101,${3 + drop}C88,${15 + drop} ${x + 1},${8 + drop} ${x},${36 + drop}C${x - 0.8},${58 + drop} ${x + 3.4},${72 - drop} ${x + 1.2},101L101,101Z`} />;
      })}
    </svg>
  );
}

/** Each stream is brightest at its crest and thins out below it in this many even steps. */
const VEILS = 44;

/** The outcomes as three streams of light: the wider one runs, the more likely it is in that season. */
function SeasonStreams({ enso: { seasons, conditionLabel, seasonLabel }, copy }: { enso: OverviewData["enso"]; copy: OverviewCopy }) {
  const { ref, width } = useWidth();
  const phone = width < 480;
  const [top, tall, sway] = [12, phone ? 184 : 216, phone ? 6 : 9];
  const bottom = top + tall + 2 * sway;
  const height = bottom + 48;
  // The streams run on to the sides; the seasons keep clear of them.
  const [first, last] = [phone ? 38 : 40, width - (phone ? 38 : 64)];
  const step = (last - first) / Math.max(1, seasons.length - 1);
  const x = (i: number) => first + i * step;
  /** All three drift up and down together, which leaves their widths true. */
  const drift = (i: number) => top + sway + Math.sin(i * 0.6 + 0.4) * sway;
  const present = CONDITIONS.filter((condition) => seasons.some((season) => share(season, condition) > 0));
  const streams = present.map((condition, k) => {
    const edges = seasons.map((season, i) => {
      const total = present.reduce((sum, entry) => sum + share(season, entry), 0) || 1;
      const above = present.slice(0, k).reduce((sum, entry) => sum + share(season, entry), 0);
      const size = (share(season, condition) / total) * tall;
      const start = drift(i) + (above / total) * tall;
      return [start, start + size] as const;
    });
    /** The line that keeps the same part of the stream above it all the way. */
    const along = (part: number): XY[] => {
      const line = edges.map(([upper, lower], i) => [x(i), upper + (lower - upper) * part] as XY);
      // Past the first and last season the widths stay and the drift goes on.
      const end = seasons.length - 1;
      const [before, after] = [-first / step, end + (width - last) / step];
      return [[0, line[0][1] + drift(before) - drift(0)], ...line, [width, line[end][1] + drift(after) - drift(end)]];
    };
    const crest = smoothPath(along(0));
    const veils = Array.from({ length: VEILS }, (_, i) => `${crest}L${smoothPath(along((i + 1) / VEILS).reverse()).slice(1)}Z`);
    return { condition, edges, crest, veils };
  });
  const summary = seasons.map((season) => `${seasonLabel(season, true)}: ${present.map((condition) => `${conditionLabel[condition]} ${share(season, condition)}%`).join(", ")}`).join(". ");
  const read = (at: number) => {
    const i = clamp(Math.round((at - first) / step), 0, seasons.length - 1);
    return {
      x: x(i),
      tip: { title: seasonLabel(seasons[i], true), rows: CONDITIONS.map((condition) => ({ color: `var(--${condition})`, label: conditionLabel[condition], value: `${share(seasons[i], condition)}%` })) },
    };
  };
  return (
    <>
      <ul className="ov-enso-key" aria-label={copy.chances}>
        <li>{copy.chances}</li>
        {present.map((condition) => (
          <li key={condition}>
            <i style={{ background: `var(--${condition})` }} aria-hidden="true" />
            {conditionLabel[condition]}
          </li>
        ))}
      </ul>
      <div className="ov-enso-streams" ref={ref} style={{ minHeight: height }}>
        {width > 0 ? (
          <Chart width={width} height={height} label={`${copy.chances}: ${summary}. ${copy.scrubHint}`} scrub={{ from: first, to: last, step, bottom: bottom + 4, read }}>
            {streams.map(({ condition, crest, veils }) => (
              <g key={condition} className={`is-${condition}`} style={{ color: `var(--${condition})` }}>
                {/* No crest where there is no chance to speak of. */}
                <linearGradient id={`ov-crest-${condition}`} gradientUnits="userSpaceOnUse" x1={0} x2={width} y1={0} y2={0}>
                  {seasons.map((season, i) => (
                    <stop key={i} offset={x(i) / width} stopColor="currentColor" stopOpacity={clamp(share(season, condition) / 6, 0, 1)} />
                  ))}
                </linearGradient>
                <path className="ov-veil is-whole" d={veils[VEILS - 1]} />
                {veils.map((path, i) => (
                  <path key={i} className="ov-veil" d={path} />
                ))}
                <path className="ov-crest" d={crest} stroke={`url(#ov-crest-${condition})`} />
              </g>
            ))}
            {seasons.map((season, i) => {
              // Neighbouring seasons share months, so a phone names every other one.
              if (step < 42 && i % 2) return null;
              const [from, to] = seasonLabel(season).split("–");
              const lead = streams.find((stream) => stream.condition === leading(season));
              const before = seasons[i - (step < 42 ? 2 : 1)];
              // A number that has not changed is not said again.
              const same = lead && before && leading(before) === lead.condition && share(before, lead.condition) === share(season, lead.condition);
              return (
                <g key={`${season.season}-${season.year}`}>
                  {lead && !same ? (
                    <text className="ov-season-share" x={x(i)} y={(lead.edges[i][0] + lead.edges[i][1]) / 2 + 5} textAnchor="middle">
                      {share(season, lead.condition)}
                    </text>
                  ) : null}
                  <text className="ov-axis is-night" x={x(i)} y={bottom + 26} textAnchor="middle">
                    {to ? `${from}–` : from}
                  </text>
                  <text className="ov-axis is-night" x={x(i)} y={bottom + 42} textAnchor="middle">
                    {to}
                  </text>
                </g>
              );
            })}
          </Chart>
        ) : null}
      </div>
    </>
  );
}
