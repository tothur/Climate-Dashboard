import { createDataSourceFromSeries, normalizePoints } from "./adapter";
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

const ERA5_GLOBAL_SURFACE_TEMP_URL = "https://cr.acg.maine.edu/clim/t2_daily/json/era5_world_t2_day.json";
const ERA5_NH_SURFACE_TEMP_URL = "https://cr.acg.maine.edu/clim/t2_daily/json/era5_nh_t2_day.json";
const ERA5_SH_SURFACE_TEMP_URL = "https://cr.acg.maine.edu/clim/t2_daily/json/era5_sh_t2_day.json";
const ERA5_ARCTIC_SURFACE_TEMP_URL = "https://cr.acg.maine.edu/clim/t2_daily/json/era5_arctic_t2_day.json";
const ERA5_ANTARCTIC_SURFACE_TEMP_URL = "https://cr.acg.maine.edu/clim/t2_daily/json/era5_antarctic_t2_day.json";
const OISST_GLOBAL_SST_URL = "https://cr.acg.maine.edu/clim/sst_daily/json_2clim/oisst2.1_world2_sst_day.json";
const OISST_NORTH_ATLANTIC_SST_URL = "https://cr.acg.maine.edu/clim/sst_daily/json_2clim/oisst2.1_natlan_sst_day.json";
const OISST_NINO34_SST_URL = "https://cr.acg.maine.edu/clim/sst_daily/json_2clim/oisst2.1_nino3.4_sst_day.json";
const ECMWF_CLIMATE_PULSE_GLOBAL_2T_DAILY_URL = "https://sites.ecmwf.int/data/climatepulse/data/series/era5_daily_series_2t_global.csv";
const ECMWF_PREINDUSTRIAL_OFFSET_C = 0.88;
const SEA_LEVEL_RESEARCH_GROUP_URL = "https://sealevel.colorado.edu/";
const NOAA_OCEAN_HEAT_CONTENT_2000M_URL =
  "https://www.ncei.noaa.gov/data/oceans/woa/DATA_ANALYSIS/3M_HEAT_CONTENT/DATA/basin/3month/ohc2000m_levitus_climdash_seasonal.csv";
const NASA_CERES_EBAF_OPENDAP_BASE_URL = "https://opendap.larc.nasa.gov/opendap/CERES/EBAF/TOA_Edition4.2.1";
const NASA_CERES_EBAF_OPENDAP_DIRECTORY_URL = `${NASA_CERES_EBAF_OPENDAP_BASE_URL}/contents.html`;
const NASA_CERES_EBAF_FILE_PATTERN = /CERES_EBAF-TOA_Edition4\.2\.1_\d{6}-\d{6}\.nc/g;
const NASA_CERES_EBAF_TIME_BASE_UTC = Date.UTC(2000, 2, 1);
const WGMS_MASS_CHANGE_ESTIMATES_URL = "https://wgms.ch/mass_change_estimates/";
const WGMS_REFERENCE_GLACIERS_MASS_BALANCE_URL = "https://wgms.ch/data/faq/mb_ref.csv";
const WGMS_AMCE_ZIP_PATTERN = /(?:https:\/\/wgms\.ch)?\/downloads\/wgms-amce-\d{4}-\d{2}-\d{2}\.zip/g;
const WGMS_AMCE_GLOBAL_CSV_ENTRY = "global.csv";
const LASP_NRL2_TSI_MONTHLY_URL = "https://lasp.colorado.edu/lisird/latis/dap/nrl2_tsi_P1M.csv?time,irradiance";
const LASP_TSIS_TSI_DAILY_URL = "https://lasp.colorado.edu/lisird/latis/dap/tsis_tsi_24hr.csv?time,tsi_1au";
const IMBIE_WEST_ANTARCTICA_MASS_BALANCE_CSV_URL =
  "https://ramadda.data.bas.ac.uk/repository/entry/get/imbie_west_antarctica_2021_Gt.csv?entryid=synth:77b64c55-7166-4a06-9def-2e400398e452:L2ltYmllX3dlc3RfYW50YXJjdGljYV8yMDIxX0d0LmNzdg==";
const NASA_ANTARCTICA_MASS_VARIATION_CHART_URL =
  "https://assets.science.nasa.gov/content/dam/science/microapps/vital-signs/data/charts/ice-sheets-antarctica.json";
const NASA_GREENLAND_MASS_VARIATION_CHART_URL =
  "https://assets.science.nasa.gov/content/dam/science/microapps/vital-signs/data/charts/ice-sheets-greenland.json";
const NSIDC_NORTH_DAILY_EXTENT_URL =
  "https://noaadata.apps.nsidc.org/NOAA/G02135/north/daily/data/N_seaice_extent_daily_v4.0.csv";
const NSIDC_SOUTH_DAILY_EXTENT_URL =
  "https://noaadata.apps.nsidc.org/NOAA/G02135/south/daily/data/S_seaice_extent_daily_v4.0.csv";
const NOAA_MAUNA_LOA_CO2_DAILY_URL = "https://gml.noaa.gov/webdata/ccgg/trends/co2/co2_daily_mlo.csv";
const NOAA_GLOBAL_CH4_MONTHLY_URL = "https://gml.noaa.gov/webdata/ccgg/trends/ch4/ch4_mm_gl.csv";
const NOAA_GLOBAL_N2O_MONTHLY_URL = "https://gml.noaa.gov/webdata/ccgg/trends/n2o/n2o_mm_gl.csv";
const NOAA_AGGI_CSV_URL = "https://gml.noaa.gov/aggi/AGGI_Table.csv";
const RUTGERS_NH_SNOW_COVER_MONTHLY_URL = "https://climate.rutgers.edu/snowcover/files/moncov.nhland.txt";
// The Relative ONI, which CPC classifies ENSO with and issues its probabilities against.
const NOAA_CPC_RONI_URL = "https://www.cpc.ncep.noaa.gov/data/indices/RONI.ascii.txt";
const NOAA_CPC_NAO_MONTHLY_URL = "https://www.cpc.ncep.noaa.gov/products/precip/CWlink/pna/norm.nao.monthly.b5001.current.ascii.table";
const NOAA_CPC_PNA_MONTHLY_URL = "https://www.cpc.ncep.noaa.gov/products/precip/CWlink/pna/norm.pna.monthly.b5001.current.ascii.table";
const NOAA_CPC_SOI_MONTHLY_URL = "https://www.cpc.ncep.noaa.gov/data/indices/soi";
const NOAA_CPC_AO_MONTHLY_URL =
  "https://www.cpc.ncep.noaa.gov/products/precip/CWlink/daily_ao_index/monthly.ao.index.b50.current.ascii.table";
const LOCAL_GENERATED_DATA_URL = "./data/climate-realtime.json";
const LOCAL_CORE_DATA_URL = "./data/climate-core.json";
const CHUNKED_DATASET_FORMAT_VERSION = 2;
const DAY_MS = 86_400_000;
const FUTURE_TOLERANCE_DAYS = 0;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toFiniteNumber(value: unknown): number | null {
  if (value == null || (typeof value === "string" && value.trim().length === 0)) return null;
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function isMissingReanalyzerValue(value: unknown): boolean {
  if (value == null) return true;
  if (typeof value === "number") return !Number.isFinite(value) || value <= -900;
  if (typeof value !== "string") return false;

  const normalized = value.trim().toLowerCase();
  const numeric = Number(normalized);
  return (
    normalized.length === 0 ||
    normalized === "null" ||
    normalized === "nan" ||
    normalized === "na" ||
    (Number.isFinite(numeric) && numeric <= -900)
  );
}

function formatIsoDate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDateFromParts(year: number, month: number, day: number): string | null {
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return formatIsoDate(date);
}

function dateFromYearAndDay(year: number, dayOfYear: number): string | null {
  if (!Number.isFinite(year) || !Number.isFinite(dayOfYear) || dayOfYear < 1 || dayOfYear > 366) return null;
  const date = new Date(Date.UTC(year, 0, 1));
  date.setUTCDate(dayOfYear);
  if (date.getUTCFullYear() !== year) return null;
  return formatIsoDate(date);
}

function dateFromDecimalYear(decimalYear: number): string | null {
  if (!Number.isFinite(decimalYear)) return null;
  const year = Math.trunc(decimalYear);
  if (!Number.isFinite(year) || year < 1800 || year > 2200) return null;
  const fraction = Math.max(0, Math.min(0.999999, decimalYear - year));
  const month = Math.max(1, Math.min(12, Math.floor(fraction * 12) + 1));
  return formatDateFromParts(year, month, 1);
}

function monthDateFromUtcTimestamp(timestamp: number): string | null {
  if (!Number.isFinite(timestamp)) return null;
  const date = new Date(timestamp);
  return formatDateFromParts(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

function dateFromJulianDate(julianDate: number): string | null {
  if (!Number.isFinite(julianDate)) return null;
  return formatIsoDate(new Date((julianDate - 2440587.5) * DAY_MS));
}

function dateFromDaysSince1610(daysSince1610: number): string | null {
  if (!Number.isFinite(daysSince1610)) return null;
  return formatIsoDate(new Date(Date.UTC(1610, 0, 1) + daysSince1610 * DAY_MS));
}

function extractLatestGlobalMeanSeaLevelUrl(homepageHtml: string | null | undefined): string | null {
  let latestYear = -Infinity;
  let latestUrl: string | null = null;

  for (const match of String(homepageHtml ?? "").matchAll(
    /((?:https?:\/\/sealevel\.colorado\.edu)?\/files\/(\d{4})_rel1\/gmsl_\d{4}rel1_seasons_rmvd\.txt)/gi
  )) {
    const rawUrl = match[1];
    const year = Number(match[2]);
    if (!rawUrl || !Number.isFinite(year)) continue;
    if (year <= latestYear) continue;
    latestYear = year;
    latestUrl = new URL(rawUrl, SEA_LEVEL_RESEARCH_GROUP_URL).toString();
  }

  return latestUrl;
}

function buildGlobalMeanSeaLevelCandidateUrls(homepageHtml: string | null | undefined): string[] {
  const candidateUrls: string[] = [];
  const discoveredUrl = extractLatestGlobalMeanSeaLevelUrl(homepageHtml);
  if (discoveredUrl) candidateUrls.push(discoveredUrl);

  const currentYear = new Date().getUTCFullYear();
  for (let year = currentYear; year >= currentYear - 2; year -= 1) {
    candidateUrls.push(`${SEA_LEVEL_RESEARCH_GROUP_URL}files/${year}_rel1/gmsl_${year}rel1_seasons_rmvd.txt`);
  }

  return Array.from(new Set(candidateUrls));
}

function filterSeriesToReferenceDates(points: DailyPoint[], referencePoints: DailyPoint[]): DailyPoint[] {
  const referenceDates = new Set(referencePoints.map((point) => point.date));
  return normalizePoints(points.filter((point) => referenceDates.has(point.date)));
}

function parseIsoDateToUtc(dateIso: string): number | null {
  const timestamp = Date.parse(`${dateIso}T00:00:00Z`);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function utcMidnightNow(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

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

function sanitizeSeries(
  points: DailyPoint[],
  limits: {
    minValue: number;
    maxValue: number;
    maxAgeDays: number;
  }
): DailyPoint[] {
  const nowMidnight = utcMidnightNow();
  const futureLimit = nowMidnight + FUTURE_TOLERANCE_DAYS * DAY_MS;
  const staleLimit = nowMidnight - limits.maxAgeDays * DAY_MS;

  const filtered = points.filter((point) => {
    const value = Number(point.value);
    if (!Number.isFinite(value) || value < limits.minValue || value > limits.maxValue) return false;
    const pointTime = parseIsoDateToUtc(point.date);
    if (pointTime == null) return false;
    return pointTime <= futureLimit;
  });

  const normalized = normalizePoints(filtered);
  if (!normalized.length) return [];

  const latest = normalized[normalized.length - 1];
  const latestTime = parseIsoDateToUtc(latest.date);
  if (latestTime == null) return [];
  if (latestTime < staleLimit) return [];

  return normalized;
}

async function fetchJson(url: string): Promise<unknown | null> {
  try {
    const response = await fetch(url, { cache: "no-cache", signal: AbortSignal.timeout(8_000) });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

async function fetchText(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, { cache: "no-cache", signal: AbortSignal.timeout(8_000) });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  }
}

async function fetchBinary(url: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(url, { cache: "no-cache", signal: AbortSignal.timeout(8_000) });
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    return null;
  }
}

async function loadGlobalMeanSeaLevelText(): Promise<string | null> {
  const homepageHtml = await fetchText(SEA_LEVEL_RESEARCH_GROUP_URL);

  for (const url of buildGlobalMeanSeaLevelCandidateUrls(homepageHtml)) {
    const text = await fetchText(url);
    if (text) return text;
  }

  return null;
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

async function fetchChunkedGeneratedPayload(): Promise<unknown | null> {
  const core = await fetchCorePayload();
  if (!core) return null;
  if (!Array.isArray(core.seriesChunks) || core.seriesChunks.length === 0) return null;

  const chunkPayloads = await Promise.all(
    core.seriesChunks.map(async (entry) => {
      if (!isRecord(entry) || typeof entry.path !== "string" || !isSafeChunkPath(entry.path)) return null;
      const token = typeof entry.token === "string" && entry.token.length > 0 ? `?v=${encodeURIComponent(entry.token)}` : "";
      return fetchJson(`./data/${entry.path}${token}`);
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
  const payload = (await fetchChunkedGeneratedPayload()) ?? (await fetchJson(LOCAL_GENERATED_DATA_URL));
  if (!payload) return null;

  const parsedSeries = readGeneratedSeries(payload);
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

function isReanalyzerPreliminaryRow(row: unknown): boolean {
  return isRecord(row) && typeof row.name === "string" && row.name.trim().toLowerCase() === "preliminary";
}

function orderedReanalyzerObservationRows(payload: unknown[]): unknown[] {
  return [
    ...payload.filter((row) => isReanalyzerPreliminaryRow(row)),
    ...payload.filter((row) => !isReanalyzerPreliminaryRow(row)),
  ];
}

function reanalyzerObservationYear(row: Record<string, unknown>, currentYear: number): number | null {
  if (isReanalyzerPreliminaryRow(row)) return currentYear;
  const yearToken = typeof row.name === "number" || typeof row.name === "string" ? String(row.name).trim() : "";
  if (!/^\d{4}$/.test(yearToken)) return null;
  const year = Number(yearToken);
  return Number.isFinite(year) && year >= 1940 && year <= currentYear + 1 ? year : null;
}

function parseReanalyzerDailyJson(payload: unknown): DailyPoint[] {
  if (!Array.isArray(payload)) return [];

  const nowYear = new Date().getUTCFullYear();
  const points: DailyPoint[] = [];

  for (const row of orderedReanalyzerObservationRows(payload)) {
    if (!isRecord(row)) continue;

    const year = reanalyzerObservationYear(row, nowYear);
    if (year == null) continue;

    let values: unknown[] = [];
    if (Array.isArray(row.data)) {
      values = row.data;
    } else if (typeof row.data === "string") {
      values = row.data.split(",");
    }

    let effectiveLength = values.length;
    while (effectiveLength > 0) {
      if (isMissingReanalyzerValue(values[effectiveLength - 1])) {
        effectiveLength -= 1;
        continue;
      }
      break;
    }

    for (let index = 0; index < effectiveLength; index += 1) {
      if (isMissingReanalyzerValue(values[index])) continue;
      const numeric = toFiniteNumber(values[index]);
      if (numeric == null) continue;
      const date = dateFromYearAndDay(year, index + 1);
      if (!date) continue;
      points.push({ date, value: numeric });
    }
  }

  return normalizePoints(points);
}

function reanalyzerRowValues(row: Record<string, unknown>): unknown[] {
  if (Array.isArray(row.data)) return row.data;
  if (typeof row.data === "string") return row.data.split(",");
  return [];
}

function parseReanalyzerDailyAnomalyJson(payload: unknown, climatologyLabel = "1991-2020"): DailyPoint[] {
  if (!Array.isArray(payload)) return [];

  const baselineRow = payload.find(
    (row) => isRecord(row) && (typeof row.name === "string" || typeof row.name === "number") && String(row.name).trim() === climatologyLabel
  );
  if (!baselineRow || !isRecord(baselineRow)) return [];

  const baselineValues = reanalyzerRowValues(baselineRow).map((value) => toFiniteNumber(value));
  if (!baselineValues.length) return [];

  const nowYear = new Date().getUTCFullYear();
  const points: DailyPoint[] = [];

  for (const row of orderedReanalyzerObservationRows(payload)) {
    if (!isRecord(row)) continue;

    const year = reanalyzerObservationYear(row, nowYear);
    if (year == null) continue;

    const values = reanalyzerRowValues(row);
    for (let index = 0; index < values.length; index += 1) {
      if (isMissingReanalyzerValue(values[index]) || isMissingReanalyzerValue(baselineValues[index])) continue;
      const numeric = toFiniteNumber(values[index]);
      const baseline = baselineValues[index];
      if (numeric == null || baseline == null || !Number.isFinite(baseline)) continue;
      const date = dateFromYearAndDay(year, index + 1);
      if (!date) continue;
      points.push({
        date,
        value: Math.round((numeric - baseline) * 1000) / 1000,
      });
    }
  }

  return normalizePoints(points);
}

function parseNsidcDailyExtentCsv(rawCsv: string): DailyPoint[] {
  const points: DailyPoint[] = [];
  const lines = rawCsv.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const columns = line.split(",").map((col) => col.replace(/"/g, "").trim());
    if (columns.length < 4) continue;

    const year = Number(columns[0]);
    const month = Number(columns[1]);
    const day = Number(columns[2]);
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) continue;

    const date = formatDateFromParts(year, month, day);
    if (!date) continue;

    const candidates = [columns[3], columns[4], columns[5]].map((value) => toFiniteNumber(value));
    const extent = candidates.find((value) => value != null && value > 0 && value < 100);
    if (extent == null) continue;

    points.push({ date, value: extent });
  }

  return normalizePoints(points);
}

function parseNoaaCo2DailyCsv(rawCsv: string): DailyPoint[] {
  const points: DailyPoint[] = [];
  const lines = rawCsv.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const columns = line.split(",").map((col) => col.trim());
    if (columns.length < 5) continue;

    const year = Number(columns[0]);
    const month = Number(columns[1]);
    const day = Number(columns[2]);
    const date = formatDateFromParts(year, month, day);
    if (!date) continue;

    const candidates = [columns[4], columns[5], columns[6]].map((value) => toFiniteNumber(value));
    const value = candidates.find((candidate) => candidate != null && candidate > 0 && candidate < 1000);
    if (value == null) continue;

    points.push({ date, value });
  }

  return normalizePoints(points);
}

function parseNoaaMonthlyGreenhouseGasCsv(rawCsv: string, options: { minValue: number; maxValue: number }): DailyPoint[] {
  const points: DailyPoint[] = [];
  const lines = rawCsv.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const columns = line.split(",").map((col) => col.trim());
    if (columns.length < 6) continue;

    const year = Number(columns[0]);
    const month = Number(columns[1]);
    const date = formatDateFromParts(year, month, 1);
    if (!date) continue;

    const average = toFiniteNumber(columns[3]);
    const trend = toFiniteNumber(columns[5]);
    const value = [average, trend].find(
      (candidate) => candidate != null && candidate > options.minValue && candidate < options.maxValue
    );
    if (value == null) continue;

    points.push({ date, value });
  }

  return normalizePoints(points);
}

function parseNoaaCh4MonthlyCsv(rawCsv: string): DailyPoint[] {
  return parseNoaaMonthlyGreenhouseGasCsv(rawCsv, { minValue: 500, maxValue: 5000 });
}

function parseNoaaN2oMonthlyCsv(rawCsv: string): DailyPoint[] {
  return parseNoaaMonthlyGreenhouseGasCsv(rawCsv, { minValue: 200, maxValue: 500 });
}

function parseRutgersMonthlySnowCoverText(rawText: string): DailyPoint[] {
  const points: DailyPoint[] = [];
  const lines = String(rawText ?? "").split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const columns = line.split(/\s+/);
    if (columns.length < 3) continue;

    const year = Number(columns[0]);
    const month = Number(columns[1]);
    const squareKilometers = toFiniteNumber(columns[2]);
    const date = formatDateFromParts(year, month, 1);
    if (!date || squareKilometers == null || squareKilometers <= 0) continue;

    points.push({
      date,
      value: Math.round((squareKilometers / 1_000_000) * 1000) / 1000,
    });
  }

  return normalizePoints(points);
}

function parseNoaaAggiCsv(rawCsv: string): DailyPoint[] {
  const points: DailyPoint[] = [];
  const lines = rawCsv.split(/\r?\n/);
  let yearColumn = -1;
  let aggiColumn = -1;
  let hasHeader = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const columns = line.split(",").map((col) => col.replace(/"/g, "").trim());
    if (!hasHeader) {
      const header = columns.map((col) => col.toLowerCase());
      yearColumn = header.indexOf("year");
      aggiColumn = header.findIndex((col) => col === "aggi" || col.includes("1990"));
      if (aggiColumn < 0) {
        aggiColumn = header.findIndex((col) => col.includes("= 1"));
      }
      hasHeader = true;
      continue;
    }

    if (yearColumn < 0 || aggiColumn < 0) continue;
    if (columns.length <= yearColumn || columns.length <= aggiColumn) continue;

    const year = Number(columns[yearColumn]);
    const value = toFiniteNumber(columns[aggiColumn]);
    if (!Number.isFinite(year) || year < 1970 || year > 2200 || value == null) continue;

    const date = formatDateFromParts(year, 1, 1);
    if (!date) continue;
    points.push({ date, value });
  }

  return normalizePoints(points);
}

function parseLaspTsisTsiDailyCsv(rawCsv: string): DailyPoint[] {
  const points: DailyPoint[] = [];
  const lines = String(rawCsv ?? "").split(/\r?\n/);
  let timeColumn = -1;
  let valueColumn = -1;
  let hasHeader = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const columns = line.split(",").map((col) => col.replace(/"/g, "").trim());
    if (!hasHeader) {
      const header = columns.map((col) => col.toLowerCase());
      timeColumn = header.findIndex((col) => col.startsWith("time"));
      valueColumn = header.findIndex((col) => col.startsWith("tsi_1au"));
      hasHeader = true;
      continue;
    }

    if (timeColumn < 0 || valueColumn < 0) continue;
    if (columns.length <= timeColumn || columns.length <= valueColumn) continue;

    const julianDate = toFiniteNumber(columns[timeColumn]);
    const value = toFiniteNumber(columns[valueColumn]);
    if (julianDate == null || value == null || value <= 0) continue;

    const date = dateFromJulianDate(julianDate);
    if (!date) continue;
    points.push({ date, value });
  }

  return normalizePoints(points);
}

function parseLaspNrl2TsiMonthlyCsv(rawCsv: string): DailyPoint[] {
  const points: DailyPoint[] = [];
  const lines = String(rawCsv ?? "").split(/\r?\n/);
  let timeColumn = -1;
  let valueColumn = -1;
  let hasHeader = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const columns = line.split(",").map((col) => col.replace(/"/g, "").trim());
    if (!hasHeader) {
      const header = columns.map((col) => col.toLowerCase());
      timeColumn = header.findIndex((col) => col.startsWith("time"));
      valueColumn = header.findIndex((col) => col.startsWith("irradiance"));
      hasHeader = true;
      continue;
    }

    if (timeColumn < 0 || valueColumn < 0) continue;
    if (columns.length <= timeColumn || columns.length <= valueColumn) continue;

    const daysSince1610 = toFiniteNumber(columns[timeColumn]);
    const value = toFiniteNumber(columns[valueColumn]);
    if (daysSince1610 == null || value == null || value <= 0) continue;

    const date = dateFromDaysSince1610(daysSince1610);
    if (!date) continue;
    points.push({ date: `${date.slice(0, 7)}-01`, value });
  }

  return normalizePoints(points);
}

function monthlyMeanSeries(points: DailyPoint[]): DailyPoint[] {
  const buckets = new Map<string, number[]>();
  for (const point of points) {
    const date = String(point.date ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const monthDate = `${date.slice(0, 7)}-01`;
    const values = buckets.get(monthDate) ?? [];
    values.push(Number(point.value));
    buckets.set(monthDate, values);
  }

  return normalizePoints(
    Array.from(buckets.entries()).map(([date, values]) => ({
      date,
      value: values.reduce((sum, value) => sum + value, 0) / values.length,
    }))
  );
}

function mergeNrl2WithTsisExtension(nrl2MonthlyPoints: DailyPoint[], tsisDailyPoints: DailyPoint[]): DailyPoint[] {
  const nrl2Monthly = normalizePoints(nrl2MonthlyPoints);
  const tsisMonthly = monthlyMeanSeries(tsisDailyPoints);
  if (!nrl2Monthly.length) return tsisMonthly;
  if (!tsisMonthly.length) return nrl2Monthly;

  const nrl2ByDate = new Map(nrl2Monthly.map((point) => [point.date, point.value]));
  const overlapDifferences = tsisMonthly
    .filter((point) => nrl2ByDate.has(point.date))
    .map((point) => point.value - (nrl2ByDate.get(point.date) ?? 0));
  const overlapOffset = overlapDifferences.length
    ? overlapDifferences.reduce((sum, value) => sum + value, 0) / overlapDifferences.length
    : 0;
  const lastNrl2Date = nrl2Monthly[nrl2Monthly.length - 1].date;
  const tsisExtension = tsisMonthly
    .filter((point) => point.date > lastNrl2Date)
    .map((point) => ({ date: point.date, value: point.value - overlapOffset }));

  return normalizePoints([...nrl2Monthly, ...tsisExtension]);
}

function parseLooseDateToken(token: string): string | null {
  const value = token.trim();
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;

  const yearMonth = /^(\d{4})-(\d{1,2})$/.exec(value);
  if (yearMonth) {
    const year = Number(yearMonth[1]);
    const month = Number(yearMonth[2]);
    return formatDateFromParts(year, month, 1);
  }

  const slashDate = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (slashDate) {
    const month = Number(slashDate[1]);
    const day = Number(slashDate[2]);
    const year = Number(slashDate[3]);
    return formatDateFromParts(year, month, day);
  }

  const decimalYear = toFiniteNumber(value);
  if (decimalYear != null) return dateFromDecimalYear(decimalYear);
  return null;
}

function parseNceiOceanHeatContentCsv(rawCsv: string): DailyPoint[] {
  const points: DailyPoint[] = [];
  const lines = rawCsv.split(/\r?\n/);
  let dateColumn = -1;
  let valueColumn = -1;
  let hasHeader = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const columns = line.split(",").map((col) => col.replace(/"/g, "").trim());
    if (!hasHeader) {
      const directDate = columns.length > 0 ? parseLooseDateToken(columns[0]) : null;
      const directValue = columns.length > 1 ? toFiniteNumber(columns[1]) : null;
      if (directDate && directValue != null) {
        points.push({ date: directDate, value: directValue });
        dateColumn = 0;
        valueColumn = 1;
        hasHeader = true;
        continue;
      }

      const header = columns.map((col) => col.toLowerCase());
      dateColumn = header.indexOf("date");
      valueColumn = header.findIndex((col) => col === "value" || col.includes("heat") || col.includes("global"));
      hasHeader = true;
      continue;
    }

    if (dateColumn < 0 || valueColumn < 0) {
      valueColumn = columns.length > 1 ? 1 : -1;
    }
    if (dateColumn < 0 || valueColumn < 0) continue;
    if (columns.length <= dateColumn || columns.length <= valueColumn) continue;

    const date = parseLooseDateToken(columns[dateColumn]);
    const value = toFiniteNumber(columns[valueColumn]);
    if (!date || value == null) continue;
    points.push({ date, value });
  }

  return normalizePoints(points);
}

function parseGlobalMeanSeaLevelText(rawText: string): DailyPoint[] {
  const points: DailyPoint[] = [];
  const lines = rawText.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const columns = line.split(/\s+/).map((col) => col.trim());
    if (columns.length < 2) continue;

    const decimalYear = toFiniteNumber(columns[0]);
    const value = toFiniteNumber(columns[1]);
    if (decimalYear == null || value == null) continue;

    const date = dateFromDecimalYear(decimalYear);
    if (!date) continue;
    points.push({ date, value });
  }

  return normalizePoints(points);
}

function parseEcmwfClimatePulseGlobal2tDailyCsv(rawCsv: string): DailyPoint[] {
  const points: DailyPoint[] = [];
  const lines = rawCsv.split(/\r?\n/);
  let dateColumn = -1;
  let anomalyColumn = -1;
  let hasHeader = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const columns = line.split(",").map((col) => col.replace(/"/g, "").trim());
    if (!hasHeader) {
      const header = columns.map((col) => col.toLowerCase());
      dateColumn = header.indexOf("date");
      anomalyColumn = header.indexOf("ano_91-20");
      hasHeader = true;
      continue;
    }

    if (dateColumn < 0 || anomalyColumn < 0) continue;
    if (columns.length <= dateColumn || columns.length <= anomalyColumn) continue;

    const date = columns[dateColumn];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

    const anomaly19912020 = toFiniteNumber(columns[anomalyColumn]);
    if (anomaly19912020 == null) continue;
    const value = anomaly19912020 + ECMWF_PREINDUSTRIAL_OFFSET_C;

    points.push({ date, value });
  }

  return normalizePoints(points);
}

function extractLatestCeresEebafDatasetName(rawHtml: string): string | null {
  const matches = rawHtml.match(NASA_CERES_EBAF_FILE_PATTERN) ?? [];
  if (!matches.length) return null;
  const ordered = matches.sort();
  return ordered[ordered.length - 1] ?? null;
}

function buildCeresEarthEnergyImbalanceAsciiUrl(fileName: string): string {
  return `${NASA_CERES_EBAF_OPENDAP_BASE_URL}/${fileName}.ascii?time,gtoa_net_all_mon`;
}

function parseCeresEarthEnergyImbalanceAscii(rawText: string): DailyPoint[] {
  const lines = rawText.split(/\r?\n/);
  let timeValues: number[] = [];
  let fluxValues: number[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("time,")) {
      timeValues = line
        .split(",")
        .slice(1)
        .map((token) => toFiniteNumber(token))
        .filter((value): value is number => value != null);
    } else if (line.startsWith("gtoa_net_all_mon.gtoa_net_all_mon,")) {
      fluxValues = line
        .split(",")
        .slice(1)
        .map((token) => toFiniteNumber(token))
        .filter((value): value is number => value != null && value > -998);
    }
  }

  if (!timeValues.length || !fluxValues.length) return [];

  const points: DailyPoint[] = [];
  const length = Math.min(timeValues.length, fluxValues.length);
  for (let index = 0; index < length; index += 1) {
    const dayOffset = timeValues[index];
    const value = fluxValues[index];
    if (!Number.isFinite(dayOffset) || !Number.isFinite(value)) continue;
    const date = monthDateFromUtcTimestamp(NASA_CERES_EBAF_TIME_BASE_UTC + dayOffset * DAY_MS);
    if (!date) continue;
    points.push({ date, value });
  }

  return normalizePoints(points);
}

function readUint16Le(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32Le(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  ) >>> 0;
}

async function inflateRawDeflateText(bytes: Uint8Array): Promise<string> {
  const DecompressionStreamCtor = (globalThis as unknown as {
    DecompressionStream?: new (format: string) => unknown;
  }).DecompressionStream;
  if (!DecompressionStreamCtor) {
    throw new Error("Browser does not support DecompressionStream.");
  }

  let lastError: unknown = null;
  for (const format of ["deflate-raw", "deflate"]) {
    try {
      const compressedBuffer = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(compressedBuffer).set(bytes);
      const compressedStream = new Blob([compressedBuffer]).stream();
      const inflatedStream = compressedStream.pipeThrough(new DecompressionStreamCtor(format) as never);
      return await new Response(inflatedStream).text();
    } catch (error) {
      lastError = error;
    }
  }

  const reason = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(`Unable to decompress ZIP entry: ${reason}`);
}

async function extractZipEntryText(zipBytes: Uint8Array, entryName: string): Promise<string | null> {
  if (zipBytes.length < 22) return null;

  let eocdOffset = -1;
  for (let offset = zipBytes.length - 22; offset >= 0; offset -= 1) {
    if (readUint32Le(zipBytes, offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) return null;

  const entryCount = readUint16Le(zipBytes, eocdOffset + 10);
  const centralDirectoryOffset = readUint32Le(zipBytes, eocdOffset + 16);
  const decoder = new TextDecoder();
  let offset = centralDirectoryOffset;

  for (let index = 0; index < entryCount; index += 1) {
    if (readUint32Le(zipBytes, offset) !== 0x02014b50) break;

    const compressionMethod = readUint16Le(zipBytes, offset + 10);
    const compressedSize = readUint32Le(zipBytes, offset + 20);
    const fileNameLength = readUint16Le(zipBytes, offset + 28);
    const extraFieldLength = readUint16Le(zipBytes, offset + 30);
    const commentLength = readUint16Le(zipBytes, offset + 32);
    const localHeaderOffset = readUint32Le(zipBytes, offset + 42);
    const fileName = decoder.decode(zipBytes.subarray(offset + 46, offset + 46 + fileNameLength));

    if (fileName === entryName) {
      if (readUint32Le(zipBytes, localHeaderOffset) !== 0x04034b50) return null;

      const localFileNameLength = readUint16Le(zipBytes, localHeaderOffset + 26);
      const localExtraLength = readUint16Le(zipBytes, localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localFileNameLength + localExtraLength;
      const dataEnd = dataStart + compressedSize;
      const compressedBytes = zipBytes.subarray(dataStart, dataEnd);

      if (compressionMethod === 0) return decoder.decode(compressedBytes);
      if (compressionMethod === 8) return await inflateRawDeflateText(compressedBytes);
      return null;
    }

    offset += 46 + fileNameLength + extraFieldLength + commentLength;
  }

  return null;
}

function extractWgmsAmceZipUrl(rawHtml: string | null | undefined): string | null {
  const matches = String(rawHtml ?? "").match(WGMS_AMCE_ZIP_PATTERN) ?? [];
  if (!matches.length) return null;
  return new URL(matches[matches.length - 1], WGMS_MASS_CHANGE_ESTIMATES_URL).toString();
}

function parseWgmsGlobalGlacierCsv(rawCsv: string): DailyPoint[] {
  const points: DailyPoint[] = [];
  const lines = String(rawCsv ?? "").split(/\r?\n/);
  let yearColumn = -1;
  let gtColumn = -1;
  let hasHeader = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const columns = line.split(",").map((column) => column.replace(/"/g, "").trim());
    if (!hasHeader) {
      const header = columns.map((column) => column.toLowerCase());
      yearColumn = header.indexOf("year");
      gtColumn = header.indexOf("gt");
      hasHeader = true;
      continue;
    }

    if (yearColumn < 0 || gtColumn < 0) continue;
    if (columns.length <= yearColumn || columns.length <= gtColumn) continue;

    const year = Number(columns[yearColumn]);
    const value = toFiniteNumber(columns[gtColumn]);
    if (!Number.isFinite(year) || year < 1900 || year > 2200 || value == null) continue;

    const date = formatDateFromParts(year, 1, 1);
    if (!date) continue;
    points.push({ date, value });
  }

  return normalizePoints(points);
}

function parseWgmsReferenceGlacierMassBalanceCsv(rawCsv: string): DailyPoint[] {
  const points: DailyPoint[] = [];
  const lines = String(rawCsv ?? "").split(/\r?\n/);
  let yearColumn = -1;
  let valueColumn = -1;
  let hasHeader = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const columns = line.split(",").map((column) => column.replace(/"/g, "").trim());
    if (!hasHeader) {
      const header = columns.map((column) => column.replace(/^\uFEFF/, "").toLowerCase());
      yearColumn = header.findIndex((column) => column === "year");
      valueColumn = header.findIndex((column) => column === "ref_regionavg" || column.includes("regionavg"));
      hasHeader = true;
      continue;
    }

    if (yearColumn < 0 || valueColumn < 0) continue;
    if (columns.length <= yearColumn || columns.length <= valueColumn) continue;

    const year = Number(columns[yearColumn]);
    const millimetersWaterEquivalent = toFiniteNumber(columns[valueColumn]);
    if (!Number.isFinite(year) || year < 1900 || year > 2200 || millimetersWaterEquivalent == null) continue;

    const date = formatDateFromParts(year, 1, 1);
    if (!date) continue;
    points.push({ date, value: Math.round((millimetersWaterEquivalent / 1000) * 1000) / 1000 });
  }

  return normalizePoints(points);
}

function parseNoaaCpcOniText(rawText: string): DailyPoint[] {
  const points: DailyPoint[] = [];
  const centerMonthBySeason: Record<string, number> = {
    DJF: 1,
    JFM: 2,
    FMA: 3,
    MAM: 4,
    AMJ: 5,
    MJJ: 6,
    JJA: 7,
    JAS: 8,
    ASO: 9,
    SON: 10,
    OND: 11,
    NDJ: 12,
  };

  for (const rawLine of String(rawText ?? "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^seas\b/i.test(line)) continue;

    // RONI rows are "SEAS YR ANOM", ONI rows "SEAS YR TOTAL ANOM": the anomaly is last.
    const columns = line.split(/\s+/);
    if (columns.length < 3) continue;

    const season = columns[0];
    const year = Number(columns[1]);
    const anomaly = toFiniteNumber(columns[columns.length - 1]);
    const centerMonth = centerMonthBySeason[season];
    if (!Number.isFinite(year) || !Number.isFinite(centerMonth) || anomaly == null) continue;

    const date = formatDateFromParts(year, centerMonth, 1);
    if (!date) continue;
    points.push({ date, value: anomaly });
  }

  return normalizePoints(points);
}

function parseNoaaCpcMonthlyIndexTable(rawText: string): DailyPoint[] {
  const points: DailyPoint[] = [];

  for (const rawLine of String(rawText ?? "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^jan\b/i.test(line)) continue;

    const columns = line.split(/\s+/);
    if (columns.length < 2) continue;

    const year = Number(columns[0]);
    if (!Number.isFinite(year) || year < 1800 || year > 2200) continue;

    const availableMonths = Math.min(12, columns.length - 1);
    for (let month = 1; month <= availableMonths; month += 1) {
      const value = toFiniteNumber(columns[month]);
      if (value == null || value <= -90) continue;
      const date = formatDateFromParts(year, month, 1);
      if (!date) continue;
      points.push({ date, value });
    }
  }

  return normalizePoints(points);
}

// Mirrors parseNoaaCpcSoiText in scripts/source-parsers.mjs: read only the first
// (sea-level-pressure anomaly) table and tokenize the fixed-width month columns.
function parseNoaaCpcSoiText(rawText: string): DailyPoint[] {
  const points: DailyPoint[] = [];
  let tablesSeen = 0;

  for (const rawLine of String(rawText ?? "").split(/\r?\n/)) {
    if (/^\s*YEAR\s+JAN\b/i.test(rawLine)) {
      tablesSeen += 1;
      if (tablesSeen > 1) break;
      continue;
    }
    if (tablesSeen !== 1) continue;

    const yearMatch = /^\s*(\d{4})/.exec(rawLine);
    if (!yearMatch) continue;
    const year = Number(yearMatch[1]);
    const values = rawLine.slice(yearMatch[0].length).match(/-?\d+(?:\.\d+)?/g) ?? [];
    for (let index = 0; index < Math.min(12, values.length); index += 1) {
      const value = toFiniteNumber(values[index]);
      if (value == null || value <= -90) continue;
      const date = formatDateFromParts(year, index + 1, 1);
      if (!date) continue;
      points.push({ date, value });
    }
  }

  return normalizePoints(points);
}

function parseImbieCumulativeMassLossCsv(rawCsv: string): DailyPoint[] {
  const rows: Array<{ date: string; cumulativeMassBalance: number }> = [];
  const lines = String(rawCsv ?? "").split(/\r?\n/);
  let yearColumn = -1;
  let cumulativeColumn = -1;
  let hasHeader = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const columns = line.split(",").map((column) => column.replace(/"/g, "").trim());
    if (!hasHeader) {
      const header = columns.map((column) => column.replace(/^\uFEFF/, "").toLowerCase());
      yearColumn = header.indexOf("year");
      cumulativeColumn = header.findIndex((column) => column === "cumulative mass balance (gt)");
      hasHeader = true;
      continue;
    }

    if (yearColumn < 0 || cumulativeColumn < 0) continue;
    if (columns.length <= yearColumn || columns.length <= cumulativeColumn) continue;

    const decimalYear = toFiniteNumber(columns[yearColumn]);
    const cumulativeMassBalance = toFiniteNumber(columns[cumulativeColumn]);
    if (decimalYear == null || cumulativeMassBalance == null) continue;

    const date = dateFromDecimalYear(decimalYear);
    if (!date) continue;
    rows.push({ date, cumulativeMassBalance });
  }

  if (!rows.length) return [];
  const baseline = rows[0].cumulativeMassBalance;
  return normalizePoints(
    rows.map((row) => ({
      date: row.date,
      value: Math.round((baseline - row.cumulativeMassBalance) * 1000) / 1000,
    }))
  );
}

function parseNasaMassVariationChartJson(payload: unknown): DailyPoint[] {
  if (!isRecord(payload) || !Array.isArray(payload.items)) return [];

  const points: DailyPoint[] = [];
  for (const item of payload.items) {
    if (!isRecord(item) || item.y == null) continue;
    const year = Number(item.year);
    const month = Number(item.month);
    const day = Number(item.day);
    const value = toFiniteNumber(item.y);
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day) || value == null) continue;
    const date = formatDateFromParts(year, month, day);
    if (!date) continue;
    points.push({ date, value });
  }

  return normalizePoints(points);
}

function buildCumulativeLossSeries(points: DailyPoint[]): DailyPoint[] {
  const normalized = normalizePoints(points);
  if (!normalized.length) return [];

  const baseline = normalized[0].value;
  return normalized.map((point) => ({
    date: point.date,
    value: Math.round((baseline - point.value) * 1000) / 1000,
  }));
}

function mergeSeaIceSeries(north: DailyPoint[], south: DailyPoint[]): DailyPoint[] {
  const northMap = new Map<string, number>(north.map((point) => [point.date, point.value]));
  const southMap = new Map<string, number>(south.map((point) => [point.date, point.value]));

  const dates = Array.from(new Set([...northMap.keys(), ...southMap.keys()]));
  const merged: DailyPoint[] = [];

  for (const date of dates) {
    const northValue = northMap.get(date);
    const southValue = southMap.get(date);
    if (northValue == null || southValue == null) continue;
    merged.push({
      date,
      value: northValue + southValue,
    });
  }

  return normalizePoints(merged);
}

interface TemperatureSeriesBundle {
  absolute: DailyPoint[] | null;
  anomaly: DailyPoint[] | null;
}

async function loadSurfaceTempSeriesBundle(): Promise<TemperatureSeriesBundle> {
  const payload = await fetchJson(ERA5_GLOBAL_SURFACE_TEMP_URL);
  if (!payload) return { absolute: null, anomaly: null };
  const absolute = sanitizeSeries(parseReanalyzerDailyJson(payload), {
    minValue: 5,
    maxValue: 40,
    maxAgeDays: 20,
  });
  const anomaly = filterSeriesToReferenceDates(
    sanitizeSeries(parseReanalyzerDailyAnomalyJson(payload, "1991-2020"), {
      minValue: -10,
      maxValue: 10,
      maxAgeDays: 20,
    }),
    absolute
  );
  return {
    absolute: absolute.length ? absolute : null,
    anomaly: anomaly.length ? anomaly : null,
  };
}

async function loadSeaSurfaceTempSeriesBundle(): Promise<TemperatureSeriesBundle> {
  const payload = await fetchJson(OISST_GLOBAL_SST_URL);
  if (!payload) return { absolute: null, anomaly: null };
  const absolute = sanitizeSeries(parseReanalyzerDailyJson(payload), {
    minValue: 10,
    maxValue: 40,
    maxAgeDays: 45,
  });
  const anomaly = filterSeriesToReferenceDates(
    sanitizeSeries(parseReanalyzerDailyAnomalyJson(payload, "1991-2020"), {
      minValue: -10,
      maxValue: 10,
      maxAgeDays: 45,
    }),
    absolute
  );
  return {
    absolute: absolute.length ? absolute : null,
    anomaly: anomaly.length ? anomaly : null,
  };
}

interface RegionalTemperatureSeriesBundle {
  northernHemisphere: DailyPoint[] | null;
  southernHemisphere: DailyPoint[] | null;
  arctic: DailyPoint[] | null;
  antarctic: DailyPoint[] | null;
  northAtlanticSst: DailyPoint[] | null;
  nino34Sst: DailyPoint[] | null;
  northernHemisphereAnomaly: DailyPoint[] | null;
  southernHemisphereAnomaly: DailyPoint[] | null;
  arcticAnomaly: DailyPoint[] | null;
  antarcticAnomaly: DailyPoint[] | null;
  northAtlanticSstAnomaly: DailyPoint[] | null;
  nino34SstAnomaly: DailyPoint[] | null;
}

async function loadRegionalTemperatureSeriesBundle(): Promise<RegionalTemperatureSeriesBundle> {
  const [nhPayload, shPayload, arcticPayload, antarcticPayload, northAtlanticSstPayload, nino34SstPayload] = await Promise.all([
    fetchJson(ERA5_NH_SURFACE_TEMP_URL),
    fetchJson(ERA5_SH_SURFACE_TEMP_URL),
    fetchJson(ERA5_ARCTIC_SURFACE_TEMP_URL),
    fetchJson(ERA5_ANTARCTIC_SURFACE_TEMP_URL),
    fetchJson(OISST_NORTH_ATLANTIC_SST_URL),
    fetchJson(OISST_NINO34_SST_URL),
  ]);

  const northernHemisphere = nhPayload
    ? sanitizeSeries(parseReanalyzerDailyJson(nhPayload), {
        minValue: -20,
        maxValue: 40,
        maxAgeDays: 20,
      })
    : [];
  const northernHemisphereAnomaly = nhPayload
    ? filterSeriesToReferenceDates(
        sanitizeSeries(parseReanalyzerDailyAnomalyJson(nhPayload, "1991-2020"), {
          minValue: -10,
          maxValue: 10,
          maxAgeDays: 20,
        }),
        northernHemisphere
      )
    : [];

  const southernHemisphere = shPayload
    ? sanitizeSeries(parseReanalyzerDailyJson(shPayload), {
        minValue: -20,
        maxValue: 35,
        maxAgeDays: 20,
      })
    : [];
  const southernHemisphereAnomaly = shPayload
    ? filterSeriesToReferenceDates(
        sanitizeSeries(parseReanalyzerDailyAnomalyJson(shPayload, "1991-2020"), {
          minValue: -10,
          maxValue: 10,
          maxAgeDays: 20,
        }),
        southernHemisphere
      )
    : [];

  const arctic = arcticPayload
    ? sanitizeSeries(parseReanalyzerDailyJson(arcticPayload), {
        minValue: -70,
        maxValue: 25,
        maxAgeDays: 20,
      })
    : [];
  const arcticAnomaly = arcticPayload
    ? filterSeriesToReferenceDates(
        sanitizeSeries(parseReanalyzerDailyAnomalyJson(arcticPayload, "1991-2020"), {
          minValue: -10,
          maxValue: 10,
          maxAgeDays: 20,
        }),
        arctic
      )
    : [];

  const antarctic = antarcticPayload
    ? sanitizeSeries(parseReanalyzerDailyJson(antarcticPayload), {
        minValue: -80,
        maxValue: 25,
        maxAgeDays: 20,
      })
    : [];
  const antarcticAnomaly = antarcticPayload
    ? filterSeriesToReferenceDates(
        sanitizeSeries(parseReanalyzerDailyAnomalyJson(antarcticPayload, "1991-2020"), {
          minValue: -10,
          maxValue: 10,
          maxAgeDays: 20,
        }),
        antarctic
      )
    : [];

  const northAtlanticSst = northAtlanticSstPayload
    ? sanitizeSeries(parseReanalyzerDailyJson(northAtlanticSstPayload), {
        minValue: -5,
        maxValue: 40,
        maxAgeDays: 45,
      })
    : [];
  const northAtlanticSstAnomaly = northAtlanticSstPayload
    ? filterSeriesToReferenceDates(
        sanitizeSeries(parseReanalyzerDailyAnomalyJson(northAtlanticSstPayload, "1991-2020"), {
          minValue: -10,
          maxValue: 10,
          maxAgeDays: 45,
        }),
        northAtlanticSst
      )
    : [];
  const nino34Sst = nino34SstPayload
    ? sanitizeSeries(parseReanalyzerDailyJson(nino34SstPayload), {
        minValue: 15,
        maxValue: 35,
        maxAgeDays: 45,
      })
    : [];
  const nino34SstAnomaly = nino34SstPayload
    ? filterSeriesToReferenceDates(
        sanitizeSeries(parseReanalyzerDailyAnomalyJson(nino34SstPayload, "1991-2020"), {
          minValue: -10,
          maxValue: 10,
          maxAgeDays: 45,
        }),
        nino34Sst
      )
    : [];

  return {
    northernHemisphere: northernHemisphere.length ? northernHemisphere : null,
    southernHemisphere: southernHemisphere.length ? southernHemisphere : null,
    arctic: arctic.length ? arctic : null,
    antarctic: antarctic.length ? antarctic : null,
    northAtlanticSst: northAtlanticSst.length ? northAtlanticSst : null,
    nino34Sst: nino34Sst.length ? nino34Sst : null,
    northernHemisphereAnomaly: northernHemisphereAnomaly.length ? northernHemisphereAnomaly : null,
    southernHemisphereAnomaly: southernHemisphereAnomaly.length ? southernHemisphereAnomaly : null,
    arcticAnomaly: arcticAnomaly.length ? arcticAnomaly : null,
    antarcticAnomaly: antarcticAnomaly.length ? antarcticAnomaly : null,
    northAtlanticSstAnomaly: northAtlanticSstAnomaly.length ? northAtlanticSstAnomaly : null,
    nino34SstAnomaly: nino34SstAnomaly.length ? nino34SstAnomaly : null,
  };
}

interface SeaIceSeriesBundle {
  global: DailyPoint[] | null;
  arctic: DailyPoint[] | null;
  antarctic: DailyPoint[] | null;
}

async function loadSeaIceSeriesBundle(): Promise<SeaIceSeriesBundle> {
  const [northCsv, southCsv] = await Promise.all([fetchText(NSIDC_NORTH_DAILY_EXTENT_URL), fetchText(NSIDC_SOUTH_DAILY_EXTENT_URL)]);

  const arctic = northCsv
    ? sanitizeSeries(parseNsidcDailyExtentCsv(northCsv), {
        minValue: 0,
        maxValue: 30,
        maxAgeDays: 20,
      })
    : [];

  const antarctic = southCsv
    ? sanitizeSeries(parseNsidcDailyExtentCsv(southCsv), {
        minValue: 0,
        maxValue: 35,
        maxAgeDays: 20,
      })
    : [];

  const global = arctic.length && antarctic.length
    ? sanitizeSeries(mergeSeaIceSeries(arctic, antarctic), {
        minValue: 0,
        maxValue: 60,
        maxAgeDays: 20,
      })
    : [];

  return {
    global: global.length ? global : null,
    arctic: arctic.length ? arctic : null,
    antarctic: antarctic.length ? antarctic : null,
  };
}

async function loadCo2Series(): Promise<DailyPoint[] | null> {
  const csv = await fetchText(NOAA_MAUNA_LOA_CO2_DAILY_URL);
  if (!csv) return null;
  const points = sanitizeSeries(parseNoaaCo2DailyCsv(csv), {
    minValue: 200,
    maxValue: 700,
    maxAgeDays: 120,
  });
  return points.length ? points : null;
}

async function loadCh4Series(): Promise<DailyPoint[] | null> {
  const csv = await fetchText(NOAA_GLOBAL_CH4_MONTHLY_URL);
  if (!csv) return null;
  const points = sanitizeSeries(parseNoaaCh4MonthlyCsv(csv), {
    minValue: 1000,
    maxValue: 3000,
    maxAgeDays: 220,
  });
  return points.length ? points : null;
}

async function loadN2oSeries(): Promise<DailyPoint[] | null> {
  const csv = await fetchText(NOAA_GLOBAL_N2O_MONTHLY_URL);
  if (!csv) return null;
  const points = sanitizeSeries(parseNoaaN2oMonthlyCsv(csv), {
    minValue: 200,
    maxValue: 500,
    maxAgeDays: 220,
  });
  return points.length ? points : null;
}

async function loadAggiSeries(): Promise<DailyPoint[] | null> {
  const csv = await fetchText(NOAA_AGGI_CSV_URL);
  if (!csv) return null;
  const points = sanitizeSeries(parseNoaaAggiCsv(csv), {
    minValue: 0.5,
    maxValue: 3.5,
    maxAgeDays: 1000,
  });
  return points.length ? points : null;
}

async function loadNorthernHemisphereSnowCoverSeries(): Promise<DailyPoint[] | null> {
  const text = await fetchText(RUTGERS_NH_SNOW_COVER_MONTHLY_URL);
  if (!text) return null;
  const points = sanitizeSeries(parseRutgersMonthlySnowCoverText(text), {
    minValue: 0,
    maxValue: 60,
    maxAgeDays: 120,
  });
  return points.length ? points : null;
}

async function loadIncomingSolarEnergySeries(): Promise<DailyPoint[] | null> {
  const [nrl2Csv, tsisCsv] = await Promise.all([fetchText(LASP_NRL2_TSI_MONTHLY_URL), fetchText(LASP_TSIS_TSI_DAILY_URL)]);
  if (!nrl2Csv && !tsisCsv) return null;
  const points = sanitizeSeries(mergeNrl2WithTsisExtension(parseLaspNrl2TsiMonthlyCsv(nrl2Csv ?? ""), parseLaspTsisTsiDailyCsv(tsisCsv ?? "")), {
    minValue: 1358,
    maxValue: 1364,
    maxAgeDays: 220,
  });
  return points.length ? points : null;
}

async function loadNino34IndexSeries(): Promise<DailyPoint[] | null> {
  const text = await fetchText(NOAA_CPC_RONI_URL);
  if (!text) return null;
  const points = sanitizeSeries(parseNoaaCpcOniText(text), {
    minValue: -4,
    maxValue: 4,
    maxAgeDays: 220,
  });
  return points.length ? points : null;
}

async function loadMonthlyClimateIndexSeries(
  url: string,
  parser: (text: string) => DailyPoint[]
): Promise<DailyPoint[] | null> {
  const text = await fetchText(url);
  if (!text) return null;
  const points = sanitizeSeries(parser(text), {
    minValue: -8,
    maxValue: 8,
    maxAgeDays: 220,
  });
  return points.length ? points : null;
}

interface OceanSeriesBundle {
  globalMeanSeaLevel: DailyPoint[] | null;
  oceanHeatContent: DailyPoint[] | null;
  earthEnergyImbalance: DailyPoint[] | null;
}

async function loadOceanSeriesBundle(): Promise<OceanSeriesBundle> {
  const [gmslText, ohcCsv, ceresContentsHtml] = await Promise.all([
    loadGlobalMeanSeaLevelText(),
    fetchText(NOAA_OCEAN_HEAT_CONTENT_2000M_URL),
    fetchText(NASA_CERES_EBAF_OPENDAP_DIRECTORY_URL),
  ]);

  const globalMeanSeaLevel = gmslText
    ? sanitizeSeries(parseGlobalMeanSeaLevelText(gmslText), {
        minValue: -200,
        maxValue: 300,
        maxAgeDays: 450,
      })
    : [];

  const oceanHeatContent = ohcCsv
    ? sanitizeSeries(parseNceiOceanHeatContentCsv(ohcCsv), {
        minValue: -50,
        maxValue: 120,
        maxAgeDays: 900,
      })
    : [];

  const ceresFileName = ceresContentsHtml ? extractLatestCeresEebafDatasetName(ceresContentsHtml) : null;
  const ceresAscii = ceresFileName ? await fetchText(buildCeresEarthEnergyImbalanceAsciiUrl(ceresFileName)) : null;
  const earthEnergyImbalance = ceresAscii
    ? sanitizeSeries(parseCeresEarthEnergyImbalanceAscii(ceresAscii), {
        minValue: -20,
        maxValue: 20,
        maxAgeDays: 220,
      })
    : [];

  return {
    globalMeanSeaLevel: globalMeanSeaLevel.length ? globalMeanSeaLevel : null,
    oceanHeatContent: oceanHeatContent.length ? oceanHeatContent : null,
    earthEnergyImbalance: earthEnergyImbalance.length ? earthEnergyImbalance : null,
  };
}

async function loadDailyGlobalMeanTemperatureAnomalySeries(): Promise<DailyPoint[] | null> {
  const csv = await fetchText(ECMWF_CLIMATE_PULSE_GLOBAL_2T_DAILY_URL);
  if (!csv) return null;
  const points = sanitizeSeries(parseEcmwfClimatePulseGlobal2tDailyCsv(csv), {
    minValue: -10,
    maxValue: 10,
    maxAgeDays: 20,
  });
  return points.length ? points : null;
}

async function loadGlobalGlacierMassBalanceSeries(): Promise<DailyPoint[] | null> {
  const wgmsHtml = await fetchText(WGMS_MASS_CHANGE_ESTIMATES_URL);
  const wgmsAmceZipUrl = extractWgmsAmceZipUrl(wgmsHtml);
  if (!wgmsAmceZipUrl) return null;

  const wgmsAmceZipBytes = await fetchBinary(wgmsAmceZipUrl);
  if (!wgmsAmceZipBytes) return null;

  const wgmsGlobalCsv = await extractZipEntryText(wgmsAmceZipBytes, WGMS_AMCE_GLOBAL_CSV_ENTRY);
  if (!wgmsGlobalCsv) return null;

  const points = sanitizeSeries(parseWgmsGlobalGlacierCsv(wgmsGlobalCsv), {
    minValue: -1200,
    maxValue: 250,
    maxAgeDays: 1600,
  });
  return points.length ? points : null;
}

async function loadMountainGlacierMassBalanceSeries(): Promise<DailyPoint[] | null> {
  const csv = await fetchText(WGMS_REFERENCE_GLACIERS_MASS_BALANCE_URL);
  if (!csv) return null;

  const points = sanitizeSeries(parseWgmsReferenceGlacierMassBalanceCsv(csv), {
    minValue: -4,
    maxValue: 2,
    maxAgeDays: 1600,
  });
  return points.length ? points : null;
}

async function loadWestAntarcticIceSheetMassBalanceSeries(): Promise<DailyPoint[] | null> {
  const csv = await fetchText(IMBIE_WEST_ANTARCTICA_MASS_BALANCE_CSV_URL);
  if (!csv) return null;

  const points = sanitizeSeries(parseImbieCumulativeMassLossCsv(csv), {
    minValue: 0,
    maxValue: 4000,
    maxAgeDays: 3200,
  });
  return points.length ? points : null;
}

async function loadIceSheetMassLossSeries(url: string, maxValue: number): Promise<DailyPoint[] | null> {
  const payload = await fetchJson(url);
  const points = sanitizeSeries(buildCumulativeLossSeries(parseNasaMassVariationChartJson(payload)), {
    minValue: 0,
    maxValue,
    maxAgeDays: 430,
  });
  return points.length ? points : null;
}

interface IceSheetAndGlacierSeriesBundle {
  globalGlacierMassBalance: DailyPoint[] | null;
  mountainGlacierMassBalance: DailyPoint[] | null;
  antarcticIceSheetMassBalance: DailyPoint[] | null;
  westAntarcticIceSheetMassBalance: DailyPoint[] | null;
  greenlandIceSheetMassBalance: DailyPoint[] | null;
}

async function loadIceSheetAndGlacierSeriesBundle(): Promise<IceSheetAndGlacierSeriesBundle> {
  const [glacierResult, mountainGlacierResult, antarcticResult, westAntarcticResult, greenlandResult] = await Promise.allSettled([
    loadGlobalGlacierMassBalanceSeries(),
    loadMountainGlacierMassBalanceSeries(),
    loadIceSheetMassLossSeries(NASA_ANTARCTICA_MASS_VARIATION_CHART_URL, 4000),
    loadWestAntarcticIceSheetMassBalanceSeries(),
    loadIceSheetMassLossSeries(NASA_GREENLAND_MASS_VARIATION_CHART_URL, 7000),
  ]);

  return {
    globalGlacierMassBalance: glacierResult.status === "fulfilled" ? glacierResult.value : null,
    mountainGlacierMassBalance: mountainGlacierResult.status === "fulfilled" ? mountainGlacierResult.value : null,
    antarcticIceSheetMassBalance: antarcticResult.status === "fulfilled" ? antarcticResult.value : null,
    westAntarcticIceSheetMassBalance: westAntarcticResult.status === "fulfilled" ? westAntarcticResult.value : null,
    greenlandIceSheetMassBalance: greenlandResult.status === "fulfilled" ? greenlandResult.value : null,
  };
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

  const warnings: string[] = [];
  const liveSeries: Partial<ClimateSeriesBundle> = {};

  const [
    surfaceResult,
    sstResult,
    oceanResult,
    regionalResult,
    seaIceResult,
    co2Result,
    ch4Result,
    n2oResult,
    aggiResult,
    northernHemisphereSnowCoverResult,
    incomingSolarEnergyResult,
    dailyGlobalMeanAnomalyResult,
    iceSheetAndGlacierResult,
    nino34IndexResult,
    naoIndexResult,
    pnaIndexResult,
    soiIndexResult,
    arcticOscillationIndexResult,
  ] = await Promise.allSettled([
    loadSurfaceTempSeriesBundle(),
    loadSeaSurfaceTempSeriesBundle(),
    loadOceanSeriesBundle(),
    loadRegionalTemperatureSeriesBundle(),
    loadSeaIceSeriesBundle(),
    loadCo2Series(),
    loadCh4Series(),
    loadN2oSeries(),
    loadAggiSeries(),
    loadNorthernHemisphereSnowCoverSeries(),
    loadIncomingSolarEnergySeries(),
    loadDailyGlobalMeanTemperatureAnomalySeries(),
    loadIceSheetAndGlacierSeriesBundle(),
    loadNino34IndexSeries(),
    loadMonthlyClimateIndexSeries(NOAA_CPC_NAO_MONTHLY_URL, parseNoaaCpcMonthlyIndexTable),
    loadMonthlyClimateIndexSeries(NOAA_CPC_PNA_MONTHLY_URL, parseNoaaCpcMonthlyIndexTable),
    loadMonthlyClimateIndexSeries(NOAA_CPC_SOI_MONTHLY_URL, parseNoaaCpcSoiText),
    loadMonthlyClimateIndexSeries(NOAA_CPC_AO_MONTHLY_URL, parseNoaaCpcMonthlyIndexTable),
  ]);

  if (surfaceResult.status === "fulfilled" && surfaceResult.value.absolute?.length) {
    liveSeries.global_surface_temperature = surfaceResult.value.absolute;
  } else {
    warnings.push("Live Global Surface Temperature feed was unavailable or stale; using bundled fallback.");
  }

  if (surfaceResult.status === "fulfilled" && surfaceResult.value.anomaly?.length) {
    liveSeries.global_surface_temperature_anomaly = surfaceResult.value.anomaly;
  } else {
    warnings.push("Live Global Surface Temperature Anomaly feed was unavailable or stale; using bundled fallback.");
  }

  if (sstResult.status === "fulfilled" && sstResult.value.absolute?.length) {
    liveSeries.global_sea_surface_temperature = sstResult.value.absolute;
  } else {
    warnings.push("Live Global Sea Surface Temperature feed was unavailable or stale; using bundled fallback.");
  }

  if (sstResult.status === "fulfilled" && sstResult.value.anomaly?.length) {
    liveSeries.global_sea_surface_temperature_anomaly = sstResult.value.anomaly;
  } else {
    warnings.push("Live Global Sea Surface Temperature Anomaly feed was unavailable or stale; using bundled fallback.");
  }

  if (oceanResult.status === "fulfilled") {
    if (oceanResult.value.globalMeanSeaLevel?.length) {
      liveSeries.global_mean_sea_level = oceanResult.value.globalMeanSeaLevel;
    } else {
      warnings.push("Live Global Mean Sea Level feed was unavailable or stale; using bundled fallback.");
    }

    if (oceanResult.value.oceanHeatContent?.length) {
      liveSeries.ocean_heat_content = oceanResult.value.oceanHeatContent;
    } else {
      warnings.push("Live Ocean Heat Content feed was unavailable or stale; using bundled fallback.");
    }

    if (oceanResult.value.earthEnergyImbalance?.length) {
      liveSeries.earth_energy_imbalance = oceanResult.value.earthEnergyImbalance;
    } else {
      warnings.push("Live Earth Energy Imbalance feed was unavailable or stale; using bundled fallback.");
    }
  } else {
    warnings.push("Live Global Mean Sea Level feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Ocean Heat Content feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Earth Energy Imbalance feed was unavailable or stale; using bundled fallback.");
  }

  if (regionalResult.status === "fulfilled") {
    if (regionalResult.value.northernHemisphere?.length) {
      liveSeries.northern_hemisphere_surface_temperature = regionalResult.value.northernHemisphere;
    } else {
      warnings.push("Live Northern Hemisphere Surface Temperature feed was unavailable or stale; using bundled fallback.");
    }

    if (regionalResult.value.southernHemisphere?.length) {
      liveSeries.southern_hemisphere_surface_temperature = regionalResult.value.southernHemisphere;
    } else {
      warnings.push("Live Southern Hemisphere Surface Temperature feed was unavailable or stale; using bundled fallback.");
    }

    if (regionalResult.value.arctic?.length) {
      liveSeries.arctic_surface_temperature = regionalResult.value.arctic;
    } else {
      warnings.push("Live Arctic Surface Temperature feed was unavailable or stale; using bundled fallback.");
    }

    if (regionalResult.value.antarctic?.length) {
      liveSeries.antarctic_surface_temperature = regionalResult.value.antarctic;
    } else {
      warnings.push("Live Antarctic Surface Temperature feed was unavailable or stale; using bundled fallback.");
    }

    if (regionalResult.value.northAtlanticSst?.length) {
      liveSeries.north_atlantic_sea_surface_temperature = regionalResult.value.northAtlanticSst;
    } else {
      warnings.push("Live North Atlantic Sea Surface Temperature feed was unavailable or stale; using bundled fallback.");
    }

    if (regionalResult.value.nino34Sst?.length) {
      liveSeries.daily_nino34_sea_surface_temperature = regionalResult.value.nino34Sst;
    } else {
      warnings.push("Live Daily Sea Surface Temperature, Niño 3.4 feed was unavailable or stale; using bundled fallback.");
    }

    if (regionalResult.value.northernHemisphereAnomaly?.length) {
      liveSeries.northern_hemisphere_surface_temperature_anomaly = regionalResult.value.northernHemisphereAnomaly;
    } else {
      warnings.push("Live Northern Hemisphere Surface Temperature Anomaly feed was unavailable or stale; using bundled fallback.");
    }

    if (regionalResult.value.southernHemisphereAnomaly?.length) {
      liveSeries.southern_hemisphere_surface_temperature_anomaly = regionalResult.value.southernHemisphereAnomaly;
    } else {
      warnings.push("Live Southern Hemisphere Surface Temperature Anomaly feed was unavailable or stale; using bundled fallback.");
    }

    if (regionalResult.value.arcticAnomaly?.length) {
      liveSeries.arctic_surface_temperature_anomaly = regionalResult.value.arcticAnomaly;
    } else {
      warnings.push("Live Arctic Surface Temperature Anomaly feed was unavailable or stale; using bundled fallback.");
    }

    if (regionalResult.value.antarcticAnomaly?.length) {
      liveSeries.antarctic_surface_temperature_anomaly = regionalResult.value.antarcticAnomaly;
    } else {
      warnings.push("Live Antarctic Surface Temperature Anomaly feed was unavailable or stale; using bundled fallback.");
    }

    if (regionalResult.value.northAtlanticSstAnomaly?.length) {
      liveSeries.north_atlantic_sea_surface_temperature_anomaly = regionalResult.value.northAtlanticSstAnomaly;
    } else {
      warnings.push("Live North Atlantic Sea Surface Temperature Anomaly feed was unavailable or stale; using bundled fallback.");
    }

    if (regionalResult.value.nino34SstAnomaly?.length) {
      liveSeries.daily_nino34_sea_surface_temperature_anomaly = regionalResult.value.nino34SstAnomaly;
    } else {
      warnings.push("Live Daily Sea Surface Temperature Anomaly, Niño 3.4 feed was unavailable or stale; using bundled fallback.");
    }
  } else {
    warnings.push("Live Northern Hemisphere Surface Temperature feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Southern Hemisphere Surface Temperature feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Arctic Surface Temperature feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Antarctic Surface Temperature feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live North Atlantic Sea Surface Temperature feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Daily Sea Surface Temperature, Niño 3.4 feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Northern Hemisphere Surface Temperature Anomaly feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Southern Hemisphere Surface Temperature Anomaly feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Arctic Surface Temperature Anomaly feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Antarctic Surface Temperature Anomaly feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live North Atlantic Sea Surface Temperature Anomaly feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Daily Sea Surface Temperature Anomaly, Niño 3.4 feed was unavailable or stale; using bundled fallback.");
  }

  if (seaIceResult.status === "fulfilled") {
    if (seaIceResult.value.global?.length) {
      liveSeries.global_sea_ice_extent = seaIceResult.value.global;
    } else {
      warnings.push("Live Global Sea Ice Extent feed was unavailable or stale; using bundled fallback.");
    }

    if (seaIceResult.value.arctic?.length) {
      liveSeries.arctic_sea_ice_extent = seaIceResult.value.arctic;
    } else {
      warnings.push("Live Arctic Sea Ice Extent feed was unavailable or stale; using bundled fallback.");
    }

    if (seaIceResult.value.antarctic?.length) {
      liveSeries.antarctic_sea_ice_extent = seaIceResult.value.antarctic;
    } else {
      warnings.push("Live Antarctic Sea Ice Extent feed was unavailable or stale; using bundled fallback.");
    }
  } else {
    warnings.push("Live Global Sea Ice Extent feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Arctic Sea Ice Extent feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Antarctic Sea Ice Extent feed was unavailable or stale; using bundled fallback.");
  }

  if (co2Result.status === "fulfilled" && co2Result.value?.length) {
    liveSeries.atmospheric_co2 = co2Result.value;
  } else {
    warnings.push("Live Mauna Loa CO2 feed was unavailable or stale; using bundled fallback.");
  }

  if (ch4Result.status === "fulfilled" && ch4Result.value?.length) {
    liveSeries.atmospheric_ch4 = ch4Result.value;
  } else {
    warnings.push("Live global CH4 feed was unavailable or stale; using bundled fallback.");
  }

  if (n2oResult.status === "fulfilled" && n2oResult.value?.length) {
    liveSeries.atmospheric_n2o = n2oResult.value;
  } else {
    warnings.push("Live global N2O feed was unavailable or stale; using bundled fallback.");
  }

  if (aggiResult.status === "fulfilled" && aggiResult.value?.length) {
    liveSeries.atmospheric_aggi = aggiResult.value;
  } else {
    warnings.push("Live NOAA AGGI feed was unavailable or stale; using bundled fallback.");
  }

  if (northernHemisphereSnowCoverResult.status === "fulfilled" && northernHemisphereSnowCoverResult.value?.length) {
    liveSeries.northern_hemisphere_snow_cover_extent = northernHemisphereSnowCoverResult.value;
  } else {
    warnings.push("Live Northern Hemisphere Snow Cover Extent feed was unavailable or stale; using bundled fallback.");
  }

  if (incomingSolarEnergyResult.status === "fulfilled" && incomingSolarEnergyResult.value?.length) {
    liveSeries.incoming_solar_energy = incomingSolarEnergyResult.value;
  } else {
    warnings.push("Live incoming solar energy feed was unavailable or stale; using bundled fallback.");
  }

  if (dailyGlobalMeanAnomalyResult.status === "fulfilled" && dailyGlobalMeanAnomalyResult.value?.length) {
    liveSeries.daily_global_mean_temperature_anomaly = dailyGlobalMeanAnomalyResult.value;
  } else {
    warnings.push("Live Daily Global Mean Temperature Anomaly feed was unavailable or stale; using bundled fallback.");
  }

  if (iceSheetAndGlacierResult.status === "fulfilled") {
    if (iceSheetAndGlacierResult.value.globalGlacierMassBalance?.length) {
      liveSeries.global_glacier_mass_balance = iceSheetAndGlacierResult.value.globalGlacierMassBalance;
    } else {
      warnings.push("Live Global Glacier Mass Balance feed was unavailable or stale; using bundled fallback.");
    }

    if (iceSheetAndGlacierResult.value.mountainGlacierMassBalance?.length) {
      liveSeries.mountain_glacier_mass_balance = iceSheetAndGlacierResult.value.mountainGlacierMassBalance;
    } else {
      warnings.push("Live Mountain Glacier Mass Balance feed was unavailable or stale; using bundled fallback.");
    }

    if (iceSheetAndGlacierResult.value.antarcticIceSheetMassBalance?.length) {
      liveSeries.antarctic_ice_sheet_mass_balance = iceSheetAndGlacierResult.value.antarcticIceSheetMassBalance;
    } else {
      warnings.push("Live Antarctic Ice Sheet Mass Loss feed was unavailable or stale; using bundled fallback.");
    }

    if (iceSheetAndGlacierResult.value.westAntarcticIceSheetMassBalance?.length) {
      liveSeries.west_antarctic_ice_sheet_mass_balance = iceSheetAndGlacierResult.value.westAntarcticIceSheetMassBalance;
    } else {
      warnings.push("Live West Antarctic Ice Sheet Mass Loss feed was unavailable or stale; using bundled fallback.");
    }

    if (iceSheetAndGlacierResult.value.greenlandIceSheetMassBalance?.length) {
      liveSeries.greenland_ice_sheet_mass_balance = iceSheetAndGlacierResult.value.greenlandIceSheetMassBalance;
    } else {
      warnings.push("Live Greenland Ice Sheet Mass Loss feed was unavailable or stale; using bundled fallback.");
    }
  } else {
    warnings.push("Live Global Glacier Mass Balance feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Mountain Glacier Mass Balance feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Antarctic Ice Sheet Mass Loss feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live West Antarctic Ice Sheet Mass Loss feed was unavailable or stale; using bundled fallback.");
    warnings.push("Live Greenland Ice Sheet Mass Loss feed was unavailable or stale; using bundled fallback.");
  }

  if (nino34IndexResult.status === "fulfilled" && nino34IndexResult.value?.length) {
    liveSeries.nino34_index = nino34IndexResult.value;
  } else {
    warnings.push("Live Relative Oceanic Nino Index feed was unavailable or stale; using bundled fallback.");
  }
  if (naoIndexResult.status === "fulfilled" && naoIndexResult.value?.length) {
    liveSeries.nao_index = naoIndexResult.value;
  } else {
    warnings.push("Live North Atlantic Oscillation Index feed was unavailable or stale; using bundled fallback.");
  }
  if (pnaIndexResult.status === "fulfilled" && pnaIndexResult.value?.length) {
    liveSeries.pna_index = pnaIndexResult.value;
  } else {
    warnings.push("Live Pacific-North American Index feed was unavailable or stale; using bundled fallback.");
  }
  if (soiIndexResult.status === "fulfilled" && soiIndexResult.value?.length) {
    liveSeries.soi_index = soiIndexResult.value;
  } else {
    warnings.push("Live Southern Oscillation Index feed was unavailable or stale; using bundled fallback.");
  }
  if (arcticOscillationIndexResult.status === "fulfilled" && arcticOscillationIndexResult.value?.length) {
    liveSeries.arctic_oscillation_index = arcticOscillationIndexResult.value;
  } else {
    warnings.push("Live Arctic Oscillation Index feed was unavailable or stale; using bundled fallback.");
  }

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
