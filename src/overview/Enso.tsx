import { useMemo } from "react";
import type { DailyPoint, EnsoCondition } from "../domain/model";
import { Chart, useWidth } from "./Chart";
import type { OverviewCopy } from "./copy";
import { clamp, linePath, smoothPath, spread, type XY } from "./geometry";
import type { OverviewData, OverviewFormat } from "./model";
import { Stamp } from "./Stamp";

/*
 * El Niño & La Niña: how the equatorial Pacific has swung over the last years
 * up to today, and beside it what is likely next. The two graphs are drawn as a
 * pair: one ground that turns to night towards the future, one height and
 * baseline, and one colour each for warm, neutral and cold.
 */

const DAY_MS = 86_400_000;
/** The line opens on 1 January this many years before the latest reading's year. */
const YEARS_BACK = 3;
/** Beyond this, warm is El Niño and cold is La Niña. */
const THRESHOLD = 0.5;
/** Widths of the faint strokes that together make a soft light around a line. */
const GLOW = [24, 20, 16, 12, 9, 6];
/** Both graphs have the same height, and the same room below for their dates. */
const plot = (width: number) => (width < 480 ? { height: 280, top: 54, bottom: 230 } : { height: 340, top: 54, bottom: 302 });
const time = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const CONDITIONS = ["el_nino", "neutral", "la_nina"] as const;
type Season = OverviewData["enso"]["seasons"][number];
const share = (season: Season, condition: EnsoCondition) => (condition === "el_nino" ? season.elNino : condition === "la_nina" ? season.laNina : season.neutral);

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
          <h3>{copy.whatNext}</h3>
          {ready ? (
            <>
              <p className="ov-enso-lead">{enso.facts[0] ?? enso.condition}</p>
              {enso.facts.length > 1 ? <p>{enso.facts.slice(1).join(" ")}</p> : null}
              {enso.seasons.length ? <SeasonChances enso={enso} copy={copy} /> : null}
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
  const { height, top, bottom } = plot(width);
  const frame = { left: 34, right: width - 14, top: top - 14, bottom };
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
    const color = value >= 0 ? "var(--el_nino)" : "var(--la_nina)";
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
                  <stop offset={0} style={{ stopColor: "var(--el_nino)" }} stopOpacity={fill ? 0.42 : 1} />
                  <stop offset={at(THRESHOLD)} style={{ stopColor: "var(--el_nino)" }} stopOpacity={fill ? 0.16 : 1} />
                  <stop offset={at(0)} style={{ stopColor: "var(--neutral)" }} stopOpacity={fill ? 0.06 : 1} />
                  <stop offset={at(-THRESHOLD)} style={{ stopColor: "var(--la_nina)" }} stopOpacity={fill ? 0.2 : 1} />
                  <stop offset={1} style={{ stopColor: "var(--la_nina)" }} stopOpacity={fill ? 0.42 : 1} />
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
          {GLOW.map((strokeWidth) => (
            <path key={strokeWidth} className="ov-chance-glow" d={linePath(model.line)} stroke="url(#ov-swing-line)" strokeWidth={strokeWidth} />
          ))}
          <path d={linePath(model.line)} fill="none" stroke="url(#ov-swing-line)" strokeWidth={2.2} strokeLinejoin="round" />
          {model.years.map(({ year, x }, i) => {
            const end = model.years[i + 1]?.x ?? frame.right;
            return end - x < 34 ? null : (
              <text key={year} className="ov-axis" x={(x + end) / 2} y={frame.bottom + 26} textAnchor="middle">
                {year}
              </text>
            );
          })}
          <circle cx={frame.right} cy={model.y(latest.value)} r={5.5} style={{ fill: latest.value >= 0 ? "var(--el_nino)" : "var(--la_nina)", stroke: "var(--night)" }} strokeWidth={2.5} />
        </Chart>
      ) : null}
    </div>
  );
}

/** Room a name at the end of its line takes, and the least height between two names there. */
const [NAME_ROOM, NAME_GAP] = [80, 40];

/** The chance of each outcome as a line through the seasons, named at its height. */
function SeasonChances({ enso: { seasons, conditionLabel, seasonLabel }, copy }: { enso: OverviewData["enso"]; copy: OverviewCopy }) {
  const { ref, width } = useWidth();
  const { height, top, bottom } = plot(width);
  const frame = { left: 7, right: width - NAME_ROOM, top, bottom };
  const end = seasons.length - 1;
  const step = (frame.right - frame.left) / Math.max(1, end);
  const x = (i: number) => frame.left + i * step;
  const most = Math.max(...seasons.flatMap((season) => CONDITIONS.map((condition) => share(season, condition))), 1);
  const y = (chance: number) => frame.bottom - (chance / most) * (frame.bottom - frame.top);
  const lines = CONDITIONS.filter((condition) => seasons.some((season) => share(season, condition) > 0)).map((condition) => {
    const chances = seasons.map((season) => share(season, condition));
    const peak = chances.indexOf(Math.max(...chances));
    return { condition, chances, peak, path: smoothPath(chances.map((chance, i) => [x(i), y(chance)] as XY)) };
  });
  // Lines at their height in the last season are named beside it, the others above their highest point, or below it where a higher line has its name.
  const atEnd = lines.filter(({ peak }) => peak === end);
  const beside = spread(atEnd.map(({ chances }) => y(chances[end])), NAME_GAP);
  const names = new Map<EnsoCondition, XY>(atEnd.map(({ condition }, i) => [condition, [x(end) + 12, beside[i] + 2]]));
  for (const { condition, chances, peak } of [...lines].sort((a, b) => b.chances[b.peak] - a.chances[a.peak])) {
    if (peak === end) continue;
    const at: XY = [peak ? x(peak) : 0, y(chances[peak]) - 32];
    const taken = [...names.values()].some(([nameX, nameY]) => Math.abs(nameX - at[0]) < NAME_ROOM && Math.abs(nameY - at[1]) < NAME_GAP);
    names.set(condition, taken ? [at[0], at[1] + 60] : at);
  }
  const summary = seasons.map((season) => `${seasonLabel(season, true)}: ${lines.map(({ condition }) => `${conditionLabel[condition]} ${share(season, condition)}%`).join(", ")}`).join(". ");
  const read = (at: number) => {
    const i = clamp(Math.round((at - frame.left) / step), 0, end);
    return {
      x: x(i),
      dots: lines.map(({ condition, chances }) => ({ y: y(chances[i]), color: `var(--${condition})` })),
      tip: { title: seasonLabel(seasons[i], true), rows: CONDITIONS.map((condition) => ({ color: `var(--${condition})`, label: conditionLabel[condition], value: `${share(seasons[i], condition)}%` })) },
    };
  };
  // Neighbouring seasons share months, so every other one is named.
  const split = step * 2 < 96;
  return (
    <>
      <p className="ov-enso-key">{copy.chances}</p>
      <div className="ov-enso-chances" ref={ref} style={{ minHeight: height }}>
        {width > 0 ? (
          <Chart width={width} height={height} label={`${copy.chances}: ${summary}. ${copy.scrubHint}`} scrub={{ from: frame.left, to: frame.right, step, bottom: frame.bottom, read }}>
            <line className="ov-grid is-night is-floor" x1={frame.left} x2={frame.right} y1={y(0)} y2={y(0)} />
            {lines.map(({ condition, chances, path }) => (
              <g key={condition} style={{ color: `var(--${condition})` }}>
                <linearGradient id={`ov-chance-${condition}`} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={y(100)} y2={y(0)}>
                  <stop offset={0} stopColor="currentColor" stopOpacity={0.34} />
                  <stop offset={1} stopColor="currentColor" stopOpacity={0} />
                </linearGradient>
                {/* No line where there is no chance to speak of. */}
                <linearGradient id={`ov-line-${condition}`} gradientUnits="userSpaceOnUse" x1={frame.left} x2={frame.right} y1={0} y2={0}>
                  {chances.map((chance, i) => (
                    <stop key={i} offset={i / Math.max(1, end)} stopColor="currentColor" stopOpacity={clamp(chance / 5, 0, 1)} />
                  ))}
                </linearGradient>
                <path d={`${path}L${x(end)},${y(0)}L${x(0)},${y(0)}Z`} fill={`url(#ov-chance-${condition})`} />
                {GLOW.map((strokeWidth) => (
                  <path key={strokeWidth} className="ov-chance-glow" d={path} stroke={`url(#ov-line-${condition})`} strokeWidth={strokeWidth} />
                ))}
                <path className="ov-chance-line" d={path} stroke={`url(#ov-line-${condition})`} />
              </g>
            ))}
            {lines.map(({ condition, chances, peak }) => {
              const [nameX, nameY] = names.get(condition)!;
              return (
                <g key={condition} className="ov-chance-name" textAnchor={peak && peak < end ? "middle" : "start"}>
                  <circle cx={x(peak)} cy={y(chances[peak])} r={5.5} style={{ fill: `var(--${condition})` }} />
                  <text className="ov-chance-peak" x={nameX} y={nameY}>
                    {chances[peak]}%
                  </text>
                  <text x={nameX} y={nameY + 17} style={{ fill: `var(--${condition})` }}>
                    {condition === "neutral" ? copy.neutral : conditionLabel[condition]}
                  </text>
                </g>
              );
            })}
            {seasons.map((season, i) => {
              if (i % 2) return null;
              const [from, to] = seasonLabel(season).split("–");
              const at = i ? x(i) : 0;
              return (
                <text key={`${season.season}-${season.year}`} className="ov-axis is-night" y={frame.bottom + 26} textAnchor={i ? "middle" : "start"}>
                  <tspan x={at}>{to ? `${from}–${split ? "" : to}` : from}</tspan>
                  {split && to ? (
                    <tspan x={at} dy={17}>
                      {to}
                    </tspan>
                  ) : null}
                </text>
              );
            })}
          </Chart>
        ) : null}
      </div>
    </>
  );
}
