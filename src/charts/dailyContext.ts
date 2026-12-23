import type { EChartsOption } from "echarts";
import type { DailyPoint } from "../domain/model";
import { domainColorAlpha } from "../theme/domainColors";
import { CHART_FONT, chartInk, glassTooltip, labelHalo, TOOLTIP_MUTED } from "./chartStyle";

/**
 * Daily "context" chart: the current year against the 1991–2020 normal range,
 * the most recent full years, and the record for each calendar day. The past
 * years run through the whole year on one ground: unlike elsewhere on the site
 * nothing here is projected, so nothing changes at today's date.
 *
 * Days are placed on a 366-day axis (a leap reference year), so Feb 29 has its
 * own slot and every other date lines up across years. Monthly series use the
 * same axis with each month's value placed mid-month.
 */

const DAY_MS = 86_400_000;
const REFERENCE_YEAR_START_UTC = Date.UTC(2024, 0, 1);
const AXIS_DAYS = 366;
const MONTH_START_AXIS_DAYS = [1, 32, 61, 92, 122, 153, 183, 214, 245, 275, 306, 336];
const MIN_BASELINE_YEARS = 10;
const MIN_FULL_YEAR_DAYS = 360;
const MID_MONTH_OFFSET_DAYS = 14;
// Points this far apart on average are monthly values rather than daily ones.
const MONTHLY_MIN_MEDIAN_GAP_DAYS = 25;
const RECENT_WINDOW_DAYS = 92;
const RECENT_WINDOW_AHEAD_DAYS = 21;

export type DailyContextRange = "year" | "recent";
/** Which extreme counts as a record: highs for temperature, lows for sea ice. */
export type DailyContextRecordDirection = "high" | "low";
export type DailyContextCadence = "daily" | "monthly";

export interface DailyContextRank {
  rank: number;
  total: number;
}

export interface DailyContextData {
  direction: DailyContextRecordDirection;
  cadence: DailyContextCadence;
  currentYear: number;
  latest: { date: string; axisDay: number; value: number } | null;
  /** Middle 80% (10th–90th percentile) of the baseline years, plus their mean. */
  normal: Map<number, { low: number; high: number; mean: number }>;
  current: Array<[number, number]>;
  pastYears: Array<{ year: number; points: Array<[number, number]>; annualRank: number | null }>;
  /** The current year's rank among all years for each calendar day (1 = the record extreme). */
  ranks: Map<number, DailyContextRank>;
  recordDays: number[];
  latestRank: DailyContextRank | null;
  latestAnomaly: number | null;
  /** Current-year mean so far, ranked against other years over the same days. */
  yearToDate: { mean: number; rank: number; total: number } | null;
  baselineLabel: string;
}

const MONTH_LENGTHS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** The place of a date on the 366-day axis. Read digit by digit: a page of charts asks this hundreds of thousands of times. */
export function axisDayFromIsoDate(date: string): number | null {
  const digit = (index: number) => date.charCodeAt(index) - 48;
  const month = digit(5) * 10 + digit(6);
  const day = digit(8) * 10 + digit(9);
  if (date.length !== 10 || !(month >= 1 && month <= 12 && day >= 1 && day <= MONTH_LENGTHS[month - 1])) return null;
  return MONTH_START_AXIS_DAYS[month - 1] + day - 1;
}

/** One year's values by axis day. */
class YearValues {
  size = 0;
  private byDay = new Float64Array(AXIS_DAYS + 1).fill(NaN);
  set(axisDay: number, value: number) {
    if (Number.isNaN(this.byDay[axisDay])) this.size += 1;
    this.byDay[axisDay] = value;
  }
  get(axisDay: number): number | undefined {
    const value = this.byDay[axisDay];
    return Number.isNaN(value) ? undefined : value;
  }
  entries(): Array<[number, number]> {
    const entries: Array<[number, number]> = [];
    for (let axisDay = 1; axisDay <= AXIS_DAYS; axisDay += 1) if (!Number.isNaN(this.byDay[axisDay])) entries.push([axisDay, this.byDay[axisDay]]);
    return entries;
  }
}

export function axisDayMonthDay(axisDay: number): { month: number; day: number } {
  const date = new Date(REFERENCE_YEAR_START_UTC + (axisDay - 1) * DAY_MS);
  return { month: date.getUTCMonth(), day: date.getUTCDate() };
}

/** Mid-month axis day for monthly values, so a point sits within its month. */
function monthlyAxisDay(date: string): number | null {
  const month = Number(date.slice(5, 7));
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  return MONTH_START_AXIS_DAYS[month - 1] + MID_MONTH_OFFSET_DAYS;
}

function detectCadence(points: DailyPoint[]): DailyContextCadence {
  const recent = points.slice(-25);
  const gaps: number[] = [];
  for (let index = 1; index < recent.length; index += 1) {
    const gap = (Date.parse(`${recent[index].date}T00:00:00Z`) - Date.parse(`${recent[index - 1].date}T00:00:00Z`)) / DAY_MS;
    if (Number.isFinite(gap)) gaps.push(gap);
  }
  if (!gaps.length) return "daily";
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)] >= MONTHLY_MIN_MEDIAN_GAP_DAYS ? "monthly" : "daily";
}

function percentile(sorted: number[], fraction: number): number {
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

/**
 * Whether the latest value is the highest (or lowest) of its day of the year:
 * the same answer as `latestRank` of the full context, without working that out.
 * `points` are in order of their dates.
 */
export function latestIsRecord(points: DailyPoint[], direction: "high" | "low"): boolean {
  const latest = points[points.length - 1];
  if (!latest) return false;
  const day = latest.date.slice(4);
  let total = 1;
  for (let year = Number(latest.date.slice(0, 4)) - 1, end = points.length; year >= Number(points[0].date.slice(0, 4)); year -= 1) {
    const date = `${year}${day}`;
    let low = 0;
    let high = end;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (points[middle].date < date) low = middle + 1;
      else high = middle;
    }
    end = low;
    const same = points[low];
    if (same?.date !== date) continue;
    total += 1;
    if (direction === "high" ? same.value > latest.value : same.value < latest.value) return false;
  }
  return total >= MIN_BASELINE_YEARS;
}

export function buildDailyContextData(
  points: DailyPoint[],
  options: { baselineStartYear: number; baselineEndYear: number; pastYearCount: number; recordDirection?: DailyContextRecordDirection }
): DailyContextData | null {
  const direction = options.recordDirection ?? "high";
  const beats = (other: number, value: number) => (direction === "high" ? other > value : other < value);
  const cadence = detectCadence(points);
  const toAxisDay = cadence === "monthly" ? monthlyAxisDay : axisDayFromIsoDate;
  const byYear = new Map<number, YearValues>();
  let latest: DailyContextData["latest"] = null;

  let year = NaN;
  let days: YearValues | undefined;
  for (const point of points) {
    const axisDay = toAxisDay(point.date);
    if (axisDay == null || !Number.isFinite(point.value)) continue;
    const pointYear = Number(point.date.slice(0, 4));
    if (pointYear !== year) days = byYear.get((year = pointYear));
    if (!days) byYear.set(year, (days = new YearValues()));
    days.set(axisDay, point.value);
    if (!latest || point.date > latest.date) latest = { date: point.date, axisDay, value: point.value };
  }
  if (!latest) return null;

  const currentYear = Number(latest.date.slice(0, 4));
  const years = Array.from(byYear.keys()).sort((a, b) => a - b);

  const normal: DailyContextData["normal"] = new Map();
  for (let axisDay = 1; axisDay <= AXIS_DAYS; axisDay += 1) {
    const values: number[] = [];
    for (let year = options.baselineStartYear; year <= options.baselineEndYear; year += 1) {
      const value = byYear.get(year)?.get(axisDay);
      if (value != null) values.push(value);
    }
    if (values.length < MIN_BASELINE_YEARS) continue;
    values.sort((a, b) => a - b);
    normal.set(axisDay, {
      low: percentile(values, 0.1),
      high: percentile(values, 0.9),
      mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    });
  }

  const fullYearSize = cadence === "monthly" ? 12 : MIN_FULL_YEAR_DAYS;
  const toSortedPoints = (days: YearValues | undefined): Array<[number, number]> => days?.entries() ?? [];
  const annualMeans = years
    .filter((year) => year !== currentYear && (byYear.get(year)?.size ?? 0) >= fullYearSize)
    .map((year) => {
      const values = toSortedPoints(byYear.get(year));
      return { year, mean: values.reduce((sum, [, value]) => sum + value, 0) / values.length };
    })
    .sort((a, b) => (direction === "high" ? b.mean - a.mean : a.mean - b.mean));
  const annualRankByYear = new Map(annualMeans.map((entry, index) => [entry.year, index + 1]));

  const pastYears: DailyContextData["pastYears"] = [];
  for (let year = currentYear - options.pastYearCount; year < currentYear; year += 1) {
    const days = byYear.get(year);
    if (!days?.size) continue;
    pastYears.push({ year, points: toSortedPoints(days), annualRank: annualRankByYear.get(year) ?? null });
  }

  const current = toSortedPoints(byYear.get(currentYear));
  const ranks: DailyContextData["ranks"] = new Map();
  const recordDays: number[] = [];
  for (const [axisDay, value] of current) {
    let rank = 1;
    let total = 1;
    for (const year of years) {
      if (year === currentYear) continue;
      const other = byYear.get(year)?.get(axisDay);
      if (other == null) continue;
      total += 1;
      if (beats(other, value)) rank += 1;
    }
    // A record needs a real history to beat, not just a handful of years.
    if (total < MIN_BASELINE_YEARS) continue;
    ranks.set(axisDay, { rank, total });
    if (rank === 1) recordDays.push(axisDay);
  }

  let yearToDate: DailyContextData["yearToDate"] = null;
  if (current.length) {
    const days = current.map(([axisDay]) => axisDay);
    const mean = current.reduce((sum, [, value]) => sum + value, 0) / current.length;
    let rank = 1;
    let total = 1;
    for (const year of years) {
      if (year === currentYear) continue;
      const values = days.map((axisDay) => byYear.get(year)?.get(axisDay)).filter((value): value is number => value != null);
      // Compare only years covering (nearly) the same stretch of the calendar.
      if (values.length < days.length * 0.9) continue;
      total += 1;
      if (beats(values.reduce((sum, value) => sum + value, 0) / values.length, mean)) rank += 1;
    }
    if (total >= MIN_BASELINE_YEARS) yearToDate = { mean, rank, total };
  }

  const latestNormal = normal.get(latest.axisDay);
  return {
    direction,
    cadence,
    currentYear,
    latest,
    normal,
    current,
    pastYears,
    ranks,
    recordDays,
    latestRank: ranks.get(latest.axisDay) ?? null,
    latestAnomaly: latestNormal ? latest.value - latestNormal.mean : null,
    yearToDate,
    baselineLabel: `${options.baselineStartYear}–${options.baselineEndYear}`,
  };
}

export interface DailyContextOptionArgs {
  data: DailyContextData;
  range: DailyContextRange;
  hiddenYears: ReadonlySet<number>;
  unit: string;
  /** Shorter unit for the y-axis name when the full unit is long. */
  axisUnit?: string;
  decimals: number;
  compact: boolean;
  dark: boolean;
  monthLabels: string[];
  /** Anomaly series: a zero line, signed values and warm/cool shading between the current year and zero. */
  anomaly?: boolean;
  /** Dashed reference levels, e.g. the El Niño and La Niña thresholds. */
  thresholds?: Array<{ value: number; label: string }>;
  formatNumber: (value: number, decimals: number) => string;
  formatDay: (axisDay: number) => string;
  labels: {
    normal: string;
    normalRange: string;
    record: string;
    recordForDate: string;
    rankForDate: (rank: number, total: number) => string;
    annualRank: (rank: number) => string;
  };
}

export function dailyContextPalette(dark: boolean) {
  const { ink, ink2, grid, zero, surface, hot } = chartInk(dark);
  return {
    ink, ink2, grid, zero, surface,
    current: hot,
    past: dark ? ["#7b79b8", "#a3a2d6", "#d9d9f6"] : ["#8d8bcb", "#5b588f", "#17153a"],
    band: dark ? "#4c4a86" : "#cdd1ec",
  };
}

/** The oldest past year is the palest, the most recent the strongest. */
export function pastYearColor(index: number, count: number, dark: boolean): string {
  const { past } = dailyContextPalette(dark);
  return past[Math.max(0, Math.min(past.length - 1, past.length - count + index))];
}

function niceStep(span: number): number {
  if (span > 40) return 10;
  if (span > 20) return 5;
  if (span > 12) return 4;
  if (span > 6) return 2;
  if (span > 3) return 1;
  if (span > 1.5) return 0.5;
  if (span > 0.6) return 0.25;
  return 0.1;
}

function stepDecimals(step: number): number {
  if (step >= 1) return 0;
  if (step >= 0.5 || step === 0.1) return 1;
  return 2;
}

export function dailyContextXRange(data: DailyContextData, range: DailyContextRange): [number, number] {
  if (range === "year" || data.cadence === "monthly" || !data.latest) return [1, AXIS_DAYS];
  const end = Math.min(AXIS_DAYS, data.latest.axisDay + RECENT_WINDOW_AHEAD_DAYS);
  const start = Math.max(1, end - RECENT_WINDOW_DAYS - RECENT_WINDOW_AHEAD_DAYS);
  return [start, end];
}

function xAxisTicks(range: DailyContextRange, xMin: number, xMax: number, compact: boolean): number[] {
  if (range === "year") {
    return compact ? MONTH_START_AXIS_DAYS.filter((_, index) => index % 2 === 0) : MONTH_START_AXIS_DAYS;
  }
  const ticks: number[] = [];
  for (let axisDay = xMin; axisDay <= xMax; axisDay += 1) {
    const { day } = axisDayMonthDay(axisDay);
    if (day === 1 || (!compact && day === 15)) ticks.push(axisDay);
  }
  return ticks;
}

/** Moves labels at these heights just far enough apart to be read, keeping their order. */
export function spreadApart(heights: number[], gap: number): number[] {
  const order = heights.map((_, index) => index).sort((a, b) => heights[a] - heights[b]);
  // Labels that touch move as one block, centred on where they would like to be.
  const blocks: Array<{ members: number[]; top: number }> = [];
  for (const index of order) {
    let block = { members: [index], top: heights[index] };
    for (let above = blocks[blocks.length - 1]; above && above.top + above.members.length * gap > block.top; above = blocks[blocks.length - 1]) {
      blocks.pop();
      const members = [...above.members, ...block.members];
      block = { members, top: members.reduce((sum, member, place) => sum + heights[member] - place * gap, 0) / members.length };
    }
    blocks.push(block);
  }
  const result = [...heights];
  for (const { members, top } of blocks) members.forEach((member, place) => (result[member] = top + place * gap));
  return result;
}

export function buildDailyContextOption({
  data,
  range,
  hiddenYears,
  unit,
  axisUnit,
  decimals,
  compact,
  dark,
  monthLabels,
  anomaly = false,
  thresholds = [],
  formatNumber: formatUnsigned,
  formatDay,
  labels,
}: DailyContextOptionArgs): EChartsOption {
  const palette = dailyContextPalette(dark);
  const formatNumber = (value: number, digits: number) => (anomaly && value > 0 ? "+" : "") + formatUnsigned(value, digits);
  const [xMin, xMax] = dailyContextXRange(data, range);
  const inView = (axisDay: number) => axisDay >= xMin && axisDay <= xMax;
  const visiblePastYears = data.pastYears.filter((entry) => !hiddenYears.has(entry.year));
  const pastColors = new Map(data.pastYears.map((entry, index) => [entry.year, pastYearColor(index, data.pastYears.length, dark)]));

  const visibleValues: number[] = [];
  for (const [axisDay, normal] of data.normal) if (inView(axisDay)) visibleValues.push(normal.low, normal.high);
  for (const entry of visiblePastYears) for (const [axisDay, value] of entry.points) if (inView(axisDay)) visibleValues.push(value);
  for (const [axisDay, value] of data.current) if (inView(axisDay)) visibleValues.push(value);
  if (anomaly) visibleValues.push(0, ...thresholds.map((threshold) => threshold.value));
  const rawMin = visibleValues.length ? Math.min(...visibleValues) : 0;
  const rawMax = visibleValues.length ? Math.max(...visibleValues) : 1;
  const padding = Math.max((rawMax - rawMin) * 0.08, 0.05);
  const step = niceStep(rawMax - rawMin + padding * 2);
  // Extents can't go below zero, so don't pad the axis into negative values.
  const yMin = Math.max(rawMin >= 0 ? 0 : -Infinity, Math.floor((rawMin - padding) / step) * step);
  const yMax = Math.ceil((rawMax + padding) / step) * step;
  const tickDecimals = stepDecimals(step);

  const bandDays = Array.from(data.normal.keys()).sort((a, b) => a - b);

  const ticks = xAxisTicks(range, xMin, xMax, compact);
  const tickLabel = (axisDay: number) => {
    return range === "year" ? (monthLabels[axisDayMonthDay(axisDay).month] ?? "").replace(/\.$/, "") : formatDay(axisDay);
  };
  const lastPoint = data.current[data.current.length - 1];
  // Shade the current year's departure from zero with the shared diverging
  // pair: warm (temperature red) above, cool (ocean blue) below.
  const shadeAlpha = dark ? 0.3 : 0.2;
  const anomalyShading = anomaly
    ? [
        { color: domainColorAlpha("temperature", dark, shadeAlpha), clamp: (value: number) => Math.max(value, 0) },
        { color: domainColorAlpha("ocean", dark, shadeAlpha), clamp: (value: number) => Math.min(value, 0) },
      ].map(({ color, clamp }) => ({
        type: "line" as const,
        data: data.current.map(([axisDay, value]) => [axisDay, clamp(value)]),
        showSymbol: false,
        silent: true,
        z: 1,
        tooltip: { show: false },
        lineStyle: { width: 0 },
        areaStyle: { color, origin: 0 },
        emphasis: { disabled: true },
      }))
    : [];

  const tooltipFormatter = (params: unknown) => {
    const rows = Array.isArray(params) ? (params as Array<{ axisValue?: number }>) : [];
    const pointer = Number(rows[0]?.axisValue);
    if (!Number.isFinite(pointer)) return "";
    // Monthly values sit mid-month; read the month the pointer is in.
    const axisDay =
      data.cadence === "monthly"
        ? MONTH_START_AXIS_DAYS[axisDayMonthDay(Math.min(AXIS_DAYS, Math.max(1, Math.round(pointer)))).month] + MID_MONTH_OFFSET_DAYS
        : Math.round(pointer);
    const lines: Array<{ name: string; value: number; color: string; strong: boolean; note?: string }> = [];
    const currentValue = data.current.find(([day]) => day === axisDay)?.[1];
    if (currentValue != null) lines.push({ name: String(data.currentYear), value: currentValue, color: palette.current, strong: true });
    for (const entry of visiblePastYears) {
      const value = entry.points.find(([day]) => day === axisDay)?.[1];
      if (value == null) continue;
      lines.push({
        name: String(entry.year),
        value,
        color: pastColors.get(entry.year) ?? palette.past[0],
        strong: false,
        note: entry.annualRank != null && entry.annualRank <= 3 ? labels.annualRank(entry.annualRank) : undefined,
      });
    }
    lines.sort((a, b) => (data.direction === "high" ? b.value - a.value : a.value - b.value));
    const normal = data.normal.get(axisDay);
    const rank = data.ranks.get(axisDay);
    const muted = (text: string) => `<span style="color:${TOOLTIP_MUTED};font-weight:400">${text}</span>`;
    const body = lines
      .map(
        (line) =>
          `<span style="display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px;background:${line.color}"></span>` +
          `${line.strong ? `<b>${line.name}</b>` : line.name} ` +
          `${line.strong ? "<b>" : ""}${formatNumber(line.value, decimals)} ${unit}${line.strong ? "</b>" : ""}` +
          (line.note ? ` ${muted(`· ${line.note}`)}` : "")
      )
      .join("<br/>");
    const normalLine = normal
      ? `<br/>${muted(`${labels.normal} ${formatNumber(normal.low, 1)}–${formatNumber(normal.high, 1)} ${unit}`)}`
      : "";
    const rankLine = rank ? `<br/>${muted(rank.rank === 1 ? labels.recordForDate : labels.rankForDate(rank.rank, rank.total))}` : "";
    return `<b>${formatDay(axisDay)}</b><br/>${body}${normalLine}${rankLine}`;
  };

  const monthly = data.cadence === "monthly";
  const yearEnds = visiblePastYears.flatMap(({ year, points }) => {
    const end = points.filter(([axisDay]) => axisDay >= xMin && axisDay <= xMax).pop();
    return end ? [{ year, end }] : [];
  });
  // Room for the name of the record strip, which starts where the card's text does.
  const gridLeft = compact ? 54 : 62;
  const gridRight = compact ? 48 : 60;
  const fontSize = compact ? 12 : 13;
  // Record days in a row are drawn as one bar.
  const recordRuns = data.recordDays.reduce<Array<[number, number]>>((runs, axisDay) => {
    const last = runs[runs.length - 1];
    if (last && !monthly && axisDay - last[1] <= 1) last[1] = axisDay;
    else runs.push([axisDay, axisDay]);
    return runs;
  }, []);

  return {
    animation: false,
    textStyle: { fontFamily: CHART_FONT },
    aria: { enabled: true },
    grid: [
      { left: gridLeft, right: gridRight, top: 30, bottom: 56 },
      { left: gridLeft, right: gridRight, height: 8, bottom: 12 },
    ],
    tooltip: { ...glassTooltip(palette.zero), formatter: tooltipFormatter },
    xAxis: [
      {
        type: "value",
        min: xMin,
        max: xMax,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: {
          color: palette.ink2,
          fontSize,
          customValues: ticks,
          formatter: (value: number) => tickLabel(Math.round(value)),
          hideOverlap: true,
          padding: [0, 3],
        },
      },
      { type: "value", gridIndex: 1, min: xMin, max: xMax, show: false },
    ],
    yAxis: [
      {
        type: "value",
        min: yMin,
        max: yMax,
        interval: step,
        name: axisUnit ?? unit,
        nameLocation: "end",
        nameGap: 14,
        nameTextStyle: { color: palette.ink2, fontSize, align: "right", padding: [0, 6, 0, 0] },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: palette.ink2, fontSize, formatter: (value: number) => formatNumber(value, tickDecimals) },
        splitLine: { lineStyle: { color: palette.grid, width: 1 } },
      },
      {
        type: "value",
        gridIndex: 1,
        min: 0,
        max: 1,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { show: false },
        splitLine: { show: false },
        name: data.recordDays.length ? labels.record : "",
        nameLocation: "middle",
        nameRotate: 0,
        nameGap: compact ? 4 : 8,
        nameTextStyle: { color: palette.ink2, fontSize, align: "right" },
      },
    ],
    series: [
      {
        name: labels.normalRange,
        type: "custom",
        silent: true,
        clip: true,
        z: 1,
        tooltip: { show: false },
        data: [[xMin, yMin]],
        renderItem: (_params, api) => {
          const upper = bandDays.map((axisDay) => api.coord([axisDay, data.normal.get(axisDay)!.high]));
          const lower = bandDays.map((axisDay) => api.coord([axisDay, data.normal.get(axisDay)!.low])).reverse();
          return { type: "polygon", shape: { points: [...upper, ...lower] }, style: { fill: palette.band } };
        },
      },
      ...anomalyShading,
      ...visiblePastYears.map((entry) => {
        const color = pastColors.get(entry.year);
        return {
          name: String(entry.year),
          type: "line" as const,
          data: entry.points,
          showSymbol: monthly,
          symbol: "circle",
          symbolSize: 4,
          triggerLineEvent: true,
          z: 2,
          lineStyle: { color, width: 1.4, join: "round" as const },
          itemStyle: { color },
          emphasis: { focus: "series" as const, lineStyle: { width: 2.4 } },
          blur: { lineStyle: { opacity: 0.25 } },
        };
      }),
      {
        // The past years' names where their lines end. ECharts' own end labels overlap when the lines end close together.
        name: "years",
        type: "custom",
        silent: true,
        z: 3,
        tooltip: { show: false },
        data: yearEnds.length ? [yearEnds[0].end] : [],
        renderItem: (_params, api) => {
          const places = yearEnds.map(({ end }) => api.coord(end));
          const tops = spreadApart(places.map(([, y]) => y), fontSize);
          return {
            type: "group",
            children: yearEnds.map(({ year }, index) => ({
              type: "text",
              x: places[index][0] + 8,
              y: tops[index],
              style: { text: String(year), fill: palette.ink2, font: `${fontSize - 1}px ${CHART_FONT}`, verticalAlign: "middle" },
              blur: { style: { opacity: 1 } },
            })),
          };
        },
      },
      {
        name: String(data.currentYear),
        type: "line",
        data: data.current,
        showSymbol: monthly,
        symbol: "circle",
        symbolSize: 6,
        triggerLineEvent: true,
        z: 4,
        lineStyle: { color: palette.current, width: 3, cap: "round", join: "round" },
        itemStyle: { color: palette.current },
        emphasis: { focus: "series", lineStyle: { width: 3 } },
        // The current year stays prominent while a past year is focused.
        blur: { lineStyle: { opacity: 1 } },
        markPoint: lastPoint
          ? {
              silent: true,
              symbol: "circle",
              symbolSize: 12,
              itemStyle: { color: palette.current, borderColor: "#fff", borderWidth: 2 },
              // On the side where records are, which the past years leave free. Late in the year it ends at the dot: their labels follow the edge.
              label: {
                ...labelHalo(palette.surface),
                show: true,
                formatter: String(data.currentYear),
                position: data.direction === "high" ? "top" : "bottom",
                ...(xMax - lastPoint[0] < (xMax - xMin) * 0.1 ? { align: "right" as const, offset: [8, 0] } : {}),
                color: palette.current,
                fontSize: fontSize + 1,
                fontWeight: 650,
              },
              data: [{ coord: lastPoint }],
            }
          : undefined,
        markLine: {
          silent: true,
          symbol: ["none", "none"],
          label: { show: false },
          data: [
            ...(anomaly ? [{ yAxis: 0, lineStyle: { color: palette.zero, type: "solid" as const, width: 1 } }] : []),
            ...thresholds.map((threshold) => ({
              yAxis: threshold.value,
              lineStyle: { color: palette.zero, type: [5, 4], width: 1 },
              // Named in the card's key; on the chart the label would sit among the lines.
              label: { show: false },
            })),
          ],
        },
      },
      {
        name: labels.record,
        type: "custom",
        xAxisIndex: 1,
        yAxisIndex: 1,
        silent: true,
        clip: true,
        tooltip: { show: false },
        data: recordRuns.map(([from, to]) => [from, 0, to]),
        encode: { x: [0, 2], y: 1 },
        renderItem: (_params, api) => {
          // A daily record covers its day; a monthly one its month, minus a small gap.
          const halfSpan = monthly ? MID_MONTH_OFFSET_DAYS - 0.5 : 0.5;
          const start = api.coord([Number(api.value(0)) - halfSpan, 1]);
          const end = api.coord([Number(api.value(2)) + halfSpan, 0]);
          const width = Math.max(3, end[0] - start[0]);
          return {
            type: "rect",
            shape: { x: start[0], y: start[1], width, height: end[1] - start[1], r: Math.min(4, width / 2) },
            style: { fill: palette.current },
          };
        },
      },
    ],
  } as EChartsOption;
}
