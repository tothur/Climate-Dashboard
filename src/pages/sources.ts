import type { Tone } from "../overview/model";

export interface SourceChart {
  key: string;
  label: string;
  open: () => void;
}

export interface SourceEntry {
  key: string;
  url: string;
  title: string;
  provider: string;
  section: string;
  sectionTitle: string;
  cadence: string;
  /** Localised date of the latest value, or null when the source has none. */
  date: string | null;
  ageDays: number | null;
  warningDays: number;
  staleDays: number;
  tone: Tone;
  charts: SourceChart[];
  /** Pipeline warnings about this source. */
  warnings: string[];
}

const TONE_ORDER: Record<Tone, number> = { fresh: 0, warning: 1, stale: 2 };

/**
 * One entry per feed. Several series can share a feed: the entry keeps the
 * first one's name, all their charts, and the state of the most overdue one.
 */
export function groupByFeed(entries: SourceEntry[]): SourceEntry[] {
  const feeds = new Map<string, SourceEntry>();
  for (const entry of entries) {
    if (!entry.url) continue;
    const feed = feeds.get(entry.url);
    if (!feed) {
      feeds.set(entry.url, { ...entry, charts: [...entry.charts], warnings: [...entry.warnings] });
      continue;
    }
    if (overdue(entry) > overdue(feed)) {
      const { tone, date, ageDays, cadence, warningDays, staleDays } = entry;
      Object.assign(feed, { tone, date, ageDays, cadence, warningDays, staleDays });
    }
    feed.charts.push(...entry.charts.filter((chart) => !feed.charts.some((known) => known.key === chart.key)));
    feed.warnings.push(...entry.warnings.filter((warning) => !feed.warnings.includes(warning)));
  }
  return [...feeds.values()];
}

/** Sort value: stale before lagging before current, then by how far past the limit. */
export function overdue({ tone, ageDays, warningDays }: Pick<SourceEntry, "tone" | "ageDays" | "warningDays">): number {
  return TONE_ORDER[tone] * 1e6 + (ageDays == null ? 1e5 : Math.min(9e4, (ageDays / warningDays) * 100));
}

export const WARNING_AT = 45;
export const STALE_AT = 75;

/** Position on the age bar, where every source's two limits fall at the same two places. */
export function agePosition(ageDays: number | null, warningDays: number, staleDays: number): number {
  if (ageDays == null) return 100;
  if (ageDays <= warningDays) return (ageDays / warningDays) * WARNING_AT;
  if (ageDays <= staleDays) return WARNING_AT + ((ageDays - warningDays) / (staleDays - warningDays)) * (STALE_AT - WARNING_AT);
  return STALE_AT + Math.min(1, (ageDays - staleDays) / staleDays) * (100 - STALE_AT);
}

const wordsOf = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9.]+/)
    .filter(Boolean);

/**
 * Which series a pipeline warning is about. Warnings start with the series key
 * ("earth_energy_imbalance: …") or name the feed ("Live Ocean Heat Content feed
 * was …"); the name matches the series with the shortest title holding all its words.
 */
export function warningSeries(warning: string, series: Array<{ key: string; titleEn: string; shortName: string }>): string | null {
  const prefix = /^([a-z0-9_]+):/.exec(warning)?.[1];
  if (prefix && series.some(({ key }) => key === prefix)) return prefix;
  const name = /^Live (.+?) feed\b/.exec(warning)?.[1];
  if (!name) return null;
  const wanted = wordsOf(name);
  const matches = series.filter(({ key, titleEn, shortName }) => {
    const known = new Set(wordsOf(`${titleEn} ${shortName} ${key.replace(/_/g, " ")}`));
    return wanted.every((word) => known.has(word));
  });
  return matches.sort((a, b) => a.titleEn.length - b.titleEn.length)[0]?.key ?? null;
}
