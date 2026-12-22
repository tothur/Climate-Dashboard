import { createDataSourceFromSeries, knownNormal, normalizePoints } from "./adapter";
import { unpackSeries, type PackedFile } from "./compact-series";
import { DAY_MS, fetchJson, isRecord, parseIsoDateToUtc, toFiniteNumber, utcMidnightNow } from "./parsing";
import type {
  ClimateMapAsset,
  ClimateMapAssets,
  ClimateMapKey,
  ClimateSeriesBundle,
  DashboardDataSource,
  DailyPoint,
  AiSummary,
  EnsoCondition,
  EnsoOutlook,
  EnsoOutlookWindow,
  EnsoSeasonProbabilities,
} from "../domain/model";

const LOCAL_GENERATED_DATA_URL = "./data/climate-realtime.json";
const LOCAL_CORE_DATA_URL = "./data/climate-core.json";
const CHUNKED_DATASET_FORMAT_VERSION = 2;
const SERIES_KEYS: (keyof ClimateSeriesBundle)[] = [
  "global_surface_temperature",
  "global_sea_surface_temperature",
  "global_mean_sea_level",
  "ocean_heat_content",
  "earth_energy_imbalance",
  "incoming_solar_energy",
  "global_glacier_mass_balance",
  "mountain_glacier_mass_balance",
  "antarctic_ice_sheet_mass_balance",
  "west_antarctic_ice_sheet_mass_balance",
  "greenland_ice_sheet_mass_balance",
  "northern_hemisphere_surface_temperature",
  "southern_hemisphere_surface_temperature",
  "arctic_surface_temperature",
  "antarctic_surface_temperature",
  "north_atlantic_sea_surface_temperature",
  "daily_nino34_sea_surface_temperature",
  "global_surface_temperature_anomaly",
  "global_sea_surface_temperature_anomaly",
  "northern_hemisphere_surface_temperature_anomaly",
  "southern_hemisphere_surface_temperature_anomaly",
  "arctic_surface_temperature_anomaly",
  "antarctic_surface_temperature_anomaly",
  "north_atlantic_sea_surface_temperature_anomaly",
  "daily_nino34_sea_surface_temperature_anomaly",
  "daily_global_mean_temperature_anomaly",
  "global_sea_ice_extent",
  "arctic_sea_ice_extent",
  "antarctic_sea_ice_extent",
  "northern_hemisphere_snow_cover_extent",
  "atmospheric_co2",
  "atmospheric_ch4",
  "atmospheric_n2o",
  "atmospheric_aggi",
  "nino34_index",
  "nao_index",
  "pna_index",
  "soi_index",
  "arctic_oscillation_index",
];
const MAP_KEYS: ClimateMapKey[] = [
  "global_2m_temperature",
  "global_2m_temperature_anomaly",
  "global_sst",
  "global_sst_anomaly",
];
const LOCAL_GENERATED_SERIES_MAX_AGE_DAYS: Record<keyof ClimateSeriesBundle, number> = {
  global_surface_temperature: 20,
  global_sea_surface_temperature: 45,
  global_mean_sea_level: 450,
  ocean_heat_content: 900,
  earth_energy_imbalance: 220,
  incoming_solar_energy: 220,
  global_glacier_mass_balance: 1600,
  mountain_glacier_mass_balance: 1600,
  antarctic_ice_sheet_mass_balance: 430,
  west_antarctic_ice_sheet_mass_balance: 3200,
  greenland_ice_sheet_mass_balance: 430,
  northern_hemisphere_surface_temperature: 20,
  southern_hemisphere_surface_temperature: 20,
  arctic_surface_temperature: 20,
  antarctic_surface_temperature: 20,
  north_atlantic_sea_surface_temperature: 45,
  daily_nino34_sea_surface_temperature: 45,
  global_surface_temperature_anomaly: 20,
  global_sea_surface_temperature_anomaly: 45,
  northern_hemisphere_surface_temperature_anomaly: 20,
  southern_hemisphere_surface_temperature_anomaly: 20,
  arctic_surface_temperature_anomaly: 20,
  antarctic_surface_temperature_anomaly: 20,
  north_atlantic_sea_surface_temperature_anomaly: 45,
  daily_nino34_sea_surface_temperature_anomaly: 45,
  daily_global_mean_temperature_anomaly: 20,
  global_sea_ice_extent: 20,
  arctic_sea_ice_extent: 20,
  antarctic_sea_ice_extent: 20,
  northern_hemisphere_snow_cover_extent: 120,
  atmospheric_co2: 120,
  atmospheric_ch4: 220,
  atmospheric_n2o: 220,
  atmospheric_aggi: 1000,
  nino34_index: 220,
  nao_index: 220,
  pna_index: 220,
  soi_index: 220,
  arctic_oscillation_index: 220,
};

// Only fast-cadence series gate the entire local dataset: when any of
// these goes stale the publishing pipeline itself has stopped, so falling
// back to live feeds is right. Slow series (monthly climate indices,
// annual mass balances) can lag upstream for months through no fault of
// the pipeline — rejecting the whole dataset over them forces the browser
// onto live feeds that are partly CORS-blocked, which degrades every
// chart. They stay in the dataset and surface staleness through the
// per-metric freshness chips instead.
const BLOCKING_FRESHNESS_KEYS = new Set<keyof ClimateSeriesBundle>(
  (Object.keys(LOCAL_GENERATED_SERIES_MAX_AGE_DAYS) as (keyof ClimateSeriesBundle)[]).filter(
    (key) => LOCAL_GENERATED_SERIES_MAX_AGE_DAYS[key] <= 45
  )
);

function isFreshGeneratedSeriesBundle(series: Partial<ClimateSeriesBundle>): boolean {
  const nowMidnight = utcMidnightNow();

  return SERIES_KEYS.every((key) => {
    const points = series[key];
    if (!Array.isArray(points) || points.length === 0) return false;
    if (!BLOCKING_FRESHNESS_KEYS.has(key)) return true;

    const latestPoint = points[points.length - 1];
    const latestTime = parseIsoDateToUtc(latestPoint.date);
    if (latestTime == null) return false;

    return nowMidnight - latestTime <= LOCAL_GENERATED_SERIES_MAX_AGE_DAYS[key] * DAY_MS;
  });
}

function readGeneratedSeries(payload: unknown): Partial<ClimateSeriesBundle> | null {
  if (!isRecord(payload) || !isRecord(payload.series)) return null;

  const parsed: Partial<ClimateSeriesBundle> = {};

  for (const key of SERIES_KEYS) {
    const rawSeries = payload.series[key];
    if (!Array.isArray(rawSeries)) continue;

    const points: DailyPoint[] = [];
    for (const item of rawSeries) {
      if (!isRecord(item)) continue;
      const date = typeof item.date === "string" ? item.date.trim() : "";
      const value = toFiniteNumber(item.value);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || value == null) continue;
      points.push({ date, value });
    }

    if (points.length) {
      parsed[key] = normalizePoints(points);
    }
  }

  return parsed;
}

function parseGeneratedEnsoWindow(rawWindow: unknown): EnsoOutlookWindow | null {
  if (!isRecord(rawWindow)) return null;
  const conditionValue = typeof rawWindow.condition === "string" ? rawWindow.condition.trim() : "";
  const condition =
    conditionValue === "la_nina" || conditionValue === "neutral" || conditionValue === "el_nino"
      ? (conditionValue as EnsoCondition)
      : null;
  if (!condition) return null;

  const probability = rawWindow.probability == null ? null : toFiniteNumber(rawWindow.probability);
  const targetLabel = typeof rawWindow.targetLabel === "string" && rawWindow.targetLabel.trim().length > 0 ? rawWindow.targetLabel.trim() : null;

  return {
    condition,
    probability,
    targetLabel,
  };
}

const ENSO_SEASON_CODES = new Set(["DJF", "JFM", "FMA", "MAM", "AMJ", "MJJ", "JJA", "JAS", "ASO", "SON", "OND", "NDJ"]);

function parseGeneratedEnsoSeasons(rawSeasons: unknown): EnsoSeasonProbabilities[] | undefined {
  if (!Array.isArray(rawSeasons)) return undefined;
  const seasons: EnsoSeasonProbabilities[] = [];
  for (const raw of rawSeasons) {
    if (!isRecord(raw) || typeof raw.season !== "string" || !ENSO_SEASON_CODES.has(raw.season)) continue;
    const year = toFiniteNumber(raw.year);
    const laNina = toFiniteNumber(raw.laNina);
    const neutral = toFiniteNumber(raw.neutral);
    const elNino = toFiniteNumber(raw.elNino);
    if (year == null || laNina == null || neutral == null || elNino == null) continue;
    seasons.push({ season: raw.season, year, laNina, neutral, elNino });
  }
  return seasons.length ? seasons : undefined;
}

function readGeneratedEnsoOutlook(payload: unknown): EnsoOutlook | null {
  if (!isRecord(payload) || !isRecord(payload.ensoOutlook)) return null;
  const rawOutlook = payload.ensoOutlook;

  const sourceLabel = typeof rawOutlook.sourceLabel === "string" ? rawOutlook.sourceLabel.trim() : "";
  const sourceUrl = typeof rawOutlook.sourceUrl === "string" ? rawOutlook.sourceUrl.trim() : "";
  if (!sourceLabel || !sourceUrl) return null;

  const issuedDate =
    typeof rawOutlook.issuedDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawOutlook.issuedDate.trim())
      ? rawOutlook.issuedDate.trim()
      : null;
  const alertStatus = typeof rawOutlook.alertStatus === "string" && rawOutlook.alertStatus.trim().length > 0 ? rawOutlook.alertStatus.trim() : null;
  const synopsis = typeof rawOutlook.synopsis === "string" && rawOutlook.synopsis.trim().length > 0 ? rawOutlook.synopsis.trim() : null;

  return {
    issuedDate,
    alertStatus,
    synopsis,
    sourceLabel,
    sourceUrl,
    nextThreeMonths: parseGeneratedEnsoWindow(rawOutlook.nextThreeMonths),
    nextSixMonths: parseGeneratedEnsoWindow(rawOutlook.nextSixMonths),
    seasons: parseGeneratedEnsoSeasons(rawOutlook.seasons),
  };
}

function readGeneratedMapWarnings(payload: unknown): string[] {
  if (!isRecord(payload) || !Array.isArray(payload.mapWarnings)) return [];
  return payload.mapWarnings
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function parseGeneratedMapAsset(rawAsset: unknown): ClimateMapAsset | null {
  if (!isRecord(rawAsset)) return null;
  const path = typeof rawAsset.path === "string" ? rawAsset.path.trim() : "";
  if (!path) return null;

  const sourceUrl = typeof rawAsset.sourceUrl === "string" && rawAsset.sourceUrl.trim().length > 0 ? rawAsset.sourceUrl.trim() : null;
  const sourcePage = typeof rawAsset.sourcePage === "string" && rawAsset.sourcePage.trim().length > 0 ? rawAsset.sourcePage.trim() : null;
  const date = typeof rawAsset.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawAsset.date.trim()) ? rawAsset.date.trim() : null;

  return {
    path,
    sourceUrl,
    sourcePage,
    date,
  };
}

function readGeneratedMaps(payload: unknown): ClimateMapAssets | undefined {
  if (!isRecord(payload) || !isRecord(payload.maps)) return undefined;

  const parsed: ClimateMapAssets = {};
  for (const key of MAP_KEYS) {
    const mapAsset = parseGeneratedMapAsset(payload.maps[key]);
    if (!mapAsset) continue;
    parsed[key] = mapAsset;
  }

  return Object.keys(parsed).length ? parsed : undefined;
}

function readGeneratedAiSummary(payload: unknown): AiSummary | null {
  if (!isRecord(payload) || !isRecord(payload.aiSummary)) return null;
  const raw = payload.aiSummary;
  const textEn = typeof raw.textEn === "string" ? raw.textEn.trim() : "";
  const generatedAtIso =
    typeof raw.generatedAtIso === "string" && Number.isFinite(Date.parse(raw.generatedAtIso))
      ? raw.generatedAtIso
      : "";
  const model = typeof raw.model === "string" ? raw.model.trim() : "";
  const source = raw.source === "openai" || raw.source === "local" ? raw.source : null;
  const fingerprint = typeof raw.fingerprint === "string" ? raw.fingerprint.trim() : "";
  if (!textEn || !generatedAtIso || !model || !source || !fingerprint) return null;

  const temperatureChecks = Array.isArray(raw.temperatureChecks)
    ? raw.temperatureChecks
        .map((entry) => {
          if (!isRecord(entry)) return null;
          const key =
            entry.key === "global_surface_temperature" || entry.key === "global_sea_surface_temperature"
              ? entry.key
              : null;
          const tone = entry.tone === "critical" || entry.tone === "watch" || entry.tone === "normal" ? entry.tone : null;
          return key && tone ? { key, tone } : null;
        })
        .filter((entry): entry is AiSummary["temperatureChecks"][number] => entry != null)
    : [];

  const items = Array.isArray(raw.items)
    ? raw.items
        .map((entry) => {
          if (!isRecord(entry)) return null;
          const signalKey = typeof entry.signalKey === "string" ? entry.signalKey.trim() : "";
          const tone =
            entry.tone === "heat" || entry.tone === "ice" || entry.tone === "ocean" || entry.tone === "signal"
              ? entry.tone
              : null;
          const titleEn = typeof entry.titleEn === "string" ? entry.titleEn.trim() : "";
          const detailEn = typeof entry.detailEn === "string" ? entry.detailEn.trim() : "";
          const titleHu = typeof entry.titleHu === "string" ? entry.titleHu.trim() : "";
          const detailHu = typeof entry.detailHu === "string" ? entry.detailHu.trim() : "";
          return signalKey && tone && titleEn && detailEn && titleHu && detailHu
            ? { signalKey, tone, titleEn, detailEn, titleHu, detailHu }
            : null;
        })
        .filter((entry): entry is NonNullable<AiSummary["items"]>[number] => entry != null)
        .slice(0, 3)
    : [];

  return {
    textEn,
    textHu: typeof raw.textHu === "string" && raw.textHu.trim().length > 0 ? raw.textHu.trim() : null,
    items: items.length === 3 ? items : undefined,
    generatedAtIso,
    model,
    source,
    fingerprint,
    temperatureChecks,
  };
}

/** Many series cover the same days: each date is written out once, and shared. */
const isoDates = new Map<number, string>();
function isoDateAt(time: number): string {
  let date = isoDates.get(time);
  if (!date) isoDates.set(time, (date = new Date(time).toISOString().slice(0, 10)));
  return date;
}

function decodeChunkSeriesPoints(encoded: unknown): DailyPoint[] | null {
  if (!isRecord(encoded)) return null;

  if (encoded.enc === "days") {
    const start = typeof encoded.start === "string" ? encoded.start : "";
    const startTime = parseIsoDateToUtc(start);
    if (startTime == null || !Array.isArray(encoded.values)) return null;
    const points: DailyPoint[] = [];
    for (let index = 0; index < encoded.values.length; index += 1) {
      const value = encoded.values[index];
      if (value == null) continue;
      const numeric = toFiniteNumber(value);
      if (numeric == null) continue;
      points.push({ date: isoDateAt(startTime + index * DAY_MS), value: numeric });
    }
    return points;
  }

  if (encoded.enc === "list") {
    if (!Array.isArray(encoded.dates) || !Array.isArray(encoded.values)) return null;
    if (encoded.dates.length !== encoded.values.length) return null;
    const points: DailyPoint[] = [];
    for (let index = 0; index < encoded.dates.length; index += 1) {
      const date = encoded.dates[index];
      const numeric = toFiniteNumber(encoded.values[index]);
      if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || numeric == null) continue;
      points.push({ date, value: numeric });
    }
    return points;
  }

  return null;
}

function isSafeChunkPath(path: string): boolean {
  return /^[\w./-]+$/.test(path) && !path.includes("..") && !path.startsWith("/");
}

let corePayload: Promise<Record<string, unknown> | null> | null = null;

/** The dataset's small core file, which index.html already asked for while the app was loading. */
function fetchCorePayload(): Promise<Record<string, unknown> | null> {
  corePayload ??= (async () => {
    const early = typeof window === "undefined" ? null : (window as { __climateCore?: Promise<unknown> }).__climateCore;
    const waited = early ? await Promise.race([early, new Promise<null>((resolve) => setTimeout(resolve, 8_000, null))]) : null;
    const core = waited ?? (await fetchJson(LOCAL_CORE_DATA_URL));
    return isRecord(core) && core.formatVersion === CHUNKED_DATASET_FORMAT_VERSION ? core : null;
  })();
  return corePayload;
}

/** What the core file says before any series has loaded. */
export interface RuntimeCore {
  generatedAtIso: string;
  maps: ClimateMapAssets | undefined;
  ensoOutlook: EnsoOutlook | null;
  aiSummary: AiSummary | null;
  /** The latest global temperature anomaly, only while it is fresh enough for the dataset itself to be used. */
  headline: DailyPoint | null;
}

export async function loadRuntimeCore(): Promise<RuntimeCore | null> {
  const core = await fetchCorePayload();
  if (!core || typeof core.generatedAtIso !== "string" || !Number.isFinite(Date.parse(core.generatedAtIso))) return null;
  const key = "daily_global_mean_temperature_anomaly";
  const entry = isRecord(core.summary) ? core.summary[key] : null;
  const time = isRecord(entry) && typeof entry.latestDate === "string" ? parseIsoDateToUtc(entry.latestDate) : null;
  const fresh = time != null && utcMidnightNow() - time <= LOCAL_GENERATED_SERIES_MAX_AGE_DAYS[key] * DAY_MS;
  return {
    generatedAtIso: core.generatedAtIso,
    maps: readGeneratedMaps(core),
    ensoOutlook: readGeneratedEnsoOutlook(core),
    aiSummary: readGeneratedAiSummary(core),
    headline:
      fresh && isRecord(entry) && typeof entry.latestValue === "number" && Number.isFinite(entry.latestValue)
        ? { date: String(entry.latestDate), value: entry.latestValue }
        : null,
  };
}

/** A file whose address changes with its content: the browser's own copy is as good as a new one. */
async function fetchVersioned(path: string, token: unknown): Promise<unknown | null> {
  if (typeof token !== "string" || !token) return fetchJson(`./data/${path}`);
  try {
    const response = await fetch(`./data/${path}?v=${encodeURIComponent(token)}`, { cache: "force-cache", signal: AbortSignal.timeout(8_000) });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

/** The series as the build packed them, all of them or nothing. */
async function fetchPackedSeries(): Promise<Partial<ClimateSeriesBundle> | null> {
  const core = await fetchCorePayload();
  if (!core || !Array.isArray(core.packed) || !core.packed.length) return null;
  // index.html has already asked for these.
  const early = (window as { __climateSeries?: Array<Promise<unknown>> }).__climateSeries;
  const files = await Promise.all(
    core.packed.map(async (entry, i) => {
      if (!isRecord(entry) || typeof entry.path !== "string" || !isSafeChunkPath(entry.path)) return null;
      return (await early?.[i]) ?? fetchVersioned(entry.path, entry.token);
    })
  );
  if (!files.every(isRecord)) return null;
  try {
    const parts = files.map((file) => unpackSeries(file as PackedFile));
    const series: Partial<ClimateSeriesBundle> = {};
    for (const key of SERIES_KEYS) {
      const points = parts.flatMap((part) => (part[key]?.length ? [part[key]] : []));
      if (points.some((part, i) => i > 0 && part[0].date <= points[i - 1][points[i - 1].length - 1].date)) return null;
      if (points.length) series[key] = knownNormal(points.length === 1 ? points[0] : points[0].concat(...points.slice(1)));
    }
    return series;
  } catch {
    return null;
  }
}

async function fetchChunkedGeneratedPayload(): Promise<unknown | null> {
  const core = await fetchCorePayload();
  if (!core) return null;
  if (!Array.isArray(core.seriesChunks) || core.seriesChunks.length === 0) return null;

  const chunkPayloads = await Promise.all(
    core.seriesChunks.map(async (entry) => {
      if (!isRecord(entry) || typeof entry.path !== "string" || !isSafeChunkPath(entry.path)) return null;
      return fetchVersioned(entry.path, entry.token);
    })
  );
  // Every chunk must arrive: a partial dataset would silently change
  // record checks and history charts, so treat any gap as unavailable.
  if (chunkPayloads.some((chunkPayload) => chunkPayload == null)) return null;

  const series: Record<string, DailyPoint[]> = {};
  for (const chunkPayload of chunkPayloads) {
    if (!isRecord(chunkPayload) || !isRecord(chunkPayload.series)) return null;
    for (const [key, encoded] of Object.entries(chunkPayload.series)) {
      const points = decodeChunkSeriesPoints(encoded);
      if (points == null) return null;
      if (!series[key]) series[key] = [];
      series[key].push(...points);
    }
  }

  return { ...core, series };
}

interface GeneratedPayloadBundle {
  series: Partial<ClimateSeriesBundle>;
  ensoOutlook: EnsoOutlook | null;
  aiSummary: AiSummary | null;
  maps: ClimateMapAssets | undefined;
  mapWarnings: string[];
  generatedAtIso: string;
}

/**
 * Fetch and parse the published local dataset without judging freshness.
 * Callers decide: a fresh bundle serves the dashboard outright, while a
 * stale one is still far better than bundled sample stubs for any series
 * the browser cannot refresh live (several feeds are CORS-blocked).
 */
async function loadGeneratedLocalPayloadBundle(): Promise<GeneratedPayloadBundle | null> {
  const packed = await fetchPackedSeries();
  const payload = packed ? await fetchCorePayload() : ((await fetchChunkedGeneratedPayload()) ?? (await fetchJson(LOCAL_GENERATED_DATA_URL)));
  if (!payload) return null;

  const parsedSeries = packed ?? readGeneratedSeries(payload);
  if (!parsedSeries || !Object.keys(parsedSeries).length) return null;

  const generatedAtIso =
    isRecord(payload) && typeof payload.generatedAtIso === "string" && Number.isFinite(Date.parse(payload.generatedAtIso))
      ? payload.generatedAtIso
      : new Date().toISOString();

  return {
    series: parsedSeries,
    ensoOutlook: readGeneratedEnsoOutlook(payload),
    aiSummary: readGeneratedAiSummary(payload),
    maps: readGeneratedMaps(payload),
    mapWarnings: readGeneratedMapWarnings(payload),
    generatedAtIso,
  };
}

async function loadFeeds(): Promise<{ series: Partial<ClimateSeriesBundle>; warnings: string[] }> {
  try {
    const feeds = await import("./live-source");
    return await feeds.loadLiveSeries();
  } catch {
    // Offline, that file may be out of reach; what was published still is not.
    return { series: {}, warnings: [] };
  }
}

export async function loadRuntimeDataSource(): Promise<DashboardDataSource> {
  const generated = await loadGeneratedLocalPayloadBundle();
  if (generated && isFreshGeneratedSeriesBundle(generated.series)) {
    return createDataSourceFromSeries({
      series: generated.series,
      warnings: [],
      updatedAtIso: generated.generatedAtIso,
      ensoOutlook: generated.ensoOutlook,
      aiSummary: generated.aiSummary,
      maps: generated.maps,
      mapWarnings: generated.mapWarnings,
    });
  }

  const { series: liveSeries, warnings } = await loadFeeds();

  // Prefer the parsed-but-stale published dataset over bundled sample
  // stubs for anything the live feeds could not deliver: several feeds
  // are CORS-blocked in browsers, and months-old real history keeps the
  // charts truthful where a dozen stub points would wreck them.
  const staleFilledKeys: (keyof ClimateSeriesBundle)[] = [];
  if (generated) {
    for (const key of SERIES_KEYS) {
      const livePoints = liveSeries[key];
      if (Array.isArray(livePoints) && livePoints.length) continue;
      const stalePoints = generated.series[key];
      if (Array.isArray(stalePoints) && stalePoints.length) {
        liveSeries[key] = stalePoints;
        staleFilledKeys.push(key);
      }
    }
  }

  const feedWarnings = staleFilledKeys.length
    ? warnings.map((warning) => warning.replace(/; using bundled fallback\.$/u, "."))
    : warnings;
  const introWarning = generated
    ? "Local published dataset is stale; live feeds were used to refresh what the browser can reach."
    : "Local generated real-data file was missing or invalid; attempted direct remote feeds.";
  const staleFillWarnings =
    generated && staleFilledKeys.length
      ? [
          `${staleFilledKeys.length} series could not be refreshed live; showing the last published data (${generated.generatedAtIso.slice(0, 10)}) for them.`,
        ]
      : [];

  return createDataSourceFromSeries({
    series: liveSeries,
    staleSeriesKeys: staleFilledKeys,
    warnings: [introWarning, ...staleFillWarnings, ...feedWarnings],
    updatedAtIso: new Date().toISOString(),
    ensoOutlook: generated?.ensoOutlook ?? null,
    maps: generated?.maps,
    mapWarnings: generated?.mapWarnings ?? [],
  });
}
