import type { EChartsOption } from "echarts";
import type { DailyPoint } from "../domain/model";
import { CHART_FONT, chartInk, fade, glassTooltip, TOOLTIP_MUTED, labelHalo } from "./chartStyle";
import { divergingColors, domainColor, domainColorAlpha, type ChartDomain } from "../theme/domainColors";

/**
 * Long-term trend charts in the same visual language as the daily context
 * charts: one highlighted series, quiet context, a headline and direct labels.
 *
 * - "line": a continuous record (sea level, ocean heat, energy imbalance,
 *   cumulative ice-sheet loss) with a dashed linear trend for context.
 * - "annual-bars": yearly balances (glaciers), losses and gains as bars with a
 *   10-year average line.
 */

const YEAR_MS = 365.25 * 86_400_000;
const RECENT_YEARS = 10;
const RUNNING_MEAN_YEARS = 10;

export type TrendContextKind = "line" | "annual-bars";
export type TrendContextRange = "all" | "recent";

export interface TrendContextData {
  kind: TrendContextKind;
  /** [time ms, value] in date order. */
  points: Array<[number, number]>;
  /** Unsmoothed values by time, when the plotted line is a running mean. */
  raw: Map<number, number> | null;
  /** The same unsmoothed values in date order, for drawing them. */
  rawSeries: Array<[number, number]> | null;
  first: { time: number; value: number };
  latest: { date: string; time: number; value: number };
  /** Least-squares slope per year over the whole record, and over the last 10 years. */
  fullRatePerYear: number | null;
  recentRatePerYear: number | null;
  fullFit: { slope: number; intercept: number } | null;
  /** Annual series only. */
  annual: {
    rankOfLatest: number;
    total: number;
    lossYearsInRecent: number;
    recentYearCount: number;
    cumulative: number;
    runningMean: Array<[string, number]>;
  } | null;
}

function toTime(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

function linearFit(points: Array<[number, number]>): { slope: number; intercept: number } | null {
  if (points.length < 3) return null;
  const n = points.length;
  let sumX = 0;
  let sumY = 0;
  for (const [x, y] of points) {
    sumX += x;
    sumY += y;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let num = 0;
  let den = 0;
  for (const [x, y] of points) {
    num += (x - meanX) * (y - meanY);
    den += (x - meanX) ** 2;
  }
  if (den === 0) return null;
  const slope = num / den;
  return { slope, intercept: meanY - slope * meanX };
}

export function buildTrendContextData(
  points: DailyPoint[],
  options: { kind: TrendContextKind; rawPoints?: DailyPoint[] }
): TrendContextData | null {
  const series = points
    .map((point) => [toTime(point.date), point.value, point.date] as const)
    .filter(([time, value]) => Number.isFinite(time) && Number.isFinite(value))
    .sort((a, b) => a[0] - b[0]);
  if (series.length < 2) return null;

  const plotted: Array<[number, number]> = series.map(([time, value]) => [time, value]);
  const [lastTime, lastValue, lastDate] = series[series.length - 1];
  const fullFit = linearFit(plotted);
  const recentFit = linearFit(plotted.filter(([time]) => time >= lastTime - RECENT_YEARS * YEAR_MS));

  let annual: TrendContextData["annual"] = null;
  if (options.kind === "annual-bars") {
    const values = plotted.map(([, value]) => value);
    const recent = values.slice(-RECENT_YEARS);
    const runningMean: Array<[string, number]> = [];
    for (let index = RUNNING_MEAN_YEARS - 1; index < series.length; index += 1) {
      const window = values.slice(index - RUNNING_MEAN_YEARS + 1, index + 1);
      runningMean.push([series[index][2].slice(0, 4), window.reduce((sum, value) => sum + value, 0) / window.length]);
    }
    annual = {
      // 1 = the most negative balance (largest loss) on record.
      rankOfLatest: values.filter((value) => value < lastValue).length + 1,
      total: values.length,
      lossYearsInRecent: recent.filter((value) => value < 0).length,
      recentYearCount: recent.length,
      cumulative: values.reduce((sum, value) => sum + value, 0),
      runningMean,
    };
  }

  const rawSeries = options.rawPoints
    ? options.rawPoints
        .map((point) => [toTime(point.date), point.value] as [number, number])
        .filter(([time, value]) => Number.isFinite(time) && Number.isFinite(value))
        .sort((a, b) => a[0] - b[0])
    : null;
  const raw = rawSeries ? new Map(rawSeries) : null;

  return {
    kind: options.kind,
    points: plotted,
    raw,
    rawSeries,
    first: { time: plotted[0][0], value: plotted[0][1] },
    latest: { date: lastDate, time: lastTime, value: lastValue },
    fullRatePerYear: fullFit ? fullFit.slope * YEAR_MS : null,
    recentRatePerYear: recentFit ? recentFit.slope * YEAR_MS : null,
    fullFit,
    annual,
  };
}

/**
 * Trailing mean over a time window (e.g. 365 days), robust to gaps and
 * irregular sampling. A point is emitted once the window holds at least
 * `minFraction` of the expected values, judged from the series' typical spacing.
 */
// Mauna Loa CO₂ has a measurement on only about 75% of days, so require half.
export function trailingMeanByDays(points: DailyPoint[], windowDays: number, minFraction = 0.5): DailyPoint[] {
  const series = points
    .map((point) => [toTime(point.date), point.value, point.date] as const)
    .filter(([time, value]) => Number.isFinite(time) && Number.isFinite(value))
    .sort((a, b) => a[0] - b[0]);
  if (series.length < 2) return [];
  const gaps = series.slice(1).map(([time], index) => time - series[index][0]).sort((a, b) => a - b);
  const typicalGap = gaps[Math.floor(gaps.length / 2)] || 86_400_000;
  const windowMs = windowDays * 86_400_000;
  const expected = windowMs / typicalGap;
  const result: DailyPoint[] = [];
  let start = 0;
  let sum = 0;
  for (let index = 0; index < series.length; index += 1) {
    sum += series[index][1];
    while (series[index][0] - series[start][0] >= windowMs) {
      sum -= series[start][1];
      start += 1;
    }
    const count = index - start + 1;
    if (series[index][0] - series[0][0] >= windowMs - typicalGap && count >= expected * minFraction) {
      result.push({ date: series[index][2], value: sum / count });
    }
  }
  return result;
}

/** Mean of the plotted values within [startYear, endYear]. */
export function meanBetweenYears(data: TrendContextData, startYear: number, endYear: number): number | null {
  const values = data.points
    .filter(([time]) => {
      const year = new Date(time).getUTCFullYear();
      return year >= startYear && year <= endYear;
    })
    .map(([, value]) => value);
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

const STEP_CANDIDATES = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000];

function niceScale(min: number, max: number, maxTicks = 6): { min: number; max: number; step: number; decimals: number } {
  const span = Math.max(max - min, 1e-6);
  const step = STEP_CANDIDATES.find((candidate) => span / candidate <= maxTicks) ?? STEP_CANDIDATES[STEP_CANDIDATES.length - 1];
  const decimals = step >= 1 ? 0 : step >= 0.1 && Number.isInteger(step * 10) ? 1 : 2;
  return { min: Math.floor(min / step) * step, max: Math.ceil(max / step) * step, step, decimals };
}

/**
 * Line charts take their topic's domain colour; annual balance bars are
 * sign-coded with the shared diverging pair (loss red, gain blue).
 */
export function trendContextPalette(dark: boolean, domain: ChartDomain = "temperature") {
  const { warm, cool } = divergingColors(dark);
  const { ink, ink2, grid, zero, surface } = chartInk(dark);
  return {
    ink, ink2, grid, zero, surface,
    context: ink,
    trend: ink2,
    signal: domainColor(domain, dark),
    signalArea: domainColorAlpha(domain, dark, dark ? 0.32 : 0.24),
    loss: warm,
    gain: cool,
  };
}

export interface TrendContextOptionArgs {
  data: TrendContextData;
  range: TrendContextRange;
  unit: string;
  axisUnit?: string;
  decimals: number;
  compact: boolean;
  dark: boolean;
  /** Topic colour for line charts; bars always use the diverging pair. */
  domain: ChartDomain;
  /** Plot larger values lower, e.g. cumulative ice loss so the line falls as ice is lost. */
  inverse?: boolean;
  /** Shade between the line and zero (energy imbalance). */
  zeroArea?: boolean;
  showTrend?: boolean;
  /** Draw the unsmoothed values faintly beneath a running-mean line. */
  showRaw?: boolean;
  /** Dashed reference levels, e.g. the 1.5 °C and 2 °C warming levels. */
  references?: Array<{ value: number; label: string }>;
  /** Bars: the latest year is incomplete (year to date) and drawn as provisional. */
  partialLatest?: boolean;
  /** Prefix positive axis and label values with "+". */
  signed?: boolean;
  /** Line charts: draw a dot on every value (sparse annual records). */
  showSymbols?: boolean;
  /**
   * Index charts: shade the raw values by sign with the diverging pair (warm
   * above zero, cool below; swapped when `invert`), draw the running mean in
   * neutral ink, and keep the axis symmetric around zero.
   */
  divergingRaw?: { invert: boolean };
  /**
   * Bars: whether a positive value is the warm side (warming) rather than a
   * gain (glacier balance). Decides which side of zero is red and which blue.
   */
  positiveIsWarm?: boolean;
  formatNumber: (value: number, decimals: number, signed?: boolean) => string;
  formatTooltipDate: (time: number) => string;
  labels: {
    trend: string;
    runningMean: string;
    partial?: string;
    tooltipExtra: (time: number, value: number) => string | null;
  };
}

function referenceLines(references: Array<{ value: number; label: string }>, palette: ReturnType<typeof trendContextPalette>, fontSize: number, labelled = true) {
  return references.map((reference) => ({
    yAxis: reference.value,
    lineStyle: { color: palette.trend, type: [5, 4] as number[], width: 1 },
    // Labelled at the left so they never collide with the line's end label.
    label: { show: labelled, formatter: reference.label, position: "insideStartTop" as const, color: palette.ink2, fontSize, ...labelHalo(palette.surface) },
  }));
}

export function buildTrendContextOption(args: TrendContextOptionArgs): EChartsOption {
  return args.data.kind === "annual-bars" ? buildAnnualBarsOption(args) : buildLineOption(args);
}

function buildLineOption({
  data,
  range,
  unit,
  axisUnit,
  decimals,
  compact,
  dark,
  domain,
  inverse = false,
  zeroArea = false,
  showTrend = true,
  showRaw = false,
  references = [],
  signed = false,
  showSymbols = false,
  divergingRaw,
  formatNumber,
  formatTooltipDate,
  labels,
}: TrendContextOptionArgs): EChartsOption {
  const palette = trendContextPalette(dark, domain);
  const fontSize = compact ? 12 : 13;
  const lineColor = divergingRaw ? palette.context : palette.signal;
  const formatTick = (value: number, digits: number) => formatNumber(value, digits, signed && value > 0);
  // Index shading is stepped around each month, so leave half a month for the latest one.
  const xMax = data.latest.time + (divergingRaw ? 16 * 86_400_000 : 0);
  const xMin = range === "recent" ? Math.max(data.first.time, xMax - RECENT_YEARS * YEAR_MS) : data.first.time;
  const fit = showTrend ? data.fullFit : null;
  const trendLine: Array<[number, number]> = fit ? [data.first.time, xMax].map((time) => [time, fit.slope * time + fit.intercept] as [number, number]) : [];

  const visible = data.points.filter(([time]) => time >= xMin).map(([, value]) => value);
  const rawInView = (showRaw || divergingRaw) && data.rawSeries ? data.rawSeries.filter(([time]) => time >= xMin) : [];
  for (const [, value] of rawInView) visible.push(value);
  for (const reference of references) visible.push(reference.value);
  if (fit) visible.push(fit.slope * xMin + fit.intercept, fit.slope * xMax + fit.intercept);
  if (zeroArea) visible.push(0);
  const rawMin = Math.min(...visible);
  const rawMax = Math.max(...visible);
  const pad = Math.max((rawMax - rawMin) * 0.06, 1e-6);
  // A record that never goes negative (cumulative loss) shouldn't be padded below zero.
  const neverNegative = [...data.points, ...rawInView].every(([, value]) => value >= 0);
  const extent = Math.max(Math.abs(rawMin), Math.abs(rawMax)) + pad;
  const scale = divergingRaw
    ? niceScale(-extent, extent)
    : niceScale(neverNegative ? Math.max(0, rawMin - pad) : rawMin - pad, rawMax + pad);

  const muted = (text: string) => `<span style="color:${TOOLTIP_MUTED};font-weight:400">${text}</span>`;
  const lastPoint = data.points[data.points.length - 1];
  // The latest value stands to the right of the line's end; a long one needs more room.
  const endRoom = 16 + formatTick(divergingRaw && rawInView.length ? rawInView[rawInView.length - 1][1] : lastPoint[1], decimals).length * (compact ? 8 : 8.6);

  return {
    animation: false,
    textStyle: { fontFamily: CHART_FONT },
    aria: { enabled: true },
    grid: { left: compact ? 50 : 62, right: Math.max(compact ? 60 : 76, Math.round(endRoom)), top: 30, bottom: 34 },
    tooltip: {
      ...glassTooltip(palette.zero),
      formatter: (params: unknown) => {
        const rows = Array.isArray(params) ? (params as Array<{ seriesId?: string; value?: [number, number] }>) : [];
        const row = rows.find((entry) => entry.seriesId === "signal");
        if (!row?.value) return "";
        const [time, value] = row.value;
        const unitSuffix = unit ? ` ${unit}` : "";
        const monthly = divergingRaw ? data.raw?.get(time) : undefined;
        if (divergingRaw && monthly != null) {
          // Index charts: the month's value first, coloured by its sign, then the 12-month mean.
          const { warm, cool } = divergingColors(dark);
          const color = (monthly >= 0) !== divergingRaw.invert ? warm : cool;
          return (
            `<b>${formatTooltipDate(time)}</b><br/>` +
            `<span style="display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px;background:${color}"></span>` +
            `<b>${formatTick(monthly, decimals)}${unitSuffix}</b>` +
            `<br/>${muted(`${labels.trend}: ${formatTick(value, decimals)}${unitSuffix}`)}`
          );
        }
        const extra = labels.tooltipExtra(time, value);
        return (
          `<b>${formatTooltipDate(time)}</b><br/>` +
          `<span style="display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px;background:${palette.signal}"></span>` +
          `<b>${formatTick(value, decimals)}${unitSuffix}</b>` +
          (extra ? `<br/>${muted(extra)}` : "")
        );
      },
    },
    xAxis: {
      type: "time",
      min: xMin,
      max: xMax,
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
      minInterval: YEAR_MS,
      axisLabel: { color: palette.ink2, fontSize, customValues: yearTicks(xMin, xMax, compact ? 5 : 6), formatter: (time: number) => String(new Date(time).getUTCFullYear()), hideOverlap: true },
    },
    yAxis: {
      type: "value",
      inverse,
      min: scale.min,
      max: scale.max,
      interval: scale.step,
      name: axisUnit ?? unit,
      nameLocation: inverse ? "start" : "end",
      nameGap: 14,
      nameTextStyle: { color: palette.ink2, fontSize, align: "right", padding: [0, 6, 0, 0] },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: palette.ink2, fontSize, formatter: (value: number) => formatTick(value, scale.decimals) },
      splitLine: { lineStyle: { color: palette.grid, width: 1 } },
    },
    series: [
      ...(divergingRaw && rawInView.length
        ? (() => {
            const { warm, cool } = divergingColors(dark);
            const alpha = (color: string) => color + (dark ? "a6" : "b3");
            const positive = alpha(divergingRaw.invert ? cool : warm);
            const negative = alpha(divergingRaw.invert ? warm : cool);
            return [
              { color: positive, clamp: (value: number) => Math.max(value, 0) },
              { color: negative, clamp: (value: number) => Math.min(value, 0) },
            ].map(({ color, clamp }) => ({
              type: "line" as const,
              data: rawInView.map(([time, value]) => [time, clamp(value)]),
              step: "middle" as const,
              silent: true,
              showSymbol: false,
              z: 1,
              tooltip: { show: false },
              lineStyle: { width: 0 },
              areaStyle: { color, origin: 0 },
              emphasis: { disabled: true },
            }));
          })()
        : []),
      ...(rawInView.length
        ? [
            {
              id: "raw",
              type: "line" as const,
              data: rawInView,
              silent: true,
              showSymbol: false,
              sampling: "lttb" as const,
              z: 2,
              tooltip: { show: false },
              lineStyle: divergingRaw ? { width: 0 } : { color: domainColorAlpha(domain, dark, dark ? 0.4 : 0.32), width: 0.8 },
              emphasis: { disabled: true },
              // The latest single measurement, which the headline reports; the bold line is its running mean.
              markPoint: {
                silent: true,
                symbol: "circle",
                symbolSize: 8,
                itemStyle: { color: palette.surface, borderColor: lineColor, borderWidth: 2 },
                // On index charts the monthly value is the main reading, so it carries the label.
                label: divergingRaw
                  ? {
                      show: true,
                      position: "right" as const,
                      distance: 6,
                      formatter: () => formatTick(rawInView[rawInView.length - 1][1], decimals),
                      color: palette.ink,
                      fontSize: fontSize + 1,
                      fontWeight: 650,
                    }
                  : { show: false },
                data: [{ coord: rawInView[rawInView.length - 1] }],
              },
            },
          ]
        : []),
      ...(trendLine.length
        ? [
            {
              id: "trend",
              name: labels.trend,
              type: "line" as const,
              data: trendLine,
              silent: true,
              showSymbol: false,
              z: 1,
              tooltip: { show: false },
              lineStyle: { color: palette.trend, width: 1.2, type: [5, 4] as number[] },
              emphasis: { disabled: true },
            },
          ]
        : []),
      {
        id: "signal",
        name: labels.trend,
        type: "line",
        data: data.points,
        showSymbol: showSymbols,
        symbol: "circle",
        symbolSize: 5,
        z: 3,
        lineStyle: { color: lineColor, width: divergingRaw ? 2.2 : 3, cap: "round", join: "round" },
        itemStyle: { color: lineColor },
        // Fades out below the line; under a running total of losses, which hangs from zero, it fades upwards.
        areaStyle: zeroArea
          ? { color: palette.signalArea, origin: 0 }
          : divergingRaw || showRaw
            ? undefined
            : { color: fade(palette.signalArea, inverse), origin: "start" as const },
        emphasis: { disabled: true },
        endLabel: {
          show: !divergingRaw,
          formatter: () => formatTick(lastPoint[1], decimals),
          color: palette.ink,
          fontSize: fontSize + 1,
          fontWeight: 650,
          distance: 8,
        },
        markPoint: {
          silent: true,
          symbol: "circle",
          symbolSize: 12,
          itemStyle: { color: lineColor, borderColor: "#fff", borderWidth: 2 },
          label: { show: false },
          data: [{ coord: lastPoint }],
        },
        markLine:
          zeroArea || divergingRaw || references.length
            ? {
                silent: true,
                symbol: ["none", "none"],
                label: { show: false },
                lineStyle: { color: palette.zero, type: "solid", width: 1 },
                data: [
                  ...(zeroArea || divergingRaw ? [{ yAxis: 0 }] : []),
                  // An index swings across its levels all the time, so there only the card's key names them.
                  ...referenceLines(references, palette, fontSize, !divergingRaw),
                ],
              }
            : undefined,
      },
    ],
  } as EChartsOption;
}

function buildAnnualBarsOption({
  data,
  range,
  unit,
  axisUnit,
  decimals,
  compact,
  dark,
  domain,
  references = [],
  partialLatest = false,
  signed = false,
  positiveIsWarm = false,
  formatNumber,
  labels,
}: TrendContextOptionArgs): EChartsOption {
  const palette = trendContextPalette(dark, domain);
  const fontSize = compact ? 12 : 13;
  const formatTick = (value: number, digits: number) => formatNumber(value, digits, signed && value > 0);
  const points = range === "recent" ? data.points.slice(-RECENT_YEARS) : data.points;
  const years = points.map(([time]) => String(new Date(time).getUTCFullYear()));
  const values = points.map(([, value]) => value);
  const allMeans = new Map(data.annual?.runningMean ?? []);
  const runningMean = new Map(years.filter((year) => allMeans.has(year)).map((year) => [year, allMeans.get(year) as number]));
  const visible = [...values, ...runningMean.values(), 0, ...references.map((reference) => reference.value)];
  const rawMin = Math.min(...visible);
  const rawMax = Math.max(...visible);
  const pad = Math.max((rawMax - rawMin) * 0.06, 1e-6);
  const scale = niceScale(values.every((value) => value >= 0) ? Math.max(0, rawMin - pad) : rawMin - pad, rawMax + pad);
  const lastIndex = values.length - 1;
  const isWarmSide = (value: number) => (positiveIsWarm ? value >= 0 : value < 0);
  // Long records in narrow panels need sparser year labels.
  const labelEvery = years.length <= 12 ? (compact ? 2 : 1) : years.length > 60 ? (compact ? 20 : 10) : compact ? 10 : 5;
  const muted = (text: string) => `<span style="color:${TOOLTIP_MUTED};font-weight:400">${text}</span>`;

  return {
    animation: false,
    textStyle: { fontFamily: CHART_FONT },
    aria: { enabled: true },
    // Room on the right for a provisional bar's "YTD" label.
    grid: { left: compact ? 50 : 62, right: partialLatest ? (compact ? 44 : 52) : compact ? 14 : 24, top: 30, bottom: 34 },
    tooltip: {
      ...glassTooltip(palette.zero),
      axisPointer: { type: "shadow" as const, shadowStyle: { color: palette.grid } },
      formatter: (params: unknown) => {
        const rows = Array.isArray(params) ? (params as Array<{ dataIndex?: number; seriesId?: string }>) : [];
        const index = rows.find((entry) => entry.seriesId === "bars")?.dataIndex;
        if (index == null) return "";
        const value = values[index];
        const mean = runningMean.get(years[index]);
        const extra = labels.tooltipExtra(points[index][0], value);
        const partial = partialLatest && index === lastIndex && labels.partial ? ` ${muted(labels.partial)}` : "";
        return (
          `<b>${years[index]}</b>${partial}<br/>` +
          `<span style="display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px;background:${isWarmSide(value) ? palette.loss : palette.gain}"></span>` +
          `<b>${formatNumber(value, decimals, true)} ${unit}</b>` +
          (mean != null ? `<br/>${muted(`${labels.runningMean}: ${formatNumber(mean, decimals, true)} ${unit}`)}` : "") +
          (extra ? `<br/>${muted(extra)}` : "")
        );
      },
    },
    xAxis: {
      type: "category",
      data: years,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: palette.ink2, fontSize, hideOverlap: true, interval: (index: number) => Number(years[index]) % labelEvery === 0 },
    },
    yAxis: {
      type: "value",
      min: scale.min,
      max: scale.max,
      interval: scale.step,
      name: axisUnit ?? unit,
      nameLocation: "end",
      nameGap: 14,
      nameTextStyle: { color: palette.ink2, fontSize, align: "right", padding: [0, 6, 0, 0] },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: palette.ink2, fontSize, formatter: (value: number) => formatTick(value, scale.decimals) },
      splitLine: { lineStyle: { color: palette.grid, width: 1 } },
    },
    series: [
      {
        id: "bars",
        name: unit,
        type: "bar",
        barCategoryGap: "22%",
        z: 2,
        data: values.map((value, index) => {
          const color = isWarmSide(value) ? palette.loss : palette.gain;
          const provisional = partialLatest && index === lastIndex;
          return {
          value,
          itemStyle: {
            color: provisional ? domainColorAlpha(isWarmSide(value) ? "temperature" : "ocean", dark, 0.28) : color,
            opacity: index === lastIndex ? 1 : 0.6,
            borderRadius: value < 0 ? [0, 0, 4, 4] : [4, 4, 0, 0],
            ...(provisional ? { borderColor: color, borderWidth: 1.5, borderType: "dashed" as const } : {}),
          },
          label:
            index === lastIndex
              ? {
                  show: true,
                  position: value < 0 ? "bottom" : "top",
                  formatter: () => `${formatNumber(value, decimals, true)}${provisional && labels.partial ? ` ${labels.partial}` : ""}`,
                  color: palette.ink,
                  fontSize: fontSize + 1,
                  fontWeight: 650,
                  ...labelHalo(palette.surface),
                }
              : undefined,
          };
        }),
        emphasis: { disabled: true },
        markLine: {
          silent: true,
          symbol: ["none", "none"],
          label: { show: false },
          lineStyle: { color: palette.zero, type: "solid", width: 1 },
          data: [{ yAxis: 0 }, ...referenceLines(references, palette, fontSize)],
        },
      },
      {
        id: "running-mean",
        name: labels.runningMean,
        type: "line",
        data: years.map((year) => runningMean.get(year) ?? null),
        showSymbol: false,
        connectNulls: false,
        z: 3,
        lineStyle: { color: palette.context, width: 2.6, cap: "round", join: "round" },
        itemStyle: { color: palette.context },
        emphasis: { disabled: true },
        tooltip: { show: false },
      },
    ],
  } as EChartsOption;
}

/** Years to name along a time axis: round ones, at most `most` of them. */
export function yearTicks(from: number, to: number, most: number): number[] {
  const [first, last] = [from, to].map((time) => new Date(time).getUTCFullYear());
  const step = [1, 2, 5, 10, 20, 50].find((years) => (last - first) / years <= most) ?? 100;
  const ticks: number[] = [];
  for (let year = Math.ceil(first / step) * step; year <= last; year += step) {
    const time = Date.UTC(year, 0, 1);
    if (time >= from && time <= to) ticks.push(time);
  }
  return ticks;
}

/**
 * Long-term warming level at the latest date, Copernicus-style: a straight-line
 * fit through the last `windowYears` of values, read off at the latest point.
 * That equals the mean of a window centred on today whose future half follows
 * the recent trend. Returns null without enough of the window covered.
 */
export function trendLevelAtLatest(
  points: DailyPoint[],
  windowYears: number,
  minFraction = 0.9
): { value: number; date: string; ratePerDecade: number } | null {
  const yearMs = 365.25 * 86_400_000;
  const series = points
    .map((point) => [toTime(point.date), point.value, point.date] as const)
    .filter(([time, value]) => Number.isFinite(time) && Number.isFinite(value))
    .sort((a, b) => a[0] - b[0]);
  const latest = series[series.length - 1];
  if (!latest) return null;
  const window = series.filter(([time]) => time > latest[0] - windowYears * yearMs);
  if (window.length < windowYears * 365.25 * minFraction) return null;

  // Years before the latest date, so the intercept is the level today.
  const xs = window.map(([time]) => (time - latest[0]) / yearMs);
  const meanX = xs.reduce((sum, x) => sum + x, 0) / xs.length;
  const meanY = window.reduce((sum, [, value]) => sum + value, 0) / window.length;
  let covariance = 0;
  let variance = 0;
  window.forEach(([, value], index) => {
    covariance += (xs[index] - meanX) * (value - meanY);
    variance += (xs[index] - meanX) ** 2;
  });
  if (!(variance > 0)) return null;
  const slope = covariance / variance;
  return { value: meanY - slope * meanX, date: latest[2], ratePerDecade: slope * 10 };
}
