import type { PathwaysData } from "../charts/pathways";
import type { DailyContextData } from "../charts/dailyContext";
import type { ClimateMetricSeries, DailyPoint, EnsoCondition, EnsoSeasonProbabilities, Language } from "../domain/model";
import type { SignalTopic } from "../components/SignalIcon";
import type { MapLayer } from "./mapScale";

export type Tone = "fresh" | "warning" | "stale";

export interface OverviewStamp {
  text: string;
  tone: Tone;
  /** Shown beside the date when the data is late. */
  warning: string | null;
}

export interface OverviewMap {
  urls: string[];
  alt: string;
  caption: string;
  baseline: string | null;
  product: string;
  scaleTicks: string[];
  stamp: OverviewStamp | null;
}

export interface OverviewReading {
  metric: ClimateMetricSeries;
  title: string;
  subtitle: string;
  value: string;
  unit: string;
  stamp: OverviewStamp;
  delta: string | null;
  topic: string;
}

export interface OverviewYearEnd {
  year: number;
  projected: number;
  recordYear: number;
  recordValue: number;
  remainingDays: number;
  totalDays: number;
  requiredAverage: number;
  latestMonth: number;
  latestMonthComplete: boolean;
  latestMonthMean: number;
  months: Array<{ month: number; value: number; needed: boolean }>;
  chanceAboveOnePointFive: string;
  verdict: string;
  heading: string;
}

export interface OverviewData {
  /** Parts that can already be shown while the long series are still loading. */
  early: { headline: boolean; summary: boolean; maps: boolean };
  headline: OverviewReading | null;
  isRecord: boolean;
  summary: {
    title: string;
    items: Array<{ key: string; title: string; detail: string; icon: SignalTopic }>;
    stamp: OverviewStamp | null;
    source: "openai" | "local" | null;
  };
  maps: Partial<Record<MapLayer, OverviewMap>>;
  regions: OverviewReading[];
  vitals: OverviewReading[];
  nino: { reading: OverviewReading; context: DailyContextData; note: string } | null;
  enso: {
    title: string;
    condition: string;
    strength: string | null;
    facts: string[];
    source: string;
    seasons: EnsoSeasonProbabilities[];
    seasonLabel: (season: EnsoSeasonProbabilities, withYear?: boolean) => string;
    conditionLabel: Record<EnsoCondition, string>;
  };
  yearEnd: OverviewYearEnd | null;
  century: {
    title: string;
    subtitle: string;
    pathways: PathwaysData;
    partialLatest: boolean;
    longTerm: { value: number; through: string } | null;
  } | null;
  footer: { credit: string; mode: string; updated: string };
}

export interface OverviewFormat {
  language: Language;
  /** Localised number with a true minus sign; `signed` adds a plus. */
  number: (value: number, decimals?: number, signed?: boolean) => string;
  date: (iso: string) => string;
  day: (iso: string) => string;
  month: (iso: string, withYear?: boolean) => string;
}

const locales: Record<Language, string> = { en: "en-US", hu: "hu-HU" };

export function overviewFormat(language: Language, date: (iso: string) => string): OverviewFormat {
  const locale = locales[language];
  const day = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" });
  const month = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
  const numbers = new Map<number, Intl.NumberFormat>();
  return {
    language,
    number(value, decimals = 2, signed = false) {
      let format = numbers.get(decimals);
      if (!format) numbers.set(decimals, (format = new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })));
      const text = format.format(Math.abs(value));
      if (!/[1-9]/.test(text)) return text;
      return `${value < 0 ? "−" : signed ? "+" : ""}${text}`;
    },
    date,
    day: (iso) => day.format(new Date(`${iso}T00:00:00Z`)),
    month(iso, withYear = false) {
      const name = month.format(new Date(`${iso}T00:00:00Z`)).replace(/\.$/, "");
      return withYear ? (language === "hu" ? `${iso.slice(0, 4)}. ${name}` : `${name} ${iso.slice(0, 4)}`) : name;
    },
  };
}

/** The rank of the latest value among the same day of every year, from the highest or the lowest. */
export function sameDayRank(points: DailyPoint[], low: boolean): { rank: number; total: number } {
  const latest = points[points.length - 1];
  if (!latest) return { rank: 0, total: 0 };
  const day = latest.date.slice(4);
  const same = points.filter((point) => point.date.endsWith(day));
  return { rank: 1 + same.filter((point) => (low ? point.value < latest.value : point.value > latest.value)).length, total: same.length };
}
