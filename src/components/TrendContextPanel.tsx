import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { formatChancePercent } from "../domain/format";
import type { Language } from "../domain/model";
import { buildTrendContextOption, trendContextPalette, type TrendContextData, type TrendContextRange } from "../charts/trendContext";
import { divergingColors, type ChartDomain } from "../theme/domainColors";
import { EChartsPanel } from "./EChartsPanel";

type FreshnessTone = "fresh" | "warning" | "stale";

/**
 * What the series measures, which decides the headline chips:
 * - rise: a running total that grows (sea level, ocean heat)
 * - loss: cumulative mass lost since the record began (ice sheets)
 * - imbalance: a rate around zero shown as a 12-month mean (energy imbalance)
 * - annual: yearly balances where negative is a loss (glaciers)
 * - warming-daily: daily global warming above pre-industrial, shown as a
 *   365-day mean over the faint daily values, against the 1.5 °C and 2 °C levels
 * - warming-annual: annual global warming above pre-industrial, the current
 *   year drawn as provisional (year to date)
 * - warming-estimate: the same record with the current year replaced by its
 *   projected annual mean and likely range (Projections page)
 * - concentration: a greenhouse gas, its 12-month mean over the measurements,
 *   compared with the pre-industrial level
 * - aggi: NOAA's Annual Greenhouse Gas Index (1990 = 1)
 * - solar: incoming solar energy, its 11-year mean over the monthly values
 * - index: a climate variability index (ONI, SOI, NAO, AO, PNA), monthly
 *   values shaded by sign with a 12-month mean
 */
export type TrendContextVariant =
  | "rise"
  | "loss"
  | "imbalance"
  | "annual"
  | "warming-daily"
  | "warming-annual"
  | "warming-estimate"
  | "concentration"
  | "aggi"
  | "solar"
  | "index";

/** Satellite-era start for the solar trend. */
const SOLAR_TREND_START_YEAR = 1980;
const SOLAR_CYCLE_YEARS = 11;

const WARMING_LEVELS = [1.5, 2];

/** Roughly 362 Gt of ice raises global mean sea level by 1 mm. */
const GT_PER_MM_SEA_LEVEL = 362;

interface TrendContextPanelProps {
  title: string;
  subtitle?: string;
  /** Element id for page navigation. */
  anchorId?: string;
  data: TrendContextData;
  variant: TrendContextVariant;
  /** Topic colour of the line (bars are sign-coded). */
  domain: ChartDomain;
  unit: string;
  axisUnit?: string;
  decimals: number;
  language: Language;
  compact: boolean;
  dark: boolean;
  ready: boolean;
  /** Imbalance only: the reference period mean the latest value is compared with. */
  baseline?: { label: string; mean: number | null };
  /** Warming variants: the reference period the anomalies are measured from, e.g. "1850–1900". */
  referenceLabel?: string;
  /** Warming-annual only: the latest year is still in progress. */
  partialLatest?: boolean;
  /** Concentration only: the pre-industrial (1750) level, in the same unit. */
  preindustrial?: number;
  /**
   * Index only: whether negative values are the warm side (SOI), the
   * meaning of each sign for the legend, the current phase, and guide levels.
   */
  index?: {
    invert: boolean;
    warmLabel: string;
    coolLabel: string;
    phase: { text: string; tone: "warm" | "cool" | "neutral" };
    thresholds?: Array<{ value: number; label: string }>;
  };
  /**
   * Warming-estimate only: the current year's projected annual mean (the
   * latest point), its 15th–85th percentile range, the chances behind it and
   * the year-to-date mean it starts from.
   */
  estimate?: {
    low: number;
    high: number;
    yearToDate: number | null;
    probabilityAbove: number;
    probabilityRecord: number;
    analogCount: number;
    signal?: string | null;
    /**
     * The record race in plain arithmetic, shown instead of the analog record
     * chance: what the rest of the year must average to beat the record.
     */
    recordRace?: { requiredAverage: number; remainingDays: number; verdict: "likely" | "close" | "unlikely" } | null;
  };
  freshnessLabel?: string;
  freshnessTone?: FreshnessTone;
  expandLabel?: string;
  collapseLabel?: string;
}

function englishOrdinal(value: number): string {
  const tens = value % 100;
  if (tens >= 11 && tens <= 13) return `${value}th`;
  return `${value}${["th", "st", "nd", "rd"][value % 10] ?? "th"}`;
}

const COPY = {
  en: {
    all: "All",
    recent: "Last 10 years",
    rangeGroup: "Time range",
    trendSince: (year: number) => `Linear trend since ${year}`,
    monthlyMean: "12-month mean",
    loss: "Loss",
    gain: "Gain",
    runningMean: "10-year average",
    sinceStart: (change: string, year: number) => `${change} since ${year}`,
    recentRate: (recent: string, full: string, rateUnit: string) => `Last 10 years: ${recent} ${rateUnit} · whole record ${full}`,
    perYear: (unit: string) => `${unit}/yr`,
    lossRate: (recent: string, full: string, year: number) => `Losing ${recent} Gt/yr over the last 10 years · ${full} Gt/yr since ${year}`,
    seaLevel: (mm: string) => `≈ ${mm} mm of global sea level rise`,
    seaLevelShort: (mm: string) => `≈ ${mm} mm of sea level`,
    cumulativeSince: (year: number) => `cumulative since ${year}`,
    baselineRatio: (ratio: string, label: string) => `${ratio}× the ${label} average`,
    decadeTrend: (value: string, unit: string) => `Trend: ${value} ${unit} per decade`,
    monthlyValue: (value: string, unit: string) => `Monthly value: ${value} ${unit}`,
    meanTo: (period: string) => `12-month mean · ${period}`,
    rankNegative: (rank: number, total: number) => `${englishOrdinal(rank)} most negative year of ${total}`,
    gainYear: (year: number) => `Mass gain in ${year}`,
    lossYears: (count: number, total: number) => `Losses in ${count} of the last ${total} years`,
    cumulative: (value: string, year: number) => `Cumulative since ${year}: ${value}`,
    vsReference: (label: string) => `vs ${label}`,
    dailyValues: "Daily values",
    mean365: "365-day mean",
    warmingLevels: "1.5 °C and 2 °C levels",
    mean365Chip: (value: string) => `365-day mean: ${value}`,
    daysAbove: (count: number, level: string, year: number) => `${count} ${count === 1 ? "day" : "days"} at or above ${level} in ${year}`,
    warmestDay: (value: string, date: string) => `Warmest day on record: ${value}, ${date}`,
    dailyValue: (value: string) => `Daily value: ${value}`,
    yearToDate: "year to date",
    partial: "YTD",
    annualMean: "Annual mean",
    recordYear: (year: number, value: string) => `Warmest year on record: ${year}, ${value}`,
    yearRank: (year: number, value: string, rank: number) =>
      `${year}: ${value} · ${rank === 1 ? "warmest year on record" : `${englishOrdinal(rank)} warmest year`}`,
    recentTop: (count: number) => `${count} of the 10 warmest years were in the last decade`,
    dailyValue2: "daily value",
    latestDay: "Latest day",
    latestMeasurement: "latest measurement",
    measurements: "Measurements",
    abovePreindustrial: (pct: string, level: string) => `${pct}% above pre-industrial (${level})`,
    pastYear: (value: string) => `${value} over the past year`,
    tenYearRate: (value: string) => `10-year average: ${value}/yr`,
    aggiAbove1990: (pct: string) => `${pct}% more warming influence than in 1990`,
    aggiReference: "1990 = 1",
    aggiIndex: "Index",
    solarMean: "11-year mean",
    solarMeanChip: (value: string) => `11-year mean: ${value}`,
    solarTrend: (value: string, year: number) => `Trend since ${year}: ${value} per decade`,
    solarSwing: (value: string, pct: string) => `Solar-cycle swing: ${value} (${pct}%)`,
    monthlyValueLabel: "monthly value",
    sameSign: (count: number, positive: boolean) => `${positive ? "Positive" : "Negative"} in ${count} of the last 12 months`,
    highestSince: (date: string) => `Highest since ${date}`,
    lowestSince: (date: string) => `Lowest since ${date}`,
    highestOnRecord: "Highest on record",
    lowestOnRecord: "Lowest on record",
    projectedMean: "projected annual mean",
    estimateShort: "est.",
    estimateKey: (year: number) => `${year} estimate, 15th–85th percentile range`,
    likelyRange: (range: string) => `Likely range ${range} (15th–85th percentile)`,
    chanceAbove: (pct: string, level: string) => `${pct} chance of a year above ${level}`,
    chanceRecord: (pct: string, year: number, value: string) => `${pct} chance of beating the record (${year}, ${value})`,
    recordRace: (year: number, value: string, days: number, needed: string, verdict: "likely" | "close" | "unlikely") =>
      `Record (${year}, ${value}) needs ${needed} over the last ${days} days: ${verdict === "likely" ? "likely at the current pace" : verdict === "unlikely" ? "unlikely at the current pace" : "too close to call"}`,
    soFarThisYear: (value: string) => `So far this year: ${value}`,
    analogs: (count: number) => `From ${count} weighted analog years`,
    estimateTooltip: (range: string, ytd: string | null) => `Likely range ${range}${ytd ? ` · so far ${ytd}` : ""}`,
  },
  hu: {
    all: "Teljes",
    recent: "Utolsó 10 év",
    rangeGroup: "Időtartomány",
    trendSince: (year: number) => `Lineáris trend ${year} óta`,
    monthlyMean: "12 havi átlag",
    loss: "Veszteség",
    gain: "Gyarapodás",
    runningMean: "10 éves átlag",
    sinceStart: (change: string, year: number) => `${change} ${year} óta`,
    recentRate: (recent: string, full: string, rateUnit: string) => `Utolsó 10 év: ${recent} ${rateUnit} · teljes időszak ${full}`,
    perYear: (unit: string) => `${unit}/év`,
    lossRate: (recent: string, full: string, year: number) => `Az utolsó 10 évben évi ${recent} Gt veszteség · ${year} óta évi ${full} Gt`,
    seaLevel: (mm: string) => `≈ ${mm} mm globális tengerszint-emelkedés`,
    seaLevelShort: (mm: string) => `≈ ${mm} mm tengerszint`,
    cumulativeSince: (year: number) => `${year} óta összesen`,
    baselineRatio: (ratio: string, label: string) => `a ${label}-es átlag ${ratio}-szerese`,
    decadeTrend: (value: string, unit: string) => `Trend: ${value} ${unit} évtizedenként`,
    monthlyValue: (value: string, unit: string) => `Havi érték: ${value} ${unit}`,
    meanTo: (period: string) => `12 havi átlag · ${period}`,
    rankNegative: (rank: number, total: number) => `${total} év közül a ${rank}. legnegatívabb`,
    gainYear: (year: number) => `${year}: tömeggyarapodás`,
    lossYears: (count: number, total: number) => `Az utolsó ${total} évből ${count}-ben veszteség`,
    cumulative: (value: string, year: number) => `Összesen ${year} óta: ${value}`,
    // "1850" is read "ezernyolcszázötven", so the article is "az".
    vsReference: (label: string) => `${/^1/.test(label) ? "az" : "a"} ${label}-as szinthez képest`,
    dailyValues: "Napi értékek",
    mean365: "365 napos átlag",
    warmingLevels: "1,5 °C-os és 2 °C-os szint",
    mean365Chip: (value: string) => `365 napos átlag: ${value}`,
    daysAbove: (count: number, level: string, year: number) => `${year}: ${count} nap legalább ${level}`,
    warmestDay: (value: string, date: string) => `Rekordmeleg nap: ${value}, ${date}`,
    dailyValue: (value: string) => `Napi érték: ${value}`,
    yearToDate: "év eleje óta",
    partial: "eddig",
    annualMean: "Éves átlag",
    recordYear: (year: number, value: string) => `Rekordmeleg év: ${year}, ${value}`,
    yearRank: (year: number, value: string, rank: number) =>
      `${year}: ${value} · ${rank === 1 ? "a legmelegebb év" : `${rank}. legmelegebb év`}`,
    recentTop: (count: number) => `A 10 legmelegebb évből ${count} az utolsó évtizedben volt`,
    dailyValue2: "napi érték",
    latestDay: "Legutóbbi nap",
    latestMeasurement: "legutóbbi mérés",
    measurements: "Mérések",
    abovePreindustrial: (pct: string, level: string) => `${pct}%-kal az iparosodás előtti szint (${level}) felett`,
    pastYear: (value: string) => `${value} az elmúlt évben`,
    tenYearRate: (value: string) => `10 éves átlag: ${value}/év`,
    aggiAbove1990: (pct: string) => `${pct}%-kal nagyobb melegítő hatás, mint 1990-ben`,
    aggiReference: "1990 = 1",
    aggiIndex: "Index",
    solarMean: "11 éves átlag",
    solarMeanChip: (value: string) => `11 éves átlag: ${value}`,
    solarTrend: (value: string, year: number) => `Trend ${year} óta: ${value} évtizedenként`,
    solarSwing: (value: string, pct: string) => `Napciklus-ingadozás: ${value} (${pct}%)`,
    monthlyValueLabel: "havi érték",
    sameSign: (count: number, positive: boolean) => `Az utolsó 12 hónapból ${count} ${positive ? "pozitív" : "negatív"}`,
    highestSince: (date: string) => `${date} óta a legmagasabb`,
    lowestSince: (date: string) => `${date} óta a legalacsonyabb`,
    highestOnRecord: "Rekordmagas",
    lowestOnRecord: "Rekordalacsony",
    projectedMean: "várható éves átlag",
    estimateShort: "becsl.",
    estimateKey: (year: number) => `${year}: becslés, 15–85. percentilis tartomány`,
    likelyRange: (range: string) => `Valószínű tartomány: ${range} (15–85. percentilis)`,
    chanceAbove: (pct: string, level: string) => `${pct} esély, hogy az év ${level} feletti lesz`,
    chanceRecord: (pct: string, year: number, value: string) => `${pct} esély új rekordra (${year}: ${value})`,
    recordRace: (year: number, value: string, days: number, needed: string, verdict: "likely" | "close" | "unlikely") =>
      `Rekord (${year}: ${value}): az utolsó ${days} nap átlagának ${needed} kell; ${verdict === "likely" ? "a mostani ütemben valószínű" : verdict === "unlikely" ? "a mostani ütemben nem valószínű" : "szoros verseny"}`,
    soFarThisYear: (value: string) => `Eddig az idén: ${value}`,
    analogs: (count: number) => `${count} súlyozott analóg év alapján`,
    estimateTooltip: (range: string, ytd: string | null) => `Valószínű tartomány: ${range}${ytd ? ` · eddig ${ytd}` : ""}`,
  },
} as const;

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const monthYearFormats = {
  en: new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }),
  hu: new Intl.DateTimeFormat("hu-HU", { month: "long", year: "numeric", timeZone: "UTC" }),
};
const fullDateFormats = {
  en: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }),
  hu: new Intl.DateTimeFormat("hu-HU", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }),
};
const shortMonthYearFormats = {
  en: new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }),
  hu: new Intl.DateTimeFormat("hu-HU", { month: "short", year: "numeric", timeZone: "UTC" }),
};

const numberFormats = new Map<string, Intl.NumberFormat>();
function numberFormat(language: Language, decimals: number): Intl.NumberFormat {
  const key = `${language}:${decimals}`;
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(language === "hu" ? "hu-HU" : "en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    numberFormats.set(key, format);
  }
  return format;
}

export function TrendContextPanel({
  title,
  subtitle,
  anchorId,
  data,
  variant,
  domain,
  unit,
  axisUnit,
  decimals,
  language,
  compact,
  dark,
  ready,
  baseline,
  referenceLabel = "",
  partialLatest = false,
  preindustrial,
  index,
  estimate,
  freshnessLabel,
  freshnessTone,
  expandLabel,
  collapseLabel,
}: TrendContextPanelProps) {
  const [range, setRange] = useState<TrendContextRange>("all");
  const copy = COPY[language];
  const isLine = data.kind === "line";
  const startYear = new Date(data.first.time).getUTCFullYear();
  const palette = trendContextPalette(dark, domain);

  const formatNumber = (value: number, digits: number, signed = false) => {
    const formatted = numberFormat(language, digits).format(Math.abs(value));
    if (value < 0 && Number(formatted.replace(/[^\d]/g, "")) !== 0) return `−${formatted}`;
    return signed ? `+${formatted}` : formatted;
  };
  const seaLevelMm = (gigatonnes: number) => formatNumber(gigatonnes / GT_PER_MM_SEA_LEVEL, 1);
  const signedValueOf = (value: number) => `${formatNumber(value, decimals, value > 0)} ${unit}`;
  const warming = variant === "warming-daily" || variant === "warming-annual" || variant === "warming-estimate";
  const isEstimate = variant === "warming-estimate" && estimate != null;
  const formatRange = (low: number, high: number) => `${formatNumber(low, decimals, low > 0)}–${formatNumber(high, decimals)} ${unit}`;
  const levelLabel = (level: number) => `${formatNumber(level, Number.isInteger(level) ? 0 : 1)} °C`;
  const references = warming
    ? WARMING_LEVELS.map((level) => ({ value: level, label: levelLabel(level) }))
    : variant === "aggi"
      ? [{ value: 1, label: copy.aggiReference }]
      : variant === "index"
        ? index?.thresholds
        : undefined;
  // These charts draw a running mean over the faint measurements.
  const meanOverRaw = variant === "warming-daily" || variant === "concentration" || variant === "solar" || variant === "index";

  const option = useMemo(
    () =>
      buildTrendContextOption({
        data,
        range,
        unit,
        axisUnit,
        decimals,
        compact,
        dark,
        domain,
        inverse: variant === "loss",
        zeroArea: variant === "imbalance",
        // Forcing charts state their rates in chips; a straight fit through an
        // accelerating (gases) or cyclic (solar) record would mislead.
        showTrend: isLine && !warming && variant !== "concentration" && variant !== "aggi" && variant !== "solar",
        showRaw: meanOverRaw,
        showSymbols: variant === "aggi",
        divergingRaw: variant === "index" ? { invert: index?.invert ?? false } : undefined,
        references,
        partialLatest: (variant === "warming-annual" && partialLatest) || isEstimate,
        estimate: isEstimate ? { low: estimate.low, high: estimate.high } : undefined,
        signed: warming || variant === "index",
        positiveIsWarm: warming,
        formatNumber,
        formatTooltipDate: (time) =>
          variant === "aggi"
            ? String(new Date(time).getUTCFullYear())
            : (variant === "warming-daily" || variant === "concentration" ? fullDateFormats : shortMonthYearFormats)[language].format(new Date(time)),
        labels: {
          trend:
            variant === "index"
              ? copy.monthlyMean
              : variant === "warming-daily"
              ? copy.mean365
              : variant === "concentration"
                ? copy.monthlyMean
                : variant === "solar"
                  ? copy.solarMean
                  : copy.trendSince(startYear),
          runningMean: copy.runningMean,
          partial: isEstimate ? copy.estimateShort : copy.partial,
          tooltipExtra: (time, value) => {
            if (isEstimate && time === data.latest.time) {
              return copy.estimateTooltip(
                formatRange(estimate.low, estimate.high),
                estimate.yearToDate == null ? null : signedValueOf(estimate.yearToDate)
              );
            }
            if (variant === "warming-daily") {
              const raw = data.raw?.get(time);
              return raw == null ? null : copy.dailyValue(`${formatNumber(raw, decimals, raw > 0)} ${unit}`);
            }
            if (variant === "concentration" || variant === "solar") {
              const raw = data.raw?.get(time);
              return raw == null ? null : `${copy.measurements}: ${formatNumber(raw, decimals)} ${unit}`;
            }
            if (variant === "rise") return copy.sinceStart(`${formatNumber(value - data.first.value, decimals, true)} ${unit}`, startYear);
            if (variant === "loss") return copy.seaLevelShort(seaLevelMm(value));
            if (variant === "imbalance") {
              const raw = data.raw?.get(time);
              return raw == null ? null : copy.monthlyValue(formatNumber(raw, decimals, true), unit);
            }
            return null;
          },
        },
      }),
    // formatNumber, copy and the tooltip text derive from language.
    [data, range, unit, axisUnit, decimals, compact, dark, domain, variant, isLine, language, startYear, partialLatest, meanOverRaw, index?.invert, index?.thresholds, estimate]
  );

  const latest = data.latest;
  const latestYear = Number(latest.date.slice(0, 4));
  const latestPeriod = monthYearFormats[language].format(new Date(latest.time));
  const signedValue = (value: number, digits = decimals) => `${formatNumber(value, digits, value > 0)} ${unit}`;
  // The daily warming headline is the latest day itself; the line is its 365-day mean.
  const latestRaw = meanOverRaw ? data.rawSeries?.[data.rawSeries.length - 1] ?? null : null;
  const headlineValue = latestRaw ? latestRaw[1] : latest.value;
  // Daily measurements (CO₂) get a full date; monthly ones a month and year.
  const rawTail = data.rawSeries?.slice(-2) ?? [];
  const rawIsDaily = rawTail.length === 2 && rawTail[1][0] - rawTail[0][0] < 20 * 86_400_000;
  const kicker = (() => {
    const rawDate = new Date(latestRaw?.[0] ?? latest.time);
    switch (variant) {
      case "warming-daily":
        return `${fullDateFormats[language].format(rawDate)} · ${copy.dailyValue2} · ${copy.vsReference(referenceLabel)}`;
      case "warming-annual":
        return `${latestYear}${partialLatest ? ` · ${copy.yearToDate}` : ""} · ${copy.vsReference(referenceLabel)}`;
      case "warming-estimate":
        return `${latestYear} · ${copy.projectedMean} · ${copy.vsReference(referenceLabel)}`;
      case "index":
        return `${monthYearFormats[language].format(rawDate)} · ${copy.monthlyValueLabel}`;
      case "concentration":
      case "solar":
        return `${(rawIsDaily ? fullDateFormats : monthYearFormats)[language].format(rawDate)} · ${copy.latestMeasurement}`;
      case "aggi":
      case "annual":
        return String(latestYear);
      case "imbalance":
        return copy.meanTo(latestPeriod);
      case "loss":
        return `${latestPeriod} · ${copy.cumulativeSince(startYear)}`;
      default:
        return latestPeriod;
    }
  })();

  const rateUnit = copy.perYear(unit);
  const chips: Array<{ text: string; alert?: boolean }> = [];
  if (variant === "rise") {
    chips.push({ text: copy.sinceStart(`${formatNumber(latest.value - data.first.value, decimals, true)} ${unit}`, startYear), alert: true });
    if (data.recentRatePerYear != null && data.fullRatePerYear != null) {
      chips.push({ text: copy.recentRate(formatNumber(data.recentRatePerYear, decimals, true), formatNumber(data.fullRatePerYear, decimals, true), rateUnit) });
    }
  } else if (variant === "loss") {
    chips.push({ text: copy.seaLevel(seaLevelMm(latest.value)), alert: true });
    if (data.recentRatePerYear != null && data.fullRatePerYear != null) {
      chips.push({ text: copy.lossRate(formatNumber(data.recentRatePerYear, 0), formatNumber(data.fullRatePerYear, 0), startYear) });
    }
  } else if (variant === "imbalance") {
    if (baseline?.mean && baseline.mean > 0) {
      chips.push({ text: copy.baselineRatio(formatNumber(latest.value / baseline.mean, 1), baseline.label), alert: latest.value > baseline.mean });
    }
    if (data.fullRatePerYear != null) chips.push({ text: copy.decadeTrend(formatNumber(data.fullRatePerYear * 10, decimals, true), unit) });
  } else if (variant === "warming-daily") {
    chips.push({ text: copy.mean365Chip(signedValue(latest.value)), alert: latest.value >= WARMING_LEVELS[0] });
    if (latestRaw && data.rawSeries) {
      const year = new Date(latestRaw[0]).getUTCFullYear();
      const daysAbove = data.rawSeries.filter(([time, value]) => new Date(time).getUTCFullYear() === year && value >= WARMING_LEVELS[0]).length;
      chips.push({ text: copy.daysAbove(daysAbove, levelLabel(WARMING_LEVELS[0]), year) });
      const warmest = data.rawSeries.reduce((best, entry) => (entry[1] > best[1] ? entry : best), data.rawSeries[0]);
      chips.push({ text: copy.warmestDay(signedValue(warmest[1]), fullDateFormats[language].format(new Date(warmest[0]))) });
    }
  } else if (variant === "concentration") {
    if (preindustrial) {
      chips.push({
        text: copy.abovePreindustrial(formatNumber((latest.value / preindustrial - 1) * 100, 0), `${formatNumber(preindustrial, 0)} ${unit}`),
        alert: true,
      });
    }
    // Compare with the mean as close to exactly one year earlier as the record allows.
    const target = latest.time - 365.25 * 86_400_000;
    const yearAgo = data.points.reduce<[number, number] | null>(
      (best, point) => (Math.abs(point[0] - target) < Math.abs((best?.[0] ?? Infinity) - target) ? point : best),
      null
    );
    if (yearAgo && Math.abs(yearAgo[0] - target) <= 31 * 86_400_000) chips.push({ text: copy.pastYear(`${formatNumber(latest.value - yearAgo[1], decimals, latest.value > yearAgo[1])} ${unit}`) });
    if (data.recentRatePerYear != null) chips.push({ text: copy.tenYearRate(`${formatNumber(data.recentRatePerYear, decimals, data.recentRatePerYear > 0)} ${unit}`) });
  } else if (variant === "aggi") {
    chips.push({ text: copy.aggiAbove1990(formatNumber((latest.value - 1) * 100, 0)), alert: latest.value > 1 });
    const previous = data.points[data.points.length - 2];
    if (previous) chips.push({ text: copy.pastYear(formatNumber(latest.value - previous[1], decimals, latest.value > previous[1])) });
  } else if (variant === "solar") {
    chips.push({ text: copy.solarMeanChip(`${formatNumber(latest.value, decimals)} ${unit}`) });
    const raw = data.rawSeries ?? [];
    const yearMs = 365.25 * 86_400_000;
    const satellite = raw.filter(([time]) => new Date(time).getUTCFullYear() >= SOLAR_TREND_START_YEAR);
    if (satellite.length > 24) {
      const meanX = satellite.reduce((sum, [time]) => sum + time, 0) / satellite.length;
      const meanY = satellite.reduce((sum, [, value]) => sum + value, 0) / satellite.length;
      const slope =
        satellite.reduce((sum, [time, value]) => sum + (time - meanX) * (value - meanY), 0) /
        satellite.reduce((sum, [time]) => sum + (time - meanX) ** 2, 0);
      const perDecade = slope * yearMs * 10;
      chips.push({ text: copy.solarTrend(`${formatNumber(perDecade, decimals, perDecade > 0)} ${unit}`, SOLAR_TREND_START_YEAR) });
    }
    const cycle = raw.filter(([time]) => time >= (raw[raw.length - 1]?.[0] ?? 0) - SOLAR_CYCLE_YEARS * yearMs).map(([, value]) => value);
    if (cycle.length) {
      const swing = Math.max(...cycle) - Math.min(...cycle);
      chips.push({ text: copy.solarSwing(`${formatNumber(swing, decimals)} ${unit}`, formatNumber((swing / latest.value) * 100, 2)) });
    }
  } else if (variant === "index" && index && data.rawSeries?.length) {
    const raw = data.rawSeries;
    const [, latestValue] = raw[raw.length - 1];
    chips.push({ text: index.phase.text, alert: index.phase.tone === "warm" });
    const positive = latestValue >= 0;
    const lastYear = raw.slice(-12).filter(([, value]) => (positive ? value >= 0 : value < 0)).length;
    chips.push({ text: copy.sameSign(lastYear, positive) });
    // How far back to find a value at least this extreme on the same side.
    const previous = raw.slice(0, -1);
    const match = [...previous].reverse().find(([, value]) => (positive ? value >= latestValue : value <= latestValue));
    chips.push({
      text: match
        ? (positive ? copy.highestSince : copy.lowestSince)(shortMonthYearFormats[language].format(new Date(match[0])))
        : positive
          ? copy.highestOnRecord
          : copy.lowestOnRecord,
    });
  } else if (isEstimate) {
    const complete = data.points.slice(0, -1);
    const record = complete.reduce<[number, number] | null>((best, point) => (!best || point[1] > best[1] ? point : best), null);
    const percent = (value: number) => formatChancePercent(value, language);
    chips.push({ text: copy.likelyRange(formatRange(estimate.low, estimate.high)) });
    chips.push({ text: copy.chanceAbove(percent(estimate.probabilityAbove), levelLabel(WARMING_LEVELS[0])), alert: estimate.probabilityAbove >= 0.5 });
    if (record && estimate.recordRace) {
      const race = estimate.recordRace;
      chips.push({
        text: copy.recordRace(new Date(record[0]).getUTCFullYear(), signedValue(record[1]), race.remainingDays, signedValue(race.requiredAverage), race.verdict),
        alert: race.verdict !== "unlikely",
      });
    } else if (record) {
      chips.push({
        text: copy.chanceRecord(percent(estimate.probabilityRecord), new Date(record[0]).getUTCFullYear(), signedValue(record[1])),
        alert: estimate.probabilityRecord >= 0.5,
      });
    }
    if (estimate.yearToDate != null) chips.push({ text: copy.soFarThisYear(signedValue(estimate.yearToDate)) });
    chips.push({ text: copy.analogs(estimate.analogCount) });
    if (estimate.signal) chips.push({ text: estimate.signal });
  } else if (variant === "warming-annual") {
    // Rank complete years only; a year in progress isn't comparable yet.
    const complete = (partialLatest ? data.points.slice(0, -1) : data.points).map(([time, value]) => ({ year: new Date(time).getUTCFullYear(), value }));
    const ranked = [...complete].sort((a, b) => b.value - a.value);
    const lastComplete = complete[complete.length - 1];
    if (ranked.length && lastComplete) {
      const record = ranked[0];
      if (record.year !== lastComplete.year) chips.push({ text: copy.recordYear(record.year, signedValue(record.value)) });
      chips.push({
        text: copy.yearRank(lastComplete.year, signedValue(lastComplete.value), ranked.indexOf(lastComplete) + 1),
        alert: ranked.indexOf(lastComplete) === 0,
      });
      const recentInTop = ranked.slice(0, 10).filter((entry) => entry.year > lastComplete.year - 10).length;
      chips.push({ text: copy.recentTop(recentInTop), alert: recentInTop >= 8 });
    }
  } else if (data.annual) {
    const annual = data.annual;
    chips.push(
      latest.value < 0
        ? { text: copy.rankNegative(annual.rankOfLatest, annual.total), alert: annual.rankOfLatest <= 5 }
        : { text: copy.gainYear(latestYear) }
    );
    chips.push({ text: copy.lossYears(annual.lossYearsInRecent, annual.recentYearCount), alert: annual.lossYearsInRecent === annual.recentYearCount });
    chips.push({ text: copy.cumulative(`${formatNumber(annual.cumulative, decimals, true)} ${unit}`, startYear) });
  }

  const swatch = (style: CSSProperties) => <i style={style} aria-hidden="true" />;
  const dashedSwatch = swatch({ background: `repeating-linear-gradient(90deg, ${palette.trend} 0 5px, transparent 5px 8px)`, height: 2 });
  const rawSwatch = swatch({ background: palette.signalArea, boxShadow: `inset 0 0 0 1px ${palette.signal}`, height: 3 });
  // The hollow ring on the chart marks the latest measurement the headline reports.
  const latestSwatch = swatch({ width: 8, height: 8, borderRadius: "50%", background: "transparent", boxShadow: `inset 0 0 0 2px ${palette.signal}` });
  const legend: Array<{ key: string; icon: ReactNode; label: string }> = variant === "warming-daily"
    ? [
        { key: "mean", icon: swatch({ background: palette.signal, height: 3 }), label: copy.mean365 },
        { key: "daily", icon: rawSwatch, label: copy.dailyValues },
        { key: "latest", icon: latestSwatch, label: copy.latestDay },
        { key: "levels", icon: dashedSwatch, label: copy.warmingLevels },
      ]
    : variant === "concentration" || variant === "solar"
      ? [
          { key: "mean", icon: swatch({ background: palette.signal, height: 3 }), label: variant === "solar" ? copy.solarMean : copy.monthlyMean },
          { key: "raw", icon: rawSwatch, label: copy.measurements },
          { key: "latest", icon: latestSwatch, label: capitalize(copy.latestMeasurement) },
        ]
      : variant === "index" && index
        ? (() => {
            const { warm, cool } = divergingColors(dark);
            return [
              { key: "warm", icon: swatch({ background: warm }), label: index.warmLabel },
              { key: "cool", icon: swatch({ background: cool }), label: index.coolLabel },
              { key: "mean", icon: swatch({ background: palette.context, height: 3 }), label: copy.monthlyMean },
              ...(index.thresholds?.length ? [{ key: "levels", icon: dashedSwatch, label: index.thresholds.map((threshold) => threshold.label).join(" / ") }] : []),
            ];
          })()
      : variant === "aggi"
        ? [
            { key: "index", icon: swatch({ background: palette.signal, height: 3 }), label: copy.aggiIndex },
            { key: "ref", icon: dashedSwatch, label: copy.aggiReference },
          ]
    : isEstimate
      ? [
          { key: "year", icon: swatch({ background: palette.loss }), label: copy.annualMean },
          {
            key: "estimate",
            icon: swatch({ background: palette.signalArea, boxShadow: `inset 0 0 0 1.5px ${palette.loss}` }),
            label: copy.estimateKey(latestYear),
          },
          { key: "mean", icon: swatch({ background: palette.context, height: 3 }), label: copy.runningMean },
          { key: "levels", icon: dashedSwatch, label: copy.warmingLevels },
        ]
    : variant === "warming-annual"
      ? [
          { key: "year", icon: swatch({ background: palette.loss }), label: copy.annualMean },
          ...(partialLatest
            ? [{ key: "ytd", icon: swatch({ background: palette.signalArea, boxShadow: `inset 0 0 0 1.5px ${palette.loss}` }), label: copy.partial }]
            : []),
          { key: "mean", icon: swatch({ background: palette.context, height: 3 }), label: copy.runningMean },
          { key: "levels", icon: dashedSwatch, label: copy.warmingLevels },
        ]
      : isLine
    ? [
        ...(variant === "imbalance"
          ? [{ key: "mean", icon: swatch({ background: palette.signal, height: 3 }), label: copy.monthlyMean }]
          : []),
        {
          key: "trend",
          icon: swatch({ background: `repeating-linear-gradient(90deg, ${palette.trend} 0 5px, transparent 5px 8px)`, height: 2 }),
          label: copy.trendSince(startYear),
        },
      ]
    : [
        { key: "loss", icon: swatch({ background: palette.loss }), label: copy.loss },
        { key: "gain", icon: swatch({ background: palette.gain }), label: copy.gain },
        { key: "mean", icon: swatch({ background: palette.context, height: 3 }), label: copy.runningMean },
      ];

  // Alert chips take the topic colour, like the line (glacier bars report losses, so they stay red).
  const chipAccent =
    variant === "annual" || warming || variant === "index" ? "var(--domain-temperature)" : `var(--domain-${domain})`;
  const intro = (
    <div className="daily-context-intro" style={{ "--chip-accent": chipAccent } as CSSProperties}>
      <div className="daily-context-headline">
        <p className="daily-context-kicker">{ready ? kicker : " "}</p>
        <p className="daily-context-value">
          {ready ? (
            <>
              {formatNumber(headlineValue, decimals, (variant === "annual" || variant === "imbalance" || variant === "index" || warming) && headlineValue > 0)}
              <small>{unit}</small>
            </>
          ) : (
            <span className="value-loading-skeleton daily-context-value-loading" aria-hidden="true" />
          )}
        </p>
        {ready && chips.length ? (
          <div className="daily-context-chips">
            {chips.map((chip) => (
              <span key={chip.text} className={`daily-context-chip ${chip.alert ? "is-alert" : ""}`}>
                {chip.text}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <div className="daily-context-controls">
        {isLine || isEstimate ? (
          <div className="daily-context-range" role="group" aria-label={copy.rangeGroup}>
            {(["all", "recent"] as const).map((value) => (
              <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)}>
                {value === "all" ? copy.all : copy.recent}
              </button>
            ))}
          </div>
        ) : null}
        <div className="daily-context-legend">
          {legend.map((item) => (
            <span key={item.key} className="daily-context-normal-key trend-context-key">
              {item.icon}
              {item.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <EChartsPanel
      className="daily-context-panel trend-context-panel"
      title={title}
      subtitle={subtitle}
      anchorId={anchorId}
      intro={intro}
      option={option}
      expandLabel={expandLabel}
      collapseLabel={collapseLabel}
      freshnessLabel={freshnessLabel}
      freshnessTone={freshnessTone}
    />
  );
}
