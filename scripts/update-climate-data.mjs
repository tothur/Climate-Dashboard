import { access, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

import { loadPublishedDataset, roundSeriesPoints, writeDatasetArtifacts } from "./dataset-format.mjs";
import {
  NetcdfHeaderTruncatedError,
  decodeNetcdfValues,
  oneDimensionalVariableRanges,
  parseNetcdf3Header,
} from "./netcdf3.mjs";
import { METRIC_KEYS, METRIC_REGISTRY, metricSanitizeLimits } from "./metric-registry.mjs";
import {
  parseNoaaCh4MonthlyCsv,
  parseNoaaCo2DailyCsv,
  parseNoaaCpcMonthlyIndexTable,
  parseNoaaCpcSoiText,
  parseNoaaN2oMonthlyCsv,
  parseNsidcDailyExtentCsv,
  parseReanalyzerDailyAnomalyJson,
  parseReanalyzerDailyJson,
} from "./source-parsers.mjs";
import { isDailyRecordLeadSignal, parseAiSummaryJson, validateOpenAiSummaryText } from "./ai-summary-validation.mjs";
import { loadSourceOrFallback, retainPreviousSeries } from "./update-resilience.mjs";
import { latestTrailingMonthlyMean, trailingMonthlyMeanSeries } from "./series-stats.mjs";

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = resolve(ROOT_DIR, "public/data");
const LEGACY_OUTPUT_PATH = resolve(DATA_DIR, "climate-realtime.json");
const MAP_OUTPUT_DIR = resolve(ROOT_DIR, "public/data/maps");
const BUNDLED_ENSO_OUTPUT_PATH = resolve(ROOT_DIR, "src/data/bundled-enso.ts");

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
// NASA moved CERES EBAF from the public LaRC OPeNDAP server into Earthdata Cloud in
// 2026. Finding the newest granule through CMR is public; reading it needs an
// Earthdata Login token (EARTHDATA_TOKEN).
const NASA_CERES_EBAF_CMR_GRANULES_URL =
  "https://cmr.earthdata.nasa.gov/search/granules.umm_json?short_name=CERES_EBAF-TOA&version=Edition4.2.1&sort_key=-end_date&page_size=1";
const NASA_CERES_EBAF_PROJECT_URL = "https://asdc.larc.nasa.gov/project/CERES/CERES_EBAF-TOA_Edition4.2.1";
const NASA_CERES_EBAF_NET_FLUX_VARIABLE = "gtoa_net_all_mon";
const NASA_CERES_EBAF_TIME_BASE_UTC = Date.UTC(2000, 2, 1);
const NETCDF_HEADER_PROBE_BYTES = 262_144;
const NETCDF_RECORD_READ_CONCURRENCY = 16;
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
const RUTGERS_NH_SNOW_COVER_MONTHLY_URL = "https://climate.rutgers.edu/snowcover/190km/files/moncov.nhland.txt";
// CPC now classifies ENSO with the Relative ONI (Niño 3.4 minus the tropical-mean
// anomaly), and its probabilities are issued against it, so the
// index and the outlook have to be the same one.
const NOAA_CPC_RONI_URL = "https://www.cpc.ncep.noaa.gov/data/indices/RONI.ascii.txt";
const NOAA_CPC_NAO_MONTHLY_URL = "https://www.cpc.ncep.noaa.gov/products/precip/CWlink/pna/norm.nao.monthly.b5001.current.ascii.table";
const NOAA_CPC_PNA_MONTHLY_URL = "https://www.cpc.ncep.noaa.gov/products/precip/CWlink/pna/norm.pna.monthly.b5001.current.ascii.table";
// CPC publishes SOI first; the PSL copy (soi.data) has lagged it by months.
const NOAA_CPC_SOI_MONTHLY_URL = "https://www.cpc.ncep.noaa.gov/data/indices/soi";
const NOAA_CPC_AO_MONTHLY_URL =
  "https://www.cpc.ncep.noaa.gov/products/precip/CWlink/daily_ao_index/monthly.ao.index.b50.current.ascii.table";
const IRI_ENSO_CURRENT_URL = "https://iri.columbia.edu/our-expertise/climate/forecasts/enso/current/";
const NOAA_CPC_ENSO_DISCUSSION_URL = "https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/enso_advisory/ensodisc.shtml";
const NOAA_CPC_ENSO_PROBABILITIES_URL = "https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/enso/roni/probabilities/";
const CR_TODAYS_WEATHER_PAGE_URL = "https://climatereanalyzer.org/wx/todays-weather/";
const CR_SST_LATEST_MAP_DATE_URL = "https://cr.acg.maine.edu/clim/sst_daily/json/dates_sstanom.json";
const CR_CURRENT_MAP_URLS = {
  global_2m_temperature: `${CR_TODAYS_WEATHER_PAGE_URL}maps/gfs_world-wt_t2_d1.png`,
  global_2m_temperature_anomaly: `${CR_TODAYS_WEATHER_PAGE_URL}maps/gfs_world-wt_t2anom_d1.png`,
  global_sst: `${CR_TODAYS_WEATHER_PAGE_URL}maps/gfs_world-wt_sst_d1.png`,
  global_sst_anomaly: `${CR_TODAYS_WEATHER_PAGE_URL}maps/gfs_world-wt_sstanom_d1.png`,
};

const DAY_MS = 86_400_000;
const FUTURE_TOLERANCE_DAYS = 0;
const DEFAULT_INTERVAL_MINUTES = 360;
const FETCH_TIMEOUT_MS = 30_000;
const FETCH_RETRY_ATTEMPTS = 3;
const FETCH_RETRY_BASE_DELAY_MS = 1_500;
const OPTIONAL_SOURCE_TIMEOUT_MS = 10_000;
const OPTIONAL_SOURCE_RETRY_ATTEMPTS = 1;
const REQUEST_HEADERS = {
  "User-Agent": "Mozilla/5.0",
  Accept: "application/json,text/csv,*/*",
};
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MONTH_NAME_TO_NUMBER = {
  January: 1,
  February: 2,
  March: 3,
  April: 4,
  May: 5,
  June: 6,
  July: 7,
  August: 8,
  September: 9,
  October: 10,
  November: 11,
  December: 12,
};
const ENSO_SEASON_CODES = ["DJF", "JFM", "FMA", "MAM", "AMJ", "MJJ", "JJA", "JAS", "ASO", "SON", "OND", "NDJ"];
const ENSO_SEASON_CENTER_MONTH = {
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
const ENSO_SEASON_TARGET_LABELS = {
  DJF: "December-February",
  JFM: "January-March",
  FMA: "February-April",
  MAM: "March-May",
  AMJ: "April-June",
  MJJ: "May-July",
  JJA: "June-August",
  JAS: "July-September",
  ASO: "August-October",
  SON: "September-November",
  OND: "October-December",
  NDJ: "November-January",
};
const MAP_KEYS = ["global_2m_temperature", "global_2m_temperature_anomaly", "global_sst", "global_sst_anomaly"];
const DEFAULT_OPENAI_SUMMARY_MODEL = "gpt-6-luna";
const OPENAI_SUMMARY_ALLOWED_MODELS = new Set([DEFAULT_OPENAI_SUMMARY_MODEL]);
// GPT-6 Luna reasons before it answers (medium effort by default). Picking
// three signals from a short list needs little of that, so effort is low, and
// the output cap leaves room for reasoning tokens on top of the ~350-token answer.
const OPENAI_SUMMARY_REASONING_EFFORT = "low";
const OPENAI_SUMMARY_MAX_OUTPUT_TOKENS = 2000;
const OPENAI_SUMMARY_TIMEOUT_MS = 45_000;
const AI_SUMMARY_PROMPT_VERSION = 10;
const OPENAI_SUMMARY_INSTRUCTIONS = [
  "You write the daily briefing for a public climate dashboard: exactly three bilingual climate-watch items, built only from the JSON facts in the input.",
  "",
  "# Choosing the three items",
  "- Select the three most important distinct signals of the day. Use each supplied signalKey at most once, copied exactly, with its matching tone: heat, ice, ocean, or signal.",
  "- Follow temperatureBrief.rules and requiredBehavior in the input; they are authoritative.",
  "- Prefer critical over watch signals, same-date temperature or sea-ice records over slow background indicators, and newer observations over older ones.",
  "",
  "# Writing each item",
  "- Title: a specific short editorial headline about that signal, in English and in natural Hungarian. Never a generic category heading.",
  "- Detail: one complete short sentence in each language giving the latest value with its date, and its rank, record status or probability.",
  "- Write like a science journalist, not a data table. Never write \"rank 1\", \"rank 2\" or \"1. hely\"; say \"the warmest\", \"the second-highest\", \"the lowest\" and so on.",
  "- Limits: English title 52 characters, Hungarian title 60, English detail 120, Hungarian detail 140. Shorten the wording, never the facts, to fit.",
  "",
  "# Records: say what kind",
  "- Every temperatureBrief check, and every signal whose basis is \"same-date historical rank\", compares the latest value only with the same calendar day in earlier years. It is a record for the date, not an all-time record.",
  "- For those, the detail sentence must say so in words such as \"the warmest Nov 7 on record\", \"a record for the date\" or \"the second-lowest for the date\" (Hungarian: \"erre a napra\", \"napi rekord\"). Never write a bare \"a record high\" or \"a record since 1981\" for them, and keep the title equally honest, for example \"a daily record\".",
  "- Only a signal whose basis is a full-record rank may be called the highest or lowest on record without that qualifier.",
  "- When an item reports a record or a highest or lowest value, name when records began using recordSinceYear: \"in records since 1979\" in English, \"1979 óta\" in Hungarian.",
  "- For a temperature below its record, say how far below the record it is.",
  "",
  "# Numbers, units and dates",
  "- Always give the unit after a value (for example °C or million km²) and round to two decimals.",
  "- In Hungarian use a decimal comma and a space before units, and translate unit words: \"millió km²\", never \"million km²\".",
  "- Write dates naturally, \"Oct 3\" in English and \"okt. 3.\" in Hungarian, never as ISO dates, and omit the year when it is the current year.",
  "",
  "# Boundaries",
  "- Use only the supplied facts. Do not add causes, advice, unsupplied trends, or extra forecasts.",
  "- Never describe temperatures as record lows or cooling.",
  "- Fully translate Hungarian titles, indicator names, and sentences; keep only standard acronyms such as CO2 or ENSO.",
  "- Return JSON only, matching the schema.",
].join("\n");
const AI_SUMMARY_FINGERPRINT_KEYS = [
  "global_surface_temperature",
  "global_sea_surface_temperature",
  "northern_hemisphere_surface_temperature",
  "southern_hemisphere_surface_temperature",
  "arctic_surface_temperature",
  "antarctic_surface_temperature",
  "north_atlantic_sea_surface_temperature",
  "global_surface_temperature_anomaly",
  "global_sea_surface_temperature_anomaly",
  "northern_hemisphere_surface_temperature_anomaly",
  "southern_hemisphere_surface_temperature_anomaly",
  "arctic_surface_temperature_anomaly",
  "antarctic_surface_temperature_anomaly",
  "north_atlantic_sea_surface_temperature_anomaly",
  "daily_global_mean_temperature_anomaly",
  "global_mean_sea_level",
  "ocean_heat_content",
  "earth_energy_imbalance",
  "incoming_solar_energy",
  "global_glacier_mass_balance",
  "mountain_glacier_mass_balance",
  "antarctic_ice_sheet_mass_balance",
  "west_antarctic_ice_sheet_mass_balance",
  "greenland_ice_sheet_mass_balance",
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
const AI_SUMMARY_SIGNAL_LABELS = {
  global_surface_temperature: "Global Surface Temperature",
  global_sea_surface_temperature: "Global Sea Surface Temperature",
  northern_hemisphere_surface_temperature: "Northern Hemisphere Surface Temperature",
  southern_hemisphere_surface_temperature: "Southern Hemisphere Surface Temperature",
  arctic_surface_temperature: "Arctic Surface Temperature",
  antarctic_surface_temperature: "Antarctic Surface Temperature",
  north_atlantic_sea_surface_temperature: "North Atlantic Sea Surface Temperature",
  global_surface_temperature_anomaly: "Global Surface Temperature Anomaly",
  global_sea_surface_temperature_anomaly: "Global Sea Surface Temperature Anomaly",
  northern_hemisphere_surface_temperature_anomaly: "Northern Hemisphere Surface Temperature Anomaly",
  southern_hemisphere_surface_temperature_anomaly: "Southern Hemisphere Surface Temperature Anomaly",
  arctic_surface_temperature_anomaly: "Arctic Surface Temperature Anomaly",
  antarctic_surface_temperature_anomaly: "Antarctic Surface Temperature Anomaly",
  north_atlantic_sea_surface_temperature_anomaly: "North Atlantic Sea Surface Temperature Anomaly",
  daily_nino34_sea_surface_temperature_anomaly: "Daily Sea Surface Temperature Anomaly, Niño 3.4",
  daily_global_mean_temperature_anomaly: "Daily Global Mean Temperature Anomaly",
  global_mean_sea_level: "Global Mean Sea Level",
  ocean_heat_content: "Ocean Heat Content",
  earth_energy_imbalance: "Earth Energy Imbalance (12-month mean)",
  incoming_solar_energy: "Incoming Solar Energy",
  global_glacier_mass_balance: "Global Glacier Mass Balance",
  mountain_glacier_mass_balance: "Mountain Glacier Mass Balance",
  antarctic_ice_sheet_mass_balance: "Antarctic Ice Sheet Mass Balance",
  west_antarctic_ice_sheet_mass_balance: "West Antarctic Ice Sheet Mass Balance",
  greenland_ice_sheet_mass_balance: "Greenland Ice Sheet Mass Balance",
  global_sea_ice_extent: "Global Sea Ice Extent",
  arctic_sea_ice_extent: "Arctic Sea Ice Extent",
  antarctic_sea_ice_extent: "Antarctic Sea Ice Extent",
  northern_hemisphere_snow_cover_extent: "Northern Hemisphere Snow Cover Extent",
  atmospheric_co2: "Atmospheric CO2",
  atmospheric_ch4: "Atmospheric CH4",
  atmospheric_n2o: "Atmospheric N2O",
  atmospheric_aggi: "Annual Greenhouse Gas Index",
  nino34_index: "Relative Oceanic Nino Index",
  nao_index: "North Atlantic Oscillation Index",
  pna_index: "Pacific-North American Index",
  soi_index: "Southern Oscillation Index",
  arctic_oscillation_index: "Arctic Oscillation Index",
};
const AI_SUMMARY_SIGNAL_CATEGORIES = {
  northern_hemisphere_surface_temperature: "regional",
  southern_hemisphere_surface_temperature: "regional",
  arctic_surface_temperature: "regional",
  antarctic_surface_temperature: "regional",
  north_atlantic_sea_surface_temperature: "oceanic",
  northern_hemisphere_surface_temperature_anomaly: "regional anomaly",
  southern_hemisphere_surface_temperature_anomaly: "regional anomaly",
  arctic_surface_temperature_anomaly: "regional anomaly",
  antarctic_surface_temperature_anomaly: "regional anomaly",
  north_atlantic_sea_surface_temperature_anomaly: "oceanic anomaly",
  global_mean_sea_level: "oceanic",
  ocean_heat_content: "oceanic",
  earth_energy_imbalance: "energy imbalance",
  incoming_solar_energy: "forcing",
  global_glacier_mass_balance: "cryosphere",
  mountain_glacier_mass_balance: "cryosphere",
  antarctic_ice_sheet_mass_balance: "cryosphere",
  west_antarctic_ice_sheet_mass_balance: "cryosphere",
  greenland_ice_sheet_mass_balance: "cryosphere",
  global_sea_ice_extent: "sea ice",
  arctic_sea_ice_extent: "sea ice",
  antarctic_sea_ice_extent: "sea ice",
  northern_hemisphere_snow_cover_extent: "cryosphere",
  atmospheric_co2: "forcing",
  atmospheric_ch4: "forcing",
  atmospheric_n2o: "forcing",
  atmospheric_aggi: "forcing",
  nino34_index: "oceanic",
  nao_index: "atmospheric variability",
  pna_index: "atmospheric variability",
  soi_index: "ocean-atmosphere variability",
  arctic_oscillation_index: "atmospheric variability",
};

function toFiniteNumber(value) {
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decodeHtmlEntities(value) {
  return String(value ?? "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&rsquo;/gi, "'")
    .replace(/&ndash;/gi, "-")
    .replace(/&mdash;/gi, "-")
    .replace(/&deg;/gi, " deg ")
    .replace(/&#37;/g, "%")
    .replace(/&Ntilde;/g, "N")
    .replace(/&ntilde;/g, "n");
}

function stripHtmlTags(value) {
  return String(value ?? "").replace(/<[^>]+>/g, " ");
}

function cleanHtmlText(value) {
  return decodeHtmlEntities(stripHtmlTags(value)).replace(/\s+/g, " ").trim();
}

function isPngBytes(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < PNG_SIGNATURE.length) return false;
  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    if (bytes[index] !== PNG_SIGNATURE[index]) return false;
  }
  return true;
}

function formatIsoDate(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDateFromParts(year, month, day) {
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return formatIsoDate(date);
}

function dateFromDecimalYear(decimalYear) {
  if (!Number.isFinite(decimalYear)) return null;
  const year = Math.trunc(decimalYear);
  if (!Number.isFinite(year) || year < 1800 || year > 2200) return null;
  const fraction = Math.max(0, Math.min(0.999999, decimalYear - year));
  const month = Math.max(1, Math.min(12, Math.floor(fraction * 12) + 1));
  return formatDateFromParts(year, month, 1);
}

function monthDateFromUtcTimestamp(timestamp) {
  if (!Number.isFinite(timestamp)) return null;
  const date = new Date(timestamp);
  return formatDateFromParts(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

function dateFromJulianDate(julianDate) {
  if (!Number.isFinite(julianDate)) return null;
  const unixDays = julianDate - 2440587.5;
  return formatIsoDate(new Date(unixDays * DAY_MS));
}

function dateFromDaysSince1610(daysSince1610) {
  if (!Number.isFinite(daysSince1610)) return null;
  return formatIsoDate(new Date(Date.UTC(1610, 0, 1) + daysSince1610 * DAY_MS));
}

const GMSL_MAX_RELEASES_PER_YEAR = 4;

// Colorado publishes several releases a year (2026_rel1, 2026_rel2, ...), so the
// newest file is the highest release of the newest year.
export function extractLatestGlobalMeanSeaLevelUrl(homepageHtml) {
  let latestOrdinal = -Infinity;
  let latestUrl = null;

  for (const match of String(homepageHtml ?? "").matchAll(
    /((?:https?:\/\/sealevel\.colorado\.edu)?\/files\/(\d{4})_rel(\d+)\/gmsl_\d{4}rel\d+_seasons_rmvd\.txt)/gi
  )) {
    const rawUrl = match[1];
    const year = Number(match[2]);
    const release = Number(match[3]);
    if (!rawUrl || !Number.isFinite(year) || !Number.isFinite(release)) continue;
    const ordinal = year * 100 + release;
    if (ordinal <= latestOrdinal) continue;
    latestOrdinal = ordinal;
    latestUrl = new URL(rawUrl, SEA_LEVEL_RESEARCH_GROUP_URL).toString();
  }

  return latestUrl;
}

export function buildGlobalMeanSeaLevelCandidateUrls(homepageHtml, currentYear = new Date().getUTCFullYear()) {
  const candidateUrls = [];
  const discoveredUrl = extractLatestGlobalMeanSeaLevelUrl(homepageHtml);
  if (discoveredUrl) candidateUrls.push(discoveredUrl);

  for (let year = currentYear; year >= currentYear - 2; year -= 1) {
    for (let release = GMSL_MAX_RELEASES_PER_YEAR; release >= 1; release -= 1) {
      candidateUrls.push(`${SEA_LEVEL_RESEARCH_GROUP_URL}files/${year}_rel${release}/gmsl_${year}rel${release}_seasons_rmvd.txt`);
    }
  }

  return Array.from(new Set(candidateUrls));
}

async function loadGlobalMeanSeaLevelSource() {
  let homepageHtml = "";
  try {
    homepageHtml = await fetchText(SEA_LEVEL_RESEARCH_GROUP_URL);
  } catch {}

  let lastError = null;
  const discoveredUrl = extractLatestGlobalMeanSeaLevelUrl(homepageHtml);
  for (const url of buildGlobalMeanSeaLevelCandidateUrls(homepageHtml)) {
    try {
      // Guessed release URLs mostly 404, so only the linked release gets retries.
      const text = await fetchText(url, url === discoveredUrl ? undefined : { attempts: 1 });
      return { text, sourceUrl: url };
    } catch (error) {
      lastError = error;
    }
  }

  const reason = lastError instanceof Error ? lastError.message : "no release URL could be resolved";
  throw new Error(`Failed to fetch a Colorado global mean sea level release: ${reason}`);
}

function parseEnglishLongDateToIso(rawDate) {
  const normalized = String(rawDate ?? "").trim().replace(/,\s*/g, " ");
  let match = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(normalized);
  if (match) {
    const day = Number(match[1]);
    const month = MONTH_NAME_TO_NUMBER[match[2]];
    const year = Number(match[3]);
    if (!Number.isFinite(day) || !Number.isFinite(month) || !Number.isFinite(year)) return null;
    return formatDateFromParts(year, month, day);
  }

  match = /^([A-Za-z]+)\s+(\d{1,2})\s+(\d{4})$/.exec(normalized);
  if (!match) return null;
  const month = MONTH_NAME_TO_NUMBER[match[1]];
  const day = Number(match[2]);
  const year = Number(match[3]);
  if (!Number.isFinite(day) || !Number.isFinite(month) || !Number.isFinite(year)) return null;
  return formatDateFromParts(year, month, day);
}

function parseIsoDateToUtc(dateIso) {
  const timestamp = Date.parse(`${dateIso}T00:00:00Z`);
  return Number.isFinite(timestamp) ? timestamp : null;
}

async function fileExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function parseStoredMapAsset(rawAsset) {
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

let previousPublishedDatasetPromise = null;

function resetPreviousPublishedDatasetCache() {
  previousPublishedDatasetPromise = null;
}

async function loadPreviousPublishedDataset() {
  if (!previousPublishedDatasetPromise) {
    previousPublishedDatasetPromise = loadPublishedDataset(DATA_DIR).catch(() => null);
  }
  return previousPublishedDatasetPromise;
}

async function loadPreviousMapSources() {
  try {
    const payload = await loadPreviousPublishedDataset();
    if (!isRecord(payload) || !isRecord(payload.maps)) return {};

    const previousMapSources = {};
    for (const key of MAP_KEYS) {
      const asset = parseStoredMapAsset(payload.maps[key]);
      if (asset) previousMapSources[key] = asset;
    }
    return previousMapSources;
  } catch {
    return {};
  }
}

async function loadPreviousSeries(key) {
  try {
    const payload = await loadPreviousPublishedDataset();
    if (!isRecord(payload) || !isRecord(payload.series)) return [];
    return Array.isArray(payload.series[key]) ? payload.series[key] : [];
  } catch {
    return [];
  }
}

async function loadPreviousSourceUrl(key) {
  try {
    const payload = await loadPreviousPublishedDataset();
    if (!isRecord(payload) || !isRecord(payload.sources)) return null;
    const sourceUrl = payload.sources[key];
    return typeof sourceUrl === "string" && sourceUrl.trim().length > 0 ? sourceUrl.trim() : null;
  } catch {
    return null;
  }
}

async function loadPreviousAiSummary() {
  try {
    const payload = await loadPreviousPublishedDataset();
    const aiSummary = isRecord(payload) && isRecord(payload.aiSummary) ? payload.aiSummary : null;
    if (!aiSummary) return null;

    const textEn = typeof aiSummary.textEn === "string" ? aiSummary.textEn.trim() : "";
    const generatedAtIso =
      typeof aiSummary.generatedAtIso === "string" && Number.isFinite(Date.parse(aiSummary.generatedAtIso))
        ? aiSummary.generatedAtIso
        : "";
    const model = typeof aiSummary.model === "string" ? aiSummary.model.trim() : "";
    const source = aiSummary.source === "openai" || aiSummary.source === "local" ? aiSummary.source : null;
    const fingerprint = typeof aiSummary.fingerprint === "string" ? aiSummary.fingerprint.trim() : "";
    if (!textEn || !generatedAtIso || !model || !source || !fingerprint) return null;

    const temperatureChecks = Array.isArray(aiSummary.temperatureChecks)
      ? aiSummary.temperatureChecks.filter(
          (entry) =>
            isRecord(entry) &&
            (entry.key === "global_surface_temperature" || entry.key === "global_sea_surface_temperature") &&
            (entry.tone === "critical" || entry.tone === "watch" || entry.tone === "normal")
        )
      : [];

    return {
      textEn,
      textHu: typeof aiSummary.textHu === "string" && aiSummary.textHu.trim().length > 0 ? aiSummary.textHu.trim() : null,
      generatedAtIso,
      model,
      source,
      fingerprint,
      temperatureChecks,
      usage: isRecord(aiSummary.usage) ? aiSummary.usage : undefined,
    };
  } catch {
    return null;
  }
}

function isCompleteEnsoOutlook(value) {
  if (!isRecord(value)) return false;
  for (const key of ["nextThreeMonths", "nextSixMonths"]) {
    const window = value[key];
    if (!isRecord(window)) return false;
    if (!["la_nina", "neutral", "el_nino"].includes(window.condition)) return false;
    if (!Number.isFinite(Number(window.probability))) return false;
    if (typeof window.targetLabel !== "string" || !window.targetLabel.trim()) return false;
  }
  return typeof value.sourceLabel === "string" && value.sourceLabel.trim().length > 0 &&
    typeof value.sourceUrl === "string" && value.sourceUrl.trim().length > 0;
}

async function loadPreviousEnsoOutlook() {
  try {
    const payload = await loadPreviousPublishedDataset();
    return isCompleteEnsoOutlook(payload?.ensoOutlook) ? payload.ensoOutlook : null;
  } catch {
    return null;
  }
}

async function downloadCurrentMap(dateIso, url) {
  if (!dateIso) throw new Error("Missing map date.");
  const bytes = await fetchBinary(url);
  if (bytes instanceof Uint8Array && bytes.length > 0 && isPngBytes(bytes)) {
    return { bytes, url, dateIso };
  }
  throw new Error(`Non-PNG response received for ${url}`);
}

function dateIsoFromLegacyLatestMapPayload(payload) {
  if (!Array.isArray(payload) || payload.length < 6) return null;
  return formatDateFromParts(Number(payload[3]), Number(payload[4]), Number(payload[5]));
}

function normalizePoints(points) {
  const map = new Map();
  for (const point of points) {
    const date = String(point.date ?? "").trim();
    const value = Number(point.value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (!Number.isFinite(value)) continue;
    map.set(date, value);
  }

  return Array.from(map.entries())
    .sort((a, b) => Date.parse(`${a[0]}T00:00:00Z`) - Date.parse(`${b[0]}T00:00:00Z`))
    .map(([date, value]) => ({ date, value }));
}

function filterSeriesToReferenceDates(points, referencePoints) {
  const referenceDates = new Set(referencePoints.map((point) => point.date));
  return normalizePoints(points.filter((point) => referenceDates.has(point.date)));
}

function sanitizeSeries(points, limits) {
  const now = new Date();
  const nowMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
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
  if (latestTime == null || latestTime < staleLimit) return [];

  return normalized;
}

function sanitizeMetricSeries(key, points) {
  return sanitizeSeries(points, metricSanitizeLimits(key));
}

async function fetchWithRetry(
  url,
  responseType,
  { timeoutMs = FETCH_TIMEOUT_MS, attempts = FETCH_RETRY_ATTEMPTS, headers = {} } = {}
) {
  let lastError = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        headers: { ...REQUEST_HEADERS, ...headers },
        cache: "no-store",
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} for ${url}`);
      }

      if (responseType === "json") return await response.json();
      if (responseType === "arrayBuffer") return new Uint8Array(await response.arrayBuffer());
      return await response.text();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        const waitMs = FETCH_RETRY_BASE_DELAY_MS * attempt;
        await sleep(waitMs);
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  const reason = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(`Failed to fetch ${url} after ${attempts} attempts: ${reason}`);
}

async function fetchJson(url, options) {
  return await fetchWithRetry(url, "json", options);
}

async function fetchText(url, options) {
  return await fetchWithRetry(url, "text", options);
}

async function fetchBinary(url, options) {
  return await fetchWithRetry(url, "arrayBuffer", options);
}

function parseRutgersMonthlySnowCoverText(rawText) {
  const points = [];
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

function parseNoaaAggiCsv(rawCsv) {
  const points = [];
  const lines = String(rawCsv ?? "").split(/\r?\n/);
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

function parseLaspTsisTsiDailyCsv(rawCsv) {
  const points = [];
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

function parseLaspNrl2TsiMonthlyCsv(rawCsv) {
  const points = [];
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
    points.push({ date: date.slice(0, 8) + "01", value });
  }

  return normalizePoints(points);
}

function monthlyMeanSeries(points) {
  const buckets = new Map();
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

function mergeNrl2WithTsisExtension(nrl2MonthlyPoints, tsisDailyPoints) {
  const nrl2Monthly = normalizePoints(nrl2MonthlyPoints);
  const tsisMonthly = monthlyMeanSeries(tsisDailyPoints);
  if (!nrl2Monthly.length) return tsisMonthly;
  if (!tsisMonthly.length) return nrl2Monthly;

  const nrl2ByDate = new Map(nrl2Monthly.map((point) => [point.date, point.value]));
  const overlapDifferences = tsisMonthly
    .filter((point) => nrl2ByDate.has(point.date))
    .map((point) => point.value - nrl2ByDate.get(point.date));
  const overlapOffset = overlapDifferences.length
    ? overlapDifferences.reduce((sum, value) => sum + value, 0) / overlapDifferences.length
    : 0;
  const lastNrl2Date = nrl2Monthly[nrl2Monthly.length - 1].date;
  const tsisExtension = tsisMonthly
    .filter((point) => point.date > lastNrl2Date)
    .map((point) => ({ date: point.date, value: point.value - overlapOffset }));

  return normalizePoints([...nrl2Monthly, ...tsisExtension]);
}

function parseLooseDateToken(token) {
  const value = String(token ?? "").trim();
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

function parseNceiOceanHeatContentCsv(rawCsv) {
  const points = [];
  const lines = String(rawCsv ?? "").split(/\r?\n/);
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

function parseGlobalMeanSeaLevelText(rawText) {
  const points = [];
  const lines = String(rawText ?? "").split(/\r?\n/);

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

function parseEcmwfClimatePulseGlobal2tDailyCsv(rawCsv) {
  const points = [];
  const lines = String(rawCsv ?? "").split(/\r?\n/);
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

// The newest EBAF granule from a CMR umm_json search: its file name and the
// HTTPS download link (CMR also lists s3:// links, which need AWS credentials).
export function extractLatestCeresGranule(cmrPayload) {
  const items = Array.isArray(cmrPayload?.items) ? cmrPayload.items : [];
  for (const item of items) {
    const umm = item?.umm;
    const name = typeof umm?.GranuleUR === "string" ? umm.GranuleUR : null;
    const relatedUrls = Array.isArray(umm?.RelatedUrls) ? umm.RelatedUrls : [];
    const download = relatedUrls.find(
      (entry) => entry?.Type === "GET DATA" && typeof entry.URL === "string" && /^https:\/\/.+\.nc$/i.test(entry.URL)
    );
    if (name && download) return { name, url: download.URL };
  }
  return null;
}

function ceresTimeBaseUtc(units) {
  const match = /days\s+since\s+(\d{4})-(\d{1,2})-(\d{1,2})/i.exec(String(units ?? ""));
  if (!match) return NASA_CERES_EBAF_TIME_BASE_UTC;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function buildCeresEarthEnergyImbalancePoints(timeValues, fluxValues, timeUnits) {
  const timeBaseUtc = ceresTimeBaseUtc(timeUnits);
  const points = [];
  const length = Math.min(timeValues.length, fluxValues.length);
  for (let index = 0; index < length; index += 1) {
    const dayOffset = timeValues[index];
    const value = fluxValues[index];
    if (!Number.isFinite(dayOffset) || !Number.isFinite(value) || value <= -998) continue;
    const date = monthDateFromUtcTimestamp(timeBaseUtc + dayOffset * DAY_MS);
    if (!date) continue;
    points.push({ date, value });
  }
  return normalizePoints(points);
}

async function fetchByteRange(url, start, length, headers) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), OPTIONAL_SOURCE_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { ...REQUEST_HEADERS, ...headers, Range: `bytes=${start}-${start + length - 1}` },
      cache: "no-store",
      signal: controller.signal,
    });
    // A 200 would be the whole ~900 MB file; refuse it rather than download it.
    if (response.status !== 206) {
      await response.body?.cancel();
      throw new Error(`HTTP ${response.status} for a byte range of ${url}`);
    }
    return new Uint8Array(await response.arrayBuffer());
  } finally {
    clearTimeout(timeoutId);
  }
}

async function readNetcdfVariable(url, header, variableName, headers) {
  const { variable, ranges } = oneDimensionalVariableRanges(header, variableName);
  const chunks = new Array(ranges.length);
  for (let index = 0; index < ranges.length; index += NETCDF_RECORD_READ_CONCURRENCY) {
    const batch = ranges.slice(index, index + NETCDF_RECORD_READ_CONCURRENCY);
    const results = await Promise.all(batch.map((range) => fetchByteRange(url, range.start, range.length, headers)));
    results.forEach((chunk, offset) => {
      chunks[index + offset] = chunk;
    });
  }
  return { variable, values: chunks.flatMap((chunk) => decodeNetcdfValues(chunk, variable.type)) };
}

// Reads the global net TOA flux straight out of the EBAF netCDF-3 granule with
// range requests: the header first, then just the time and flux values.
async function loadCeresEarthEnergyImbalance(granule, token) {
  const headers = { Authorization: `Bearer ${token}` };
  let header = null;
  for (let probeBytes = NETCDF_HEADER_PROBE_BYTES; !header; probeBytes *= 4) {
    const prefix = await fetchByteRange(granule.url, 0, probeBytes, headers);
    try {
      header = parseNetcdf3Header(prefix);
    } catch (error) {
      if (!(error instanceof NetcdfHeaderTruncatedError) || prefix.length < probeBytes || probeBytes >= 16 * NETCDF_HEADER_PROBE_BYTES) {
        throw error;
      }
    }
  }

  const time = await readNetcdfVariable(granule.url, header, "time", headers);
  const flux = await readNetcdfVariable(granule.url, header, NASA_CERES_EBAF_NET_FLUX_VARIABLE, headers);
  return buildCeresEarthEnergyImbalancePoints(time.values, flux.values, time.variable.attributes.units);
}

function readUint16Le(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32Le(bytes, offset) {
  return (
    bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  ) >>> 0;
}

function extractZipEntryText(zipBytes, entryName) {
  if (!(zipBytes instanceof Uint8Array) || zipBytes.length < 22) {
    throw new Error("WGMS ZIP archive was empty or invalid.");
  }

  let eocdOffset = -1;
  for (let offset = zipBytes.length - 22; offset >= 0; offset -= 1) {
    if (readUint32Le(zipBytes, offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }

  if (eocdOffset < 0) {
    throw new Error("WGMS ZIP archive is missing the end-of-central-directory record.");
  }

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
      if (readUint32Le(zipBytes, localHeaderOffset) !== 0x04034b50) {
        throw new Error(`WGMS ZIP local header for ${entryName} was invalid.`);
      }

      const localFileNameLength = readUint16Le(zipBytes, localHeaderOffset + 26);
      const localExtraLength = readUint16Le(zipBytes, localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localFileNameLength + localExtraLength;
      const dataEnd = dataStart + compressedSize;
      const compressedBytes = zipBytes.subarray(dataStart, dataEnd);

      if (compressionMethod === 0) {
        return decoder.decode(compressedBytes);
      }
      if (compressionMethod === 8) {
        return decoder.decode(inflateRawSync(compressedBytes));
      }

      throw new Error(`WGMS ZIP entry ${entryName} used unsupported compression method ${compressionMethod}.`);
    }

    offset += 46 + fileNameLength + extraFieldLength + commentLength;
  }

  throw new Error(`WGMS ZIP archive did not contain ${entryName}.`);
}

function extractWgmsAmceZipUrl(rawHtml) {
  const matches = String(rawHtml ?? "").match(WGMS_AMCE_ZIP_PATTERN) ?? [];
  if (!matches.length) return null;
  return new URL(matches[matches.length - 1], WGMS_MASS_CHANGE_ESTIMATES_URL).toString();
}

function parseWgmsGlobalGlacierCsv(rawCsv) {
  const points = [];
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

function parseWgmsReferenceGlacierMassBalanceCsv(rawCsv) {
  const points = [];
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

// Reads CPC season tables: RONI ("SEAS YR ANOM") and ONI ("SEAS YR TOTAL ANOM"),
// whose anomaly is the last column.
function parseNoaaCpcOniText(rawText) {
  const points = [];
  const lines = String(rawText ?? "").split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^seas\b/i.test(line)) continue;

    const columns = line.split(/\s+/);
    if (columns.length < 3) continue;

    const season = columns[0];
    const year = Number(columns[1]);
    const anomaly = toFiniteNumber(columns[columns.length - 1]);
    const centerMonth = ENSO_SEASON_CENTER_MONTH[season];
    if (!Number.isFinite(year) || !Number.isFinite(centerMonth) || anomaly == null) continue;

    const date = formatDateFromParts(year, centerMonth, 1);
    if (!date) continue;
    points.push({ date, value: anomaly });
  }

  return normalizePoints(points);
}

function parseImbieCumulativeMassLossCsv(rawCsv) {
  const rows = [];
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

function parseNasaMassVariationChartJson(payload) {
  if (!isRecord(payload) || !Array.isArray(payload.items)) return [];

  const points = [];
  for (const item of payload.items) {
    if (!isRecord(item)) continue;
    if (item.y == null) continue;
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

function buildCumulativeLossSeries(points) {
  const normalized = normalizePoints(points);
  if (!normalized.length) return [];

  const baseline = normalized[0].value;
  return normalized.map((point) => ({
    date: point.date,
    value: Math.round((baseline - point.value) * 1000) / 1000,
  }));
}

function normalizeEnsoCondition(rawValue) {
  const normalized = String(rawValue ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z\s-]/g, " ");

  if (normalized.includes("neutral")) return "neutral";
  if (normalized.includes("la nina")) return "la_nina";
  if (normalized.includes("el nino")) return "el_nino";
  return null;
}

function extractEnsoWindowFromClause(clause) {
  const cleanClause = String(clause ?? "").replace(/\s+/g, " ").trim();
  if (!cleanClause) return null;

  const probabilityMatch = cleanClause.match(/(\d{1,3})\s*%\s*chance/i);
  if (!probabilityMatch) return null;

  const conditionMatches = [...cleanClause.matchAll(/ENSO-neutral|El Ni[nñ]o|La Ni[nñ]a/gi)];
  if (!conditionMatches.length) return null;

  const lastCondition = conditionMatches[conditionMatches.length - 1]?.[0] ?? "";
  const condition = normalizeEnsoCondition(lastCondition);
  if (!condition) return null;

  let targetLabel = null;
  const chanceInMatch = cleanClause.match(/\(\s*\d{1,3}\s*%\s*chance\s+in\s+([^)]+?)\s*\)/i);
  if (chanceInMatch) {
    targetLabel = chanceInMatch[1].trim();
  } else {
    const inlinePeriodMatch = cleanClause.match(
      /\b(?:in|through)\s+([A-Za-z]+(?:-[A-Za-z]+)*(?:\s+[A-Za-z]+(?:-[A-Za-z]+)*)?\s+\d{4})/i
    );
    if (inlinePeriodMatch) {
      targetLabel = inlinePeriodMatch[1].trim();
    }
  }

  return {
    condition,
    probability: Number(probabilityMatch[1]),
    targetLabel,
  };
}

export function parseCpcEnsoOutlook(html) {
  const rawHtml = String(html ?? "");
  if (!rawHtml.trim()) return null;

  const issuedMatch = cleanHtmlText(rawHtml).match(/\b\d{1,2}\s+[A-Z][a-z]+\s+\d{4}\b/);
  const issuedDate = issuedMatch ? parseEnglishLongDateToIso(issuedMatch[0]) : null;

  const synopsisMatch = rawHtml.match(/<u>\s*Synopsis:\s*<\/u>\s*&nbsp;\s*<strong>([\s\S]*?)<\/strong>/i);
  const synopsis = synopsisMatch ? cleanHtmlText(synopsisMatch[1]) : null;

  const pageText = cleanHtmlText(rawHtml);
  const alertStatusMatch = pageText.match(/ENSO Alert System Status:\s*(.*?)\s*Synopsis:/i);
  const alertStatus = alertStatusMatch ? alertStatusMatch[1].trim() : null;

  const clauses = synopsis ? synopsis.split(/\s*,\s+with\s+/i) : [];
  let nextThreeMonths = clauses.length ? extractEnsoWindowFromClause(clauses[0]) : null;
  let nextSixMonths = clauses.length > 1 ? extractEnsoWindowFromClause(clauses.slice(1).join(", with ")) : null;

  // CPC periodically changes synopsis prose. Some editions describe multiple forecast
  // windows in one sentence, e.g. "... (82% chance in May-July 2026) and continue ...
  // (96% chance in December 2026-February 2027)." Preserve those windows even when
  // there is no ", with " separator to split on.
  if ((!nextThreeMonths || !nextSixMonths) && synopsis) {
    const synopsisConditionMatches = [...synopsis.matchAll(/ENSO-neutral|El Ni[nñ]o|La Ni[nñ]a/gi)];
    const inheritedCondition = normalizeEnsoCondition(
      synopsisConditionMatches[synopsisConditionMatches.length - 1]?.[0] ?? ""
    );
    const chanceWindows = Array.from(
      synopsis.matchAll(/\(\s*(\d{1,3})\s*%\s*chance\s+in\s+([^)]+?)\s*\)/gi),
      (match) => ({
        condition: inheritedCondition,
        probability: Number(match[1]),
        targetLabel: match[2].trim(),
      })
    ).filter(
      (window) =>
        window.condition != null &&
        Number.isFinite(window.probability) &&
        window.probability >= 0 &&
        window.probability <= 100 &&
        window.targetLabel.length > 0
    );

    if (!nextThreeMonths && chanceWindows.length > 0) {
      nextThreeMonths = chanceWindows[0];
    }
    if (!nextSixMonths && chanceWindows.length > 1) {
      nextSixMonths = chanceWindows[chanceWindows.length - 1];
    }
  }

  return {
    issuedDate,
    alertStatus,
    synopsis,
    sourceLabel: "NOAA CPC ENSO Diagnostic Discussion",
    sourceUrl: NOAA_CPC_ENSO_DISCUSSION_URL,
    nextThreeMonths,
    nextSixMonths,
  };
}

// The official CPC outlook as a table: "Issued October 2026" followed by rows such
// as "SON Sep Oct Nov 0 0 100" (La Niña, Neutral, El Niño). The table starts with
// the season centred on the issue month, so "next three months" is the following
// season and "next six months" the one three seasons after that.
export function parseCpcEnsoProbabilityTable(html, discussion = null) {
  const pageText = cleanHtmlText(html);
  if (!pageText) return null;

  const issuedMatch = pageText.match(/Issued\s+([A-Z][a-z]+)\s+(\d{4})/);
  const issuedMonth = issuedMatch ? MONTH_NAME_TO_NUMBER[issuedMatch[1]] : null;
  const issuedYear = issuedMatch ? Number(issuedMatch[2]) : null;
  if (!issuedMonth || !Number.isFinite(issuedYear)) return null;

  const rows = [];
  const seenSeasons = new Set();
  const rowPattern = new RegExp(
    `\\b(${ENSO_SEASON_CODES.join("|")})(?:\\s+[A-Z][a-z]{2}){3}\\s+(\\d{1,3})\\s+(\\d{1,3})\\s+(\\d{1,3})\\b`,
    "g"
  );
  for (const match of pageText.matchAll(rowPattern)) {
    if (seenSeasons.has(match[1])) continue;
    seenSeasons.add(match[1]);
    rows.push({
      season: match[1],
      laNinaProbability: Number(match[2]),
      neutralProbability: Number(match[3]),
      elNinoProbability: Number(match[4]),
    });
  }
  if (!rows.length) return null;

  const issueOrdinal = issuedYear * 12 + (issuedMonth - 1);
  let previousOrdinal = null;
  const datedRows = rows.map((row) => {
    const centerMonth = ENSO_SEASON_CENTER_MONTH[row.season];
    let year = issuedYear;
    let ordinal = year * 12 + (centerMonth - 1);
    // The first row may sit up to a season before the issue month; every later
    // row must follow the one before it.
    const minOrdinal = previousOrdinal == null ? issueOrdinal - 2 : previousOrdinal + 1;
    while (ordinal < minOrdinal) {
      year += 1;
      ordinal += 12;
    }
    while (previousOrdinal == null && ordinal - 12 >= minOrdinal) {
      year -= 1;
      ordinal -= 12;
    }
    previousOrdinal = ordinal;
    return { ...row, ordinal, year, targetLabel: formatIriSeasonTargetLabel(row.season, year) };
  });

  const nextThreeRow = datedRows.find((row) => row.ordinal > issueOrdinal) ?? datedRows[0];
  const nextSixRow = datedRows[Math.min(datedRows.indexOf(nextThreeRow) + 3, datedRows.length - 1)];
  const toWindow = (row) =>
    buildEnsoWindowFromProbabilities(row.targetLabel, row.laNinaProbability, row.neutralProbability, row.elNinoProbability);

  const discussionIssuedDate =
    typeof discussion?.issuedDate === "string" && discussion.issuedDate.startsWith(formatDateFromParts(issuedYear, issuedMonth, 1).slice(0, 7))
      ? discussion.issuedDate
      : null;

  return {
    issuedDate: discussionIssuedDate ?? formatDateFromParts(issuedYear, issuedMonth, 1),
    alertStatus: discussion?.alertStatus ?? null,
    synopsis: discussion?.synopsis ?? null,
    sourceLabel: "NOAA CPC ENSO Probabilities",
    sourceUrl: NOAA_CPC_ENSO_PROBABILITIES_URL,
    nextThreeMonths: toWindow(nextThreeRow),
    nextSixMonths: toWindow(nextSixRow),
    // Every season in the table, for the season-by-season chart. `year` is the
    // year of the season's centre month (DJF 2027 = Dec 2026–Feb 2027).
    seasons: datedRows.map((row) => ({
      season: row.season,
      year: row.year,
      laNina: row.laNinaProbability,
      neutral: row.neutralProbability,
      elNino: row.elNinoProbability,
    })),
  };
}

function buildEnsoWindowFromProbabilities(targetLabel, laNinaProbability, neutralProbability, elNinoProbability) {
  const probabilities = [
    { condition: "la_nina", probability: Number(laNinaProbability) },
    { condition: "neutral", probability: Number(neutralProbability) },
    { condition: "el_nino", probability: Number(elNinoProbability) },
  ].filter((entry) => Number.isFinite(entry.probability));

  if (!probabilities.length) return null;

  probabilities.sort((left, right) => right.probability - left.probability);
  const strongest = probabilities[0];
  return {
    condition: strongest.condition,
    probability: strongest.probability,
    targetLabel,
  };
}

// `year` is the year of the season's centre month. NDJ and DJF span the new
// year, so they name both years: "November 2026-January 2027".
export function formatIriSeasonTargetLabel(season, year) {
  const monthRange = ENSO_SEASON_TARGET_LABELS[season] ?? season;
  if (season === "NDJ" || season === "DJF") {
    const [startMonth, endMonth] = monthRange.split("-");
    const startYear = season === "DJF" ? year - 1 : year;
    return `${startMonth} ${startYear}-${endMonth} ${startYear + 1}`;
  }
  return `${monthRange} ${year}`;
}

function assignIriSeasonYears(rows, issuedDate) {
  const parsedIssued = typeof issuedDate === "string" ? Date.parse(`${issuedDate}T00:00:00Z`) : Number.NaN;
  const issuedDateValue = Number.isFinite(parsedIssued) ? new Date(parsedIssued) : new Date();
  const issueOrdinal = issuedDateValue.getUTCFullYear() * 12 + issuedDateValue.getUTCMonth();
  let previousOrdinal = issueOrdinal - 1;

  return rows.map((row, index) => {
    const centerMonth = ENSO_SEASON_CENTER_MONTH[row.season];
    if (!Number.isFinite(centerMonth)) return row;

    let year = issuedDateValue.getUTCFullYear();
    let ordinal = year * 12 + (centerMonth - 1);
    const minOrdinal = index === 0 ? issueOrdinal : previousOrdinal + 1;
    while (ordinal < minOrdinal) {
      year += 1;
      ordinal = year * 12 + (centerMonth - 1);
    }

    previousOrdinal = ordinal;
    return {
      ...row,
      year: String(year),
      targetLabel: formatIriSeasonTargetLabel(row.season, year),
    };
  });
}

export function parseIriEnsoOutlook(html) {
  const rawHtml = String(html ?? "");
  if (!rawHtml.trim()) return null;

  const pageText = cleanHtmlText(rawHtml);
  const issuedMatch = pageText.match(/Published:\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4})/i);
  const issuedDate = issuedMatch ? parseEnglishLongDateToIso(issuedMatch[1]) : null;
  const forecastYear = issuedDate ? Number(issuedDate.slice(0, 4)) : new Date().getUTCFullYear();

  const rows = [];
  const rowKeys = new Set();
  const seasonPattern = new RegExp(
    `\\b(${ENSO_SEASON_CODES.join("|")})\\s+(\\d{1,3})\\s+(\\d{1,3})\\s+(\\d{1,3})\\b`,
    "g"
  );
  for (const match of pageText.matchAll(seasonPattern)) {
    const season = match[1];
    const key = season;
    if (rowKeys.has(key)) continue;
    rowKeys.add(key);
    rows.push({
      season,
      year: String(forecastYear),
      targetLabel: formatIriSeasonTargetLabel(season, forecastYear),
      laNinaProbability: Number(match[2]),
      neutralProbability: Number(match[3]),
      elNinoProbability: Number(match[4]),
    });
  }

  if (!rows.length) {
    const proseOutlook = parseIriProseEnsoOutlook(pageText, issuedDate);
    if (proseOutlook) return proseOutlook;
  }

  if (!rows.length) return null;
  const datedRows = assignIriSeasonYears(rows, issuedDate);

  const discussionMatch = pageText.match(
    /Most recent model forecasts indicate([\s\S]*?)(?:For the [A-Za-z]{3}-[A-Za-z]{3}\s+\d{4}(?:\/\d{2,4})?\s+season|Season La Ni|Based on the latest observations)/i
  );
  const synopsis = discussionMatch ? `Most recent model forecasts indicate${discussionMatch[1].trim()}` : null;

  const nextSeasonRow = datedRows[0];
  const nextThreeMonths = buildEnsoWindowFromProbabilities(
    nextSeasonRow?.targetLabel ?? null,
    nextSeasonRow?.laNinaProbability,
    nextSeasonRow?.neutralProbability,
    nextSeasonRow?.elNinoProbability
  );
  const mediumRangeRow = datedRows[Math.min(4, datedRows.length - 1)];
  const nextSixMonths = buildEnsoWindowFromProbabilities(
    mediumRangeRow?.targetLabel ?? null,
    mediumRangeRow?.laNinaProbability,
    mediumRangeRow?.neutralProbability,
    mediumRangeRow?.elNinoProbability
  );

  return {
    issuedDate,
    alertStatus: null,
    synopsis,
    sourceLabel: "IRI ENSO Forecast",
    sourceUrl: IRI_ENSO_CURRENT_URL,
    nextThreeMonths,
    nextSixMonths,
  };
}

function expandIriSeasonRange(startSeason, endSeason, probability, condition) {
  const startIndex = ENSO_SEASON_CODES.indexOf(startSeason);
  const endIndex = ENSO_SEASON_CODES.indexOf(endSeason);
  if (startIndex < 0 || endIndex < 0 || !condition || !Number.isFinite(probability)) return [];

  const seasons = [];
  let index = startIndex;
  while (true) {
    seasons.push({
      season: ENSO_SEASON_CODES[index],
      condition,
      probability,
    });
    if (index === endIndex) break;
    index = (index + 1) % ENSO_SEASON_CODES.length;
    if (seasons.length > ENSO_SEASON_CODES.length) break;
  }
  return seasons;
}

function formatIriEnsoConditionName(condition) {
  if (condition === "el_nino") return "El Niño";
  if (condition === "la_nina") return "La Niña";
  return "ENSO-neutral";
}

function buildIriProseEnsoSynopsis(condition, firstRow, mediumRangeRow) {
  const conditionName = formatIriEnsoConditionName(condition);
  const segments = [];
  if (firstRow) segments.push(`${firstRow.probability}% for ${firstRow.targetLabel}`);
  if (mediumRangeRow && mediumRangeRow.targetLabel !== firstRow?.targetLabel) {
    segments.push(`${mediumRangeRow.probability}% for ${mediumRangeRow.targetLabel}`);
  }
  if (!segments.length) return null;
  return `${conditionName} favored: ${segments.join("; ")}.`;
}

function parseIriProseEnsoOutlook(pageText, issuedDate) {
  const text = String(pageText ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;

  const outlookMatch = text.match(/outlook strongly favors([\s\S]*?)(?:The accompanying probability plot|ENSO Strength Forecasts|$)/i);
  const outlookText = outlookMatch ? outlookMatch[0] : text;
  const conditionMatch =
    outlookText.match(/strongly favors(?:\s+the\s+persistence\s+of)?\s+(El\s+Ni(?:n|ñ)o|La\s+Ni(?:n|ñ)a|ENSO-neutral)/i) ??
    outlookText.match(/(El\s+Ni(?:n|ñ)o|La\s+Ni(?:n|ñ)a|ENSO-neutral)\s+probabilities\s+are\s+assigned/i);
  const condition = normalizeEnsoCondition(conditionMatch?.[1] ?? "");
  if (!condition) return null;

  const rows = [];
  // Season codes may carry a year ("100% from OND 2026 through MAM 2027").
  const sameProbabilityRangePattern =
    /(\d{1,3})\s*%\s+from\s+([A-Z]{3})(?:\s+\d{4})?\s+through\s+([A-Z]{3})|from\s+([A-Z]{3})(?:\s+\d{4})?\s+to\s+([A-Z]{3})[^.]*?(\d{1,3})\s*%/g;
  for (const match of outlookText.matchAll(sameProbabilityRangePattern)) {
    const probability = Number(match[1] ?? match[6]);
    const startSeason = match[2] ?? match[4];
    const endSeason = match[3] ?? match[5];
    rows.push(...expandIriSeasonRange(startSeason, endSeason, probability, condition));
  }

  // Single seasons: "then ease to 92% in AMJ and 60% in MJJ 2027".
  for (const match of outlookText.matchAll(/(\d{1,3})\s*%\s+in\s+([A-Z]{3})\b/g)) {
    rows.push({ season: match[2], condition, probability: Number(match[1]) });
  }

  const followedByPattern = /followed by\s+(\d{1,3})\s*%\s+and\s+(\d{1,3})\s*%\s+for\s+([A-Z]{3})\s+and\s+([A-Z]{3})/i;
  const followedByMatch = outlookText.match(followedByPattern);
  if (followedByMatch) {
    rows.push(
      { season: followedByMatch[3], condition, probability: Number(followedByMatch[1]) },
      { season: followedByMatch[4], condition, probability: Number(followedByMatch[2]) }
    );
  }

  const uniqueRows = [];
  const seenSeasons = new Set();
  for (const row of rows) {
    if (!ENSO_SEASON_CODES.includes(row.season)) continue;
    if (!Number.isFinite(row.probability) || row.probability < 0 || row.probability > 100) continue;
    if (seenSeasons.has(row.season)) continue;
    seenSeasons.add(row.season);
    uniqueRows.push(row);
  }
  if (!uniqueRows.length) return null;

  const datedRows = assignIriSeasonYears(uniqueRows, issuedDate);
  const firstRow = datedRows[0];
  const mediumRangeRow = datedRows[Math.min(4, datedRows.length - 1)];
  const synopsis = buildIriProseEnsoSynopsis(condition, firstRow, mediumRangeRow) ?? outlookText.slice(0, 240);

  return {
    issuedDate,
    alertStatus: null,
    synopsis,
    sourceLabel: "IRI ENSO Forecast",
    sourceUrl: IRI_ENSO_CURRENT_URL,
    nextThreeMonths: firstRow
      ? { condition: firstRow.condition, probability: firstRow.probability, targetLabel: firstRow.targetLabel }
      : null,
    nextSixMonths: mediumRangeRow
      ? { condition: mediumRangeRow.condition, probability: mediumRangeRow.probability, targetLabel: mediumRangeRow.targetLabel }
      : null,
  };
}

function renderBundledEnsoModule(ensoOutlook) {
  return `import type { EnsoOutlook } from "../domain/model";

export const BUNDLED_ENSO_OUTLOOK: EnsoOutlook | null = ${JSON.stringify(ensoOutlook ?? null, null, 2)};
`;
}

function mergeSeaIceSeries(north, south) {
  const northMap = new Map(north.map((point) => [point.date, point.value]));
  const southMap = new Map(south.map((point) => [point.date, point.value]));

  const dates = Array.from(new Set([...northMap.keys(), ...southMap.keys()]));
  const merged = [];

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

function summarize(series) {
  const latest = series.length ? series[series.length - 1] : null;
  return {
    points: series.length,
    latestDate: latest?.date ?? null,
    latestValue: latest?.value ?? null,
  };
}

function latestFinitePoint(series) {
  for (let index = series.length - 1; index >= 0; index -= 1) {
    const point = series[index];
    if (Number.isFinite(point?.value)) return point;
  }
  return null;
}

function metricUnit(key) {
  return METRIC_REGISTRY[key]?.latestSnapshot?.unit ?? null;
}

function firstPointYear(points) {
  const years = points.map((point) => Number(String(point?.date ?? "").slice(0, 4))).filter(Number.isFinite);
  return years.length ? Math.min(...years) : null;
}

function sameDateTemperatureCheck(key, series) {
  const latestPoint = latestFinitePoint(series);
  if (!latestPoint || !/^\d{4}-\d{2}-\d{2}$/.test(latestPoint.date)) return null;

  const monthDay = latestPoint.date.slice(5);
  const historicalValues = [];
  const baselineValues = [];
  const sameDatePoints = [];

  for (const point of series) {
    if (!point?.date || point.date.slice(5) !== monthDay || !Number.isFinite(point.value)) continue;
    sameDatePoints.push(point);
    const year = Number(point.date.slice(0, 4));
    if (point.date < latestPoint.date) historicalValues.push(point.value);
    if (year >= 1991 && year <= 2020) baselineValues.push(point.value);
  }

  if (!historicalValues.length) return null;
  const baselineMean = baselineValues.length ? baselineValues.reduce((sum, value) => sum + value, 0) / baselineValues.length : null;
  const previousRecord = Math.max(...historicalValues);
  const differenceFromMean = baselineMean == null ? null : latestPoint.value - baselineMean;
  const differenceFromRecord = latestPoint.value - previousRecord;
  const rank = [...historicalValues, latestPoint.value].filter((value) => value > latestPoint.value).length + 1;
  const watchThreshold = key === "global_sea_surface_temperature" ? 0.35 : 0.5;
  const nearRecordMargin = key === "global_sea_surface_temperature" ? 0.05 : 0.12;
  const tone =
    differenceFromRecord >= -0.005
      ? "critical"
      : rank <= 3 || (differenceFromMean != null && differenceFromMean >= watchThreshold) || differenceFromRecord >= -nearRecordMargin
        ? "watch"
        : "normal";

  return {
    key,
    latestDate: latestPoint.date,
    latestValue: Math.round(latestPoint.value * 1000) / 1000,
    unit: metricUnit(key),
    recordSinceYear: firstPointYear(sameDatePoints),
    baselineMean: baselineMean == null ? null : Math.round(baselineMean * 1000) / 1000,
    differenceFromMean: differenceFromMean == null ? null : Math.round(differenceFromMean * 1000) / 1000,
    previousRecord: Math.round(previousRecord * 1000) / 1000,
    differenceFromRecord: Math.round(differenceFromRecord * 1000) / 1000,
    rank,
    sampleSize: historicalValues.length + 1,
    tone,
  };
}

function sameDateRankSignal(key, series, { direction = "high", watchRank = 3, nearRecordMargin = null } = {}) {
  const latestPoint = latestFinitePoint(series);
  if (!latestPoint || !/^\d{4}-\d{2}-\d{2}$/.test(latestPoint.date)) return null;

  const monthDay = latestPoint.date.slice(5);
  const historicalPoints = series.filter(
    (point) => point?.date && point.date.slice(5) === monthDay && Number.isFinite(point.value) && point.date < latestPoint.date
  );
  const historicalValues = historicalPoints.map((point) => point.value);

  if (historicalValues.length < 20) return null;

  const betterThanLatest =
    direction === "low"
      ? historicalValues.filter((value) => value < latestPoint.value).length
      : historicalValues.filter((value) => value > latestPoint.value).length;
  const rank = betterThanLatest + 1;
  const record = direction === "low" ? Math.min(...historicalValues) : Math.max(...historicalValues);
  const differenceFromRecord = latestPoint.value - record;
  const nearRecord =
    nearRecordMargin == null
      ? false
      : direction === "low"
        ? differenceFromRecord <= nearRecordMargin
        : differenceFromRecord >= -nearRecordMargin;
  const tone = rank === 1 || nearRecord ? "critical" : rank <= watchRank ? "watch" : "normal";
  if (tone === "normal") return null;

  return {
    key,
    label: AI_SUMMARY_SIGNAL_LABELS[key] ?? key,
    category: AI_SUMMARY_SIGNAL_CATEGORIES[key] ?? "climate",
    tone,
    direction,
    basis: "same-date historical rank",
    latestDate: latestPoint.date,
    latestValue: Math.round(latestPoint.value * 1000) / 1000,
    unit: metricUnit(key),
    recordSinceYear: firstPointYear(historicalPoints),
    recordValue: Math.round(record * 1000) / 1000,
    differenceFromRecord: Math.round(differenceFromRecord * 1000) / 1000,
    rank,
    sampleSize: historicalValues.length + 1,
  };
}

function historicalRankSignal(key, series, { direction = "high", watchRank = 3, minSampleSize = 20 } = {}) {
  const latestPoint = latestFinitePoint(series);
  if (!latestPoint) return null;

  const historicalValues = series
    .filter((point) => point?.date < latestPoint.date && Number.isFinite(point.value))
    .map((point) => point.value);
  if (historicalValues.length < minSampleSize) return null;

  const betterThanLatest =
    direction === "low"
      ? historicalValues.filter((value) => value < latestPoint.value).length
      : historicalValues.filter((value) => value > latestPoint.value).length;
  const rank = betterThanLatest + 1;
  const record = direction === "low" ? Math.min(...historicalValues) : Math.max(...historicalValues);
  const mean = historicalValues.reduce((sum, value) => sum + value, 0) / historicalValues.length;
  const variance = historicalValues.reduce((sum, value) => sum + (value - mean) ** 2, 0) / historicalValues.length;
  const stdDev = variance > 0 ? Math.sqrt(variance) : null;
  const zScore = stdDev ? (latestPoint.value - mean) / stdDev : null;
  const severityScore = zScore == null ? null : direction === "low" ? -zScore : zScore;
  const tone =
    rank === 1 || (severityScore != null && severityScore >= 3)
      ? "critical"
      : rank <= watchRank || (severityScore != null && severityScore >= 2.5)
        ? "watch"
        : "normal";
  if (tone === "normal") return null;

  return {
    key,
    label: AI_SUMMARY_SIGNAL_LABELS[key] ?? key,
    category: AI_SUMMARY_SIGNAL_CATEGORIES[key] ?? "climate",
    tone,
    direction,
    basis: "full-record historical rank",
    latestDate: latestPoint.date,
    latestValue: Math.round(latestPoint.value * 1000) / 1000,
    unit: metricUnit(key),
    recordSinceYear: firstPointYear(series.filter((point) => Number.isFinite(point?.value))),
    recordValue: Math.round(record * 1000) / 1000,
    differenceFromRecord: Math.round((latestPoint.value - record) * 1000) / 1000,
    zScore: zScore == null ? null : Math.round(zScore * 100) / 100,
    rank,
    sampleSize: historicalValues.length + 1,
  };
}

function signalPriority(signal) {
  const keyPriority = {
    global_sea_ice_extent: 8,
    arctic_sea_ice_extent: 8,
    antarctic_sea_ice_extent: 8,
    northern_hemisphere_snow_cover_extent: 5,
    north_atlantic_sea_surface_temperature: 7,
    northern_hemisphere_surface_temperature: 6,
    southern_hemisphere_surface_temperature: 6,
    arctic_surface_temperature: 6,
    antarctic_surface_temperature: 6,
    global_glacier_mass_balance: 4,
    antarctic_ice_sheet_mass_balance: 4,
    greenland_ice_sheet_mass_balance: 4,
    earth_energy_imbalance: 3,
    ocean_heat_content: 2,
    global_mean_sea_level: 1,
    atmospheric_co2: 1,
    atmospheric_ch4: 1,
    atmospheric_n2o: 1,
    atmospheric_aggi: 1,
  };
  const categoryPriority = {
    "sea ice": 8,
    regional: 6,
    oceanic: 5,
    cryosphere: 4,
    "energy imbalance": 3,
    forcing: 1,
    climate: 2,
  };
  return (
    (signal.tone === "critical" ? 100 : 50) +
    (keyPriority[signal.key] ?? categoryPriority[signal.category] ?? 1) * 6 +
    Math.max(0, 8 - signal.rank)
  );
}

function buildAiSummaryAnomalySignals(series) {
  const signalBuilders = [
    () => sameDateRankSignal("northern_hemisphere_surface_temperature", series.northern_hemisphere_surface_temperature, { nearRecordMargin: 0.12 }),
    () => sameDateRankSignal("southern_hemisphere_surface_temperature", series.southern_hemisphere_surface_temperature, { nearRecordMargin: 0.12 }),
    () => sameDateRankSignal("arctic_surface_temperature", series.arctic_surface_temperature, { nearRecordMargin: 0.3 }),
    () => sameDateRankSignal("antarctic_surface_temperature", series.antarctic_surface_temperature, { nearRecordMargin: 0.3 }),
    () => sameDateRankSignal("north_atlantic_sea_surface_temperature", series.north_atlantic_sea_surface_temperature, { nearRecordMargin: 0.08 }),
    () => historicalRankSignal("global_mean_sea_level", series.global_mean_sea_level),
    () => historicalRankSignal("ocean_heat_content", series.ocean_heat_content),
    // Ranked as 12-month means: single months carry a ±10 W/m² seasonal cycle.
    () => historicalRankSignal("earth_energy_imbalance", trailingMonthlyMeanSeries(series.earth_energy_imbalance, 12)),
    () => historicalRankSignal("global_glacier_mass_balance", series.global_glacier_mass_balance, { direction: "low" }),
    () => historicalRankSignal("antarctic_ice_sheet_mass_balance", series.antarctic_ice_sheet_mass_balance),
    () => historicalRankSignal("greenland_ice_sheet_mass_balance", series.greenland_ice_sheet_mass_balance),
    () => sameDateRankSignal("global_sea_ice_extent", series.global_sea_ice_extent, { direction: "low", nearRecordMargin: 0.15 }),
    () => sameDateRankSignal("arctic_sea_ice_extent", series.arctic_sea_ice_extent, { direction: "low", nearRecordMargin: 0.1 }),
    () => sameDateRankSignal("antarctic_sea_ice_extent", series.antarctic_sea_ice_extent, { direction: "low", nearRecordMargin: 0.1 }),
    () => historicalRankSignal("northern_hemisphere_snow_cover_extent", series.northern_hemisphere_snow_cover_extent, { direction: "low" }),
    () => historicalRankSignal("atmospheric_co2", series.atmospheric_co2),
    () => historicalRankSignal("atmospheric_ch4", series.atmospheric_ch4),
    () => historicalRankSignal("atmospheric_n2o", series.atmospheric_n2o),
    () => historicalRankSignal("atmospheric_aggi", series.atmospheric_aggi),
  ];

  return signalBuilders
    .map((buildSignal) => buildSignal())
    .filter(Boolean)
    .sort((left, right) => signalPriority(right) - signalPriority(left) || left.label.localeCompare(right.label))
    .slice(0, 6);
}

function buildAiSummaryFingerprint(summary, ensoOutlook) {
  const compact = {
    promptVersion: AI_SUMMARY_PROMPT_VERSION,
    series: Object.fromEntries(
      AI_SUMMARY_FINGERPRINT_KEYS.map((key) => [
        key,
        {
          latestDate: summary[key]?.latestDate ?? null,
          latestValue: summary[key]?.latestValue ?? null,
        },
      ])
    ),
    enso: ensoOutlook?.nextSixMonths
      ? {
          condition: ensoOutlook.nextSixMonths.condition,
          probability: ensoOutlook.nextSixMonths.probability,
          targetLabel: ensoOutlook.nextSixMonths.targetLabel,
        }
      : null,
  };
  return `${AI_SUMMARY_PROMPT_VERSION}.${Buffer.from(JSON.stringify(compact)).toString("base64url").slice(0, 62)}`;
}

function aiSummaryModel(warnings) {
  const requestedModel = process.env.OPENAI_SUMMARY_MODEL?.trim();
  if (!requestedModel) return DEFAULT_OPENAI_SUMMARY_MODEL;
  if (OPENAI_SUMMARY_ALLOWED_MODELS.has(requestedModel)) return requestedModel;

  warnings.push(`OpenAI daily summary model was not allowed; using ${DEFAULT_OPENAI_SUMMARY_MODEL}.`);
  return DEFAULT_OPENAI_SUMMARY_MODEL;
}

function anomalySignalPhrase(signal) {
  const scope = signal.basis === "same-date historical rank" ? "for this date" : "in its historical record";
  const rankText =
    signal.direction === "low"
      ? signal.rank === 1
        ? `is the lowest observed value ${scope}`
        : `is among the lowest observed values ${scope}`
      : signal.rank === 1
        ? `is at a record high ${scope}`
        : `is near a record high ${scope}`;
  return `${signal.label} ${rankText}`;
}

function buildTemperatureSummaryTextEn(temperatureChecks, anomalySignals = []) {
  const warningChecks = temperatureChecks.filter((check) => check.tone !== "normal");
  const normalChecks = temperatureChecks.filter((check) => check.tone === "normal");
  const names = {
    global_surface_temperature: "Global Surface Temperature",
    global_sea_surface_temperature: "Global Sea Surface Temperature",
  };
  const reasons = {
    critical: "latest value is at or above the same-date historical record",
    watch: "latest value is near the same-date historical record",
  };
  const normalText = normalChecks.length
    ? `${normalChecks.map((check) => names[check.key]).join(" and ")} ${
        normalChecks.length === 1 ? "is" : "are"
      } not unusually high versus the same-date historical record.`
    : "Other temperature checks are shown below.";
  const selectedAnomalies = anomalySignals.filter(isDailyRecordLeadSignal).slice(0, 2);
  const anomalyText = selectedAnomalies.length
    ? `Broader notable signal${selectedAnomalies.length === 1 ? "" : "s"}: ${selectedAnomalies.map(anomalySignalPhrase).join("; ")}.`
    : warningChecks.length
      ? "No sea-ice or regional temperature record signal is currently more notable than the temperature status above."
      : "Key climate indicators below show the latest available readings.";

  return warningChecks.length
    ? `${warningChecks.map((check) => `${names[check.key]} ${reasons[check.tone]}`).join("; ")}. ${
        anomalySignals.length ? anomalyText : normalText
      }`
    : `Global surface temperature and global sea surface temperature are not unusually high versus their same-date historical records. ${anomalyText}`;
}

function anomalySignalPhraseHu(signal) {
  const recordText = signal.rank === 1 ? "ezen a napon rekordszinten áll" : "ezen a napon rekordközeli szinten áll";
  return `${signal.label} ${recordText}`;
}

function splitSummarySentences(text) {
  return String(text ?? "")
    .replace(/^\s*[-*]\s+/gm, "")
    .match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g)
    ?.map((sentence) => sentence.trim())
    .filter(Boolean) ?? [];
}

function formatSummaryBullets(text) {
  return splitSummarySentences(text)
    .slice(0, 3)
    .map((sentence) => `- ${sentence}`)
    .join("\n");
}

function buildTemperatureSummaryTextHu(temperatureChecks, anomalySignals = []) {
  const warningChecks = temperatureChecks.filter((check) => check.tone !== "normal");
  const normalChecks = temperatureChecks.filter((check) => check.tone === "normal");
  // Subjects carry the definite article; the first one in a sentence is capitalized.
  const names = {
    global_surface_temperature: "a globális felszíni hőmérséklet",
    global_sea_surface_temperature: "a globális tengerfelszíni hőmérséklet",
  };
  const capitalize = (text) => `${text.charAt(0).toLocaleUpperCase("hu")}${text.slice(1)}`;
  const reasons = {
    critical: "legfrissebb értéke eléri vagy meghaladja az erre a napra mért eddigi rekordot",
    watch: "legfrissebb értéke megközelíti az erre a napra mért eddigi rekordot",
  };
  const normalText = normalChecks.length
    ? `${capitalize(normalChecks.map((check) => names[check.key]).join(" és "))} nem szokatlanul magas az erre a napra mért eddigi rekordhoz képest.`
    : "A további hőmérsékleti adatok lent láthatók.";
  const selectedAnomalies = anomalySignals.filter(isDailyRecordLeadSignal).slice(0, 2);
  const anomalyText = selectedAnomalies.length
    ? `További fontos jelzés: ${selectedAnomalies.map(anomalySignalPhraseHu).join("; ")}.`
    : warningChecks.length
      ? "Jelenleg nincs ennél figyelemreméltóbb tengerijég- vagy regionális hőmérsékleti rekord."
      : "Az alábbi fő mutatók a legfrissebb elérhető értékeket jelenítik meg.";

  return warningChecks.length
    ? `${capitalize(warningChecks.map((check) => `${names[check.key]} ${reasons[check.tone]}`).join("; "))}. ${
        anomalySignals.length ? anomalyText : normalText
      }`
    : `Sem a globális felszíni, sem a tengerfelszíni hőmérséklet nem szokatlanul magas az erre a napra mért eddigi rekordokhoz képest. ${anomalyText}`;
}

function buildLocalAiSummary({ fingerprint, generatedAtIso, temperatureChecks, anomalySignals }) {
  return {
    textEn: formatSummaryBullets(buildTemperatureSummaryTextEn(temperatureChecks, anomalySignals)),
    textHu: formatSummaryBullets(buildTemperatureSummaryTextHu(temperatureChecks, anomalySignals)),
    generatedAtIso,
    model: "local-rules",
    source: "local",
    fingerprint,
    temperatureChecks: temperatureChecks.map(({ key, tone }) => ({ key, tone })),
  };
}

function shouldReusePreviousAiSummary(previousAiSummary, fingerprint, now = new Date()) {
  if (!previousAiSummary) return false;
  if (previousAiSummary.fingerprint === fingerprint) return true;
  if (!previousAiSummary.fingerprint.startsWith(`${AI_SUMMARY_PROMPT_VERSION}.`)) return false;

  const generated = new Date(previousAiSummary.generatedAtIso);
  if (!Number.isFinite(generated.getTime())) return false;
  return generated.toISOString().slice(0, 10) === now.toISOString().slice(0, 10);
}

function extractResponseOutputText(responsePayload) {
  if (!isRecord(responsePayload)) return "";
  if (typeof responsePayload.output_text === "string") return responsePayload.output_text.trim();
  if (!Array.isArray(responsePayload.output)) return "";

  const chunks = [];
  for (const outputItem of responsePayload.output) {
    if (!isRecord(outputItem) || !Array.isArray(outputItem.content)) continue;
    for (const contentItem of outputItem.content) {
      if (!isRecord(contentItem)) continue;
      if (typeof contentItem.text === "string") chunks.push(contentItem.text);
    }
  }
  return chunks.join("").trim();
}

function openAiResponseDiagnostic(responsePayload) {
  if (!isRecord(responsePayload)) return "response payload was not an object";
  const status = typeof responsePayload.status === "string" ? responsePayload.status : "unknown";
  const incompleteReason = isRecord(responsePayload.incomplete_details)
    ? responsePayload.incomplete_details.reason ?? "unknown"
    : null;
  const outputTokenCount = isRecord(responsePayload.usage) ? responsePayload.usage.output_tokens : null;
  return [
    `status=${status}`,
    incompleteReason ? `incomplete_reason=${incompleteReason}` : null,
    Number.isFinite(outputTokenCount) ? `output_tokens=${outputTokenCount}` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

function buildAllowedContextSignals(summary, ensoOutlook, series = {}) {
  const signals = [];
  const dailyAnomaly = summary.daily_global_mean_temperature_anomaly;
  const seaIce = summary.global_sea_ice_extent;
  const co2 = summary.atmospheric_co2;
  const seaLevel = summary.global_mean_sea_level;
  const oceanHeatContent = summary.ocean_heat_content;
  const energyImbalance = latestTrailingMonthlyMean(series.earth_energy_imbalance, 12);

  if (dailyAnomaly?.latestDate && Number.isFinite(dailyAnomaly.latestValue)) {
    signals.push(
      {
        signalKey: "daily_global_mean_temperature_anomaly",
        tone: "heat",
        fact: `Daily global mean temperature anomaly is ${dailyAnomaly.latestValue} °C versus the approximate 1850-1900 baseline as of ${dailyAnomaly.latestDate}.`,
      }
    );
  }
  if (seaIce?.latestDate && Number.isFinite(seaIce.latestValue)) {
    signals.push({
      signalKey: "global_sea_ice_extent",
      tone: "ice",
      fact: `Global sea ice extent is ${seaIce.latestValue} million km² as of ${seaIce.latestDate}.`,
    });
  }
  if (ensoOutlook?.targetLabel && ensoOutlook.condition && Number.isFinite(ensoOutlook.probability)) {
    signals.push(
      {
        signalKey: "enso_outlook",
        tone: "ocean",
        fact: `ENSO outlook shows ${ensoOutlook.probability}% probability of ${ensoOutlook.condition.replaceAll("_", " ")} for ${ensoOutlook.targetLabel}.`,
      }
    );
  }
  if (energyImbalance && Number.isFinite(energyImbalance.value)) {
    signals.push({
      signalKey: "earth_energy_imbalance",
      tone: "signal",
      fact: `Earth energy imbalance, as a 12-month mean, is ${energyImbalance.value} watts per square meter for the 12 months to ${energyImbalance.date.slice(0, 7)}.`,
    });
  }
  if (oceanHeatContent?.latestDate && Number.isFinite(oceanHeatContent.latestValue)) {
    signals.push({
      signalKey: "ocean_heat_content",
      tone: "ocean",
      // NOAA NCEI publishes this anomaly in units of 10^22 J; 10^22 J is 10 zettajoules.
      fact: `Ocean heat content anomaly (0-2000 m) is ${oceanHeatContent.latestValue} × 10^22 joules (about ${Math.round(oceanHeatContent.latestValue * 10)} zettajoules) as of ${oceanHeatContent.latestDate}.`,
    });
  }
  if (co2?.latestDate && Number.isFinite(co2.latestValue)) {
    signals.push({
      signalKey: "atmospheric_co2",
      tone: "signal",
      fact: `Atmospheric CO2 is ${co2.latestValue} ppm as of ${co2.latestDate}.`,
    });
  }
  if (seaLevel?.latestDate && Number.isFinite(seaLevel.latestValue)) {
    signals.push({
      signalKey: "global_mean_sea_level",
      tone: "ocean",
      fact: `Global mean sea level is ${seaLevel.latestValue} millimeters as of ${seaLevel.latestDate}.`,
    });
  }

  return signals.slice(0, 7);
}

function buildAiSummaryContextSignals(summary, ensoOutlook, anomalySignals, series = {}) {
  const anomalyContext = anomalySignals.slice(0, 3).map((signal) => ({
    signalKey: signal.key,
    tone: signal.category === "sea ice" ? "ice" : signal.category === "oceanic" ? "ocean" : "heat",
    fact: `${anomalySignalPhrase(signal)} at ${signal.latestValue}${signal.unit ? ` ${signal.unit}` : ""} as of ${signal.latestDate} (rank ${signal.rank}${signal.recordSinceYear ? `; records since ${signal.recordSinceYear}` : ""}).`,
  }));
  return [...anomalyContext, ...buildAllowedContextSignals(summary, ensoOutlook, series)].slice(0, 8);
}

async function requestOpenAiSummary(summaryInput, model) {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return null;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), OPENAI_SUMMARY_TIMEOUT_MS);
  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        instructions: OPENAI_SUMMARY_INSTRUCTIONS,
        input: JSON.stringify(summaryInput),
        text: {
          format: {
            type: "json_schema",
            name: "daily_climate_summary",
            strict: true,
            schema: {
              type: "object",
              additionalProperties: false,
              properties: {
                items: {
                  type: "array",
                  minItems: 3,
                  maxItems: 3,
                  items: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      signalKey: { type: "string", description: "Exact key of the selected supplied signal." },
                      tone: { type: "string", enum: ["heat", "ice", "ocean", "signal"] },
                      titleEn: { type: "string", minLength: 4, maxLength: 52 },
                      detailEn: { type: "string", minLength: 12, maxLength: 120 },
                      titleHu: { type: "string", minLength: 4, maxLength: 60 },
                      detailHu: { type: "string", minLength: 12, maxLength: 140 },
                    },
                    required: ["signalKey", "tone", "titleEn", "detailEn", "titleHu", "detailHu"],
                  },
                },
              },
              required: ["items"],
            },
          },
        },
        reasoning: { effort: OPENAI_SUMMARY_REASONING_EFFORT },
        max_output_tokens: OPENAI_SUMMARY_MAX_OUTPUT_TOKENS,
        store: false,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(`OpenAI summary request failed with HTTP ${response.status}${errorText ? `: ${errorText.slice(0, 180)}` : ""}`);
    }

    const payload = await response.json();
    const outputText = extractResponseOutputText(payload);
    const parsed = parseAiSummaryJson(outputText);
    if (!parsed) throw new Error(`OpenAI summary response was not valid compact JSON (${openAiResponseDiagnostic(payload)}).`);
    return {
      ...parsed,
      usage: isRecord(payload.usage) ? payload.usage : undefined,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function buildDailyAiSummary({ summary, series, ensoOutlook, previousAiSummary, generatedAtIso, warnings }) {
  const temperatureChecks = [
    sameDateTemperatureCheck("global_surface_temperature", series.global_surface_temperature),
    sameDateTemperatureCheck("global_sea_surface_temperature", series.global_sea_surface_temperature),
  ].filter(Boolean);
  const anomalySignals = buildAiSummaryAnomalySignals(series);
  const contextSignals = buildAiSummaryContextSignals(summary, ensoOutlook?.nextSixMonths ?? null, anomalySignals, series);
  const fingerprint = buildAiSummaryFingerprint(summary, ensoOutlook);
  const localSummary = buildLocalAiSummary({ fingerprint, generatedAtIso, temperatureChecks, anomalySignals });
  const hasOpenAiApiKey = Boolean(process.env.OPENAI_API_KEY?.trim());
  const model = aiSummaryModel(warnings);

  if (shouldReusePreviousAiSummary(previousAiSummary, fingerprint, new Date(generatedAtIso))) {
    const previousValidation = validateOpenAiSummaryText(previousAiSummary, temperatureChecks, anomalySignals, contextSignals);
    const validatedPreviousSummary = previousValidation.ok ? previousValidation.summary : null;
    const canReusePreviousSummary =
      !hasOpenAiApiKey || (previousAiSummary.source === "openai" && previousAiSummary.model === model);
    if (validatedPreviousSummary && canReusePreviousSummary) {
      return {
        ...previousAiSummary,
        items: validatedPreviousSummary.items,
        textEn: validatedPreviousSummary.textEn,
        textHu: validatedPreviousSummary.textHu,
        temperatureChecks: temperatureChecks.map(({ key, tone }) => ({ key, tone })),
      };
    }
    warnings.push(
      validatedPreviousSummary
        ? "Previous AI summary cache skipped; refreshing summary text with the configured OpenAI model."
        : `Previous AI summary failed validation (${previousValidation.reason}); refreshing summary text.`
    );
  }

  const hasTemperatureWarning = temperatureChecks.some((check) => check.tone !== "normal");
  const summaryInput = {
    generatedAtIso,
    temperatureBrief: {
      hasWarning: hasTemperatureWarning,
      rules: hasTemperatureWarning
        ? "At least one selected item must use the signalKey of a warning temperature check and accurately describe its status."
        : "One selected item must clearly state that both global surface and sea-surface temperature are not unusually high versus same-date records.",
      checks: temperatureChecks,
    },
    anomalySignals,
    allowedContextSignals: contextSignals,
    requiredBehavior:
      "Temperature status is authoritative. Select exactly three distinct signal keys. Include a warning temperature check when present and at least one top daily record signal when supplied. Prefer critical signals over watch signals, same-date records over full-record background ranks, and daily indicators over slow background indicators. Use CO2, CH4, AGGI, sea level, or ocean heat content only when they genuinely belong in the three strongest current signals. Temperature checks compare the latest value with the same calendar day in earlier years, so describe them as records or ranks for the date, never as all-time records.",
  };

  try {
    const openAiSummary = await requestOpenAiSummary(summaryInput, model);
    if (!openAiSummary) return localSummary;
    const validation = validateOpenAiSummaryText(openAiSummary, temperatureChecks, anomalySignals, contextSignals);
    if (!validation.ok) {
      console.warn(`[ai-summary] Rejected OpenAI summary: ${validation.reason}`);
      console.warn(`[ai-summary] Rejected text (en):\n${openAiSummary.textEn}\n[ai-summary] Rejected text (hu):\n${openAiSummary.textHu}`);
      warnings.push(`OpenAI daily summary failed validation (${validation.reason}); using local summary fallback.`);
      return localSummary;
    }
    const validatedSummary = validation.summary;
    return {
      items: validatedSummary.items,
      textEn: validatedSummary.textEn,
      textHu: validatedSummary.textHu,
      generatedAtIso,
      model,
      source: "openai",
      fingerprint,
      temperatureChecks: localSummary.temperatureChecks,
      usage: openAiSummary.usage,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[ai-summary] ${message}`);
    warnings.push("OpenAI daily summary unavailable; using local summary fallback.");
    return localSummary;
  }
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function parseCliOptions(argv) {
  let watch = false;
  let intervalMinutes = DEFAULT_INTERVAL_MINUTES;
  let showHelp = false;

  for (const arg of argv) {
    if (arg === "--watch") {
      watch = true;
      continue;
    }

    if (arg === "--help" || arg === "-h") {
      showHelp = true;
      continue;
    }

    if (arg.startsWith("--interval-minutes=")) {
      const rawValue = arg.slice("--interval-minutes=".length).trim();
      const parsed = Number(rawValue);
      if (!Number.isFinite(parsed) || parsed < 1) {
        throw new Error(`Invalid --interval-minutes value "${rawValue}". Use a number >= 1.`);
      }
      intervalMinutes = parsed;
      continue;
    }

    throw new Error(`Unknown argument "${arg}". Use --help to see supported options.`);
  }

  return {
    watch,
    intervalMinutes,
    showHelp,
  };
}

function printHelp() {
  console.log("Usage: node scripts/update-climate-data.mjs [--watch] [--interval-minutes=<n>]");
  console.log("");
  console.log("Options:");
  console.log("  --watch                  Keep refreshing the dataset on an interval.");
  console.log(`  --interval-minutes=<n>   Refresh interval for --watch mode (default: ${DEFAULT_INTERVAL_MINUTES}).`);
  console.log("  --help, -h               Show this help.");
}

async function updateOnce() {
  resetPreviousPublishedDatasetCache();
  const dataWarnings = [];
  const resilientLoad = (key, load, fallbackValue = null) =>
    loadSourceOrFallback({ key, load, warnings: dataWarnings, fallbackValue });
  const [
    surfacePayload,
    sstPayload,
    gmslSource,
    ohcCsv,
    nhPayload,
    shPayload,
    arcticPayload,
    antarcticPayload,
    northAtlanticSstPayload,
    nino34SstPayload,
    northCsv,
    southCsv,
    co2Csv,
    ch4Csv,
    n2oCsv,
    aggiCsv,
    northernHemisphereSnowCoverText,
    dailyGlobalMeanAnomalyCsv,
    incomingSolarEnergyHistoricalCsv,
    incomingSolarEnergyCsv,
    ceresGranulesPayload,
    wgmsReferenceGlacierCsv,
    wgmsAmceHtml,
    imbieWestAntarcticaCsv,
    antarcticaMassVariationPayload,
    greenlandMassVariationPayload,
    iriEnsoHtml,
    ensoDiscussionHtml,
    ensoProbabilitiesHtml,
    nino34IndexText,
    naoIndexText,
    pnaIndexText,
    soiIndexText,
    arcticOscillationIndexText,
    sstMapDatePayload,
  ] = await Promise.all([
    resilientLoad("global_surface_temperature", () => fetchJson(ERA5_GLOBAL_SURFACE_TEMP_URL)),
    resilientLoad("global_sea_surface_temperature", () => fetchJson(OISST_GLOBAL_SST_URL)),
    resilientLoad("global_mean_sea_level", () => loadGlobalMeanSeaLevelSource(), {
      text: null,
      sourceUrl: SEA_LEVEL_RESEARCH_GROUP_URL,
    }),
    resilientLoad("ocean_heat_content", () => fetchText(NOAA_OCEAN_HEAT_CONTENT_2000M_URL)),
    resilientLoad("northern_hemisphere_surface_temperature", () => fetchJson(ERA5_NH_SURFACE_TEMP_URL)),
    resilientLoad("southern_hemisphere_surface_temperature", () => fetchJson(ERA5_SH_SURFACE_TEMP_URL)),
    resilientLoad("arctic_surface_temperature", () => fetchJson(ERA5_ARCTIC_SURFACE_TEMP_URL)),
    resilientLoad("antarctic_surface_temperature", () => fetchJson(ERA5_ANTARCTIC_SURFACE_TEMP_URL)),
    resilientLoad("north_atlantic_sea_surface_temperature", () => fetchJson(OISST_NORTH_ATLANTIC_SST_URL)),
    resilientLoad("daily_nino34_sea_surface_temperature", () => fetchJson(OISST_NINO34_SST_URL)),
    resilientLoad("arctic_sea_ice_extent", () => fetchText(NSIDC_NORTH_DAILY_EXTENT_URL)),
    resilientLoad("antarctic_sea_ice_extent", () => fetchText(NSIDC_SOUTH_DAILY_EXTENT_URL)),
    resilientLoad("atmospheric_co2", () => fetchText(NOAA_MAUNA_LOA_CO2_DAILY_URL)),
    resilientLoad("atmospheric_ch4", () => fetchText(NOAA_GLOBAL_CH4_MONTHLY_URL)),
    resilientLoad("atmospheric_n2o", () => fetchText(NOAA_GLOBAL_N2O_MONTHLY_URL)),
    resilientLoad("atmospheric_aggi", () => fetchText(NOAA_AGGI_CSV_URL)),
    resilientLoad("northern_hemisphere_snow_cover_extent", () => fetchText(RUTGERS_NH_SNOW_COVER_MONTHLY_URL)),
    resilientLoad("daily_global_mean_temperature_anomaly", () => fetchText(ECMWF_CLIMATE_PULSE_GLOBAL_2T_DAILY_URL)),
    fetchText(LASP_NRL2_TSI_MONTHLY_URL, {
      timeoutMs: OPTIONAL_SOURCE_TIMEOUT_MS,
      attempts: OPTIONAL_SOURCE_RETRY_ATTEMPTS,
    }).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`incoming_solar_energy: NRLTSI2 historical refresh failed (${reason}).`);
      return null;
    }),
    fetchText(LASP_TSIS_TSI_DAILY_URL, {
      timeoutMs: OPTIONAL_SOURCE_TIMEOUT_MS,
      attempts: OPTIONAL_SOURCE_RETRY_ATTEMPTS,
    }).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`incoming_solar_energy: TSIS-1 recent refresh failed (${reason}).`);
      return null;
    }),
    fetchJson(NASA_CERES_EBAF_CMR_GRANULES_URL, {
      timeoutMs: OPTIONAL_SOURCE_TIMEOUT_MS,
      attempts: OPTIONAL_SOURCE_RETRY_ATTEMPTS,
    }).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`earth_energy_imbalance: CERES granule search failed (${reason}).`);
      return null;
    }),
    fetchText(WGMS_REFERENCE_GLACIERS_MASS_BALANCE_URL, {
      timeoutMs: OPTIONAL_SOURCE_TIMEOUT_MS,
      attempts: OPTIONAL_SOURCE_RETRY_ATTEMPTS,
    }).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`mountain_glacier_mass_balance: WGMS reference-glacier refresh failed (${reason}).`);
      return null;
    }),
    fetchText(WGMS_MASS_CHANGE_ESTIMATES_URL, {
      timeoutMs: OPTIONAL_SOURCE_TIMEOUT_MS,
      attempts: OPTIONAL_SOURCE_RETRY_ATTEMPTS,
    }).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`global_glacier_mass_balance: WGMS listing refresh failed (${reason}).`);
      return null;
    }),
    fetchText(IMBIE_WEST_ANTARCTICA_MASS_BALANCE_CSV_URL, {
      timeoutMs: OPTIONAL_SOURCE_TIMEOUT_MS,
      attempts: OPTIONAL_SOURCE_RETRY_ATTEMPTS,
    }).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`west_antarctic_ice_sheet_mass_balance: IMBIE refresh failed (${reason}).`);
      return null;
    }),
    fetchJson(NASA_ANTARCTICA_MASS_VARIATION_CHART_URL).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`antarctic_ice_sheet_mass_balance: NASA chart refresh failed (${reason}).`);
      return null;
    }),
    fetchJson(NASA_GREENLAND_MASS_VARIATION_CHART_URL).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`greenland_ice_sheet_mass_balance: NASA chart refresh failed (${reason}).`);
      return null;
    }),
    fetchText(IRI_ENSO_CURRENT_URL).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`enso_outlook: IRI refresh failed (${reason}).`);
      return null;
    }),
    fetchText(NOAA_CPC_ENSO_DISCUSSION_URL).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`enso_outlook: NOAA CPC refresh failed (${reason}).`);
      return null;
    }),
    fetchText(NOAA_CPC_ENSO_PROBABILITIES_URL).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`enso_outlook: NOAA CPC probability table refresh failed (${reason}).`);
      return null;
    }),
    fetchText(NOAA_CPC_RONI_URL).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`nino34_index: NOAA CPC RONI refresh failed (${reason}).`);
      return null;
    }),
    fetchText(NOAA_CPC_NAO_MONTHLY_URL).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`nao_index: NOAA CPC NAO refresh failed (${reason}).`);
      return null;
    }),
    fetchText(NOAA_CPC_PNA_MONTHLY_URL).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`pna_index: NOAA CPC PNA refresh failed (${reason}).`);
      return null;
    }),
    fetchText(NOAA_CPC_SOI_MONTHLY_URL).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`soi_index: NOAA CPC SOI refresh failed (${reason}).`);
      return null;
    }),
    fetchText(NOAA_CPC_AO_MONTHLY_URL).catch((error) => {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`arctic_oscillation_index: NOAA CPC AO refresh failed (${reason}).`);
      return null;
    }),
    resilientLoad("maps_sst_dates", () => fetchJson(CR_SST_LATEST_MAP_DATE_URL)),
  ]);

  const globalSurfaceTemperature = sanitizeMetricSeries(
    "global_surface_temperature",
    parseReanalyzerDailyJson(surfacePayload)
  );
  const globalSurfaceTemperatureAnomaly = filterSeriesToReferenceDates(
    sanitizeMetricSeries(
      "global_surface_temperature_anomaly",
      parseReanalyzerDailyAnomalyJson(surfacePayload, "1991-2020")
    ),
    globalSurfaceTemperature
  );
  const globalSeaSurfaceTemperature = sanitizeMetricSeries(
    "global_sea_surface_temperature",
    parseReanalyzerDailyJson(sstPayload)
  );
  const globalSeaSurfaceTemperatureAnomaly = filterSeriesToReferenceDates(
    sanitizeMetricSeries(
      "global_sea_surface_temperature_anomaly",
      parseReanalyzerDailyAnomalyJson(sstPayload, "1991-2020")
    ),
    globalSeaSurfaceTemperature
  );
  const globalMeanSeaLevel = sanitizeMetricSeries(
    "global_mean_sea_level",
    parseGlobalMeanSeaLevelText(gmslSource.text)
  );
  const oceanHeatContent = sanitizeMetricSeries("ocean_heat_content", parseNceiOceanHeatContentCsv(ohcCsv));
  const northernHemisphereSurfaceTemperature = sanitizeMetricSeries(
    "northern_hemisphere_surface_temperature",
    parseReanalyzerDailyJson(nhPayload)
  );
  const northernHemisphereSurfaceTemperatureAnomaly = filterSeriesToReferenceDates(
    sanitizeMetricSeries(
      "northern_hemisphere_surface_temperature_anomaly",
      parseReanalyzerDailyAnomalyJson(nhPayload, "1991-2020")
    ),
    northernHemisphereSurfaceTemperature
  );
  const southernHemisphereSurfaceTemperature = sanitizeMetricSeries(
    "southern_hemisphere_surface_temperature",
    parseReanalyzerDailyJson(shPayload)
  );
  const southernHemisphereSurfaceTemperatureAnomaly = filterSeriesToReferenceDates(
    sanitizeMetricSeries(
      "southern_hemisphere_surface_temperature_anomaly",
      parseReanalyzerDailyAnomalyJson(shPayload, "1991-2020")
    ),
    southernHemisphereSurfaceTemperature
  );
  const arcticSurfaceTemperature = sanitizeMetricSeries(
    "arctic_surface_temperature",
    parseReanalyzerDailyJson(arcticPayload)
  );
  const arcticSurfaceTemperatureAnomaly = filterSeriesToReferenceDates(
    sanitizeMetricSeries(
      "arctic_surface_temperature_anomaly",
      parseReanalyzerDailyAnomalyJson(arcticPayload, "1991-2020")
    ),
    arcticSurfaceTemperature
  );
  const antarcticSurfaceTemperature = sanitizeMetricSeries(
    "antarctic_surface_temperature",
    parseReanalyzerDailyJson(antarcticPayload)
  );
  const antarcticSurfaceTemperatureAnomaly = filterSeriesToReferenceDates(
    sanitizeMetricSeries(
      "antarctic_surface_temperature_anomaly",
      parseReanalyzerDailyAnomalyJson(antarcticPayload, "1991-2020")
    ),
    antarcticSurfaceTemperature
  );
  const northAtlanticSeaSurfaceTemperature = sanitizeMetricSeries(
    "north_atlantic_sea_surface_temperature",
    parseReanalyzerDailyJson(northAtlanticSstPayload)
  );
  const northAtlanticSeaSurfaceTemperatureAnomaly = filterSeriesToReferenceDates(
    sanitizeMetricSeries(
      "north_atlantic_sea_surface_temperature_anomaly",
      parseReanalyzerDailyAnomalyJson(northAtlanticSstPayload, "1991-2020")
    ),
    northAtlanticSeaSurfaceTemperature
  );
  const dailyNino34SeaSurfaceTemperature = sanitizeMetricSeries(
    "daily_nino34_sea_surface_temperature",
    parseReanalyzerDailyJson(nino34SstPayload)
  );
  const dailyNino34SeaSurfaceTemperatureAnomaly = filterSeriesToReferenceDates(
    sanitizeMetricSeries(
      "daily_nino34_sea_surface_temperature_anomaly",
      parseReanalyzerDailyAnomalyJson(nino34SstPayload, "1991-2020")
    ),
    dailyNino34SeaSurfaceTemperature
  );
  const arcticSeaIceExtent = sanitizeMetricSeries("arctic_sea_ice_extent", parseNsidcDailyExtentCsv(northCsv));
  const antarcticSeaIceExtent = sanitizeMetricSeries(
    "antarctic_sea_ice_extent",
    parseNsidcDailyExtentCsv(southCsv)
  );
  const globalSeaIceExtent = sanitizeMetricSeries(
    "global_sea_ice_extent",
    mergeSeaIceSeries(arcticSeaIceExtent, antarcticSeaIceExtent)
  );
  const atmosphericCo2 = sanitizeMetricSeries("atmospheric_co2", parseNoaaCo2DailyCsv(co2Csv));
  const atmosphericCh4 = sanitizeMetricSeries("atmospheric_ch4", parseNoaaCh4MonthlyCsv(ch4Csv));
  const atmosphericN2o = sanitizeMetricSeries("atmospheric_n2o", parseNoaaN2oMonthlyCsv(n2oCsv));
  const atmosphericAggi = sanitizeMetricSeries("atmospheric_aggi", parseNoaaAggiCsv(aggiCsv));
  const northernHemisphereSnowCoverExtent = sanitizeMetricSeries(
    "northern_hemisphere_snow_cover_extent",
    parseRutgersMonthlySnowCoverText(northernHemisphereSnowCoverText)
  );
  const incomingSolarEnergyHistorical = parseLaspNrl2TsiMonthlyCsv(incomingSolarEnergyHistoricalCsv);
  const incomingSolarEnergyRecent = parseLaspTsisTsiDailyCsv(incomingSolarEnergyCsv);
  let previousIncomingSolarEnergy = [];
  if (!incomingSolarEnergyHistorical.length || !incomingSolarEnergyRecent.length) {
    previousIncomingSolarEnergy = await loadPreviousSeries("incoming_solar_energy");
  }
  const incomingSolarEnergyBase = incomingSolarEnergyHistorical.length
    ? incomingSolarEnergyHistorical
    : previousIncomingSolarEnergy;
  if (!incomingSolarEnergyHistorical.length && previousIncomingSolarEnergy.length > 0) {
    dataWarnings.push("incoming_solar_energy: retaining the previous validated NRLTSI2 history.");
  }
  let incomingSolarEnergy = sanitizeMetricSeries(
    "incoming_solar_energy",
    mergeNrl2WithTsisExtension(incomingSolarEnergyBase, incomingSolarEnergyRecent)
  );
  if (!incomingSolarEnergy.length) {
    incomingSolarEnergy = previousIncomingSolarEnergy.length
      ? previousIncomingSolarEnergy
      : await loadPreviousSeries("incoming_solar_energy");
    if (incomingSolarEnergy.length > 0) {
      dataWarnings.push("incoming_solar_energy: retaining the previous validated NRLTSI2/TSIS-1 series.");
    }
  }
  const ceresGranule = ceresGranulesPayload ? extractLatestCeresGranule(ceresGranulesPayload) : null;
  const earthdataToken = process.env.EARTHDATA_TOKEN?.trim();
  let earthEnergyImbalancePoints = [];
  if (ceresGranule && !earthdataToken) {
    dataWarnings.push(
      `earth_energy_imbalance: EARTHDATA_TOKEN is not set, so ${ceresGranule.name} cannot be read (NASA Earthdata Login is required).`
    );
  } else if (ceresGranule) {
    try {
      earthEnergyImbalancePoints = await loadCeresEarthEnergyImbalance(ceresGranule, earthdataToken);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`earth_energy_imbalance: CERES series refresh failed (${reason}).`);
    }
  }
  let earthEnergyImbalance = sanitizeMetricSeries("earth_energy_imbalance", earthEnergyImbalancePoints);
  const hasFreshEarthEnergyImbalance = earthEnergyImbalance.length > 0;
  if (!hasFreshEarthEnergyImbalance) {
    earthEnergyImbalance = await loadPreviousSeries("earth_energy_imbalance");
    if (earthEnergyImbalance.length > 0) {
      dataWarnings.push("earth_energy_imbalance: retaining the previous validated CERES series.");
    }
  }
  const wgmsAmceZipUrl = extractWgmsAmceZipUrl(wgmsAmceHtml);
  let wgmsAmceZipBytes = null;
  if (wgmsAmceZipUrl) {
    try {
      wgmsAmceZipBytes = await fetchBinary(wgmsAmceZipUrl, {
        timeoutMs: OPTIONAL_SOURCE_TIMEOUT_MS,
        attempts: OPTIONAL_SOURCE_RETRY_ATTEMPTS,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      dataWarnings.push(`global_glacier_mass_balance: WGMS archive refresh failed (${reason}).`);
    }
  }
  const wgmsGlobalCsv = wgmsAmceZipBytes ? extractZipEntryText(wgmsAmceZipBytes, WGMS_AMCE_GLOBAL_CSV_ENTRY) : "";
  let globalGlacierMassBalance = sanitizeMetricSeries(
    "global_glacier_mass_balance",
    parseWgmsGlobalGlacierCsv(wgmsGlobalCsv)
  );
  if (!globalGlacierMassBalance.length) {
    globalGlacierMassBalance = await loadPreviousSeries("global_glacier_mass_balance");
    if (globalGlacierMassBalance.length > 0) {
      dataWarnings.push("global_glacier_mass_balance: retaining the previous validated WGMS series.");
    }
  }
  let mountainGlacierMassBalance = sanitizeMetricSeries(
    "mountain_glacier_mass_balance",
    parseWgmsReferenceGlacierMassBalanceCsv(wgmsReferenceGlacierCsv)
  );
  if (!mountainGlacierMassBalance.length) {
    mountainGlacierMassBalance = await loadPreviousSeries("mountain_glacier_mass_balance");
    if (mountainGlacierMassBalance.length > 0) {
      dataWarnings.push("mountain_glacier_mass_balance: retaining the previous validated WGMS reference-glacier series.");
    }
  }
  let westAntarcticIceSheetMassBalance = sanitizeMetricSeries(
    "west_antarctic_ice_sheet_mass_balance",
    parseImbieCumulativeMassLossCsv(imbieWestAntarcticaCsv)
  );
  if (!westAntarcticIceSheetMassBalance.length) {
    westAntarcticIceSheetMassBalance = await loadPreviousSeries("west_antarctic_ice_sheet_mass_balance");
    if (westAntarcticIceSheetMassBalance.length > 0) {
      dataWarnings.push("west_antarctic_ice_sheet_mass_balance: retaining the previous validated IMBIE series.");
    }
  }
  const antarcticMassVariation = parseNasaMassVariationChartJson(antarcticaMassVariationPayload);
  let antarcticIceSheetMassBalance = sanitizeMetricSeries(
    "antarctic_ice_sheet_mass_balance",
    buildCumulativeLossSeries(antarcticMassVariation)
  );
  if (!antarcticIceSheetMassBalance.length) {
    antarcticIceSheetMassBalance = await loadPreviousSeries("antarctic_ice_sheet_mass_balance");
    if (antarcticIceSheetMassBalance.length > 0) {
      dataWarnings.push("antarctic_ice_sheet_mass_balance: retaining the previous validated NASA GRACE/GRACE-FO series.");
    }
  }
  const greenlandMassVariation = parseNasaMassVariationChartJson(greenlandMassVariationPayload);
  let greenlandIceSheetMassBalance = sanitizeMetricSeries(
    "greenland_ice_sheet_mass_balance",
    buildCumulativeLossSeries(greenlandMassVariation)
  );
  if (!greenlandIceSheetMassBalance.length) {
    greenlandIceSheetMassBalance = await loadPreviousSeries("greenland_ice_sheet_mass_balance");
    if (greenlandIceSheetMassBalance.length > 0) {
      dataWarnings.push("greenland_ice_sheet_mass_balance: retaining the previous validated NASA GRACE/GRACE-FO series.");
    }
  }
  const dailyGlobalMeanTemperatureAnomaly = sanitizeMetricSeries(
    "daily_global_mean_temperature_anomaly",
    parseEcmwfClimatePulseGlobal2tDailyCsv(dailyGlobalMeanAnomalyCsv)
  );
  let nino34Index = sanitizeMetricSeries("nino34_index", parseNoaaCpcOniText(nino34IndexText));
  if (!nino34Index.length) {
    nino34Index = await loadPreviousSeries("nino34_index");
    if (nino34Index.length > 0) {
      dataWarnings.push("nino34_index: retaining the previous validated NOAA CPC RONI series.");
    }
  }
  async function fallbackMonthlyIndexSeries(key, points, sourceLabel) {
    let series = sanitizeMetricSeries(key, points);
    if (!series.length) {
      series = await loadPreviousSeries(key);
      if (series.length > 0) {
        dataWarnings.push(`${key}: retaining the previous validated ${sourceLabel} series.`);
      }
    }
    return series;
  }
  const naoIndex = await fallbackMonthlyIndexSeries("nao_index", parseNoaaCpcMonthlyIndexTable(naoIndexText), "NOAA CPC NAO");
  const pnaIndex = await fallbackMonthlyIndexSeries("pna_index", parseNoaaCpcMonthlyIndexTable(pnaIndexText), "NOAA CPC PNA");
  const soiIndex = await fallbackMonthlyIndexSeries("soi_index", parseNoaaCpcSoiText(soiIndexText), "NOAA CPC SOI");
  const arcticOscillationIndex = await fallbackMonthlyIndexSeries(
    "arctic_oscillation_index",
    parseNoaaCpcMonthlyIndexTable(arcticOscillationIndexText),
    "NOAA CPC AO"
  );
  const parsedCpcEnsoOutlook = parseCpcEnsoOutlook(ensoDiscussionHtml);
  const parsedCpcEnsoProbabilities = parseCpcEnsoProbabilityTable(ensoProbabilitiesHtml, parsedCpcEnsoOutlook);
  const parsedIriEnsoOutlook = parseIriEnsoOutlook(iriEnsoHtml);
  let ensoOutlook =
    [parsedCpcEnsoProbabilities, parsedCpcEnsoOutlook, parsedIriEnsoOutlook].find(isCompleteEnsoOutlook) ?? null;
  if (!ensoOutlook) {
    ensoOutlook = await loadPreviousEnsoOutlook();
    if (ensoOutlook) {
      dataWarnings.push("enso_outlook: retaining the previous validated ENSO forecast windows.");
    }
  }

  const todayIso = formatIsoDate(new Date());
  const sstMapDateIso = dateIsoFromLegacyLatestMapPayload(sstMapDatePayload) ?? todayIso;
  const mapFiles = {
    global_2m_temperature: "global-2m-temperature.png",
    global_2m_temperature_anomaly: "global-2m-temperature-anomaly.png",
    global_sst: "global-sst.png",
    global_sst_anomaly: "global-sst-anomaly.png",
  };
  const previousMapSources = await loadPreviousMapSources();
  const previousAiSummary = await loadPreviousAiSummary();
  const mapSources = {};
  const mapWarnings = [];

  await mkdir(MAP_OUTPUT_DIR, { recursive: true });

  const mapJobs = [
    {
      key: "global_2m_temperature",
      dateIso: todayIso,
      fileName: mapFiles.global_2m_temperature,
      sourceUrl: CR_CURRENT_MAP_URLS.global_2m_temperature,
      sourcePage: CR_TODAYS_WEATHER_PAGE_URL,
    },
    {
      key: "global_2m_temperature_anomaly",
      dateIso: todayIso,
      fileName: mapFiles.global_2m_temperature_anomaly,
      sourceUrl: CR_CURRENT_MAP_URLS.global_2m_temperature_anomaly,
      sourcePage: CR_TODAYS_WEATHER_PAGE_URL,
    },
    {
      key: "global_sst",
      dateIso: sstMapDateIso,
      fileName: mapFiles.global_sst,
      sourceUrl: CR_CURRENT_MAP_URLS.global_sst,
      sourcePage: CR_TODAYS_WEATHER_PAGE_URL,
    },
    {
      key: "global_sst_anomaly",
      dateIso: sstMapDateIso,
      fileName: mapFiles.global_sst_anomaly,
      sourceUrl: CR_CURRENT_MAP_URLS.global_sst_anomaly,
      sourcePage: CR_TODAYS_WEATHER_PAGE_URL,
    },
  ];

  for (const mapJob of mapJobs) {
    const outputFilePath = resolve(MAP_OUTPUT_DIR, mapJob.fileName);
    try {
      const mapResult = await downloadCurrentMap(mapJob.dateIso, mapJob.sourceUrl);
      await writeFile(outputFilePath, mapResult.bytes);
      mapSources[mapJob.key] = {
        path: `data/maps/${mapJob.fileName}`,
        sourceUrl: mapResult.url,
        sourcePage: mapJob.sourcePage,
        date: mapResult.dateIso,
      };
    } catch (error) {
      const existing = await fileExists(outputFilePath);
      if (existing) {
        const existingBytes = await readFile(outputFilePath).catch(() => null);
        if (existingBytes instanceof Uint8Array && isPngBytes(existingBytes)) {
          const previousMapSource = previousMapSources[mapJob.key];
          if (previousMapSource?.date) {
            mapWarnings.push(`${mapJob.key}: refresh failed; keeping previous map file and metadata.`);
            mapSources[mapJob.key] = {
              path: `data/maps/${mapJob.fileName}`,
              sourceUrl: previousMapSource.sourceUrl,
              sourcePage: previousMapSource.sourcePage ?? mapJob.sourcePage,
              date: previousMapSource.date,
            };
          } else {
            await unlink(outputFilePath).catch(() => {});
            mapWarnings.push(`${mapJob.key}: refresh failed and previous metadata date was missing; removed stale map file.`);
          }
        } else {
          await unlink(outputFilePath).catch(() => {});
          mapWarnings.push(`${mapJob.key}: refresh failed and existing file was invalid; removed stale map file.`);
        }
      } else {
        const reason = error instanceof Error ? error.message : String(error);
        mapWarnings.push(`${mapJob.key}: ${reason}`);
      }
    }
  }

  const generatedAtIso = new Date().toISOString();
  const seriesOutput = {
    global_surface_temperature: globalSurfaceTemperature,
    global_sea_surface_temperature: globalSeaSurfaceTemperature,
    global_mean_sea_level: globalMeanSeaLevel,
    ocean_heat_content: oceanHeatContent,
    earth_energy_imbalance: earthEnergyImbalance,
    incoming_solar_energy: incomingSolarEnergy,
    global_glacier_mass_balance: globalGlacierMassBalance,
    mountain_glacier_mass_balance: mountainGlacierMassBalance,
    antarctic_ice_sheet_mass_balance: antarcticIceSheetMassBalance,
    west_antarctic_ice_sheet_mass_balance: westAntarcticIceSheetMassBalance,
    greenland_ice_sheet_mass_balance: greenlandIceSheetMassBalance,
    northern_hemisphere_surface_temperature: northernHemisphereSurfaceTemperature,
    southern_hemisphere_surface_temperature: southernHemisphereSurfaceTemperature,
    arctic_surface_temperature: arcticSurfaceTemperature,
    antarctic_surface_temperature: antarcticSurfaceTemperature,
    north_atlantic_sea_surface_temperature: northAtlanticSeaSurfaceTemperature,
    daily_nino34_sea_surface_temperature: dailyNino34SeaSurfaceTemperature,
    global_surface_temperature_anomaly: globalSurfaceTemperatureAnomaly,
    global_sea_surface_temperature_anomaly: globalSeaSurfaceTemperatureAnomaly,
    northern_hemisphere_surface_temperature_anomaly: northernHemisphereSurfaceTemperatureAnomaly,
    southern_hemisphere_surface_temperature_anomaly: southernHemisphereSurfaceTemperatureAnomaly,
    arctic_surface_temperature_anomaly: arcticSurfaceTemperatureAnomaly,
    antarctic_surface_temperature_anomaly: antarcticSurfaceTemperatureAnomaly,
    north_atlantic_sea_surface_temperature_anomaly: northAtlanticSeaSurfaceTemperatureAnomaly,
    daily_nino34_sea_surface_temperature_anomaly: dailyNino34SeaSurfaceTemperatureAnomaly,
    daily_global_mean_temperature_anomaly: dailyGlobalMeanTemperatureAnomaly,
    global_sea_ice_extent: globalSeaIceExtent,
    arctic_sea_ice_extent: arcticSeaIceExtent,
    antarctic_sea_ice_extent: antarcticSeaIceExtent,
    northern_hemisphere_snow_cover_extent: northernHemisphereSnowCoverExtent,
    atmospheric_co2: atmosphericCo2,
    atmospheric_ch4: atmosphericCh4,
    atmospheric_n2o: atmosphericN2o,
    atmospheric_aggi: atmosphericAggi,
    nino34_index: nino34Index,
    nao_index: naoIndex,
    pna_index: pnaIndex,
    soi_index: soiIndex,
    arctic_oscillation_index: arcticOscillationIndex,
  };
  const retainedSeriesKeys = await retainPreviousSeries({
    series: seriesOutput,
    loadPreviousSeries,
    warnings: dataWarnings,
  });
  for (const key of Object.keys(seriesOutput)) {
    seriesOutput[key] = roundSeriesPoints(seriesOutput[key]);
  }
  const summaryOutput = Object.fromEntries(Object.entries(seriesOutput).map(([key, series]) => [key, summarize(series)]));
  const aiSummaryWarnings = [];
  const aiSummary = await buildDailyAiSummary({
    summary: summaryOutput,
    series: seriesOutput,
    ensoOutlook,
    previousAiSummary,
    generatedAtIso,
    warnings: aiSummaryWarnings,
  });

  const output = {
    generatedAtIso,
    dataWarnings: [...dataWarnings],
    retainedSeriesKeys,
    sources: {
      global_surface_temperature: ERA5_GLOBAL_SURFACE_TEMP_URL,
      global_sea_surface_temperature: OISST_GLOBAL_SST_URL,
      global_mean_sea_level:
        retainedSeriesKeys.includes("global_mean_sea_level")
          ? (await loadPreviousSourceUrl("global_mean_sea_level")) ?? gmslSource.sourceUrl
          : gmslSource.sourceUrl,
      ocean_heat_content: NOAA_OCEAN_HEAT_CONTENT_2000M_URL,
      earth_energy_imbalance: hasFreshEarthEnergyImbalance && ceresGranule
        ? ceresGranule.url
        : (await loadPreviousSourceUrl("earth_energy_imbalance")) ?? NASA_CERES_EBAF_PROJECT_URL,
      incoming_solar_energy: `${LASP_NRL2_TSI_MONTHLY_URL} + ${LASP_TSIS_TSI_DAILY_URL}`,
      global_glacier_mass_balance: wgmsAmceZipUrl ?? WGMS_MASS_CHANGE_ESTIMATES_URL,
      mountain_glacier_mass_balance: WGMS_REFERENCE_GLACIERS_MASS_BALANCE_URL,
      west_antarctic_ice_sheet_mass_balance: IMBIE_WEST_ANTARCTICA_MASS_BALANCE_CSV_URL,
      antarctic_ice_sheet_mass_balance: NASA_ANTARCTICA_MASS_VARIATION_CHART_URL,
      greenland_ice_sheet_mass_balance: NASA_GREENLAND_MASS_VARIATION_CHART_URL,
      northern_hemisphere_surface_temperature: ERA5_NH_SURFACE_TEMP_URL,
      southern_hemisphere_surface_temperature: ERA5_SH_SURFACE_TEMP_URL,
      arctic_surface_temperature: ERA5_ARCTIC_SURFACE_TEMP_URL,
      antarctic_surface_temperature: ERA5_ANTARCTIC_SURFACE_TEMP_URL,
      north_atlantic_sea_surface_temperature: OISST_NORTH_ATLANTIC_SST_URL,
      daily_nino34_sea_surface_temperature: OISST_NINO34_SST_URL,
      global_surface_temperature_anomaly:
        "Derived from ERA5 daily global surface temperature minus 1991-2020 daily climatology from the same feed.",
      global_sea_surface_temperature_anomaly:
        "Derived from OISST v2.1 daily global SST minus 1991-2020 daily climatology from the same feed.",
      northern_hemisphere_surface_temperature_anomaly:
        "Derived from ERA5 daily Northern Hemisphere surface temperature minus 1991-2020 daily climatology from the same feed.",
      southern_hemisphere_surface_temperature_anomaly:
        "Derived from ERA5 daily Southern Hemisphere surface temperature minus 1991-2020 daily climatology from the same feed.",
      arctic_surface_temperature_anomaly:
        "Derived from ERA5 daily Arctic surface temperature minus 1991-2020 daily climatology from the same feed.",
      antarctic_surface_temperature_anomaly:
        "Derived from ERA5 daily Antarctic surface temperature minus 1991-2020 daily climatology from the same feed.",
      north_atlantic_sea_surface_temperature_anomaly:
        "Derived from OISST v2.1 daily North Atlantic SST minus 1991-2020 daily climatology from the same feed.",
      daily_nino34_sea_surface_temperature_anomaly:
        "Derived from OISST v2.1 daily Niño 3.4 SST minus 1991-2020 daily climatology from the same feed.",
      daily_global_mean_temperature_anomaly: `${ECMWF_CLIMATE_PULSE_GLOBAL_2T_DAILY_URL} (ano_91-20 adjusted by +${ECMWF_PREINDUSTRIAL_OFFSET_C}C to approximate 1850-1900 preindustrial baseline)`,
      global_sea_ice_extent: "Derived as north + south overlap from NSIDC Sea Ice Index v4 daily files.",
      arctic_sea_ice_extent: NSIDC_NORTH_DAILY_EXTENT_URL,
      antarctic_sea_ice_extent: NSIDC_SOUTH_DAILY_EXTENT_URL,
      northern_hemisphere_snow_cover_extent: RUTGERS_NH_SNOW_COVER_MONTHLY_URL,
      atmospheric_co2: NOAA_MAUNA_LOA_CO2_DAILY_URL,
      atmospheric_ch4: NOAA_GLOBAL_CH4_MONTHLY_URL,
      atmospheric_n2o: NOAA_GLOBAL_N2O_MONTHLY_URL,
      atmospheric_aggi: NOAA_AGGI_CSV_URL,
      nino34_index: NOAA_CPC_RONI_URL,
      nao_index: NOAA_CPC_NAO_MONTHLY_URL,
      pna_index: NOAA_CPC_PNA_MONTHLY_URL,
      soi_index: NOAA_CPC_SOI_MONTHLY_URL,
      arctic_oscillation_index: NOAA_CPC_AO_MONTHLY_URL,
      enso_outlook: ensoOutlook?.sourceUrl ?? IRI_ENSO_CURRENT_URL,
      maps_current_weather: CR_TODAYS_WEATHER_PAGE_URL,
      maps_sst_dates: CR_SST_LATEST_MAP_DATE_URL,
    },
    ensoOutlook,
    aiSummary,
    maps: mapSources,
    mapWarnings,
    series: seriesOutput,
    summary: summaryOutput,
  };

  const missingRegistrySeries = METRIC_KEYS.filter((key) => !Object.hasOwn(output.series, key));
  const unregisteredSeries = Object.keys(output.series).filter((key) => !METRIC_KEYS.includes(key));
  const missingMetricSources = METRIC_KEYS.filter(
    (key) => typeof output.sources[key] !== "string" || output.sources[key].trim().length === 0
  );
  if (missingRegistrySeries.length || unregisteredSeries.length || missingMetricSources.length) {
    throw new Error(
      [
        missingRegistrySeries.length ? `missing registered series: ${missingRegistrySeries.join(", ")}` : null,
        unregisteredSeries.length ? `unregistered series: ${unregisteredSeries.join(", ")}` : null,
        missingMetricSources.length ? `missing metric sources: ${missingMetricSources.join(", ")}` : null,
      ]
        .filter(Boolean)
        .join("; ")
    );
  }

  const emptySeries = Object.entries(output.series)
    .filter(([, series]) => !Array.isArray(series) || series.length === 0)
    .map(([key]) => key);

  if (emptySeries.length) {
    throw new Error(
      `One or more series are empty after validation (${emptySeries.join(", ")}); refusing to write incomplete realtime dataset.`
    );
  }

  await mkdir(resolve(ROOT_DIR, "public/data"), { recursive: true });
  await mkdir(resolve(ROOT_DIR, "src/data"), { recursive: true });
  const writtenArtifacts = await writeDatasetArtifacts(DATA_DIR, output);
  if (await fileExists(LEGACY_OUTPUT_PATH)) {
    await unlink(LEGACY_OUTPUT_PATH);
    console.log(`Removed legacy ${LEGACY_OUTPUT_PATH}`);
  }
  await writeFile(BUNDLED_ENSO_OUTPUT_PATH, renderBundledEnsoModule(ensoOutlook), "utf8");

  for (const artifact of writtenArtifacts) {
    console.log(`Wrote ${resolve(DATA_DIR, artifact)}`);
  }
  console.log(`Wrote ${BUNDLED_ENSO_OUTPUT_PATH}`);
  console.log(JSON.stringify(output.summary, null, 2));
  if (output.mapWarnings.length) {
    console.warn("Update warnings:");
    for (const warning of output.mapWarnings) {
      console.warn(`- ${warning}`);
    }
  }
  if (aiSummaryWarnings.length) {
    console.warn("AI summary warnings:");
    for (const warning of aiSummaryWarnings) {
      console.warn(`- ${warning}`);
    }
  }
  if (dataWarnings.length) {
    console.warn("Data source warnings:");
    for (const warning of dataWarnings) {
      console.warn(`- ${warning}`);
    }
  }
}

async function run() {
  const options = parseCliOptions(process.argv.slice(2));
  if (options.showHelp) {
    printHelp();
    return;
  }

  if (!options.watch) {
    await updateOnce();
    return;
  }

  const intervalMs = Math.round(options.intervalMinutes * 60_000);
  console.log(
    `Auto-update mode enabled. Refreshing climate data every ${options.intervalMinutes} minute${options.intervalMinutes === 1 ? "" : "s"}.`
  );

  for (;;) {
    const startedAt = Date.now();
    try {
      await updateOnce();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[${new Date().toISOString()}] Update failed: ${message}`);
    }

    const elapsedMs = Date.now() - startedAt;
    const waitMs = Math.max(1_000, intervalMs - elapsedMs);
    await sleep(waitMs);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
