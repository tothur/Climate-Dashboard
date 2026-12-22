import { Chart, useWidth } from "./Chart";
import { heat } from "./charts";
import type { OverviewCopy } from "./copy";
import { clamp } from "./geometry";
import type { OverviewData, OverviewFormat, OverviewYearEnd } from "./model";

/*
 * This year: where it is expected to end, and the months that take it there.
 * How the estimate is made is on the Projections page.
 */

const UNIT = "°C";
const PARIS = 1.5;

interface YearProps {
  data: Pick<OverviewData, "yearEnd" | "headline">;
  ready: boolean;
  dark: boolean;
  copy: OverviewCopy;
  format: OverviewFormat;
  onProjections: () => void;
}

export function Year({ data: { yearEnd, headline }, ready, dark, copy, format, onProjections }: YearProps) {
  if (!yearEnd || !ready) {
    return (
      <section className="ov-pane ov-year" id="ov-year">
        <h2 className="ov-pane-title">{copy.thisYear}</h2>
        <p className="ov-empty">{ready ? copy.noEstimate : copy.loading}</p>
      </section>
    );
  }
  // From the rounded values, so that the sentence agrees with the figures beside it.
  const gap = (Math.round(yearEnd.projected * 100) - Math.round(yearEnd.recordValue * 100)) / 100;
  const distance = `${format.number(Math.abs(gap), 2)}\u00a0${UNIT}`;
  return (
    <section className="ov-pane ov-year" id="ov-year">
      <div className="ov-year-head">
        <div>
          <h2 className="ov-pane-title">{copy.thisYear}</h2>
          <p className="ov-year-verdict">{gap === 0 ? copy.yearLevel(yearEnd.recordYear) : gap > 0 ? copy.yearAbove(yearEnd.recordYear, distance) : copy.yearBelow(yearEnd.recordYear, distance)}</p>
        </div>
        <div className="ov-year-figure">
          <p className="ov-number">
            {format.number(yearEnd.projected, 2, true)}
            <small> {UNIT}</small>
          </p>
          <p>{copy.expected(yearEnd.year)}</p>
        </div>
      </div>
      <MonthColumns data={yearEnd} dark={dark} copy={copy} format={format} />
      <div className="ov-year-foot">
        <p className="ov-meta">
          {copy.yearNote} {headline?.stamp.text}
          {/[.]$/.test(headline?.stamp.text ?? "") ? "" : "."}
        </p>
        <button type="button" className="ov-link" onClick={onProjections}>
          {copy.estimateLink}
        </button>
      </div>
    </section>
  );
}

/** The year's months, then what they add up to beside the record. All stand on zero, so their heights compare. */
function MonthColumns({ data, dark, copy, format }: { data: OverviewYearEnd; dark: boolean; copy: OverviewCopy; format: OverviewFormat }) {
  const { ref, width } = useWidth();
  const phone = width < 560;
  const [top, height] = phone ? [30, 290] : [40, 430];
  const base = height - (phone ? 40 : 50);
  const measured = data.months.filter((month) => !month.needed);
  const latest = measured[measured.length - 1];
  const highest = Math.max(...measured.map((month) => month.value));
  const scale = Math.max(highest, data.recordValue, data.projected, PARIS + 0.1);
  const y = (value: number) => base - (Math.max(0, value) / scale) * (base - top);
  // Twelve months, a break, and two wider columns; a phone needs those wide enough for their names.
  const gap = phone ? 4 : clamp(width * 0.009, 6, 14);
  const pause = phone ? 16 : clamp(width * 0.045, 28, 70);
  const [widen, between] = phone ? [3.1, 8] : [1.75, gap];
  const column = (width - pause - gap * 11 - between) / (12 + 2 * widen);
  const wide = column * widen;
  const x = (month: number) => (month - 1) * (column + gap);
  const totals = 12 * column + 11 * gap + pause;
  const radius = Math.min(phone ? 6 : 14, column / 2);
  const monthName = (month: number) => format.month(`${data.year}-${String(month).padStart(2, "0")}-01`);
  /** The hotter, the further from the ground: darker red on the pale one, brighter on the dark one. */
  const tone = (value: number) => (dark ? clamp(0.96 - (value - 1) * 0.4, 0.5, 0.9) : clamp(0.5 + (value - 1) * 0.5, 0.42, 1));
  const bar = (at: number, size: number, value: number) => `M${at},${base}V${y(value) + radius}q0,${-radius} ${radius},${-radius}H${at + size - radius}q${radius},0 ${radius},${radius}V${base}Z`;
  const outcomes = [
    { key: "expected", value: data.projected, year: data.year, note: copy.expectedShort },
    { key: "record", value: data.recordValue, year: data.recordYear, note: copy.recordShort },
  ];
  const summary = measured.map((month) => `${monthName(month.month)} ${format.number(month.value)}`).join(", ");
  return (
    <div className="ov-year-chart" ref={ref} style={{ minHeight: height }}>
      {width > 0 ? (
        <Chart width={width} height={height} className="is-months" label={`${copy.monthByMonth(data.year)}: ${summary}. ${outcomes.map((outcome) => `${outcome.year}, ${outcome.note}: ${format.number(outcome.value)} ${UNIT}`).join(". ")}.`}>
          <defs>
            {measured.map((month) => (
              <linearGradient key={month.month} id={`ov-month-${month.month}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={heat(tone(month.value))} />
                <stop offset="1" stopColor={heat(tone(month.value) + (dark ? 0.12 : -0.22))} stopOpacity={0.35} />
              </linearGradient>
            ))}
          </defs>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((number) => {
            const month = measured.find((entry) => entry.month === number);
            const partial = month === latest && !data.latestMonthComplete;
            const centre = x(number) + column / 2;
            return (
              <g key={number}>
                {month ? (
                  <>
                    <path d={bar(x(number), column, month.value)} fill={`url(#ov-month-${number})`} opacity={partial ? 0.6 : 1}>
                      <title>{`${monthName(number)}: ${format.number(month.value, 2, true)} ${UNIT}`}</title>
                    </path>
                    {phone && month.value !== highest ? null : (
                      <text className="ov-month-value" x={centre} y={y(month.value) - 9} textAnchor="middle">
                        {format.number(month.value, column < 46 && !phone ? 1 : 2)}
                      </text>
                    )}
                  </>
                ) : (
                  <rect className="ov-month-ahead" x={x(number)} y={base - 6} width={column} height={6} rx={3} />
                )}
                {phone && number % 3 !== 1 ? null : (
                  <text className="ov-axis" x={phone && number === 1 ? 0 : centre} y={base + 22} textAnchor={phone && number === 1 ? "start" : "middle"}>
                    {monthName(number)}
                  </text>
                )}
                {partial && !phone && column > 44 ? (
                  <text className="ov-axis" x={centre} y={base + 40} textAnchor="middle">
                    {copy.soFar}
                  </text>
                ) : null}
              </g>
            );
          })}
          {outcomes.map((outcome, i) => {
            const at = totals + i * (wide + between);
            return (
              <g key={outcome.key} className={`ov-outcome is-${outcome.key}`}>
                <path d={bar(at, wide, outcome.value)} />
                <text className="ov-month-value" x={at + wide / 2} y={y(outcome.value) - 9} textAnchor="middle">
                  {format.number(outcome.value, 2, !phone)}
                </text>
                <text className="ov-strong" x={at + wide / 2} y={base + 22} textAnchor="middle">
                  {outcome.year}
                </text>
                {wide < 42 ? null : (
                  <text className="ov-axis" x={at + wide / 2} y={base + (phone ? 36 : 40)} textAnchor="middle">
                    {outcome.note}
                  </text>
                )}
              </g>
            );
          })}
          {/* 1.5 °C is drawn only inside the columns that pass it. */}
          {[...measured.map((month) => ({ at: x(month.month), size: column, value: month.value })), ...outcomes.map((outcome, i) => ({ at: totals + i * (wide + between), size: wide, value: outcome.value }))]
            .filter((entry) => y(PARIS) - y(entry.value) > 5)
            .map((entry) => (
              <line key={entry.at} className="ov-paris-line" x1={entry.at} x2={entry.at + entry.size} y1={y(PARIS)} y2={y(PARIS)} />
            ))}
        </Chart>
      ) : null}
    </div>
  );
}
