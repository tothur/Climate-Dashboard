import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { buildDashboardSnapshot, createBundledDataSource } from "../data/adapter";
import type {
  ClimateMapKey,
  AiSummary,
  DashboardDataSource,
  EnsoCondition,
  EnsoOutlook,
  EnsoOutlookWindow,
  EnsoSeasonProbabilities,
  Language,
  ResolvedTheme,
  ThemeMode,
  ClimateMetricSeries,
  DailyPoint,
} from "../domain/model";
import { loadRuntimeDataSource } from "../data/runtime-source";
import { signalTopic, type SignalTopic } from "../components/SignalIcon";
import { type SparklineReadout } from "../components/Sparkline";
import { DailyContextPanel } from "../components/DailyContextPanel";
import { TrendContextPanel, type TrendContextVariant } from "../components/TrendContextPanel";
import { buildPathwaysData } from "../charts/pathways";
import {
  IndicatorLocator,
  IndicatorRail,
  recordCharts,
  useIndicatorJump,
  useIndicatorScrollSpy,
  type IndicatorNavTopic,
} from "../components/IndicatorNavigator";
import { formatChancePercent } from "../domain/format";
import { STRINGS } from "./strings";
import { Overview } from "../overview/Overview";
import type { OverviewData, OverviewMap, OverviewReading, OverviewStamp } from "../overview/model";
import type { MapLayer } from "../overview/mapScale";
import { MAP_PANES, MapsPage } from "../pages/MapsPage";
import { groupByFeed, warningSeries, type SourceChart, type SourceEntry } from "../pages/sources";
import { EnergyPage } from "../pages/EnergyPage";
import { PageFooter } from "../pages/PageFooter";
import "../pages/system.css";
import { ProjectionsPage } from "../pages/ProjectionsPage";
import { tippingSystem, type TippingElement } from "../pages/projections";
import { SourcesPage } from "../pages/SourcesPage";
import { useFormFactor } from "./formFactor";
import { MobileMenu } from "./MobileMenu";
import { ThemeIcon } from "./ThemeIcon";
import {
  CMIP7_SCENARIOMIP_SCENARIOS,
  CMIP7_SCENARIOMIP_TEMPERATURE_SOURCE_URL,
  MCKAY_TIPPING_POINTS,
  MCKAY_TIPPING_POINTS_SOURCE_URL,
  type LongRangeScenarioDefinition,
  type TippingPointDefinition,
} from "../data/projection-reference";
import { buildTrendContextData, meanBetweenYears, trailingMeanByDays, trendLevelAtLatest, type TrendContextData } from "../charts/trendContext";
import type { ChartDomain } from "../theme/domainColors";
import { buildDailyContextData, type DailyContextData } from "../charts/dailyContext";

const STORAGE_LANG_KEY = "climate-dashboard-lang";
const STORAGE_THEME_KEY = "climate-dashboard-theme";
const DAY_MS = 86_400_000;
const LONG_TERM_WARMING_YEARS = 30;
const PROJECTION_ANALOG_POOL_SIZE = 12;
const PROJECTION_MAX_ANALOGS = 8;
const PROJECTION_YTD_SIGMA = 0.16;
const PROJECTION_RECENCY_SCALE_YEARS = 6;
const LONG_RANGE_SCENARIO_START_YEAR = 2025;
const LONG_RANGE_SCENARIO_END_YEAR = 2100;
const PROJECTION_DELTA_SCALE = 0.18;
const REFERENCE_LEAP_YEAR = 2024;
const REFERENCE_LEAP_YEAR_START_UTC = Date.UTC(REFERENCE_LEAP_YEAR, 0, 1);
const CLIMATOLOGY_BASELINE_START_YEAR = 1991;
const CLIMATOLOGY_BASELINE_END_YEAR = 2020;
const APP_ICON_URL = `${import.meta.env.BASE_URL}app-icon.svg`;
const LOCAL_MAP_ASSET_BASE_URL = `${import.meta.env.BASE_URL}data/maps`;
const LOCAL_MAP_FILENAMES: Record<ClimateMapKey, string> = {
  global_2m_temperature: "global-2m-temperature.png",
  global_2m_temperature_anomaly: "global-2m-temperature-anomaly.png",
  global_sst: "global-sst.png",
  global_sst_anomaly: "global-sst-anomaly.png",
};
const CURRENT_MAP_REMOTE_URLS: Record<ClimateMapKey, string> = {
  global_2m_temperature: "https://climatereanalyzer.org/wx/todays-weather/maps/gfs_world-wt_t2_d1.png",
  global_2m_temperature_anomaly: "https://climatereanalyzer.org/wx/todays-weather/maps/gfs_world-wt_t2anom_d1.png",
  global_sst: "https://climatereanalyzer.org/wx/todays-weather/maps/gfs_world-wt_sst_d1.png",
  global_sst_anomaly: "https://climatereanalyzer.org/wx/todays-weather/maps/gfs_world-wt_sstanom_d1.png",
};

type DashboardView = "overview" | "climate-system" | "energy-system" | "maps" | "projections" | "sources";
type IndicatorSubsectionKey =
  | "globalTemperatures"
  | "temperatureAnomalies"
  | "regionalTemperatures"
  | "regionalTemperatureAnomalies"
  | "oceans"
  | "earthEnergyImbalance"
  | "seaIce"
  | "snowCover"
  | "iceSheetsAndGlaciers"
  | "forcingGases"
  | "forcingCombined"
  | "enso"
  | "circulation";
type ToolkitIconName =
  | "alert"
  | "bars"
  | "bolt"
  | "calendar"
  | "cloud"
  | "contrast"
  | "download"
  | "globe"
  | "home"
  | "info"
  | "leaf"
  | "map"
  | "moon"
  | "more"
  | "ocean"
  | "reports"
  | "search"
  | "snow"
  | "sun"
  | "temperature"
  | "trend"
  | "up";

const DASHBOARD_VIEW_IDS = new Set<DashboardView>(["overview", "climate-system", "energy-system", "maps", "projections", "sources"]);
// Climate system topics; the active one is kept in the address as #climate-system/<topic>.
const CLIMATE_SYSTEM_TOPIC_KEYS = ["temperature", "regions", "oceans", "ice", "energy-imbalance", "forcing", "enso", "circulation"] as const;
const DEFAULT_CLIMATE_SYSTEM_TOPIC = "temperature";
// Forcing and Variability used to be pages of their own; their links land on the matching topic.
const LEGACY_VIEW_TOPICS: Record<string, string> = { forcing: "forcing", variability: "enso" };
// The Climate system section used to be called Indicators; its old addresses keep their topic.
const LEGACY_CLIMATE_SYSTEM_VIEW = "indicators";
// Topics that were renamed; their old addresses land on the new key.
const LEGACY_CLIMATE_SYSTEM_TOPICS: Record<string, string> = { energy: "energy-imbalance" };
const SEA_ICE_KEYS = new Set(["global_sea_ice_extent", "arctic_sea_ice_extent", "antarctic_sea_ice_extent"]);
const SNOW_COVER_KEYS = new Set<ClimateMetricSeries["key"]>(["northern_hemisphere_snow_cover_extent"]);
const OCEAN_KEYS = new Set(["global_mean_sea_level", "ocean_heat_content"]);
const ICE_SHEET_AND_GLACIER_KEYS = new Set([
  "global_glacier_mass_balance",
  "mountain_glacier_mass_balance",
  "antarctic_ice_sheet_mass_balance",
  "west_antarctic_ice_sheet_mass_balance",
  "greenland_ice_sheet_mass_balance",
]);
const ICE_SHEET_LOSS_KEYS = new Set([
  "antarctic_ice_sheet_mass_balance",
  "west_antarctic_ice_sheet_mass_balance",
  "greenland_ice_sheet_mass_balance",
]);
const EARTH_ENERGY_IMBALANCE_KEY: ClimateMetricSeries["key"] = "earth_energy_imbalance";
const TEMPERATURE_ANOMALY_KEYS = new Set(["global_surface_temperature_anomaly", "global_sea_surface_temperature_anomaly"]);
const DAILY_GLOBAL_MEAN_ANOMALY_KEY: ClimateMetricSeries["key"] = "daily_global_mean_temperature_anomaly";
const NINO34_SST_ANOMALY_KEY: ClimateMetricSeries["key"] = "daily_nino34_sea_surface_temperature_anomaly";
const GLOBAL_TEMPERATURE_KEYS = new Set(["global_surface_temperature", "global_sea_surface_temperature"]);
const REGIONAL_TEMPERATURE_ANOMALY_KEYS = new Set([
  "northern_hemisphere_surface_temperature_anomaly",
  "southern_hemisphere_surface_temperature_anomaly",
  "arctic_surface_temperature_anomaly",
  "antarctic_surface_temperature_anomaly",
  "north_atlantic_sea_surface_temperature_anomaly",
]);
const VARIABILITY_INDEX_KEYS: ClimateMetricSeries["key"][] = [
  "nino34_index",
  "soi_index",
  "nao_index",
  "arctic_oscillation_index",
  "pna_index",
];
const ENSO_INDEX_KEYS = new Set<ClimateMetricSeries["key"]>(["nino34_index", "soi_index"]);
const VARIABILITY_INDEX_SHORT_NAMES: Partial<Record<ClimateMetricSeries["key"], string>> = {
  nino34_index: "RONI",
  soi_index: "SOI",
  nao_index: "NAO",
  arctic_oscillation_index: "AO",
  pna_index: "PNA",
};
const VARIABILITY_INDEX_KEY_SET = new Set<ClimateMetricSeries["key"]>(VARIABILITY_INDEX_KEYS);
const MONTHLY_COMPARISON_EXCLUDED_KEYS = new Set([...OCEAN_KEYS, EARTH_ENERGY_IMBALANCE_KEY, ...ICE_SHEET_AND_GLACIER_KEYS]);
const REGIONAL_TEMPERATURE_KEYS = new Set([
  "northern_hemisphere_surface_temperature",
  "southern_hemisphere_surface_temperature",
  "arctic_surface_temperature",
  "antarctic_surface_temperature",
  "north_atlantic_sea_surface_temperature",
  "daily_nino34_sea_surface_temperature",
]);
// Absolute daily series drawn as the current year against the normal range,
// recent years and daily records (see charts/dailyContext.ts). Sea ice and
// snow cover records are lows; temperature records are highs. Snow cover is
// monthly and handled by the same chart.
const DAILY_CONTEXT_ANOMALY_KEYS = new Set<string>([...TEMPERATURE_ANOMALY_KEYS, ...REGIONAL_TEMPERATURE_ANOMALY_KEYS, NINO34_SST_ANOMALY_KEY]);
const DAILY_CONTEXT_KEYS = new Set<string>([
  ...GLOBAL_TEMPERATURE_KEYS,
  ...REGIONAL_TEMPERATURE_KEYS,
  ...SEA_ICE_KEYS,
  ...SNOW_COVER_KEYS,
  ...DAILY_CONTEXT_ANOMALY_KEYS,
]);
// Pre-industrial (1750) greenhouse gas levels, IPCC AR6 WG1 (Table 2.1, rounded).
const PREINDUSTRIAL_LEVELS: Partial<Record<string, number>> = {
  atmospheric_co2: 278,
  atmospheric_ch4: 729,
  atmospheric_n2o: 270,
};
const SOLAR_CYCLE_DAYS = 11 * 365.25;
const VARIABILITY_START_YEAR = 1950;

// Relative ONI values of ±0.5 °C mark El Niño and La Niña conditions (NOAA CPC).
const ENSO_ANOMALY_THRESHOLD = 0.5;
const NINO34_THRESHOLDS: Record<Language, Array<{ value: number; label: string }>> = {
  en: [
    { value: ENSO_ANOMALY_THRESHOLD, label: "El Niño +0.5" },
    { value: -ENSO_ANOMALY_THRESHOLD, label: "La Niña −0.5" },
  ],
  hu: [
    { value: ENSO_ANOMALY_THRESHOLD, label: "El Niño +0,5" },
    { value: -ENSO_ANOMALY_THRESHOLD, label: "La Niña −0,5" },
  ],
};

// The daily Niño 3.4 anomaly is measured against a fixed 1991-2020 baseline, so
// it rides on the warming of the whole tropical ocean and runs higher than the
// relative index CPC classifies ENSO with. Its ±0.5 °C marks are reference
// levels, not an El Niño or La Niña call.
const DAILY_NINO34_THRESHOLDS: Record<Language, Array<{ value: number; label: string }>> = {
  en: [
    { value: ENSO_ANOMALY_THRESHOLD, label: "+0.5" },
    { value: -ENSO_ANOMALY_THRESHOLD, label: "−0.5" },
  ],
  hu: [
    { value: ENSO_ANOMALY_THRESHOLD, label: "+0,5" },
    { value: -ENSO_ANOMALY_THRESHOLD, label: "−0,5" },
  ],
};

function ensoPhaseChip(value: number, language: Language): { text: string; alert?: boolean } {
  if (value >= ENSO_ANOMALY_THRESHOLD) {
    return { text: language === "hu" ? "+0,5 °C felett (fix 1991–2020-as alapszint)" : "Above +0.5 °C (fixed 1991–2020 baseline)", alert: true };
  }
  if (value <= -ENSO_ANOMALY_THRESHOLD) {
    return { text: language === "hu" ? "−0,5 °C alatt (fix 1991–2020-as alapszint)" : "Below −0.5 °C (fixed 1991–2020 baseline)" };
  }
  return { text: language === "hu" ? "±0,5 °C-on belül (fix 1991–2020-as alapszint)" : "Within ±0.5 °C (fixed 1991–2020 baseline)" };
}
const LOW_RECORD_KEYS = new Set<string>([...SEA_ICE_KEYS, ...SNOW_COVER_KEYS]);
const DAILY_CONTEXT_PAST_YEARS = 3;
const REGIONAL_TEMPERATURE_ORDER: ClimateMetricSeries["key"][] = [
  "northern_hemisphere_surface_temperature",
  "southern_hemisphere_surface_temperature",
  "arctic_surface_temperature",
  "antarctic_surface_temperature",
  "north_atlantic_sea_surface_temperature",
  "daily_nino34_sea_surface_temperature",
];
const REGIONAL_TEMPERATURE_RANK = new Map(REGIONAL_TEMPERATURE_ORDER.map((key, index) => [key, index]));
const REGIONAL_TEMPERATURE_ANOMALY_ORDER: ClimateMetricSeries["key"][] = [
  "northern_hemisphere_surface_temperature_anomaly",
  "southern_hemisphere_surface_temperature_anomaly",
  "arctic_surface_temperature_anomaly",
  "antarctic_surface_temperature_anomaly",
  "north_atlantic_sea_surface_temperature_anomaly",
];
const OVERVIEW_REGION_KEYS: ClimateMetricSeries["key"][] = [
  "arctic_surface_temperature_anomaly",
  "northern_hemisphere_surface_temperature_anomaly",
  "southern_hemisphere_surface_temperature_anomaly",
  "antarctic_surface_temperature_anomaly",
];
const REGIONAL_TEMPERATURE_ANOMALY_RANK = new Map(REGIONAL_TEMPERATURE_ANOMALY_ORDER.map((key, index) => [key, index]));
const OCEAN_ORDER: ClimateMetricSeries["key"][] = ["global_mean_sea_level", "ocean_heat_content"];
const OCEAN_RANK = new Map(OCEAN_ORDER.map((key, index) => [key, index]));
const ICE_SHEET_AND_GLACIER_ORDER: ClimateMetricSeries["key"][] = [
  "global_glacier_mass_balance",
  "mountain_glacier_mass_balance",
  "antarctic_ice_sheet_mass_balance",
  "west_antarctic_ice_sheet_mass_balance",
  "greenland_ice_sheet_mass_balance",
];
const ICE_SHEET_AND_GLACIER_RANK = new Map(ICE_SHEET_AND_GLACIER_ORDER.map((key, index) => [key, index]));
const ICE_SHEET_SEA_LEVEL_EQUIVALENTS = [
  {
    key: "eais",
    acronym: "EAIS",
    nameEn: "East Antarctic Ice Sheet",
    nameHu: "Kelet-antarktiszi jégtakaró",
    valueMeters: 52.2,
    source: "Fretwell et al. 2013 / BEDMAP2",
  },
  {
    key: "wais",
    acronym: "WAIS",
    nameEn: "West Antarctic Ice Sheet",
    nameHu: "Nyugat-antarktiszi jégtakaró",
    valueMeters: 5.3,
    source: "Fretwell et al. 2013 / BEDMAP2",
  },
  {
    key: "gris",
    acronym: "GrIS",
    nameEn: "Greenland Ice Sheet",
    nameHu: "Grönlandi jégtakaró",
    valueMeters: 7.4,
    source: "Morlighem et al. 2017 / BedMachine",
  },
];
const TOP_SUMMARY_ORDER: ClimateMetricSeries["key"][] = [
  "global_surface_temperature",
  "global_surface_temperature_anomaly",
  "global_sea_surface_temperature",
  "global_sea_surface_temperature_anomaly",
  "global_sea_ice_extent",
  "atmospheric_co2",
  "atmospheric_ch4",
];
const TOP_SUMMARY_RANK = new Map(TOP_SUMMARY_ORDER.map((key, index) => [key, index]));
const RECORD_WARNING_KEYS: ClimateMetricSeries["key"][] = [
  "global_surface_temperature_anomaly",
  "global_sea_surface_temperature_anomaly",
];


function systemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === "system") return systemPrefersDark() ? "dark" : "light";
  return mode;
}

// Storage access throws when the browser blocks site data (e.g. Safari with
// "Block all cookies"); preferences then simply don't persist.
function readStoredPreference(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStoredPreference(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore: the preference stays in effect for this session only.
  }
}

function safeLanguage(raw: string | null): Language {
  return raw === "hu" ? "hu" : "en";
}

function safeTheme(raw: string | null): ThemeMode {
  if (raw === "dark" || raw === "light" || raw === "system") return raw;
  return "light";
}

function dashboardRouteFromHash(hash: string): { view: DashboardView; topic: string | null } {
  const [rawView = "", rawTopic = ""] = hash.replace(/^#/, "").split("/");
  const topic = LEGACY_CLIMATE_SYSTEM_TOPICS[rawTopic] ?? rawTopic;
  if (rawView in LEGACY_VIEW_TOPICS) return { view: "climate-system", topic: LEGACY_VIEW_TOPICS[rawView] };
  const view = rawView === LEGACY_CLIMATE_SYSTEM_VIEW ? "climate-system" : rawView;
  if (!DASHBOARD_VIEW_IDS.has(view as DashboardView)) return { view: "overview", topic: null };
  const knownTopic = (CLIMATE_SYSTEM_TOPIC_KEYS as readonly string[]).includes(topic) ? topic : null;
  return { view: view as DashboardView, topic: view === "climate-system" ? knownTopic : null };
}

function metricCategoryTone(metricKey: ClimateMetricSeries["key"]): "temperature" | "success" | "info" | "purple" | "neutral" {
  if (metricKey.includes("temperature") || metricKey.includes("anomaly")) return "temperature";
  if (metricKey.includes("co2") || metricKey.includes("ch4") || metricKey.includes("n2o") || metricKey.includes("aggi")) return "success";
  if (metricKey.includes("sea_level") || metricKey.includes("ocean")) return "info";
  if (metricKey.includes("ice") || metricKey.includes("glacier")) return "purple";
  return "neutral";
}

function metricIconName(metricKey: ClimateMetricSeries["key"]): ToolkitIconName {
  if (metricKey.includes("temperature") || metricKey.includes("anomaly")) return "temperature";
  if (metricKey.includes("co2") || metricKey.includes("ch4") || metricKey.includes("n2o") || metricKey.includes("aggi")) return "leaf";
  if (metricKey.includes("sea_level") || metricKey.includes("ocean")) return "ocean";
  if (metricKey.includes("ice") || metricKey.includes("glacier")) return "snow";
  return "trend";
}

function ToolkitIcon({ name, className }: { name: ToolkitIconName; className?: string }) {
  const common = {
    className,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    focusable: false,
  };

  switch (name) {
    case "alert":
      return (
        <svg {...common}>
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
          <path d="M10.2 3.9 2.8 17.1A2 2 0 0 0 4.5 20h15a2 2 0 0 0 1.7-2.9L13.8 3.9a2 2 0 0 0-3.6 0Z" />
        </svg>
      );
    case "bars":
      return (
        <svg {...common}>
          <path d="M5 19V9" />
          <path d="M12 19V5" />
          <path d="M19 19v-7" />
        </svg>
      );
    case "calendar":
      return (
        <svg {...common}>
          <path d="M7 3v4" />
          <path d="M17 3v4" />
          <path d="M4 9h16" />
          <rect width="16" height="15" x="4" y="5" rx="2" />
        </svg>
      );
    case "cloud":
      return (
        <svg {...common}>
          <path d="M17.5 18H8a5 5 0 1 1 1.1-9.9A6 6 0 0 1 20 12.2 3.2 3.2 0 0 1 17.5 18Z" />
        </svg>
      );
    case "contrast":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor" stroke="none" />
        </svg>
      );
    case "download":
      return (
        <svg {...common}>
          <path d="M12 3v11" />
          <path d="m7 10 5 5 5-5" />
          <path d="M5 20h14" />
        </svg>
      );
    case "globe":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18" />
          <path d="M12 3a13.8 13.8 0 0 1 0 18" />
          <path d="M12 3a13.8 13.8 0 0 0 0 18" />
        </svg>
      );
    case "home":
      return (
        <svg {...common}>
          <path d="m3 11 9-8 9 8" />
          <path d="M5 10v10h14V10" />
          <path d="M10 20v-6h4v6" />
        </svg>
      );
    case "info":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 10v6" />
          <path d="M12 7h.01" />
        </svg>
      );
    case "leaf":
      return (
        <svg {...common}>
          <path d="M5 20c7-1 12-6 14-15-8 1-13 4-15 9-1 3 0 5 1 6Z" />
          <path d="M5 20c3-5 7-8 12-10" />
        </svg>
      );
    case "map":
      return (
        <svg {...common}>
          <path d="m9 18-6 3V6l6-3 6 3 6-3v15l-6 3-6-3Z" />
          <path d="M9 3v15" />
          <path d="M15 6v15" />
        </svg>
      );
    case "moon":
      return (
        <svg {...common}>
          <path d="M20 12.6A8 8 0 1 1 11.4 4a6.3 6.3 0 0 0 8.6 8.6Z" />
        </svg>
      );
    case "more":
      return (
        <svg {...common}>
          <path d="M5 12h.01" />
          <path d="M12 12h.01" />
          <path d="M19 12h.01" />
        </svg>
      );
    case "ocean":
      return (
        <svg {...common}>
          <path d="M3 8c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2" />
          <path d="M3 14c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2" />
          <path d="M3 20c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2" />
        </svg>
      );
    case "reports":
      return (
        <svg {...common}>
          <path d="M7 3h7l4 4v14H7V3Z" />
          <path d="M14 3v5h5" />
          <path d="M10 13h5" />
          <path d="M10 17h6" />
        </svg>
      );
    case "search":
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      );
    case "snow":
      return (
        <svg {...common}>
          <path d="M12 2v20" />
          <path d="m4.9 4.9 14.2 14.2" />
          <path d="M2 12h20" />
          <path d="m4.9 19.1 14.2-14.2" />
        </svg>
      );
    case "bolt":
      return (
        <svg {...common}>
          <path d="M13 2.5 4.5 13.5H12l-1 8 8.5-11H12l1-8Z" />
        </svg>
      );
    case "sun":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2.4" />
          <path d="M12 19.1v2.4" />
          <path d="M2.5 12h2.4" />
          <path d="M19.1 12h2.4" />
          <path d="m5 5 1.7 1.7" />
          <path d="m17.3 17.3 1.7 1.7" />
          <path d="m19 5-1.7 1.7" />
          <path d="m6.7 17.3-1.7 1.7" />
        </svg>
      );
    case "temperature":
      return (
        <svg {...common}>
          <path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0Z" />
          <path d="M12 9v7" />
        </svg>
      );
    case "trend":
      return (
        <svg {...common}>
          <path d="m3 17 6-6 4 4 8-8" />
          <path d="M15 7h6v6" />
        </svg>
      );
    case "up":
      return (
        <svg {...common}>
          <path d="M12 19V5" />
          <path d="m5 12 7-7 7 7" />
        </svg>
      );
  }
}

function formatDateLabel(dateIso: string | null, language: Language): string {
  if (!dateIso) return "-";
  const date = new Date(`${dateIso}T00:00:00Z`);
  if (!Number.isFinite(date.getTime())) return dateIso;
  return new Intl.DateTimeFormat(language === "hu" ? "hu-HU" : "en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    timeZone: "UTC",
  }).format(date);
}

function formatDateTimeLabel(dateIso: string, language: Language): string {
  const date = new Date(dateIso);
  if (!Number.isFinite(date.getTime())) return dateIso;
  return new Intl.DateTimeFormat(language === "hu" ? "hu-HU" : "en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

function extractIsoDate(isoDateTime: string | null | undefined): string | null {
  if (typeof isoDateTime !== "string") return null;
  const parsed = Date.parse(isoDateTime);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString().slice(0, 10);
}

function uniqueNonEmptyStrings(values: Array<string | null | undefined>): string[] {
  const unique = new Set<string>();
  for (const value of values) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (!trimmed) continue;
    unique.add(trimmed);
  }
  return Array.from(unique);
}

function buildMapAssetUrl(path: string | null | undefined, fallbackFileName: string, versionToken: string): string {
  const normalizedPath = typeof path === "string" ? path.replace(/^\/+/, "").trim() : "";
  const baseUrl = normalizedPath ? `${import.meta.env.BASE_URL}${normalizedPath}` : `${LOCAL_MAP_ASSET_BASE_URL}/${fallbackFileName}`;
  return `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}v=${versionToken}`;
}

// Climate Reanalyzer serves its maps with Cross-Origin-Resource-Policy:
// same-origin, so remote URLs never load in the browser. The published local
// copy always goes first (even when stale); remote URLs remain a last resort.
function buildMapImageCandidates({
  path,
  fallbackFileName,
  versionToken,
  remoteUrls,
}: {
  path: string | null | undefined;
  fallbackFileName: string;
  versionToken: string;
  remoteUrls: Array<string | null | undefined>;
}): { imageUrl: string; fallbackImageUrls: string[] } {
  return {
    imageUrl: buildMapAssetUrl(path, fallbackFileName, versionToken),
    fallbackImageUrls: uniqueNonEmptyStrings(remoteUrls),
  };
}

function formatMapImageAlt(title: string, mapDateIso: string | null, language: Language): string {
  return mapDateIso ? `${title} (${formatDateLabel(mapDateIso, language)})` : title;
}

function formatAnnualAnomalyTopMeta(year: number, language: Language, isYtd: boolean, ytdLabel: string): string {
  const ytdSuffix = isYtd ? ` (${ytdLabel})` : "";
  if (language === "hu") return `${year}${ytdSuffix} · az 1850–1900-as átlaghoz képest`;
  return `Year: ${year}${ytdSuffix} vs 1850-1900`;
}

function formatProjectionTopMeta(year: number, language: Language): string {
  if (language === "hu") return `${year} · becslés az 1850–1900-as átlaghoz képest`;
  return `Year: ${year} projection vs 1850-1900`;
}

function formatNumericValue(value: number | null | undefined, decimals: number, language: Language, unavailableText: string): string {
  if (value == null || !Number.isFinite(value)) return unavailableText;
  return new Intl.NumberFormat(language === "hu" ? "hu-HU" : "en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

function formatMetricValue(metric: ClimateMetricSeries, language: Language, unavailableText: string): string {
  return formatNumericValue(metric.latestValue, metric.decimals, language, unavailableText);
}

function metricTitle(metric: ClimateMetricSeries, language: Language): string {
  return language === "hu" ? metric.titleHu : metric.titleEn;
}

function latestRecordHighPoint(metric: ClimateMetricSeries): DailyPoint | null {
  let latestPoint: DailyPoint | null = null;
  let recordValue = Number.NEGATIVE_INFINITY;

  for (const point of metric.points) {
    if (!Number.isFinite(point.value)) continue;
    if (point.value > recordValue) recordValue = point.value;
  }

  for (let index = metric.points.length - 1; index >= 0; index -= 1) {
    const point = metric.points[index];
    if (!Number.isFinite(point.value)) continue;
    latestPoint = point;
    break;
  }

  if (!latestPoint || !Number.isFinite(recordValue)) return null;
  return latestPoint.value >= recordValue ? latestPoint : null;
}

type AiSummaryTone = "critical" | "watch" | "normal";

interface SameDateTemperatureCheck {
  metric: ClimateMetricSeries;
  latestPoint: DailyPoint;
  tone: AiSummaryTone;
  baselineMean: number | null;
  differenceFromMean: number | null;
  previousRecord: number | null;
  differenceFromRecord: number | null;
  rank: number | null;
  sampleSize: number;
}

interface AiDashboardSummary {
  tone: AiSummaryTone;
  headline: string;
  bulletItems: string[];
  overviewItems: AiOverviewItem[];
  checks: SameDateTemperatureCheck[];
}

interface AiOverviewItem {
  key: string;
  title: string;
  detail: string;
  icon: SignalTopic;
  tone: "heat" | "ice" | "ocean" | "signal";
}

function toneRank(tone: AiSummaryTone): number {
  switch (tone) {
    case "critical":
      return 2;
    case "watch":
      return 1;
    default:
      return 0;
  }
}

function latestFinitePoint(points: DailyPoint[]): DailyPoint | null {
  for (let index = points.length - 1; index >= 0; index -= 1) {
    const point = points[index];
    if (Number.isFinite(point.value)) return point;
  }
  return null;
}

function sameCalendarDayStats(
  metric: ClimateMetricSeries,
  baselineStartYear: number,
  baselineEndYear: number
): SameDateTemperatureCheck | null {
  const latestPoint = latestFinitePoint(metric.points);
  if (!latestPoint) return null;

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(latestPoint.date);
  if (!match) return null;
  const latestYear = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const axisDay = axisDayFromMonthDay(month, day);
  if (!Number.isFinite(latestYear) || axisDay == null) return null;

  const historicalValues: number[] = [];
  const baselineValues: number[] = [];

  for (const point of metric.points) {
    const pointMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(point.date);
    if (!pointMatch) continue;
    const pointYear = Number(pointMatch[1]);
    const pointAxisDay = axisDayFromMonthDay(Number(pointMatch[2]), Number(pointMatch[3]));
    const value = Number(point.value);
    if (!Number.isFinite(pointYear) || pointAxisDay !== axisDay || !Number.isFinite(value)) continue;

    if (point.date < latestPoint.date) historicalValues.push(value);
    if (pointYear >= baselineStartYear && pointYear <= baselineEndYear) baselineValues.push(value);
  }

  if (!historicalValues.length) return null;

  const baselineMean = baselineValues.length ? baselineValues.reduce((sum, value) => sum + value, 0) / baselineValues.length : null;
  const previousRecord = Math.max(...historicalValues);
  const differenceFromMean = baselineMean == null ? null : latestPoint.value - baselineMean;
  const differenceFromRecord = latestPoint.value - previousRecord;
  const rank = [...historicalValues, latestPoint.value].filter((value) => value > latestPoint.value).length + 1;
  const watchThreshold = metric.key === "global_sea_surface_temperature" ? 0.35 : 0.5;
  const nearRecordMargin = metric.key === "global_sea_surface_temperature" ? 0.05 : 0.12;
  const tone: AiSummaryTone =
    differenceFromRecord >= -0.005
      ? "critical"
      : rank <= 3 || (differenceFromMean != null && differenceFromMean >= watchThreshold) || differenceFromRecord >= -nearRecordMargin
        ? "watch"
        : "normal";

  return {
    metric,
    latestPoint,
    tone,
    baselineMean,
    differenceFromMean,
    previousRecord,
    differenceFromRecord,
    rank,
    sampleSize: historicalValues.length + 1,
  };
}

function sameDateCheckReason(check: SameDateTemperatureCheck, t: (typeof STRINGS)[Language]): string {
  if (check.differenceFromRecord != null && check.differenceFromRecord >= -0.005) return t.aiSummaryRecordHigh;
  if (check.tone === "watch") return t.aiSummaryNearRecordHigh;
  if (check.differenceFromMean != null && check.differenceFromMean >= 0) return t.aiSummaryAboveMean;
  return t.aiSummaryBelowMean;
}

function localizeMetricMentions(text: string, metrics: ClimateMetricSeries[], language: Language): string {
  if (language !== "hu") return text;
  const replacements = metrics.flatMap((metric) => {
    const titleWithoutQualifier = metric.titleEn.replace(/\s*\([^)]*\)\s*$/, "");
    const localizedWithoutQualifier = metric.titleHu.replace(/\s*\([^)]*\)\s*$/, "");
    return [
      [metric.titleEn, metric.titleHu],
      [titleWithoutQualifier, localizedWithoutQualifier],
    ] as Array<[string, string]>;
  });

  return replacements
    .sort(([left], [right]) => right.length - left.length)
    .reduce((localized, [english, hungarian]) => localized.split(english).join(hungarian), text);
}

function splitAiSummaryBulletItems(text: string): string[] {
  const normalized = text.trim();
  if (!normalized) return [];

  const lineItems = normalized
    .split(/\n+/)
    .map((line) => line.replace(/^\s*[-*]\s+/, "").trim())
    .filter(Boolean);
  if (lineItems.length > 1) return lineItems.slice(0, 3);

  return (
    normalized
      .replace(/^\s*[-*]\s+/, "")
      .match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g)
      ?.map((sentence) => sentence.trim())
      .filter(Boolean)
      .slice(0, 3) ?? [normalized.replace(/^\s*[-*]\s+/, "")]
  );
}

function buildAiDashboardSummary({
  snapshot,
  language,
  t,
  aiSummary,
}: {
  snapshot: ReturnType<typeof buildDashboardSnapshot>;
  language: Language;
  t: (typeof STRINGS)[Language];
  aiSummary: AiSummary | null;
}): AiDashboardSummary {
  const metricByKey = new Map([...snapshot.indicators, ...snapshot.forcing].map((metric) => [metric.key, metric]));
  const checks = ["global_surface_temperature", "global_sea_surface_temperature"]
    .map((key) => {
      const metric = metricByKey.get(key as ClimateMetricSeries["key"]);
      return metric ? sameCalendarDayStats(metric, CLIMATOLOGY_BASELINE_START_YEAR, CLIMATOLOGY_BASELINE_END_YEAR) : null;
    })
    .filter((entry): entry is SameDateTemperatureCheck => entry != null);
  const tone = checks.reduce<AiSummaryTone>(
    (currentTone, check) => (toneRank(check.tone) > toneRank(currentTone) ? check.tone : currentTone),
    "normal"
  );

  const warningChecks = checks.filter((check) => check.tone !== "normal");
  const overviewItems =
    aiSummary?.items?.map((item, index) => {
      const title = language === "hu" ? item.titleHu : item.titleEn;
      const detail = language === "hu" ? item.detailHu : item.detailEn;
      const icon = signalTopic(item.signalKey, item.tone);
      return {
        key: `${item.signalKey}-${index}`,
        title: localizeMetricMentions(title, [...snapshot.indicators, ...snapshot.forcing], language),
        detail: localizeMetricMentions(detail, [...snapshot.indicators, ...snapshot.forcing], language),
        icon,
        tone: item.tone,
      };
    }) ?? [];
  const sourceGeneratedText = language === "hu" ? aiSummary?.textHu : aiSummary?.textEn;
  const generatedText = sourceGeneratedText
    ? localizeMetricMentions(sourceGeneratedText, [...snapshot.indicators, ...snapshot.forcing], language)
    : null;
  const headline = generatedText
    ? generatedText
    : warningChecks.length > 0
      ? `${warningChecks
          .map((check, index) => {
            const title = metricTitle(check.metric, language);
            // Hungarian needs the definite article and a possessive predicate ("A globális … legfrissebb értéke …").
            const subject = language === "hu" ? `${index === 0 ? "A" : "a"} ${title.charAt(0).toLocaleLowerCase("hu")}${title.slice(1)}` : title;
            return `${subject} ${sameDateCheckReason(check, t)}`;
          })
          .join("; ")}.`
      : t.aiSummaryNoWarnings;

  return {
    tone,
    headline,
    bulletItems: splitAiSummaryBulletItems(headline),
    overviewItems,
    checks,
  };
}

function buildAiOverviewItems(
  summary: AiDashboardSummary,
  t: (typeof STRINGS)[Language]
): AiOverviewItem[] {
  if (summary.overviewItems.length === 3) return summary.overviewItems;
  const sourceItems = summary.bulletItems.length ? summary.bulletItems : [summary.headline];
  const toneCounts = new Map<AiOverviewItem["tone"], number>();

  return sourceItems.slice(0, 3).map((detail, index) => {
    const normalized = detail.toLocaleLowerCase();
    let item: AiOverviewItem;
    if (/arctic|antarctic|polar|sea ice|arkt|antarkt|sarkvid/.test(normalized)) {
      item = { key: `ice-${index}`, title: t.aiSummaryIceSignalTitle, detail, icon: "sea-ice", tone: "ice" };
    } else if (/ocean|sea level|ocean heat|óceán|tengerszint|tengerfelszín/.test(normalized)) {
      item = { key: `ocean-${index}`, title: t.aiSummaryOceanSignalTitle, detail, icon: "sea-surface", tone: "ocean" };
    } else if (/temperature|warm|heat|hőmérsék|meleg/.test(normalized)) {
      item = { key: `heat-${index}`, title: t.aiSummaryHeatSignalTitle, detail, icon: "air-temperature", tone: "heat" };
    } else {
      item = { key: `signal-${index}`, title: t.aiSummaryOtherSignalTitle, detail, icon: "signal", tone: "signal" };
    }

    const toneCount = toneCounts.get(item.tone) ?? 0;
    toneCounts.set(item.tone, toneCount + 1);
    return toneCount === 0 ? item : { ...item, title: t.aiSummaryRegionalSignalTitle };
  });
}

function buildMonthLabels(language: Language): string[] {
  if (language === "hu") return ["jan.", "febr.", "márc.", "ápr.", "máj.", "jún.", "júl.", "aug.", "szept.", "okt.", "nov.", "dec."];
  return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
}

const ENSO_TARGET_MONTH_LABELS: Record<string, { en: string; hu: string }> = {
  January: { en: "January", hu: "január" },
  February: { en: "February", hu: "február" },
  March: { en: "March", hu: "március" },
  April: { en: "April", hu: "április" },
  May: { en: "May", hu: "május" },
  June: { en: "June", hu: "június" },
  July: { en: "July", hu: "július" },
  August: { en: "August", hu: "augusztus" },
  September: { en: "September", hu: "szeptember" },
  October: { en: "October", hu: "október" },
  November: { en: "November", hu: "november" },
  December: { en: "December", hu: "december" },
};
const ENSO_TARGET_SEASON_LABELS: Record<string, { en: string; hu: string }> = {
  DJF: { en: "December-February", hu: "december–február" },
  JFM: { en: "January-March", hu: "január–március" },
  FMA: { en: "February-April", hu: "február–április" },
  MAM: { en: "March-May", hu: "március–május" },
  AMJ: { en: "April-June", hu: "április–június" },
  MJJ: { en: "May-July", hu: "május–július" },
  JJA: { en: "June-August", hu: "június–augusztus" },
  JAS: { en: "July-September", hu: "július–szeptember" },
  ASO: { en: "August-October", hu: "augusztus–október" },
  SON: { en: "September-November", hu: "szeptember–november" },
  OND: { en: "October-December", hu: "október–december" },
  NDJ: { en: "November-January", hu: "november–január" },
};

function formatEnsoConditionLabel(condition: EnsoCondition, t: (typeof STRINGS)[Language]): string {
  switch (condition) {
    case "la_nina":
      return t.ensoConditionLaNina;
    case "el_nino":
      return t.ensoConditionElNino;
    default:
      return t.ensoConditionNeutral;
  }
}

function formatEnsoAlertStatusLabel(alertStatus: string | null, language: Language, t: (typeof STRINGS)[Language]): string {
  const normalized = String(alertStatus ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z\s-]/g, " ");

  if (!normalized) return language === "hu" ? "Nincs adat" : "No data";
  if (normalized.includes("final la nina")) return t.ensoAlertFinalLaNina;
  if (normalized.includes("final el nino")) return t.ensoAlertFinalElNino;
  if (normalized.includes("la nina advisory")) return t.ensoAlertLaNinaAdvisory;
  if (normalized.includes("el nino advisory")) return t.ensoAlertElNinoAdvisory;
  if (normalized.includes("la nina watch")) return t.ensoAlertLaNinaWatch;
  if (normalized.includes("el nino watch")) return t.ensoAlertElNinoWatch;
  if (normalized.includes("neutral")) return t.ensoAlertNeutral;
  return alertStatus ?? (language === "hu" ? "Nincs adat" : "No data");
}

function formatEnsoStatusLabel(ensoOutlook: EnsoOutlook | null, language: Language, t: (typeof STRINGS)[Language]): string {
  if (ensoOutlook?.alertStatus) return formatEnsoAlertStatusLabel(ensoOutlook.alertStatus, language, t);
  const forecastWindow = ensoOutlook?.nextThreeMonths ?? ensoOutlook?.nextSixMonths ?? null;
  return forecastWindow ? formatEnsoConditionLabel(forecastWindow.condition, t) : language === "hu" ? "Nincs adat" : "No data";
}

/** Hungarian inessive ending for a year as read aloud: 2026 → "ban" (hat), 2027 → "ben" (hét), 2030 → "ban" (harminc). */
function hungarianInessiveSuffix(year: number): string {
  const back = "ban";
  const front = "ben";
  const ones: Record<number, string> = { 1: front, 2: front, 3: back, 4: front, 5: front, 6: back, 7: front, 8: back, 9: front };
  const tens: Record<number, string> = { 1: front, 2: back, 3: back, 4: front, 5: front, 6: back, 7: front, 8: back, 9: front };
  if (year % 10 !== 0) return ones[year % 10];
  if (year % 100 !== 0) return tens[(year % 100) / 10];
  return year % 1000 === 0 ? front : back;
}

const ENSO_SEASON_CENTER_MONTH: Record<string, number> = {
  DJF: 1, JFM: 2, FMA: 3, MAM: 4, AMJ: 5, MJJ: 6, JJA: 7, JAS: 8, ASO: 9, SON: 10, OND: 11, NDJ: 12,
};

/** First and last month (dates) of a season whose centre month falls in `year`. */
function ensoSeasonBounds(season: EnsoSeasonProbabilities): { start: Date; end: Date } | null {
  const center = ENSO_SEASON_CENTER_MONTH[season.season];
  if (!center) return null;
  return {
    start: new Date(Date.UTC(season.year, center - 2, 1)),
    end: new Date(Date.UTC(season.year, center, 1)),
  };
}

/** "Oct–Dec", or "Oct–Dec 2026" with the year the season ends in. */
function formatEnsoSeasonRange(season: EnsoSeasonProbabilities, language: Language, withYear = false): string {
  const bounds = ensoSeasonBounds(season);
  if (!bounds) return season.season;
  const month = new Intl.DateTimeFormat(language === "hu" ? "hu-HU" : "en-US", { month: "short", timeZone: "UTC" });
  const range = `${month.format(bounds.start)}–${month.format(bounds.end)}`;
  return withYear ? `${range} ${bounds.end.getUTCFullYear()}` : range;
}

function dominantEnsoCondition(season: EnsoSeasonProbabilities): { condition: EnsoCondition; probability: number } {
  const options: Array<{ condition: EnsoCondition; probability: number }> = [
    { condition: "el_nino", probability: season.elNino },
    { condition: "neutral", probability: season.neutral },
    { condition: "la_nina", probability: season.laNina },
  ];
  return options.reduce((best, option) => (option.probability > best.probability ? option : best));
}

/** Strength class from the Relative ONI: the usual 0.5 / 1.0 / 1.5 / 2.0 °C thresholds. */
function ensoStrengthLabel(oni: number | null, language: Language): string | null {
  if (oni == null || Math.abs(oni) < 0.5) return null;
  const size = Math.abs(oni);
  if (language === "hu") return size >= 2 ? "Nagyon erős" : size >= 1.5 ? "Erős" : size >= 1 ? "Mérsékelt" : "Gyenge";
  return size >= 2 ? "Very strong" : size >= 1.5 ? "Strong" : size >= 1 ? "Moderate" : "Weak";
}

function formatEnsoTargetLabel(targetLabel: string | null, language: Language): string {
  if (!targetLabel) return "-";
  const seasonMatch = /^([A-Z]{3})\s+(\d{4})$/.exec(targetLabel.trim());
  if (seasonMatch) {
    const seasonLabel = ENSO_TARGET_SEASON_LABELS[seasonMatch[1]]?.[language] ?? seasonMatch[1];
    return language === "hu" ? `${seasonMatch[2]}. ${seasonLabel}` : `${seasonLabel} ${seasonMatch[2]}`;
  }
  const localizeMonth = (month: string) => ENSO_TARGET_MONTH_LABELS[month]?.[language] ?? month;
  // Seasons spanning the new year: "November 2026-January 2027". Older
  // datasets wrote them with the centre month's year only ("November-January
  // 2026", "December-February 2027"), which reads as the wrong year; expand those.
  const legacyCrossYear = /^(November)-(January)\s+(\d{4})$|^(December)-(February)\s+(\d{4})$/.exec(targetLabel.trim());
  const crossYear =
    /^([A-Z][a-z]+)\s+(\d{4})\s*-\s*([A-Z][a-z]+)\s+(\d{4})$/.exec(targetLabel.trim()) ??
    (legacyCrossYear
      ? legacyCrossYear[1]
        ? [targetLabel, "November", legacyCrossYear[3], "January", String(Number(legacyCrossYear[3]) + 1)]
        : [targetLabel, "December", String(Number(legacyCrossYear[6]) - 1), "February", legacyCrossYear[6]]
      : null);
  if (crossYear) {
    const [, startMonth, startYear, endMonth, endYear] = crossYear;
    return language === "hu"
      ? `${startYear}. ${localizeMonth(startMonth)} – ${endYear}. ${localizeMonth(endMonth)}`
      : `${startMonth} ${startYear}–${endMonth} ${endYear}`;
  }
  const localized = targetLabel.replace(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/g,
    localizeMonth
  );
  // Hungarian puts the year first and joins month ranges with an en dash: "2027. február–április".
  const yearAtEnd = language === "hu" ? /^(.+?)\s+(\d{4})$/.exec(localized.trim()) : null;
  if (yearAtEnd) return `${yearAtEnd[2]}. ${yearAtEnd[1].replace(/\s*-\s*/g, "–")}`;
  // Month ranges take an en dash in English too: "February–April 2027".
  return localized.replace(/([A-Za-z])-([A-Za-z])/g, "$1–$2");
}

const SOURCE_SHORT_NAMES_HU: Record<string, string> = {
  "Climate Reanalyzer (ERA5, 1991-2020 baseline)": "Climate Reanalyzer (ERA5, 1991–2020-as alapidőszak)",
  "Climate Reanalyzer (OISST v2.1, 1991-2020 baseline)": "Climate Reanalyzer (OISST v2.1, 1991–2020-as alapidőszak)",
  "ECMWF ERA5 Climate Pulse (preindustrial estimate)": "ECMWF ERA5 Climate Pulse (iparosodás előtti becslés)",
  "NASA GRACE/GRACE-FO (derived)": "NASA GRACE/GRACE-FO (származtatott)",
  "NSIDC Sea Ice Index v4 (North)": "NSIDC Sea Ice Index v4 (északi)",
  "NSIDC Sea Ice Index v4 (South)": "NSIDC Sea Ice Index v4 (déli)",
  "WGMS annual estimates": "WGMS éves becslések",
  "WGMS reference glaciers": "WGMS referenciagleccserek",
};

function formatSourceShortName(shortName: string, language: Language): string {
  return language === "hu" ? SOURCE_SHORT_NAMES_HU[shortName] ?? shortName : shortName;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseYearFromDateIso(dateIso: string): number | null {
  const match = /^(\d{4})-\d{2}-\d{2}$/.exec(dateIso);
  if (!match) return null;
  const year = Number(match[1]);
  return Number.isFinite(year) ? year : null;
}

function dayOfYearFromDateIso(dateIso: string): number | null {
  const parsed = Date.parse(`${dateIso}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return null;
  const date = new Date(parsed);
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  return Math.floor((parsed - start) / DAY_MS) + 1;
}

function daysInYear(year: number): number {
  return Math.round((Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / DAY_MS);
}

function meanPointValues(points: DailyPoint[]): number | null {
  if (!points.length) return null;
  let sum = 0;
  let count = 0;
  for (const point of points) {
    const value = Number(point.value);
    if (!Number.isFinite(value)) continue;
    sum += value;
    count += 1;
  }
  return count > 0 ? sum / count : null;
}

function projectionEnsoWindow(ensoOutlook: EnsoOutlook | null): EnsoOutlookWindow | null {
  return ensoOutlook?.nextSixMonths ?? ensoOutlook?.nextThreeMonths ?? null;
}

function ensoPreferenceWeight(annualDelta: number, window: EnsoOutlookWindow | null): number {
  if (!window) return 1;

  const probability = clamp(window.probability ?? 50, 0, 100) / 100;
  const normalizedDelta = clamp(annualDelta / PROJECTION_DELTA_SCALE, -1, 1);

  switch (window.condition) {
    case "el_nino":
      return clamp(1 + normalizedDelta * probability, 0.35, 2);
    case "la_nina":
      return clamp(1 - normalizedDelta * probability, 0.35, 2);
    default:
      return clamp(1 + (1 - Math.abs(normalizedDelta)) * 0.35 * probability, 0.5, 1.35);
  }
}

function weightedQuantile(
  entries: Array<{ value: number; weight: number }>,
  quantile: number
): number | null {
  if (!entries.length) return null;
  const ordered = [...entries]
    .filter((entry) => Number.isFinite(entry.value) && Number.isFinite(entry.weight) && entry.weight > 0)
    .sort((left, right) => left.value - right.value);
  if (!ordered.length) return null;

  const totalWeight = ordered.reduce((sum, entry) => sum + entry.weight, 0);
  if (!(totalWeight > 0)) return null;
  const target = clamp(quantile, 0, 1) * totalWeight;

  let cumulative = 0;
  for (const entry of ordered) {
    cumulative += entry.weight;
    if (cumulative >= target) return entry.value;
  }

  return ordered[ordered.length - 1]?.value ?? null;
}

// Plain arithmetic for the record race: what the rest of the year must average
// to beat the warmest full year, next to this year's month-by-month means.
interface YearEndOutlook {
  year: number;
  recordYear: number;
  recordValue: number;
  remainingDays: number;
  requiredAverage: number;
  latestMonth: number;
  latestMonthComplete: boolean;
  latestMonthMean: number;
  recentMean: number;
  verdict: "likely" | "close" | "unlikely";
  months: Array<{ month: number; value: number; needed: boolean }>;
}

const YEAR_END_RECENT_DAYS = 30;
const YEAR_END_VERDICT_MARGIN = 0.1;

function buildYearEndOutlook(points: DailyPoint[], year: number): YearEndOutlook | null {
  const yearPoints = points.filter((point) => parseYearFromDateIso(point.date) === year);
  const latest = yearPoints[yearPoints.length - 1];
  const latestDayOfYear = latest ? dayOfYearFromDateIso(latest.date) : null;
  const ytdMean = meanPointValues(yearPoints);
  if (!latest || latestDayOfYear == null || ytdMean == null) return null;

  const totalDays = daysInYear(year);
  const remainingDays = totalDays - latestDayOfYear;
  if (remainingDays <= 0) return null;

  let record: { year: number; value: number } | null = null;
  const byYear = new Map<number, DailyPoint[]>();
  for (const point of points) {
    const pointYear = parseYearFromDateIso(point.date);
    if (pointYear == null || pointYear >= year) continue;
    const bucket = byYear.get(pointYear) ?? [];
    bucket.push(point);
    byYear.set(pointYear, bucket);
  }
  for (const [pointYear, bucket] of byYear) {
    if (bucket.length < daysInYear(pointYear) - 3) continue;
    const value = meanPointValues(bucket);
    if (value != null && (!record || value > record.value)) record = { year: pointYear, value };
  }
  if (!record) return null;

  // Assumes no gaps so far this year, which the estimate already requires.
  const requiredAverage = (record.value * totalDays - ytdMean * latestDayOfYear) / remainingDays;
  const recentMean = meanPointValues(yearPoints.slice(-YEAR_END_RECENT_DAYS));
  const latestMonth = Number(latest.date.slice(5, 7));
  const latestMonthMean = meanPointValues(yearPoints.filter((point) => Number(point.date.slice(5, 7)) === latestMonth));
  if (recentMean == null || latestMonthMean == null || !Number.isFinite(requiredAverage)) return null;

  const months: YearEndOutlook["months"] = [];
  for (let month = 1; month <= 12; month += 1) {
    if (month > latestMonth) {
      months.push({ month, value: requiredAverage, needed: true });
      continue;
    }
    const value = meanPointValues(yearPoints.filter((point) => Number(point.date.slice(5, 7)) === month));
    if (value != null) months.push({ month, value, needed: false });
  }

  const nextDay = new Date(Date.parse(`${latest.date}T00:00:00Z`) + DAY_MS);
  return {
    year,
    recordYear: record.year,
    recordValue: record.value,
    remainingDays,
    requiredAverage,
    latestMonth,
    latestMonthComplete: nextDay.getUTCMonth() + 1 !== latestMonth,
    latestMonthMean,
    recentMean,
    verdict:
      requiredAverage <= recentMean - YEAR_END_VERDICT_MARGIN
        ? "likely"
        : requiredAverage >= recentMean + YEAR_END_VERDICT_MARGIN
          ? "unlikely"
          : "close",
    months,
  };
}

interface AnnualProjectionEstimate {
  year: number;
  value: number;
  low: number;
  high: number;
  probabilityAboveOnePointFive: number;
  probabilityWarmestOnRecord: number;
  analogs: Array<{ year: number; value: number; weight: number }>;
  recordThreshold: number;
  ensoWindow: EnsoOutlookWindow | null;
}

function buildAnnualProjectionEstimate(
  points: DailyPoint[],
  ensoOutlook: EnsoOutlook | null
): AnnualProjectionEstimate | null {
  if (!points.length) return null;

  const latestPoint = points[points.length - 1];
  const currentYear = parseYearFromDateIso(latestPoint.date);
  const currentDayOfYear = dayOfYearFromDateIso(latestPoint.date);
  if (currentYear == null || currentDayOfYear == null) return null;

  const totalDays = daysInYear(currentYear);
  const remainingDays = totalDays - currentDayOfYear;
  if (remainingDays <= 0) return null;

  const pointsByYear = new Map<number, DailyPoint[]>();
  for (const point of points) {
    const year = parseYearFromDateIso(point.date);
    if (year == null) continue;
    const bucket = pointsByYear.get(year) ?? [];
    bucket.push(point);
    pointsByYear.set(year, bucket);
  }

  const currentYearPoints = pointsByYear.get(currentYear) ?? [];
  const currentObservedPoints = currentYearPoints.filter((point) => {
    const dayOfYear = dayOfYearFromDateIso(point.date);
    return dayOfYear != null && dayOfYear <= currentDayOfYear;
  });
  const currentYtdMean = meanPointValues(currentObservedPoints);
  if (currentYtdMean == null || currentObservedPoints.length < Math.max(30, currentDayOfYear - 3)) return null;

  const priorAnnualMeans = Array.from(pointsByYear.entries())
    .filter(([year, yearPoints]) => year < currentYear && yearPoints.length >= Math.max(300, daysInYear(year) - 3))
    .map(([, yearPoints]) => meanPointValues(yearPoints))
    .filter((value): value is number => value != null && Number.isFinite(value));
  const recordThreshold = priorAnnualMeans.length ? Math.max(...priorAnnualMeans) : null;
  if (recordThreshold == null) return null;

  const ensoWindow = projectionEnsoWindow(ensoOutlook);
  const recentAnalogCandidates = Array.from(pointsByYear.entries())
    .filter(([year]) => year < currentYear)
    .map(([year, yearPoints]) => {
      const ytdPoints = yearPoints.filter((point) => {
        const dayOfYear = dayOfYearFromDateIso(point.date);
        return dayOfYear != null && dayOfYear <= currentDayOfYear;
      });
      const remainderPoints = yearPoints.filter((point) => {
        const dayOfYear = dayOfYearFromDateIso(point.date);
        return dayOfYear != null && dayOfYear > currentDayOfYear;
      });

      if (ytdPoints.length < currentObservedPoints.length * 0.94) return null;
      // Scale with the days actually left: a fixed floor (once 45 days) rejects
      // every analog in the last weeks of the year and empties the estimate.
      if (remainderPoints.length < remainingDays * 0.82) return null;

      const ytdMean = meanPointValues(ytdPoints);
      const annualMean = meanPointValues(yearPoints);
      if (ytdMean == null || annualMean == null) return null;

      return {
        year,
        ytdMean,
        annualDelta: annualMean - ytdMean,
      };
    })
    .filter((entry): entry is { year: number; ytdMean: number; annualDelta: number } => entry != null)
    .sort((left, right) => left.year - right.year)
    .slice(-PROJECTION_ANALOG_POOL_SIZE);

  const analogs = recentAnalogCandidates
    .map((entry) => {
      const similarityWeight = Math.exp(-Math.pow((entry.ytdMean - currentYtdMean) / PROJECTION_YTD_SIGMA, 2));
      const recencyWeight = Math.exp(-Math.pow((currentYear - entry.year) / PROJECTION_RECENCY_SCALE_YEARS, 2));
      const outlookWeight = ensoPreferenceWeight(entry.annualDelta, ensoWindow);
      const projectedAnnualMean = currentYtdMean + entry.annualDelta;

      return {
        year: entry.year,
        projectedAnnualMean,
        weight: similarityWeight * recencyWeight * outlookWeight,
      };
    })
    .sort((left, right) => right.weight - left.weight)
    .slice(0, PROJECTION_MAX_ANALOGS);

  const validAnalogs = analogs.filter((entry) => Number.isFinite(entry.projectedAnnualMean) && entry.weight > 0);
  if (validAnalogs.length < 5) return null;

  const totalWeight = validAnalogs.reduce((sum, entry) => sum + entry.weight, 0);
  if (!(totalWeight > 0)) return null;

  const value =
    validAnalogs.reduce((sum, entry) => sum + entry.projectedAnnualMean * entry.weight, 0) / totalWeight;
  const probabilityAboveOnePointFive =
    validAnalogs
      .filter((entry) => entry.projectedAnnualMean > 1.5)
      .reduce((sum, entry) => sum + entry.weight, 0) / totalWeight;
  const probabilityWarmestOnRecord =
    validAnalogs
      .filter((entry) => entry.projectedAnnualMean > recordThreshold)
      .reduce((sum, entry) => sum + entry.weight, 0) / totalWeight;
  const weightedEntries = validAnalogs.map((entry) => ({ value: entry.projectedAnnualMean, weight: entry.weight }));
  const low = weightedQuantile(weightedEntries, 0.15);
  const high = weightedQuantile(weightedEntries, 0.85);
  if (low == null || high == null) return null;

  return {
    year: currentYear,
    value: Math.round(value * 1000) / 1000,
    low: Math.round(low * 1000) / 1000,
    high: Math.round(high * 1000) / 1000,
    probabilityAboveOnePointFive: Math.round(probabilityAboveOnePointFive * 1000) / 1000,
    probabilityWarmestOnRecord: Math.round(probabilityWarmestOnRecord * 1000) / 1000,
    analogs: validAnalogs.map((entry) => ({ year: entry.year, value: entry.projectedAnnualMean, weight: entry.weight / totalWeight })),
    recordThreshold: Math.round(recordThreshold * 1000) / 1000,
    ensoWindow,
  };
}

function scenarioDisplayLabel(scenario: LongRangeScenarioDefinition, language: Language): string {
  return language === "hu" ? scenario.labelHu : scenario.labelEn;
}

function tippingPointLabel(tippingPoint: TippingPointDefinition, language: Language): string {
  return language === "hu" ? tippingPoint.labelHu : tippingPoint.labelEn;
}

function tippingPointCategory(tippingPoint: TippingPointDefinition, language: Language): string {
  return language === "hu" ? tippingPoint.categoryHu : tippingPoint.categoryEn;
}

function pickComparisonYears(points: DailyPoint[]): number[] {
  const years = new Set<number>();
  for (const point of points) {
    const match = /^(\d{4})-\d{2}-\d{2}$/.exec(point.date);
    if (!match) continue;
    const year = Number(match[1]);
    if (Number.isFinite(year)) years.add(year);
  }
  const currentYear = years.size ? Math.max(...Array.from(years)) : new Date().getUTCFullYear();
  return [currentYear - 3, currentYear - 2, currentYear - 1, currentYear];
}

function pickCurrentAndPreviousYear(points: DailyPoint[]): number[] {
  const years = new Set<number>();
  for (const point of points) {
    const match = /^(\d{4})-\d{2}-\d{2}$/.exec(point.date);
    if (!match) continue;
    const year = Number(match[1]);
    if (Number.isFinite(year)) years.add(year);
  }
  const currentYear = years.size ? Math.max(...Array.from(years)) : new Date().getUTCFullYear();
  return [currentYear - 1, currentYear];
}

function pickYearsForMetric(metricKey: ClimateMetricSeries["key"], points: DailyPoint[]): number[] {
  if (TEMPERATURE_ANOMALY_KEYS.has(metricKey)) return pickCurrentAndPreviousYear(points);
  return pickComparisonYears(points);
}

/**
 * Domain of a metric for single-series chart colours, matching the topic
 * accents on the Climate system page: temperature, oceans, ice and snow, and
 * greenhouse gases / energy (forcing).
 */
function metricChartDomain(metricKey: ClimateMetricSeries["key"]): ChartDomain {
  if (metricKey === EARTH_ENERGY_IMBALANCE_KEY) return "forcing";
  switch (topSummaryCategoryClass(metricKey)) {
    case "topcat-temperature":
    case "topcat-anomaly":
      return "temperature";
    case "topcat-sea-ice":
      return "ice";
    case "topcat-forcing":
    case "topcat-enso":
      return "forcing";
    default:
      return "ocean";
  }
}

function forcingGasLabel(metricKey: ClimateMetricSeries["key"]): string | null {
  switch (metricKey) {
    case "atmospheric_co2":
      return "CO₂";
    case "atmospheric_ch4":
      return "CH₄";
    case "atmospheric_n2o":
      return "N₂O";
    default:
      return null;
  }
}

function axisDayFromMonthDay(month: number, day: number): number | null {
  if (!Number.isFinite(month) || !Number.isFinite(day) || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const refDate = new Date(Date.UTC(REFERENCE_LEAP_YEAR, month - 1, day));
  if (refDate.getUTCMonth() !== month - 1 || refDate.getUTCDate() !== day) return null;
  return Math.floor((refDate.getTime() - REFERENCE_LEAP_YEAR_START_UTC) / (24 * 60 * 60 * 1000)) + 1;
}

function buildMonthlyYearLines(points: DailyPoint[], years: readonly number[]): Array<{ year: number; points: Array<[number, number]> }> {
  const buckets = new Map<number, Map<number, { sum: number; count: number }>>();
  for (const year of years) buckets.set(year, new Map());

  for (const point of points) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(point.date);
    if (!match) continue;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (!Number.isFinite(year)) continue;
    if (!buckets.has(year)) continue;
    const value = Number(point.value);
    if (!Number.isFinite(value)) continue;
    const axisDay = axisDayFromMonthDay(month, day);
    if (axisDay == null) continue;

    const byDay = buckets.get(year);
    if (!byDay) continue;
    const bucket = byDay.get(axisDay) ?? { sum: 0, count: 0 };
    bucket.sum += value;
    bucket.count += 1;
    byDay.set(axisDay, bucket);
  }

  return years.map((year) => {
    const byDay = buckets.get(year) ?? new Map<number, { sum: number; count: number }>();
    const entries = Array.from(byDay.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([axisDay, bucket]) => [axisDay, bucket.count > 0 ? bucket.sum / bucket.count : null] as const)
      .filter((entry): entry is [number, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]));

    return {
      year,
      points: entries,
    };
  });
}

interface DailyClimatologyEnvelope {
  mean: Array<[number, number]>;
}

function buildClimatologyEnvelope(
  points: DailyPoint[],
  baselineStartYear: number,
  baselineEndYear: number
): DailyClimatologyEnvelope | null {
  const buckets = new Map<number, { sum: number; count: number }>();

  for (const point of points) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(point.date);
    if (!match) continue;
    const year = Number(match[1]);
    if (!Number.isFinite(year) || year < baselineStartYear || year > baselineEndYear) continue;

    const month = Number(match[2]);
    const day = Number(match[3]);
    const axisDay = axisDayFromMonthDay(month, day);
    if (axisDay == null) continue;

    const value = Number(point.value);
    if (!Number.isFinite(value)) continue;

    const bucket = buckets.get(axisDay) ?? { sum: 0, count: 0 };
    bucket.sum += value;
    bucket.count += 1;
    buckets.set(axisDay, bucket);
  }

  if (!buckets.size) return null;

  const mean: Array<[number, number]> = [];

  for (const axisDay of Array.from(buckets.keys()).sort((a, b) => a - b)) {
    const bucket = buckets.get(axisDay);
    if (!bucket || bucket.count < 5) continue;
    const meanValue = bucket.sum / bucket.count;
    mean.push([axisDay, meanValue]);
  }

  if (!mean.length) return null;
  return { mean };
}

function buildAnnualMeanSeries(points: DailyPoint[]): DailyPoint[] {
  const buckets = new Map<number, { sum: number; count: number }>();

  for (const point of points) {
    const match = /^(\d{4})-\d{2}-\d{2}$/.exec(point.date);
    if (!match) continue;
    const year = Number(match[1]);
    const value = Number(point.value);
    if (!Number.isFinite(year) || !Number.isFinite(value)) continue;

    const bucket = buckets.get(year) ?? { sum: 0, count: 0 };
    bucket.sum += value;
    bucket.count += 1;
    buckets.set(year, bucket);
  }

  return Array.from(buckets.entries())
    .sort((left, right) => left[0] - right[0])
    .map(([year, bucket]) => ({
      date: `${year}-01-01`,
      value: bucket.count > 0 ? Math.round((bucket.sum / bucket.count) * 1000) / 1000 : Number.NaN,
    }))
    .filter((point) => Number.isFinite(point.value));
}

function buildTrailingMeanSeries(points: DailyPoint[], windowSize: number): DailyPoint[] {
  if (windowSize <= 1) return points;

  const trailing: DailyPoint[] = [];
  let runningSum = 0;

  for (let index = 0; index < points.length; index += 1) {
    const value = Number(points[index]?.value);
    if (!Number.isFinite(value)) continue;
    runningSum += value;

    if (index >= windowSize) {
      runningSum -= Number(points[index - windowSize]?.value ?? 0);
    }

    if (index < windowSize - 1) continue;

    trailing.push({
      date: points[index].date,
      value: Math.round((runningSum / windowSize) * 1000) / 1000,
    });
  }

  return trailing;
}

function cardUnitLabel(metricKey: ClimateMetricSeries["key"], unit: string, language: Language): string {
  if (
    GLOBAL_TEMPERATURE_KEYS.has(metricKey) ||
    REGIONAL_TEMPERATURE_KEYS.has(metricKey) ||
    TEMPERATURE_ANOMALY_KEYS.has(metricKey) ||
    REGIONAL_TEMPERATURE_ANOMALY_KEYS.has(metricKey) ||
    metricKey === DAILY_GLOBAL_MEAN_ANOMALY_KEY ||
    metricKey === NINO34_SST_ANOMALY_KEY ||
    metricKey === "nino34_index"
  ) {
    return "°C";
  }
  if (VARIABILITY_INDEX_KEY_SET.has(metricKey)) return "index";
  if (metricKey === "ocean_heat_content") return "× 10²² J";
  if (language !== "hu") return unit;
  if (SEA_ICE_KEYS.has(metricKey) || SNOW_COVER_KEYS.has(metricKey)) return "millió km²";
  if (metricKey === "global_mean_sea_level") return "mm";
  if (metricKey === EARTH_ENERGY_IMBALANCE_KEY || metricKey === "incoming_solar_energy") return "W/m²";
  if (metricKey === "global_glacier_mass_balance") return "Gt";
  if (metricKey === "mountain_glacier_mass_balance") return "m w.e.";
  if (metricKey === "antarctic_ice_sheet_mass_balance") return "Gt";
  if (metricKey === "west_antarctic_ice_sheet_mass_balance") return "Gt";
  if (metricKey === "greenland_ice_sheet_mass_balance") return "Gt";
  if (metricKey === "atmospheric_aggi") return "index";
  return unit;
}

function topSummaryCategoryClass(metricKey: ClimateMetricSeries["key"]): string {
  if (
    metricKey === "global_surface_temperature" ||
    metricKey === "global_sea_surface_temperature" ||
    REGIONAL_TEMPERATURE_KEYS.has(metricKey)
  ) {
    return "topcat-temperature";
  }
  if (
    metricKey === "global_surface_temperature_anomaly" ||
    metricKey === "global_sea_surface_temperature_anomaly" ||
    REGIONAL_TEMPERATURE_ANOMALY_KEYS.has(metricKey) ||
    metricKey === NINO34_SST_ANOMALY_KEY ||
    metricKey === "daily_global_mean_temperature_anomaly"
  ) {
    return "topcat-anomaly";
  }
  if (
    metricKey === "global_sea_ice_extent" ||
    metricKey === "arctic_sea_ice_extent" ||
    metricKey === "antarctic_sea_ice_extent" ||
    SNOW_COVER_KEYS.has(metricKey)
  ) {
    return "topcat-sea-ice";
  }
  if (
    metricKey === "atmospheric_co2" ||
    metricKey === "atmospheric_ch4" ||
    metricKey === "atmospheric_n2o" ||
    metricKey === "atmospheric_aggi" ||
    metricKey === "incoming_solar_energy"
  ) {
    return "topcat-forcing";
  }
  if (VARIABILITY_INDEX_KEY_SET.has(metricKey)) return "topcat-enso";
  if (OCEAN_KEYS.has(metricKey) || metricKey === EARTH_ENERGY_IMBALANCE_KEY) {
    return "topcat-ocean";
  }
  if (ICE_SHEET_AND_GLACIER_KEYS.has(metricKey)) {
    return "topcat-sea-ice";
  }
  return "topcat-neutral";
}

type FreshnessTone = "fresh" | "warning" | "stale";
type FreshnessCadence = "daily" | "monthly" | "quarterly" | "annual" | "assessment";
type DataSourceSection = "temperature" | "ocean" | "ice" | "forcing" | "maps" | "outlook";

interface FreshnessPolicy {
  cadence: FreshnessCadence;
  warningDays: number;
  staleDays: number;
}

function sourceSectionForMetric(metricKey: ClimateMetricSeries["key"]): DataSourceSection {
  if (
    GLOBAL_TEMPERATURE_KEYS.has(metricKey) ||
    TEMPERATURE_ANOMALY_KEYS.has(metricKey) ||
    REGIONAL_TEMPERATURE_KEYS.has(metricKey) ||
    REGIONAL_TEMPERATURE_ANOMALY_KEYS.has(metricKey) ||
    metricKey === NINO34_SST_ANOMALY_KEY ||
    metricKey === DAILY_GLOBAL_MEAN_ANOMALY_KEY
  ) {
    return "temperature";
  }
  if (VARIABILITY_INDEX_KEY_SET.has(metricKey)) return "outlook";
  if (OCEAN_KEYS.has(metricKey) || metricKey === EARTH_ENERGY_IMBALANCE_KEY) return "ocean";
  if (SEA_ICE_KEYS.has(metricKey) || SNOW_COVER_KEYS.has(metricKey) || ICE_SHEET_AND_GLACIER_KEYS.has(metricKey)) return "ice";
  return "forcing";
}

function dataSourceSectionTitle(section: DataSourceSection, t: (typeof STRINGS)[Language]): string {
  switch (section) {
    case "temperature":
      return t.globalTemperaturesSectionTitle;
    case "ocean":
      return t.oceansSectionTitle;
    case "ice":
      return t.iceSheetsAndGlaciersSectionTitle;
    case "forcing":
      return t.forcingTitle;
    case "maps":
      return t.mapsSectionTitle;
    case "outlook":
      return t.naturalVariabilityTitle;
  }
}

function freshnessPolicyForMetric(metricKey: ClimateMetricSeries["key"]): FreshnessPolicy {
  switch (metricKey) {
    case "global_sea_surface_temperature":
    case "global_sea_surface_temperature_anomaly":
    case "north_atlantic_sea_surface_temperature":
    case "daily_nino34_sea_surface_temperature":
    case "north_atlantic_sea_surface_temperature_anomaly":
    case "daily_nino34_sea_surface_temperature_anomaly":
      return { cadence: "daily", warningDays: 21, staleDays: 45 };
    case "atmospheric_co2":
      return { cadence: "daily", warningDays: 14, staleDays: 35 };
    case "atmospheric_ch4":
      return { cadence: "monthly", warningDays: 90, staleDays: 180 };
    case "atmospheric_n2o":
      return { cadence: "monthly", warningDays: 90, staleDays: 180 };
    case "global_mean_sea_level":
      return { cadence: "monthly", warningDays: 120, staleDays: 240 };
    case "ocean_heat_content":
      return { cadence: "quarterly", warningDays: 180, staleDays: 360 };
    case "earth_energy_imbalance":
    case "incoming_solar_energy":
      return { cadence: "monthly", warningDays: 120, staleDays: 220 };
    case "global_glacier_mass_balance":
    case "mountain_glacier_mass_balance":
      return { cadence: "annual", warningDays: 650, staleDays: 1400 };
    case "antarctic_ice_sheet_mass_balance":
      return { cadence: "monthly", warningDays: 220, staleDays: 430 };
    case "west_antarctic_ice_sheet_mass_balance":
      return { cadence: "assessment", warningDays: 2400, staleDays: 3200 };
    case "greenland_ice_sheet_mass_balance":
      return { cadence: "monthly", warningDays: 220, staleDays: 430 };
    case "northern_hemisphere_snow_cover_extent":
      return { cadence: "monthly", warningDays: 90, staleDays: 120 };
    case "atmospheric_aggi":
      return { cadence: "annual", warningDays: 550, staleDays: 900 };
    case "nino34_index":
    case "nao_index":
    case "pna_index":
    case "soi_index":
    case "arctic_oscillation_index":
      return { cadence: "monthly", warningDays: 120, staleDays: 220 };
    default:
      return { cadence: "daily", warningDays: 10, staleDays: 20 };
  }
}

const MAP_FRESHNESS: FreshnessPolicy = { cadence: "daily", warningDays: 10, staleDays: 20 };
const ENSO_FRESHNESS: FreshnessPolicy = { cadence: "monthly", warningDays: 35, staleDays: 55 };

function freshnessTone(ageDays: number | null, policy: FreshnessPolicy): FreshnessTone {
  if (ageDays == null || ageDays > policy.staleDays) return "stale";
  return ageDays > policy.warningDays ? "warning" : "fresh";
}

function utcDayAge(dateIso: string | null): number | null {
  if (!dateIso) return null;
  const parsed = Date.parse(`${dateIso}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return null;
  const now = new Date();
  const nowUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.max(0, Math.floor((nowUtc - parsed) / 86_400_000));
}

function cadenceLabel(cadence: FreshnessCadence, t: (typeof STRINGS)[Language]): string {
  switch (cadence) {
    case "monthly":
      return t.freshnessMonthly;
    case "quarterly":
      return t.freshnessQuarterly;
    case "annual":
      return t.freshnessAnnual;
    case "assessment":
      return t.freshnessAssessment;
    default:
      return t.freshnessDaily;
  }
}

function metricFreshnessBadge(
  metric: ClimateMetricSeries,
  language: Language,
  t: (typeof STRINGS)[Language]
): { tone: FreshnessTone; label: string } {
  const policy = freshnessPolicyForMetric(metric.key);
  const tone = freshnessTone(utcDayAge(metric.latestDate), policy);
  const statusSuffix = tone === "stale" ? ` · ${t.freshnessStale}` : tone === "warning" ? ` · ${t.freshnessLagging}` : "";
  const label = `${t.freshnessAsOf}: ${formatDateLabel(metric.latestDate, language)} · ${cadenceLabel(policy.cadence, t)}${statusSuffix}`;
  return { tone, label };
}

function mapFreshnessBadge(
  mapDateIso: string | null,
  language: Language,
  t: (typeof STRINGS)[Language]
): { tone: FreshnessTone; label: string } | null {
  if (!mapDateIso) return null;
  const tone = freshnessTone(utcDayAge(mapDateIso), MAP_FRESHNESS);
  const statusSuffix = tone === "stale" ? ` · ${t.freshnessStale}` : tone === "warning" ? ` · ${t.freshnessLagging}` : "";
  const label = `${t.freshnessAsOf}: ${formatDateLabel(mapDateIso, language)} · ${t.freshnessDaily}${statusSuffix}`;
  return { tone, label };
}

function ensoFreshnessBadge(
  ensoOutlook: EnsoOutlook | null,
  language: Language,
  t: (typeof STRINGS)[Language]
): { tone: FreshnessTone; label: string } | null {
  if (!ensoOutlook?.issuedDate) return null;
  const tone = freshnessTone(utcDayAge(ensoOutlook.issuedDate), ENSO_FRESHNESS);
  const statusSuffix = tone === "stale" ? ` · ${t.freshnessStale}` : tone === "warning" ? ` · ${t.freshnessLagging}` : "";
  const label = `${t.freshnessAsOf}: ${formatDateLabel(ensoOutlook.issuedDate, language)} · ${t.freshnessMonthly}${statusSuffix}`;
  return { tone, label };
}

/** Short tab-bar labels for the iPhone Duo; the full names stay in the menu and aria-labels. */
const DUO_TAB_LABELS: Record<Language, Record<DashboardView, string>> = {
  en: { overview: "Overview", "climate-system": "Climate", "energy-system": "Energy", maps: "Maps", projections: "Projections", sources: "Sources" },
  hu: { overview: "Áttekintés", "climate-system": "Éghajlat", "energy-system": "Energia", maps: "Térképek", projections: "Előrejelzés", sources: "Források" },
};

export function App() {
  const [language, setLanguage] = useState<Language>(() => safeLanguage(readStoredPreference(STORAGE_LANG_KEY)));
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => safeTheme(readStoredPreference(STORAGE_THEME_KEY)));
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() => resolveTheme(safeTheme(readStoredPreference(STORAGE_THEME_KEY))));
  const [compact, setCompact] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(max-width: 980px)").matches;
  });
  const [dataSource, setDataSource] = useState<DashboardDataSource>(() =>
    createBundledDataSource("Loading live climate feeds; using bundled fallback in the meantime.")
  );
  const [runtimeDataReady, setRuntimeDataReady] = useState(false);
  const [indicatorTopic, setIndicatorTopic] = useState<string>(() =>
    typeof window === "undefined" ? DEFAULT_CLIMATE_SYSTEM_TOPIC : dashboardRouteFromHash(window.location.hash).topic ?? DEFAULT_CLIMATE_SYSTEM_TOPIC
  );
  const indicatorTopicRef = useRef(indicatorTopic);
  indicatorTopicRef.current = indicatorTopic;
  const indicatorTopics = [
    {group: "state", key: "temperature", en: "Temperature", hu: "Hőmérséklet", descriptionEn: "Track global heat from daily variability to the long-term warming signal.", descriptionHu: "A globális hőmérséklet a napi ingadozástól a hosszú távú melegedésig.", sections: ["globalTemperatures", "temperatureAnomalies"]},
    {group: "state", key: "regions", en: "Regions", hu: "Régiók", descriptionEn: "Compare how warming is distributed across hemispheres and polar regions.", descriptionHu: "Hogyan oszlik meg a melegedés a féltekék és a sarkvidékek között.", sections: ["regionalTemperatures", "regionalTemperatureAnomalies"]},
    {group: "state", key: "oceans", en: "Oceans", hu: "Óceánok", descriptionEn: "Follow ocean surface warmth, sea level and the heat stored below the surface.", descriptionHu: "Az óceánfelszín melegedése, a tengerszint és a mélyben tárolt hő.", sections: ["oceans"]},
    {group: "state", key: "ice", en: "Ice & snow", hu: "Jég és hó", descriptionEn: "See the changing footprint of sea ice, snow cover, glaciers and ice sheets.", descriptionHu: "A tengeri jég, a hótakaró, a gleccserek és a jégtakarók változása.", sections: ["seaIce", "snowCover", "iceSheetsAndGlaciers"]},
    {group: "state", key: "energy-imbalance", en: "Energy Imbalance", hu: "Energiatöbblet", descriptionEn: "Measure the planetary energy imbalance driving continued climate change.", descriptionHu: "A Föld energiatöbblete, amely tovább hajtja az éghajlatváltozást.", sections: ["earthEnergyImbalance"]},
    {group: "drivers", key: "forcing", en: "Greenhouse gases & Sun", hu: "Üvegházhatású gázok és a Nap", descriptionEn: "Greenhouse gases building up in the atmosphere trap more heat, while the Sun's output barely changes.", descriptionHu: "A légkörben felhalmozódó üvegházhatású gázok egyre több hőt tartanak vissza, miközben a Nap sugárzása alig változik.", sections: ["forcingGases", "forcingCombined"]},
    {group: "variability", key: "enso", en: "El Niño & La Niña", hu: "El Niño és La Niña", descriptionEn: "The Pacific swing behind most year-to-year changes in global temperature, with the seasonal outlook.", descriptionHu: "A csendes-óceáni ingadozás, amely a globális hőmérséklet évről évre tapasztalt változásainak nagy részéért felel, évszakos előrejelzéssel.", sections: ["enso"]},
    {group: "variability", key: "circulation", en: "Circulation modes", hu: "Cirkulációs mintázatok", descriptionEn: "Pressure patterns that steer Northern Hemisphere weather, shifting the jet stream and storm tracks.", descriptionHu: "Az északi félteke időjárását alakító légnyomási mintázatok, amelyek a futóáramlást és a ciklonok útvonalát terelik.", sections: ["circulation"]},
  ];
  // The groups the Climate system topics sit under, in order.
  const climateSystemGroups: Array<{ key: string; en: string; hu: string }> = [
    { key: "state", en: "State of the climate", hu: "Az éghajlat állapota" },
    { key: "drivers", en: "Drivers", hu: "Hajtóerők" },
    { key: "variability", en: "Natural variability", hu: "Természetes változékonyság" },
  ];
  const activeIndicatorTopic = indicatorTopics.find((topic) => topic.key === indicatorTopic) ?? indicatorTopics[0];
  const [activeView, setActiveView] = useState<DashboardView>(() => {
    if (typeof window === "undefined") return "overview";
    return dashboardRouteFromHash(window.location.hash).view;
  });
  const activeViewRef = useRef(activeView);
  activeViewRef.current = activeView;
  // A new page starts at its top. This runs before the page renders, so
  // anything that then scrolls to a section of it (a map, a chart) still wins.
  const resetScrollForView = (view: DashboardView) => {
    if (view !== activeViewRef.current) window.scrollTo(0, 0);
  };
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const formFactor = useFormFactor();
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);

  const t = STRINGS[language];
  const ensoOutlook = dataSource.ensoOutlook ?? null;

  useEffect(() => {
    writeStoredPreference(STORAGE_LANG_KEY, language);
    document.documentElement.lang = language;
  }, [language]);

  // Name the open page in the tab title, so tabs, history and bookmarks tell pages apart.
  const activeIndicatorTopicLabel = language === "hu" ? activeIndicatorTopic.hu : activeIndicatorTopic.en;
  useEffect(() => {
    const pageTitle =
      activeView === "climate-system"
        ? `${activeIndicatorTopicLabel} · ${t.navIndicators}`
        : activeView === "energy-system"
          ? t.navEnergySystem
          : activeView === "maps"
          ? t.mapsSectionTitle
          : activeView === "projections"
            ? t.projectionsTitle
            : activeView === "sources"
              ? t.sourceCardsTitle
              : null;
    document.title = pageTitle ? `${pageTitle} · ${t.appTitle}` : t.appTitle;
  }, [activeView, activeIndicatorTopicLabel, t]);

  useEffect(() => {
    writeStoredPreference(STORAGE_THEME_KEY, themeMode);

    const apply = () => {
      const nextResolved = resolveTheme(themeMode);
      setResolvedTheme(nextResolved);
      document.documentElement.setAttribute("data-theme", nextResolved);
    };

    apply();

    if (themeMode !== "system" || typeof window.matchMedia !== "function") return;

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => apply();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [themeMode]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(max-width: 980px)");
    const onChange = () => setCompact(media.matches);
    onChange();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleHashChange = () => {
      const route = dashboardRouteFromHash(window.location.hash);
      resetScrollForView(route.view);
      setActiveView(route.view);
      if (route.view !== "climate-system") return;
      // Keep the current topic when the address names none (or an unknown one),
      // and rewrite old or partial addresses to the canonical #climate-system/<topic>.
      const topic = route.topic ?? indicatorTopicRef.current;
      setIndicatorTopic(topic);
      const target = `#climate-system/${topic}`;
      if (window.location.hash !== target) window.history.replaceState(null, "", target);
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  // Keep the Climate system topic in the address so reloads and shared links
  // reopen it (and old #indicators, #forcing and #variability links are rewritten).
  useEffect(() => {
    if (activeView !== "climate-system") return;
    const target = `#climate-system/${indicatorTopic}`;
    if (window.location.hash !== target) window.history.replaceState(null, "", target);
  }, [activeView, indicatorTopic]);

  // The page navigation (side rail, location bar) on Climate system
  // sits under the site header: track the header's
  // height (desktop bar or mobile app bar).
  useEffect(() => {
    if (activeView !== "climate-system") return;
    const measure = () => {
      const mobileBar = document.querySelector<HTMLElement>(".mobile-app-bar");
      const header = mobileBar && mobileBar.offsetHeight > 0 ? mobileBar : document.querySelector<HTMLElement>(".dashboard-sidebar");
      document.documentElement.style.setProperty("--app-header-height", `${header?.offsetHeight ?? 0}px`);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [activeView]);

  useEffect(() => {
    let active = true;

    loadRuntimeDataSource()
      .then((nextSource) => {
        if (!active) return;
        setDataSource(nextSource);
        setRuntimeDataReady(true);
      })
      .catch(() => {
        if (!active) return;
        setRuntimeDataReady(true);
      });

    return () => {
      active = false;
    };
  }, []);

  const snapshot = useMemo(() => buildDashboardSnapshot(dataSource), [dataSource]);
  const metricByKey = useMemo(
    () => new Map([...snapshot.indicators, ...snapshot.forcing].map((metric) => [metric.key, metric])),
    [snapshot.indicators, snapshot.forcing]
  );
  const headlineMetrics = useMemo(
    () =>
      [...snapshot.indicators, ...snapshot.forcing]
        .filter((metric) => TOP_SUMMARY_RANK.has(metric.key))
        .sort((left, right) => {
          const leftRank = TOP_SUMMARY_RANK.get(left.key) ?? Number.MAX_SAFE_INTEGER;
          const rightRank = TOP_SUMMARY_RANK.get(right.key) ?? Number.MAX_SAFE_INTEGER;
          return leftRank - rightRank;
        }),
    [snapshot.indicators, snapshot.forcing]
  );
  const recordWarningCards = useMemo(
    () =>
      RECORD_WARNING_KEYS.map((metricKey) => {
        const metric = snapshot.indicators.find((candidate) => candidate.key === metricKey);
        if (!metric) return null;
        const recordPoint = latestRecordHighPoint(metric);
        return recordPoint ? { metric, recordPoint } : null;
      }).filter((entry): entry is { metric: ClimateMetricSeries; recordPoint: DailyPoint } => entry != null),
    [snapshot.indicators]
  );
  const footerSources = useMemo(() => {
    const ensoSource = dataSource.ensoOutlook;
    const sources = [...snapshot.indicators, ...snapshot.forcing].map((metric) => ({
      key: `${metric.key}-footer-source`,
      url: metric.source.url,
      title: metricTitle(metric, language),
      provider: formatSourceShortName(metric.source.shortName, language),
      section: sourceSectionForMetric(metric.key),
      label: `${metricTitle(metric, language)} · ${formatSourceShortName(metric.source.shortName, language)}`,
      freshness: metric.latestDate ? metricFreshnessBadge(metric, language, t) : null,
    }));
    if (ensoSource?.sourceUrl) {
      sources.push({
        key: "enso-outlook-footer-source",
        url: ensoSource.sourceUrl,
        title: t.ensoOutlookTitle,
        provider: ensoSource.sourceLabel || "NOAA CPC",
        section: "outlook",
        label: `${t.ensoOutlookTitle} · ${ensoSource.sourceLabel || "NOAA CPC"}`,
        freshness: ensoFreshnessBadge(ensoSource, language, t),
      });
    }
    const mapSourceTitles: Record<ClimateMapKey, string> = {
      global_2m_temperature: t.map2mTemperatureTitle,
      global_2m_temperature_anomaly: t.map2mTemperatureAnomalyTitle,
      global_sst: t.mapSstTitle,
      global_sst_anomaly: t.mapSstAnomalyTitle,
    };
    for (const [mapKey, map] of Object.entries(dataSource.maps ?? {}) as Array<[ClimateMapKey, NonNullable<DashboardDataSource["maps"]>[ClimateMapKey]]>) {
      if (!map?.sourceUrl) continue;
      const title = mapSourceTitles[mapKey];
      sources.push({
        key: `${mapKey}-footer-source`,
        url: map.sourceUrl,
        title,
        provider: "Climate Reanalyzer",
        section: "maps",
        label: `${title} · Climate Reanalyzer`,
        freshness: mapFreshnessBadge(map.date ?? null, language, t),
      });
    }
    return sources;
  }, [snapshot.indicators, snapshot.forcing, language, dataSource.ensoOutlook, dataSource.maps, t]);
  const monthlyLabels = useMemo(() => buildMonthLabels(language), [language]);
  const indicatorLines = useMemo(
    () =>
      snapshot.indicators
        .filter((metric) => !MONTHLY_COMPARISON_EXCLUDED_KEYS.has(metric.key))
        .map((metric) => {
        const years = pickYearsForMetric(metric.key, metric.points);
        const currentYear = years[years.length - 1];
        const climatology =
          TEMPERATURE_ANOMALY_KEYS.has(metric.key)
            ? null
            : buildClimatologyEnvelope(metric.points, CLIMATOLOGY_BASELINE_START_YEAR, CLIMATOLOGY_BASELINE_END_YEAR);
        return {
          metric,
          currentYear,
          lines: buildMonthlyYearLines(metric.points, years),
          climatology,
        };
        }),
    [snapshot.indicators]
  );
  const dailyContextByKey = useMemo(() => {
    const contexts = new Map<string, DailyContextData>();
    for (const metric of snapshot.indicators) {
      if (!DAILY_CONTEXT_KEYS.has(metric.key)) continue;
      const context = buildDailyContextData(metric.points, {
        baselineStartYear: CLIMATOLOGY_BASELINE_START_YEAR,
        baselineEndYear: CLIMATOLOGY_BASELINE_END_YEAR,
        pastYearCount: DAILY_CONTEXT_PAST_YEARS,
        recordDirection: LOW_RECORD_KEYS.has(metric.key) ? "low" : "high",
      });
      if (context) contexts.set(metric.key, context);
    }
    return contexts;
  }, [snapshot.indicators]);
  const oceanMetrics = useMemo(
    () =>
      snapshot.indicators
        .filter((metric) => OCEAN_RANK.has(metric.key))
        .sort((left, right) => {
          const leftRank = OCEAN_RANK.get(left.key) ?? Number.MAX_SAFE_INTEGER;
          const rightRank = OCEAN_RANK.get(right.key) ?? Number.MAX_SAFE_INTEGER;
          return leftRank - rightRank;
        }),
    [snapshot.indicators]
  );
  const earthEnergyImbalanceMetric = useMemo(
    () => snapshot.indicators.find((metric) => metric.key === EARTH_ENERGY_IMBALANCE_KEY) ?? null,
    [snapshot.indicators]
  );
  const variabilityMetrics = useMemo(
    () => VARIABILITY_INDEX_KEYS.map((key) => metricByKey.get(key)).filter((metric): metric is ClimateMetricSeries => Boolean(metric)),
    [metricByKey]
  );
  const globalTemperatureLines = useMemo(
    () => indicatorLines.filter(({ metric }) => GLOBAL_TEMPERATURE_KEYS.has(metric.key)),
    [indicatorLines]
  );
  const anomalyTemperatureLines = useMemo(
    () => indicatorLines.filter(({ metric }) => TEMPERATURE_ANOMALY_KEYS.has(metric.key)),
    [indicatorLines]
  );
  const dailyGlobalMeanAnomalyMetric = useMemo(
    () => snapshot.indicators.find((metric) => metric.key === DAILY_GLOBAL_MEAN_ANOMALY_KEY) ?? null,
    [snapshot.indicators]
  );
  const annualGlobalMeanAnomalyPoints = useMemo(
    () => (dailyGlobalMeanAnomalyMetric ? buildAnnualMeanSeries(dailyGlobalMeanAnomalyMetric.points) : []),
    [dailyGlobalMeanAnomalyMetric]
  );
  const dailyGlobalMeanAnomaly365DayPoints = useMemo(
    () => (dailyGlobalMeanAnomalyMetric ? buildTrailingMeanSeries(dailyGlobalMeanAnomalyMetric.points, 365) : []),
    [dailyGlobalMeanAnomalyMetric]
  );
  const latestAnnualGlobalMeanAnomaly = useMemo(() => {
    if (!annualGlobalMeanAnomalyPoints.length) return null;
    const latest = annualGlobalMeanAnomalyPoints[annualGlobalMeanAnomalyPoints.length - 1];
    const match = /^(\d{4})-\d{2}-\d{2}$/.exec(latest.date);
    const year = match ? Number(match[1]) : Number.NaN;
    if (!Number.isFinite(year) || !Number.isFinite(latest.value)) return null;
    return {
      year,
      value: latest.value,
    };
  }, [annualGlobalMeanAnomalyPoints]);
  const annualGlobalMeanAnomalyIsYtd = useMemo(() => {
    if (!dailyGlobalMeanAnomalyMetric || !latestAnnualGlobalMeanAnomaly) return false;
    const nowYear = new Date().getUTCFullYear();
    if (latestAnnualGlobalMeanAnomaly.year !== nowYear) return false;

    for (let index = dailyGlobalMeanAnomalyMetric.points.length - 1; index >= 0; index -= 1) {
      const point = dailyGlobalMeanAnomalyMetric.points[index];
      if (!point.date.startsWith(`${nowYear}-`)) continue;
      return !point.date.endsWith("-12-31");
    }
    return false;
  }, [dailyGlobalMeanAnomalyMetric, latestAnnualGlobalMeanAnomaly]);
  // Global warming above pre-industrial (ECMWF Climate Pulse): the 365-day
  // mean over faint daily values, and annual means with the year in progress.
  const dailyWarmingContext = useMemo(
    () =>
      dailyGlobalMeanAnomalyMetric && dailyGlobalMeanAnomaly365DayPoints.length
        ? buildTrendContextData(dailyGlobalMeanAnomaly365DayPoints, { kind: "line", rawPoints: dailyGlobalMeanAnomalyMetric.points })
        : null,
    [dailyGlobalMeanAnomalyMetric, dailyGlobalMeanAnomaly365DayPoints]
  );
  const annualWarmingContext = useMemo(
    () => (annualGlobalMeanAnomalyPoints.length ? buildTrendContextData(annualGlobalMeanAnomalyPoints, { kind: "annual-bars" }) : null),
    [annualGlobalMeanAnomalyPoints]
  );
  const projectedAnnualGlobalMeanAnomaly = useMemo(() => {
    if (!dailyGlobalMeanAnomalyMetric || !annualGlobalMeanAnomalyIsYtd) return null;
    return buildAnnualProjectionEstimate(dailyGlobalMeanAnomalyMetric.points, ensoOutlook);
  }, [dailyGlobalMeanAnomalyMetric, annualGlobalMeanAnomalyIsYtd, ensoOutlook]);
  const aiDashboardSummary = useMemo(
    () =>
      buildAiDashboardSummary({
        snapshot,
        language,
        t,
        aiSummary: dataSource.aiSummary ?? null,
      }),
    [snapshot, language, t, dataSource.aiSummary]
  );
  const aiOverviewItems = useMemo(() => buildAiOverviewItems(aiDashboardSummary, t), [aiDashboardSummary, t]);
  const earthEnergyImbalanceTrendPoints = useMemo(
    () => (earthEnergyImbalanceMetric ? buildTrailingMeanSeries(earthEnergyImbalanceMetric.points, 12) : []),
    [earthEnergyImbalanceMetric]
  );
  const earthEnergyImbalanceLatestMean = earthEnergyImbalanceTrendPoints[earthEnergyImbalanceTrendPoints.length - 1]?.value ?? null;
  // Long-record charts: running totals, cumulative ice loss, annual glacier
  // balances and the energy imbalance's 12-month mean (charts/trendContext.ts).
  const trendContextByKey = useMemo(() => {
    const contexts = new Map<string, { data: TrendContextData; variant: TrendContextVariant }>();
    for (const metric of snapshot.indicators) {
      let variant: TrendContextVariant | null = null;
      if (OCEAN_KEYS.has(metric.key)) variant = "rise";
      else if (ICE_SHEET_LOSS_KEYS.has(metric.key)) variant = "loss";
      else if (ICE_SHEET_AND_GLACIER_KEYS.has(metric.key)) variant = "annual";
      if (!variant) continue;
      const data = buildTrendContextData(metric.points, { kind: variant === "annual" ? "annual-bars" : "line" });
      if (data) contexts.set(metric.key, { data, variant });
    }
    if (earthEnergyImbalanceMetric && earthEnergyImbalanceTrendPoints.length) {
      const data = buildTrendContextData(earthEnergyImbalanceTrendPoints, { kind: "line", rawPoints: earthEnergyImbalanceMetric.points });
      if (data) contexts.set(earthEnergyImbalanceMetric.key, { data, variant: "imbalance" });
    }
    return contexts;
  }, [snapshot.indicators, earthEnergyImbalanceMetric, earthEnergyImbalanceTrendPoints]);
  // Forcing: greenhouse gases as a 12-month mean over the measurements, the
  // AGGI as annual values, and solar input as an 11-year mean over months.
  const forcingContextByKey = useMemo(() => {
    const contexts = new Map<string, { data: TrendContextData; variant: TrendContextVariant }>();
    for (const metric of snapshot.forcing) {
      let context: { data: TrendContextData | null; variant: TrendContextVariant } | null = null;
      if (metric.key in PREINDUSTRIAL_LEVELS) {
        context = {
          data: buildTrendContextData(trailingMeanByDays(metric.points, 365), { kind: "line", rawPoints: metric.points }),
          variant: "concentration",
        };
      } else if (metric.key === "atmospheric_aggi") {
        context = { data: buildTrendContextData(metric.points, { kind: "line" }), variant: "aggi" };
      } else if (metric.key === "incoming_solar_energy") {
        context = {
          data: buildTrendContextData(trailingMeanByDays(metric.points, SOLAR_CYCLE_DAYS), { kind: "line", rawPoints: metric.points }),
          variant: "solar",
        };
      }
      if (context?.data) contexts.set(metric.key, { data: context.data, variant: context.variant });
    }
    return contexts;
  }, [snapshot.forcing]);
  // Variability indices since 1950: monthly values shaded by sign under a
  // 12-month mean (charts/trendContext.ts, "index" form).
  const variabilityChartPanels = useMemo(
    () =>
      variabilityMetrics.flatMap((metric) => {
        const points = metric.points.filter((point) => point.date >= `${VARIABILITY_START_YEAR}-01-01`);
        const data = points.length ? buildTrendContextData(trailingMeanByDays(points, 365), { kind: "line", rawPoints: points }) : null;
        if (!data) return [];
        const subtitle: string =
          metric.key === "nino34_index"
            ? t.nino34IndexSubtitle
            : metric.key === "nao_index"
              ? t.naoIndexSubtitle
              : metric.key === "pna_index"
                ? t.pnaIndexSubtitle
                : metric.key === "soi_index"
                  ? t.soiIndexSubtitle
                  : t.arcticOscillationIndexSubtitle;
        return [{ metric, subtitle, data }];
      }),
    [
      t.arcticOscillationIndexSubtitle,
      t.naoIndexSubtitle,
      t.nino34IndexSubtitle,
      t.pnaIndexSubtitle,
      t.soiIndexSubtitle,
      variabilityMetrics,
    ]
  );
  const yearEndOutlook = useMemo(
    () =>
      dailyGlobalMeanAnomalyMetric && projectedAnnualGlobalMeanAnomaly
        ? buildYearEndOutlook(dailyGlobalMeanAnomalyMetric.points, projectedAnnualGlobalMeanAnomaly.year)
        : null,
    [dailyGlobalMeanAnomalyMetric, projectedAnnualGlobalMeanAnomaly]
  );
  // Observed annual warming, then each pathway's central estimate to 2100.
  const pathwaysData = useMemo(
    () =>
      buildPathwaysData(
        annualGlobalMeanAnomalyPoints,
        CMIP7_SCENARIOMIP_SCENARIOS.map((scenario) => ({
          key: scenario.key,
          label: scenarioDisplayLabel(scenario, language),
          anchors: scenario.anchors,
        }))
      ),
    [annualGlobalMeanAnomalyPoints, language]
  );
  // Long-term warming to date, as Copernicus estimates it: the 30-year linear
  // trend of daily values read off at today, i.e. a 30-year window centred on
  // now. A trailing average would lag by half its window, and a single El Niño
  // or La Niña year barely moves the trend. The pathways headline reports it,
  // and the tipping ladder compares its thresholds (defined against long-term
  // warming) with it.
  const longTermWarming = useMemo(
    () => (dailyGlobalMeanAnomalyMetric ? trendLevelAtLatest(dailyGlobalMeanAnomalyMetric.points, LONG_TERM_WARMING_YEARS) : null),
    [dailyGlobalMeanAnomalyMetric]
  );
  const tippingElements = useMemo<TippingElement[]>(
    () =>
      MCKAY_TIPPING_POINTS.map((tippingPoint) => ({
        key: tippingPoint.key,
        label: tippingPointLabel(tippingPoint, language),
        category: tippingPointCategory(tippingPoint, language),
        system: tippingSystem(tippingPoint.categoryEn),
        central: tippingPoint.centralThreshold,
        min: tippingPoint.minThreshold,
        max: tippingPoint.maxThreshold,
      })),
    [language]
  );
  const regionalTemperatureLines = useMemo(
    () =>
      indicatorLines
        .filter(({ metric }) => REGIONAL_TEMPERATURE_KEYS.has(metric.key))
        .sort((left, right) => {
          const leftRank = REGIONAL_TEMPERATURE_RANK.get(left.metric.key) ?? Number.MAX_SAFE_INTEGER;
          const rightRank = REGIONAL_TEMPERATURE_RANK.get(right.metric.key) ?? Number.MAX_SAFE_INTEGER;
          return leftRank - rightRank;
        }),
    [indicatorLines]
  );
  const regionalTemperatureAnomalyLines = useMemo(
    () =>
      indicatorLines
        .filter(({ metric }) => REGIONAL_TEMPERATURE_ANOMALY_KEYS.has(metric.key))
        .sort((left, right) => {
          const leftRank = REGIONAL_TEMPERATURE_ANOMALY_RANK.get(left.metric.key) ?? Number.MAX_SAFE_INTEGER;
          const rightRank = REGIONAL_TEMPERATURE_ANOMALY_RANK.get(right.metric.key) ?? Number.MAX_SAFE_INTEGER;
          return leftRank - rightRank;
        }),
    [indicatorLines]
  );
  const seaIceIndicatorLines = useMemo(
    () => indicatorLines.filter(({ metric }) => SEA_ICE_KEYS.has(metric.key)),
    [indicatorLines]
  );
  const snowCoverIndicatorLines = useMemo(
    () => indicatorLines.filter(({ metric }) => SNOW_COVER_KEYS.has(metric.key)),
    [indicatorLines]
  );
  const iceSheetAndGlacierMetrics = useMemo(
    () =>
      snapshot.indicators
        .filter((metric) => ICE_SHEET_AND_GLACIER_RANK.has(metric.key))
        .sort((left, right) => {
          const leftRank = ICE_SHEET_AND_GLACIER_RANK.get(left.key) ?? Number.MAX_SAFE_INTEGER;
          const rightRank = ICE_SHEET_AND_GLACIER_RANK.get(right.key) ?? Number.MAX_SAFE_INTEGER;
          return leftRank - rightRank;
        }),
    [snapshot.indicators]
  );
  const mapCards = useMemo(() => {
    const mapAssets = dataSource.maps ?? {};
    const mapVersion = encodeURIComponent(snapshot.updatedAtIso);

    const surfaceMapDateIso = mapAssets.global_2m_temperature?.date ?? null;
    const surfaceAnomalyMapDateIso = mapAssets.global_2m_temperature_anomaly?.date ?? null;
    const sstMapDateIso = mapAssets.global_sst?.date ?? null;
    const sstAnomalyMapDateIso = mapAssets.global_sst_anomaly?.date ?? null;

    const surfaceMapDisplayDateIso = surfaceMapDateIso ?? null;
    const surfaceAnomalyMapDisplayDateIso = surfaceAnomalyMapDateIso ?? null;
    const sstMapDisplayDateIso = sstMapDateIso ?? null;
    const sstAnomalyMapDisplayDateIso = sstAnomalyMapDateIso ?? null;

    const surfaceFreshness = mapFreshnessBadge(surfaceMapDateIso, language, t);
    const surfaceAnomalyFreshness = mapFreshnessBadge(surfaceAnomalyMapDateIso, language, t);
    const sstFreshness = mapFreshnessBadge(sstMapDateIso, language, t);
    const sstAnomalyFreshness = mapFreshnessBadge(sstAnomalyMapDateIso, language, t);
    const surfaceImageCandidates = buildMapImageCandidates({
      path: mapAssets.global_2m_temperature?.path,
      fallbackFileName: LOCAL_MAP_FILENAMES.global_2m_temperature,
      versionToken: mapVersion,
      remoteUrls: [mapAssets.global_2m_temperature?.sourceUrl, CURRENT_MAP_REMOTE_URLS.global_2m_temperature],
    });
    const surfaceAnomalyImageCandidates = buildMapImageCandidates({
      path: mapAssets.global_2m_temperature_anomaly?.path,
      fallbackFileName: LOCAL_MAP_FILENAMES.global_2m_temperature_anomaly,
      versionToken: mapVersion,
      remoteUrls: [mapAssets.global_2m_temperature_anomaly?.sourceUrl, CURRENT_MAP_REMOTE_URLS.global_2m_temperature_anomaly],
    });
    const sstImageCandidates = buildMapImageCandidates({
      path: mapAssets.global_sst?.path,
      fallbackFileName: LOCAL_MAP_FILENAMES.global_sst,
      versionToken: mapVersion,
      remoteUrls: [mapAssets.global_sst?.sourceUrl, CURRENT_MAP_REMOTE_URLS.global_sst],
    });
    const sstAnomalyImageCandidates = buildMapImageCandidates({
      path: mapAssets.global_sst_anomaly?.path,
      fallbackFileName: LOCAL_MAP_FILENAMES.global_sst_anomaly,
      versionToken: mapVersion,
      remoteUrls: [mapAssets.global_sst_anomaly?.sourceUrl, CURRENT_MAP_REMOTE_URLS.global_sst_anomaly],
    });

    return [
      {
        key: "map-2m-temperature",
        scaleTicks: ["-60", "-50", "-40", "-30", "-20", "-10", "0", "10", "20", "30", "40", "50"],
        caption: language === "hu" ? "2 méteres léghőmérséklet" : "2 m air temperature",
        product: "GFS",
        baselineLabel: null,
        imageUrl: surfaceImageCandidates.imageUrl,
        fallbackImageUrls: surfaceImageCandidates.fallbackImageUrls,
        imageAlt: formatMapImageAlt(t.map2mTemperatureTitle, surfaceMapDisplayDateIso, language),
        dateIso: surfaceMapDisplayDateIso,
        freshness: surfaceFreshness,
      },
      {
        key: "map-2m-temperature-anomaly",
        scaleTicks: ["-32", "-24", "-18", "-14", "-10", "-6", "-3", "-1", "0", "1", "3", "6", "10", "14", "18", "24", "32"],
        caption: language === "hu" ? "2 méteres léghőmérséklet-anomália" : "2 m air temperature anomaly",
        product: "GFS",
        baselineLabel: language === "hu" ? "az 1991–2020-as átlaghoz képest" : "vs 1991–2020",
        imageUrl: surfaceAnomalyImageCandidates.imageUrl,
        fallbackImageUrls: surfaceAnomalyImageCandidates.fallbackImageUrls,
        imageAlt: formatMapImageAlt(t.map2mTemperatureAnomalyTitle, surfaceAnomalyMapDisplayDateIso, language),
        dateIso: surfaceAnomalyMapDisplayDateIso,
        freshness: surfaceAnomalyFreshness,
      },
      {
        key: "map-sst",
        scaleTicks: ["0", "5", "10", "15", "20", "25", "30", "35"],
        caption: language === "hu" ? "Tengerfelszíni hőmérséklet" : "Sea surface temperature",
        product: "OISST",
        baselineLabel: null,
        imageUrl: sstImageCandidates.imageUrl,
        fallbackImageUrls: sstImageCandidates.fallbackImageUrls,
        imageAlt: formatMapImageAlt(t.mapSstTitle, sstMapDisplayDateIso, language),
        dateIso: sstMapDisplayDateIso,
        freshness: sstFreshness,
      },
      {
        key: "map-sst-anomaly",
        scaleTicks: ["-9", "-7", "-5", "-4", "-3", "-2", "-1", "-0.5", "0", "0.5", "1", "2", "3", "4", "5", "7", "9"],
        caption: language === "hu" ? "Tengerfelszíni hőmérsékleti anomália" : "Sea surface temperature anomaly",
        product: "OISST",
        baselineLabel: language === "hu" ? "az 1991–2020-as átlaghoz képest" : "vs 1991–2020",
        imageUrl: sstAnomalyImageCandidates.imageUrl,
        fallbackImageUrls: sstAnomalyImageCandidates.fallbackImageUrls,
        imageAlt: formatMapImageAlt(t.mapSstAnomalyTitle, sstAnomalyMapDisplayDateIso, language),
        dateIso: sstAnomalyMapDisplayDateIso,
        freshness: sstAnomalyFreshness,
      },
    ];
  }, [snapshot.updatedAtIso, dataSource.maps, language, t]);

  const renderIndicatorPanel = (metric: ClimateMetricSeries) => {
    const dailyContext = dailyContextByKey.get(metric.key);
    if (!dailyContext) return null;
    const freshness = metricFreshnessBadge(metric, language, t);
    return (
      <DailyContextPanel
        key={metric.key}
        anchorId={`chart-${metric.key}`}
        title={metricTitle(metric, language)}
        subtitle={formatSourceShortName(metric.source.shortName, language)}
        data={dailyContext}
        unit={cardUnitLabel(metric.key, metric.unit, language)}
        axisUnit={LOW_RECORD_KEYS.has(metric.key) ? "M km²" : undefined}
        decimals={metric.decimals}
        language={language}
        monthLabels={monthlyLabels}
        compact={compact}
        dark={resolvedTheme === "dark"}
        ready={runtimeDataReady}
        latestDateLabel={formatDateLabel(metric.points[metric.points.length - 1]?.date ?? null, language)}
        anomaly={DAILY_CONTEXT_ANOMALY_KEYS.has(metric.key)}
        thresholds={metric.key === NINO34_SST_ANOMALY_KEY ? DAILY_NINO34_THRESHOLDS[language] : undefined}
        extraChip={metric.key === NINO34_SST_ANOMALY_KEY && dailyContext.latest ? ensoPhaseChip(dailyContext.latest.value, language) : null}
        freshnessLabel={freshness.label}
        freshnessTone={freshness.tone}
        expandLabel={t.chartFullscreenEnter}
        collapseLabel={t.chartFullscreenExit}
      />
    );
  };
  const renderTrendContextPanel = (metric: ClimateMetricSeries, overrides?: { title?: string; subtitle?: string }) => {
    const context = trendContextByKey.get(metric.key);
    if (!context) return null;
    const freshness = metricFreshnessBadge(metric, language, t);
    const unit = cardUnitLabel(metric.key, metric.unit, language);
    return (
      <TrendContextPanel
        key={metric.key}
        anchorId={`chart-${metric.key}`}
        title={overrides?.title ?? metricTitle(metric, language)}
        subtitle={overrides?.subtitle ?? formatSourceShortName(metric.source.shortName, language)}
        data={context.data}
        variant={context.variant}
        domain={metricChartDomain(metric.key)}
        unit={unit}
        axisUnit={unit.replace(/^× /, "")}
        decimals={metric.decimals}
        language={language}
        compact={compact}
        dark={resolvedTheme === "dark"}
        ready={runtimeDataReady}
        baseline={
          context.variant === "imbalance"
            ? { label: "2001–2010", mean: meanBetweenYears(context.data, 2001, 2010) }
            : undefined
        }
        freshnessLabel={freshness.label}
        freshnessTone={freshness.tone}
        expandLabel={t.chartFullscreenEnter}
        collapseLabel={t.chartFullscreenExit}
      />
    );
  };

  const renderIndicatorSubsection = (
    key: IndicatorSubsectionKey,
    title: string,
    note: string,
    content: ReactNode
  ) => {
    const topic = indicatorTopics.find((entry) => entry.key === indicatorTopic);
    if (!topic?.sections.includes(key)) return null;
    return (
      <section className="ov-pane ov-section" key={key} id={`section-${key}`} data-toc-anchor="">
        {/* A topic's only section can carry the topic's own name, which is already the page's title. */}
        {title === topic[language] ? null : <h2>{title}</h2>}
        <p className="ov-section-note">{note}</p>
        {content}
      </section>
    );
  };

  const forcingGasMetrics = useMemo(() => snapshot.forcing.filter((metric) => forcingGasLabel(metric.key) != null), [snapshot.forcing]);
  const forcingOtherMetrics = useMemo(() => snapshot.forcing.filter((metric) => forcingGasLabel(metric.key) == null), [snapshot.forcing]);
  const renderForcingPanel = (metric: ClimateMetricSeries) => {
    const context = forcingContextByKey.get(metric.key);
    if (!context) return null;
    const freshness = metricFreshnessBadge(metric, language, t);
    // The AGGI is a ratio to 1990, so it has no unit to show.
    const unit = metric.key === "atmospheric_aggi" ? "" : metric.unit;
    return (
      <TrendContextPanel
        key={metric.key}
        anchorId={`chart-${metric.key}`}
        title={metricTitle(metric, language)}
        subtitle={formatSourceShortName(metric.source.shortName, language)}
        data={context.data}
        variant={context.variant}
        domain="forcing"
        unit={unit}
        decimals={metric.decimals}
        language={language}
        compact={compact}
        dark={resolvedTheme === "dark"}
        ready={runtimeDataReady}
        preindustrial={PREINDUSTRIAL_LEVELS[metric.key]}
        freshnessLabel={freshness.label}
        freshnessTone={freshness.tone}
        expandLabel={t.chartFullscreenEnter}
        collapseLabel={t.chartFullscreenExit}
      />
    );
  };

  const sourceModeLabel =
    snapshot.sourceMode === "live"
      ? t.sourceLive
      : snapshot.sourceMode === "mixed"
        ? t.sourceMixed
        : t.sourceBundled;
  const sourceModeNote =
    snapshot.sourceMode === "live"
      ? t.sourceLiveNote
      : snapshot.sourceMode === "mixed"
        ? t.sourceMixedNote
        : t.sourceBundledNote;
  const footerWarnings = useMemo(
    () => uniqueNonEmptyStrings([...snapshot.warnings, ...(dataSource.mapWarnings ?? [])]),
    [snapshot.warnings, dataSource.mapWarnings]
  );
  const ensoOutlookFreshness = ensoFreshnessBadge(ensoOutlook, language, t);
  const dailyGlobalMeanAnomalyFreshness = dailyGlobalMeanAnomalyMetric
    ? metricFreshnessBadge(dailyGlobalMeanAnomalyMetric, language, t)
    : null;
  const currentYear = new Date().getFullYear();
  const warmingEstimateHeading =
    language === "hu" ? `${currentYear}: ${t.warmingEstimateTitle}` : `${currentYear} ${t.warmingEstimateTitle}`;
  const projectionSupportSource = ensoOutlook?.sourceLabel ?? dailyGlobalMeanAnomalyMetric?.source.shortName ?? null;
  const projectionSupportLabel = projectionSupportSource ? formatSourceShortName(projectionSupportSource, language) : null;
  const yearEndVerdictLabel = yearEndOutlook
    ? yearEndOutlook.verdict === "likely"
      ? language === "hu" ? "Valószínű" : "Likely"
      : yearEndOutlook.verdict === "unlikely"
        ? language === "hu" ? "Nem valószínű" : "Unlikely"
        : language === "hu" ? "Szoros verseny" : "Too close to call"
    : "";
  const nextThemeMode: ThemeMode = themeMode === "light" ? "dark" : themeMode === "dark" ? "system" : "light";
  const themeModeLabel = (mode: ThemeMode) => (mode === "light" ? t.themeLight : mode === "dark" ? t.themeDark : t.themeSystem);
  const setDashboardView = (view: DashboardView) => {
    resetScrollForView(view);
    setActiveView(view);
    setMobileMenuOpen(false);
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", `#${view}`);
    }
  };
  /** Which maps are shown as a globe. Kept here, so that it lasts while other pages are open. */
  const [mapGlobes, setMapGlobes] = useState<Record<MapLayer, boolean>>({ air: false, ocean: false });
  /** What to scroll to on the page being opened. */
  const pendingTarget = useRef<string | null>(null);
  const openMaps = (layer: MapLayer) => {
    if (layer !== "air") pendingTarget.current = MAP_PANES[layer];
    setDashboardView("maps");
  };
  /** Open a chart on the Climate system page (from the Sources page). */
  const openChart = (topic: string, chartId: string) => {
    pendingTarget.current = chartId;
    openClimateSystemTopic(topic);
  };
  useEffect(() => {
    const id = pendingTarget.current;
    pendingTarget.current = null;
    if (!id) return;
    // Instant, then corrected once everything above have taken their final height.
    const scroll = () => document.getElementById(id)?.scrollIntoView({ block: "start" });
    scroll();
    const timers = [300, 900].map((delay) => window.setTimeout(scroll, delay));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [activeView]);
  /** Open a Climate system topic (from the Overview's links, for example). */
  const openClimateSystemTopic = (topic: string) => {
    setIndicatorTopic(topic);
    setDashboardView("climate-system");
  };
  const navItems: Array<{ view: DashboardView; label: string; icon: ToolkitIconName; available: boolean }> = [
    { view: "overview", label: t.navOverview, icon: "home", available: true },
    { view: "climate-system", label: t.navIndicators, icon: "bars", available: true },
    { view: "energy-system", label: t.navEnergySystem, icon: "bolt", available: true },
    { view: "maps", label: t.mapsSectionTitle, icon: "map", available: true },
    { view: "projections", label: t.projectionsTitle, icon: "trend", available: true },
    { view: "sources", label: t.sourceCardsTitle, icon: "reports", available: true },
  ];
  const navGroups: Array<{ key: string; label: string; views: DashboardView[] }> = [
    { key: "monitor", label: t.navGroupMonitor, views: ["overview", "climate-system", "energy-system"] },
    { key: "explore", label: t.navGroupExplore, views: ["maps", "projections"] },
    { key: "system", label: t.navGroupSystem, views: ["sources"] },
  ];
  const pageTitle =
    activeView === "overview"
      ? t.overviewTitle
      : activeView === "climate-system"
        ? t.climateIndicatorsTitle
        : activeView === "energy-system"
          ? t.navEnergySystem
          : activeView === "maps"
          ? t.mapsSectionTitle
          : activeView === "projections"
            ? t.projectionsTitle
            : t.sourceCardsTitle;
  const formatMetricDelta = (metric: ClimateMetricSeries) => {
    const latestIndex = metric.points.length - 1;
    if (latestIndex <= 0) return null;
    const latest = metric.points[latestIndex];
    const previous = metric.points[latestIndex - 1];
    const delta = latest.value - previous.value;
    if (!Number.isFinite(delta) || Math.abs(delta) < Number.EPSILON) return null;
    const sign = delta > 0 ? "+" : "";
    return {
      direction: delta > 0 ? "up" : "down",
      label: `${sign}${formatNumericValue(delta, metric.decimals, language, t.valueUnavailable)} ${cardUnitLabel(metric.key, metric.unit, language)} ${t.deltaSincePrevious}`,
    };
  };
  const renderLoadingValue = (className = "value-loading-skeleton") => (
    <span className={className} role="status" aria-live="polite">
      <span className="visually-hidden">{t.valuesLoading}</span>
    </span>
  );
  const renderPrimaryValue = (value: string, className?: string) =>
    runtimeDataReady ? value : renderLoadingValue(className);
  const sparklineReadout = (metric: ClimateMetricSeries, label = metricTitle(metric, language)): SparklineReadout => ({
    label: `${label}. ${language === "hu" ? "A nyílbillentyűkkel léptethető" : "Use arrow keys to explore"}`,
    formatValue: (value) =>
      `${value > 0 && metric.key.includes("anomaly") ? "+" : ""}${formatNumericValue(value, metric.decimals, language, t.valueUnavailable)} ${cardUnitLabel(metric.key, metric.unit, language)}`,
    formatDate: (dateIso) => formatDateLabel(dateIso, language),
    previousYearLabel: language === "hu" ? "Egy évvel korábban" : "A year earlier",
  });
  const ensoOverviewRows = [
    ensoOutlook?.nextThreeMonths
      ? {
          key: "next-three-months",
          horizon: t.ensoNextThreeMonths,
          window: ensoOutlook.nextThreeMonths,
        }
      : null,
    ensoOutlook?.nextSixMonths
      ? {
          key: "next-six-months",
          horizon: t.ensoNextSixMonths,
          window: ensoOutlook.nextSixMonths,
        }
      : null,
  ].filter((row): row is NonNullable<typeof row> => row != null);
  const ensoOverviewCondition =
    ensoOutlook?.nextThreeMonths?.condition ?? ensoOutlook?.nextSixMonths?.condition ?? "neutral";
  // Memoized: they feed the Climate system contents list, which must stay stable between renders.
  const dailyNino34Line = useMemo(
    () => regionalTemperatureLines.find(({ metric }) => metric.key === "daily_nino34_sea_surface_temperature") ?? null,
    [regionalTemperatureLines]
  );
  const dailyNino34AnomalyLine = useMemo(
    () => indicatorLines.find(({ metric }) => metric.key === NINO34_SST_ANOMALY_KEY) ?? null,
    [indicatorLines]
  );
  const ensoIndexMetrics = useMemo(() => variabilityMetrics.filter((metric) => ENSO_INDEX_KEYS.has(metric.key)), [variabilityMetrics]);
  const circulationIndexMetrics = useMemo(
    () => variabilityMetrics.filter((metric) => !ENSO_INDEX_KEYS.has(metric.key)),
    [variabilityMetrics]
  );
  const ensoOutlookWindow = ensoOutlook?.nextThreeMonths ?? ensoOutlook?.nextSixMonths ?? null;
  // Titles and notes of the Climate system sections that came from the former
  // Forcing and Variability pages, shared by the page and its navigation.
  const climateSystemSectionCopy = useMemo(
    () =>
      language === "hu"
        ? {
            forcingGases: {
              title: "Üvegházhatású gázok",
              note: "A három legfontosabb, hosszú légköri élettartamú üvegházhatású gáz koncentrációja a NOAA globális mérőhálózatának adatai alapján.",
            },
            forcingCombined: {
              title: "Összesített hatás és a Nap",
              note: "Az éves üvegházhatásúgáz-index az összes gáz együttes melegítő hatását az 1990-es szinthez viszonyítja; a beérkező napsugárzás természetes ingadozása ehhez képest csekély.",
            },
            enso: {
              title: "El Niño–déli oszcilláció",
              note: "Az ENSO az évről évre jelentkező globális hőmérséklet-ingadozás legfőbb forrása. A napi Niño 3.4 tengerfelszíni hőmérséklet a legfrissebb óceáni állapotot, alatta az 1991–2020-as átlaghoz mért napi anomáliája mutatja (ez a teljes trópusi óceán melegedését is tartalmazza), a RONI a trópusi átlaghoz mért háromhavi anomáliát, amellyel a NOAA CPC az ENSO-t minősíti, az SOI pedig a légkör válaszát; az IRI előrejelzése a következő évszakok valószínűségeit adja meg.",
            },
            circulation: {
              title: "Légköri cirkulációs mintázatok",
              note: "Az északi félteke időjárását alakító légnyomási mintázatok. Pozitív és negatív fázisuk a futóáramlás helyzetét, a téli hidegbetöréseket és a ciklonok útvonalát befolyásolja.",
            },
          }
        : {
            forcingGases: {
              title: "Greenhouse gases",
              note: "Atmospheric concentrations of the three most important long-lived greenhouse gases from NOAA's global monitoring network.",
            },
            forcingCombined: {
              title: "Combined effect and the Sun",
              note: "The annual greenhouse gas index measures the combined heating effect of all gases against 1990; natural swings in incoming solar energy are small by comparison.",
            },
            enso: {
              title: "El Niño–Southern Oscillation",
              note: "ENSO is the largest source of year-to-year swings in global temperature. Daily Niño 3.4 sea surface temperature shows the latest ocean state, with its daily anomaly against the fixed 1991-2020 baseline below it (which also carries the warming of the whole tropical ocean), RONI the three-month anomaly relative to the tropical mean that NOAA CPC classifies ENSO with, and SOI the atmospheric response; the IRI outlook gives probabilities for the coming seasons.",
            },
            circulation: {
              title: "Atmospheric circulation modes",
              note: "Pressure patterns that steer Northern Hemisphere weather. Their positive and negative phases shift the jet stream, winter cold outbreaks and storm tracks.",
            },
          },
    [language]
  );
  // Indicators navigation: one contents list (topics → sections → charts with
  // their latest values) for the desktop side rail and the mobile jump sheet.
  // It mirrors exactly what the page renders below.
  const indicatorNavTopics = useMemo<IndicatorNavTopic[]>(() => {
    const navValue = (value: number | null | undefined, decimals: number, unit: string, signed = false) => {
      if (value == null || !Number.isFinite(value)) return undefined;
      const formatted = formatNumericValue(value, decimals, language, "").replace(/^-/, "−");
      return `${signed && value > 0 ? "+" : ""}${formatted}${unit ? ` ${unit}` : ""}`;
    };
    const signedKeys = new Set<string>([...DAILY_CONTEXT_ANOMALY_KEYS, ...ICE_SHEET_AND_GLACIER_KEYS, EARTH_ENERGY_IMBALANCE_KEY]);
    const metricChart = (metric: ClimateMetricSeries) => ({
      id: `chart-${metric.key}`,
      title: metricTitle(metric, language),
      value: navValue(
        metric.latestValue,
        metric.decimals,
        LOW_RECORD_KEYS.has(metric.key) ? "M km²" : cardUnitLabel(metric.key, metric.unit, language),
        signedKeys.has(metric.key) && !ICE_SHEET_LOSS_KEYS.has(metric.key)
      ),
      record: dailyContextByKey.get(metric.key)?.latestRank?.rank === 1,
    });
    // Forcing records carry their own unit (the AGGI none); variability indices are signed, RONI in °C.
    const plainChart = (metric: ClimateMetricSeries) => ({
      id: `chart-${metric.key}`,
      title: metricTitle(metric, language),
      value: navValue(metric.latestValue, metric.decimals, metric.key === "atmospheric_aggi" ? "" : metric.unit),
    });
    const indexChart = (metric: ClimateMetricSeries) => ({
      id: `chart-${metric.key}`,
      title: metricTitle(metric, language),
      value: navValue(metric.latestValue, metric.decimals, metric.key === "nino34_index" ? "°C" : "", true),
    });
    const anomalyCharts = [
      ...anomalyTemperatureLines.map(({ metric }) => metricChart(metric)),
      ...(dailyGlobalMeanAnomalyMetric && dailyWarmingContext
        ? [
            {
              id: "chart-daily-global-mean-anomaly",
              title: t.dailyGlobalTemperatureAnomalyTitle,
              value: navValue(dailyWarmingContext.rawSeries?.[dailyWarmingContext.rawSeries.length - 1]?.[1], dailyGlobalMeanAnomalyMetric.decimals, "°C", true),
            },
          ]
        : []),
      ...(dailyGlobalMeanAnomalyMetric && annualWarmingContext
        ? [
            {
              id: "chart-annual-global-mean-anomaly",
              title: t.annualGlobalTemperatureAnomalyTitle,
              value: navValue(annualWarmingContext.latest.value, dailyGlobalMeanAnomalyMetric.decimals, "°C", true),
            },
          ]
        : []),
    ];
    const sectionCharts: Record<IndicatorSubsectionKey, { title: string; charts: IndicatorNavTopic["sections"][number]["charts"] }> = {
      globalTemperatures: { title: t.globalTemperaturesSectionTitle, charts: globalTemperatureLines.map(({ metric }) => metricChart(metric)) },
      temperatureAnomalies: { title: t.temperatureAnomalySectionTitle, charts: anomalyCharts },
      regionalTemperatures: { title: t.regionalTemperaturesSectionTitle, charts: regionalTemperatureLines.map(({ metric }) => metricChart(metric)) },
      regionalTemperatureAnomalies: {
        title: t.regionalTemperatureAnomaliesSectionTitle,
        charts: regionalTemperatureAnomalyLines.map(({ metric }) => metricChart(metric)),
      },
      oceans: { title: t.oceansSectionTitle, charts: oceanMetrics.map(metricChart) },
      earthEnergyImbalance: {
        title: t.earthEnergyImbalanceSectionTitle,
        charts:
          earthEnergyImbalanceMetric && earthEnergyImbalanceTrendPoints.length
            ? [
                {
                  id: `chart-${earthEnergyImbalanceMetric.key}`,
                  title: t.earthEnergyImbalanceTitle,
                  value: navValue(earthEnergyImbalanceLatestMean, 2, "W/m²", true),
                },
              ]
            : [],
      },
      seaIce: { title: t.seaIceSectionTitle, charts: seaIceIndicatorLines.map(({ metric }) => metricChart(metric)) },
      snowCover: { title: t.snowCoverSectionTitle, charts: snowCoverIndicatorLines.map(({ metric }) => metricChart(metric)) },
      iceSheetsAndGlaciers: { title: t.iceSheetsAndGlaciersSectionTitle, charts: iceSheetAndGlacierMetrics.map(metricChart) },
      forcingGases: { title: climateSystemSectionCopy.forcingGases.title, charts: forcingGasMetrics.map(plainChart) },
      forcingCombined: { title: climateSystemSectionCopy.forcingCombined.title, charts: forcingOtherMetrics.map(plainChart) },
      enso: {
        title: climateSystemSectionCopy.enso.title,
        charts: [
          ...(ensoOutlookWindow
            ? [
                {
                  id: "chart-enso-outlook",
                  title: t.ensoOutlookTitle,
                  value:
                    ensoOutlookWindow.probability != null
                      ? `${ensoOutlookWindow.probability}% ${formatEnsoConditionLabel(ensoOutlookWindow.condition, t)}`
                      : undefined,
                },
              ]
            : []),
          ...(dailyNino34Line ? [metricChart(dailyNino34Line.metric)] : []),
          ...(dailyNino34AnomalyLine ? [metricChart(dailyNino34AnomalyLine.metric)] : []),
          ...ensoIndexMetrics.map(indexChart),
        ],
      },
      circulation: { title: climateSystemSectionCopy.circulation.title, charts: circulationIndexMetrics.map(indexChart) },
    };
    return indicatorTopics.map((topic) => ({
      key: topic.key,
      label: language === "hu" ? topic.hu : topic.en,
      group: (() => {
        const group = climateSystemGroups.find((entry) => entry.key === topic.group);
        return group ? (language === "hu" ? group.hu : group.en) : undefined;
      })(),
      sections: topic.sections
        .map((key) => ({ id: `section-${key}`, ...sectionCharts[key as IndicatorSubsectionKey] }))
        .filter((section) => section.charts.length > 0),
    }));
    // indicatorTopics is a constant list rebuilt each render; its content only changes with language.
  }, [
    language,
    t,
    dailyContextByKey,
    globalTemperatureLines,
    anomalyTemperatureLines,
    regionalTemperatureLines,
    regionalTemperatureAnomalyLines,
    oceanMetrics,
    seaIceIndicatorLines,
    snowCoverIndicatorLines,
    iceSheetAndGlacierMetrics,
    dailyGlobalMeanAnomalyMetric,
    dailyWarmingContext,
    annualWarmingContext,
    earthEnergyImbalanceMetric,
    earthEnergyImbalanceTrendPoints,
    earthEnergyImbalanceLatestMean,
    forcingGasMetrics,
    forcingOtherMetrics,
    ensoOutlookWindow,
    dailyNino34Line,
    dailyNino34AnomalyLine,
    ensoIndexMetrics,
    circulationIndexMetrics,
    climateSystemSectionCopy,
  ]);
  const indicatorNavTopic = indicatorNavTopics.find((topic) => topic.key === indicatorTopic);
  const indicatorScrollSpy = useIndicatorScrollSpy(indicatorNavTopic);
  const indicatorRecords = recordCharts(indicatorNavTopic);
  const jumpToIndicator = useIndicatorJump(indicatorTopic, setIndicatorTopic);
  // Choosing a topic while scrolled into the page starts the new topic at its
  // top, once it has rendered (its height differs from the old topic's).
  const selectIndicatorTopic = (key: string) => {
    const section = document.getElementById("climate-system");
    if (section && section.getBoundingClientRect().top < 0) jumpToIndicator(key, "climate-system");
    else setIndicatorTopic(key);
  };
  const indicatorNavProps = {
    topics: indicatorNavTopics,
    activeTopic: indicatorTopic,
    active: indicatorScrollSpy,
    ready: runtimeDataReady,
    language,
    onSelectTopic: selectIndicatorTopic,
    onJump: jumpToIndicator,
  };
  const ensoConditionTone = (condition: EnsoCondition) =>
    condition === "el_nino" ? "warm" : condition === "la_nina" ? "cool" : "neutral";
  const variabilityIndexPhase = (metric: ClimateMetricSeries): { tone: "warm" | "cool" | "neutral"; label: string } => {
    const value = metric.latestValue;
    if (value == null || !Number.isFinite(value) || Math.abs(value) < 0.5) {
      return {
        tone: "neutral",
        label: metric.key === "nino34_index" ? t.ensoConditionNeutral : language === "hu" ? "Közel semleges" : "Near neutral",
      };
    }
    if (metric.key === "nino34_index") {
      return value > 0 ? { tone: "warm", label: t.ensoConditionElNino } : { tone: "cool", label: t.ensoConditionLaNina };
    }
    if (metric.key === "soi_index") {
      return value < 0
        ? { tone: "warm", label: language === "hu" ? "El Niño felé hajló" : "El Niño-leaning" }
        : { tone: "cool", label: language === "hu" ? "La Niña felé hajló" : "La Niña-leaning" };
    }
    return value > 0
      ? { tone: "warm", label: language === "hu" ? "Pozitív fázis" : "Positive phase" }
      : { tone: "cool", label: language === "hu" ? "Negatív fázis" : "Negative phase" };
  };
  const variabilitySignLabels = (key: ClimateMetricSeries["key"]): { warm: string; cool: string } => {
    if (key === "nino34_index") return { warm: t.ensoConditionElNino, cool: t.ensoConditionLaNina };
    if (key === "soi_index") {
      return language === "hu"
        ? { warm: "Negatív (El Niño felé)", cool: "Pozitív (La Niña felé)" }
        : { warm: "Negative (El Niño-like)", cool: "Positive (La Niña-like)" };
    }
    return language === "hu" ? { warm: "Pozitív fázis", cool: "Negatív fázis" } : { warm: "Positive phase", cool: "Negative phase" };
  };
  const renderVariabilityPanel = ({ metric, subtitle, data }: (typeof variabilityChartPanels)[number]) => {
    const freshness = metricFreshnessBadge(metric, language, t);
    const isOni = metric.key === "nino34_index";
    const signLabels = variabilitySignLabels(metric.key);
    return (
      <TrendContextPanel
        key={metric.key}
        anchorId={`chart-${metric.key}`}
        title={metricTitle(metric, language)}
        subtitle={subtitle}
        data={data}
        variant="index"
        domain="temperature"
        unit={isOni ? "°C" : ""}
        decimals={metric.decimals}
        language={language}
        compact={compact}
        dark={resolvedTheme === "dark"}
        ready={runtimeDataReady}
        index={{
          invert: metric.key === "soi_index",
          warmLabel: signLabels.warm,
          coolLabel: signLabels.cool,
          phase: { text: variabilityIndexPhase(metric).label, tone: variabilityIndexPhase(metric).tone },
          thresholds: isOni ? NINO34_THRESHOLDS[language] : undefined,
        }}
        freshnessLabel={freshness.label}
        freshnessTone={freshness.tone}
        expandLabel={t.chartFullscreenEnter}
        collapseLabel={t.chartFullscreenExit}
      />
    );
  };
  const ensoSeasons = ensoOutlook?.seasons ?? [];
  const oniMetric = variabilityMetrics.find((metric) => metric.key === "nino34_index") ?? null;
  const ensoStrength = ensoOverviewCondition === "neutral" ? null : ensoStrengthLabel(oniMetric?.latestValue ?? null, language);
  const nino34AnomalyMetric = dailyNino34AnomalyLine?.metric ?? null;
  // "El Niño holds through Mar–May 2027. ENSO-neutral becomes most likely by Apr–Jun 2027 (61%)."
  const ensoSeasonInsight = (() => {
    if (!ensoSeasons.length) return null;
    const lead = dominantEnsoCondition(ensoSeasons[0]);
    const changeIndex = ensoSeasons.findIndex((season) => dominantEnsoCondition(season).condition !== lead.condition);
    const leadName = formatEnsoConditionLabel(lead.condition, t);
    if (changeIndex < 0) {
      const last = formatEnsoSeasonRange(ensoSeasons[ensoSeasons.length - 1], language, true);
      return language === "hu"
        ? { lead: `${leadName} marad a legvalószínűbb az előrejelzés végéig (${last}).`, change: null }
        : { lead: `${leadName} stays most likely through ${last}.`, change: null };
    }
    const next = dominantEnsoCondition(ensoSeasons[changeIndex]);
    const nextName = formatEnsoConditionLabel(next.condition, t);
    const holdsUntil = changeIndex > 0 ? formatEnsoSeasonRange(ensoSeasons[changeIndex - 1], language, true) : null;
    const changeAt = formatEnsoSeasonRange(ensoSeasons[changeIndex], language, true);
    return language === "hu"
      ? {
          lead: holdsUntil ? `${leadName} a legvalószínűbb eddig: ${holdsUntil}.` : null,
          change: `Utána ${nextName} a legvalószínűbb: ${changeAt} (${next.probability}%).`,
        }
      : {
          lead: holdsUntil ? `${leadName} holds through ${holdsUntil}.` : null,
          change: `${nextName} becomes most likely by ${changeAt} (${next.probability}%).`,
        };
  })();
  // The summary is regenerated with each daily data update; older than that means the update stalled.
  const aiSummaryFreshnessTone = (generatedAtIso: string): FreshnessTone => {
    const ageDays = utcDayAge(extractIsoDate(generatedAtIso));
    return ageDays == null || ageDays > 7 ? "stale" : ageDays > 2 ? "warning" : "fresh";
  };
  const overviewStamp = (dateIso: string | null, freshness: { label: string; tone: FreshnessTone } | null): OverviewStamp | null =>
    dateIso
      ? {
          text: formatDateLabel(dateIso, language),
          tone: freshness?.tone ?? "fresh",
          warning: !freshness || freshness.tone === "fresh" ? null : freshness.tone === "stale" ? t.freshnessStale : t.freshnessLagging,
        }
      : null;
  const overviewReading = (metric: ClimateMetricSeries, topic: string, title = metricTitle(metric, language), subtitle = ""): OverviewReading => ({
    metric,
    title,
    subtitle,
    value: formatMetricValue(metric, language, t.valueUnavailable),
    unit: cardUnitLabel(metric.key, metric.unit, language),
    stamp: overviewStamp(metric.latestDate, metricFreshnessBadge(metric, language, t)) ?? { text: t.valueUnavailable, tone: "stale", warning: null },
    delta: formatMetricDelta(metric)?.label ?? null,
    topic,
  });
  const overviewMap = (key: string): OverviewMap | undefined => {
    const card = mapCards.find((candidate) => candidate.key === key);
    return card
      ? {
          urls: [card.imageUrl, ...card.fallbackImageUrls],
          alt: card.imageAlt,
          caption: card.caption,
          baseline: card.baselineLabel,
          product: card.product,
          scaleTicks: card.scaleTicks,
          stamp: overviewStamp(card.dateIso, card.freshness),
        }
      : undefined;
  };
  const vital = (key: ClimateMetricSeries["key"], topic: string, title: string, subtitle: string): OverviewReading[] => {
    const metric = metricByKey.get(key);
    return metric ? [overviewReading(metric, topic, title, subtitle)] : [];
  };
  const nino34Context = dailyContextByKey.get(NINO34_SST_ANOMALY_KEY);
  const summaryDateIso = extractIsoDate(dataSource.aiSummary?.generatedAtIso);
  const overviewData: OverviewData = {
    headline: dailyGlobalMeanAnomalyMetric
      ? overviewReading(dailyGlobalMeanAnomalyMetric, "temperature", t.overviewDailyGlobalTemperatureAnomalyTitle, t.overviewPreindustrialSubtitle)
      : null,
    isRecord: dailyGlobalMeanAnomalyMetric != null && latestRecordHighPoint(dailyGlobalMeanAnomalyMetric) != null,
    summary: {
      title: t.aiSummaryTitle,
      items: aiOverviewItems,
      stamp:
        dataSource.aiSummary && summaryDateIso
          ? overviewStamp(summaryDateIso, { label: "", tone: aiSummaryFreshnessTone(dataSource.aiSummary.generatedAtIso) })
          : null,
      source: dataSource.aiSummary?.source ?? null,
    },
    maps: { air: overviewMap("map-2m-temperature-anomaly"), ocean: overviewMap("map-sst-anomaly") },
    regions: OVERVIEW_REGION_KEYS.flatMap((key) => {
      const metric = metricByKey.get(key);
      return metric ? [overviewReading(metric, "regions")] : [];
    }),
    vitals: [
      ...vital("global_surface_temperature_anomaly", "temperature", t.overviewSurfaceAnomalyTitle, t.overviewClimatologySubtitle),
      ...vital("global_sea_surface_temperature_anomaly", "temperature", t.overviewSstAnomalyTitle, t.overviewClimatologySubtitle),
      ...vital("arctic_sea_ice_extent", "ice", t.overviewArcticSeaIceTitle, language === "hu" ? "Abszolút kiterjedés" : "Absolute extent"),
      ...vital("atmospheric_co2", "forcing", t.overviewCo2Title.replace("CO2", "CO₂"), t.overviewAtmosphericSubtitle),
    ],
    nino:
      nino34AnomalyMetric && nino34Context
        ? {
            reading: overviewReading(nino34AnomalyMetric, "enso", undefined, formatSourceShortName(nino34AnomalyMetric.source.shortName, language)),
            context: nino34Context,
            note: ensoPhaseChip(nino34AnomalyMetric.latestValue ?? 0, language).text,
          }
        : null,
    enso: {
      title: language === "hu" ? "El Niño és La Niña" : "El Niño & La Niña",
      condition: formatEnsoConditionLabel(ensoOverviewCondition, t),
      strength: ensoStrength,
      // Without CPC's season table (an older dataset, or a prose fallback source), state the two windows instead.
      facts: ensoSeasons.length
        ? [ensoSeasonInsight?.lead, ensoSeasonInsight?.change].filter((fact): fact is string => Boolean(fact))
        : ensoOverviewRows.map(
            (row) => `${row.horizon}: ${formatEnsoConditionLabel(row.window.condition, t)}${row.window.probability == null ? "" : ` (${row.window.probability}%)`}.`
          ),
      source: [
        ensoOutlook?.sourceLabel,
        ensoOutlook?.issuedDate ? `${language === "hu" ? "kiadva" : "issued"} ${formatDateLabel(ensoOutlook.issuedDate, language)}` : null,
      ].filter(Boolean).join(", "),
      seasons: ensoSeasons,
      seasonLabel: (season, withYear) => formatEnsoSeasonRange(season, language, withYear),
      conditionLabel: { el_nino: t.ensoConditionElNino, neutral: t.ensoConditionNeutral, la_nina: t.ensoConditionLaNina },
    },
    yearEnd:
      projectedAnnualGlobalMeanAnomaly && yearEndOutlook
        ? {
            ...yearEndOutlook,
            projected: projectedAnnualGlobalMeanAnomaly.value,
            totalDays: daysInYear(yearEndOutlook.year),
            chanceAboveOnePointFive: formatChancePercent(projectedAnnualGlobalMeanAnomaly.probabilityAboveOnePointFive, language),
            verdict: yearEndVerdictLabel,
            heading: `${warmingEstimateHeading} (${t.projectionExperimentalLabel.toLowerCase()})`,
          }
        : null,
    century: pathwaysData
      ? {
          title: t.longRangeTemperatureHorizonTitle,
          subtitle: t.longRangeTemperatureTrendSubtitle,
          pathways: pathwaysData,
          partialLatest: annualGlobalMeanAnomalyIsYtd,
          longTerm: longTermWarming ? { value: longTermWarming.value, through: formatDateLabel(longTermWarming.date, language) } : null,
        }
      : null,
    footer: {
      credit: t.footerCredit,
      mode: sourceModeLabel,
      updated: `${t.dataUpdatedLabel}: ${formatDateLabel(extractIsoDate(snapshot.updatedAtIso), language)}`,
    },
  };

  // Sources page: every series with its schedule, its charts and any warning about it, one row per feed.
  const allSeries = [...snapshot.indicators, ...snapshot.forcing];
  const warningCandidates = allSeries.map(({ key, titleEn, source }) => ({ key, titleEn, shortName: source.shortName }));
  const seriesOfWarning = (warning: string) => warningSeries(warning, warningCandidates);
  const sourceEntry = (
    entry: Pick<SourceEntry, "key" | "url" | "title" | "provider" | "charts"> & { section: DataSourceSection; dateIso: string | null; policy: FreshnessPolicy }
  ): SourceEntry => {
    const { dateIso, policy, ...rest } = entry;
    const ageDays = utcDayAge(dateIso);
    return {
      ...rest,
      sectionTitle: dataSourceSectionTitle(entry.section, t),
      cadence: cadenceLabel(policy.cadence, t),
      date: dateIso ? formatDateLabel(dateIso, language) : null,
      ageDays,
      warningDays: policy.warningDays,
      staleDays: policy.staleDays,
      tone: freshnessTone(ageDays, policy),
      warnings: footerWarnings.filter((warning) => seriesOfWarning(warning) === entry.key),
    };
  };
  // A chart can sit under two topics; the first one is enough here.
  const chartsOf = (ids: string[]): SourceChart[] =>
    ids.flatMap((id) => {
      for (const topic of indicatorNavTopics) {
        const chart = topic.sections.flatMap((section) => section.charts).find((candidate) => candidate.id === id);
        if (chart) return [{ key: id, label: chart.title, open: () => openChart(topic.key, id) }];
      }
      return [];
    });
  const mapSource = (mapKey: ClimateMapKey, title: string, shownOn: { label: string; open: () => void }): SourceEntry[] => {
    const map = dataSource.maps?.[mapKey];
    return map?.sourceUrl
      ? [
          sourceEntry({
            key: mapKey,
            url: map.sourceUrl,
            title,
            provider: "Climate Reanalyzer",
            section: "maps",
            dateIso: map.date ?? null,
            policy: MAP_FRESHNESS,
            charts: [{ key: mapKey, ...shownOn }],
          }),
        ]
      : [];
  };
  /** The Overview's globe shows the difference from normal. */
  const onOverview = { label: t.navOverview, open: () => setDashboardView("overview") };
  const sourceOrder: DataSourceSection[] = ["temperature", "ocean", "ice", "forcing", "maps", "outlook"];
  const sourceEntries =
    activeView === "sources"
      ? groupByFeed([
          ...allSeries.map((metric) =>
            sourceEntry({
              key: metric.key,
              url: metric.source.url,
              title: metricTitle(metric, language),
              provider: formatSourceShortName(metric.source.shortName, language),
              section: sourceSectionForMetric(metric.key),
              dateIso: metric.latestDate,
              policy: freshnessPolicyForMetric(metric.key),
              charts:
                metric.key === DAILY_GLOBAL_MEAN_ANOMALY_KEY
                  ? [
                      ...chartsOf(["chart-daily-global-mean-anomaly", "chart-annual-global-mean-anomaly"]),
                      { key: "overview", label: t.navOverview, open: () => setDashboardView("overview") },
                      { key: "projections", label: t.projectionsTitle, open: () => setDashboardView("projections") },
                    ]
                  : chartsOf([`chart-${metric.key}`]),
            })
          ),
          ...(dataSource.ensoOutlook?.sourceUrl
            ? [
                sourceEntry({
                  key: "enso_outlook",
                  url: dataSource.ensoOutlook.sourceUrl,
                  title: t.ensoOutlookTitle,
                  provider: dataSource.ensoOutlook.sourceLabel || "NOAA CPC",
                  section: "outlook",
                  dateIso: dataSource.ensoOutlook.issuedDate ?? null,
                  policy: ENSO_FRESHNESS,
                  charts: chartsOf(["chart-enso-outlook"]),
                }),
              ]
            : []),
          ...mapSource("global_2m_temperature", t.map2mTemperatureTitle, { label: t.mapsSectionTitle, open: () => openMaps("air") }),
          ...mapSource("global_2m_temperature_anomaly", t.map2mTemperatureAnomalyTitle, onOverview),
          ...mapSource("global_sst", t.mapSstTitle, { label: t.mapsSectionTitle, open: () => openMaps("ocean") }),
          ...mapSource("global_sst_anomaly", t.mapSstAnomalyTitle, onOverview),
        ]).sort((a, b) => sourceOrder.indexOf(a.section as DataSourceSection) - sourceOrder.indexOf(b.section as DataSourceSection))
      : [];
  return (
    <div className="app-frame observatory" data-view={activeView}>
      <a className="skip-link" href="#main-content" onClick={(event) => {event.preventDefault(); document.getElementById("main-content")?.focus();}}>{language === "hu" ? "Ugrás a tartalomra" : "Skip to content"}</a>
      <header className="mobile-app-bar">
        <button type="button" className="mobile-brand" onClick={() => setDashboardView("overview")} aria-label={t.appTitle}>
          <span className={`sidebar-logo-wrap mode-${snapshot.sourceMode}`} title={sourceModeLabel}>
            <img className="sidebar-logo" src={APP_ICON_URL} alt="" aria-hidden="true" />
            <span className="sidebar-status-dot" aria-hidden="true" />
          </span>
          <span>
            <strong>{t.appTitle}</strong>
            <small>{pageTitle}</small>
          </span>
        </button>
        <button
          type="button"
          className="mobile-menu-button"
          ref={mobileMenuButtonRef}
          aria-label={language === "hu" ? "Menü" : "Menu"}
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-menu"
          onClick={() => setMobileMenuOpen((open) => !open)}
        >
          <span aria-hidden="true" />
          <span aria-hidden="true" />
        </button>
      </header>
      <MobileMenu
        id="mobile-menu"
        open={mobileMenuOpen}
        button={mobileMenuButtonRef}
        items={navItems.filter((item) => item.available).map((item) => ({ view: item.view, label: item.label, icon: <ToolkitIcon name={item.icon} /> }))}
        active={activeView}
        language={language}
        theme={themeMode}
        labels={{ navigation: t.dashboardNavigationAria, language: t.language, theme: t.theme, themeName: themeModeLabel }}
        onView={setDashboardView}
        onLanguage={setLanguage}
        onTheme={setThemeMode}
        onClose={() => setMobileMenuOpen(false)}
      />
      <aside
        className="dashboard-sidebar"
        aria-label={t.dashboardNavigationAria}
      >
        <button type="button" className="sidebar-brand" onClick={() => setDashboardView("overview")} aria-label={t.appTitle}>
          <span className={`sidebar-logo-wrap mode-${snapshot.sourceMode}`} title={sourceModeLabel}>
            <img className="sidebar-logo" src={APP_ICON_URL} alt="" aria-hidden="true" />
            <span className="sidebar-status-dot" aria-hidden="true" />
          </span>
          <span className="sidebar-brand-copy">
            <strong>{t.appTitle}</strong>
            <small>{t.brandSubtitle}</small>
          </span>
        </button>
        <nav className="sidebar-nav">
          {navGroups.map((group) => {
            const items = navItems.filter((item) => group.views.includes(item.view) && item.available);
            if (!items.length) return null;
            return (
              <div className="sidebar-nav-group" key={group.key}>
                <span className="sidebar-nav-group-label">{group.label}</span>
                {items.map((item) => (
                  <button
                    type="button"
                    key={item.view}
                    data-view={item.view}
                    className={activeView === item.view ? "active" : ""}
                    onClick={() => setDashboardView(item.view)}
                    title={item.label}
                    aria-label={item.label}
                    aria-current={activeView === item.view ? "page" : undefined}
                  >
                    <ToolkitIcon name={item.icon} className="nav-icon" />
                    <span className="nav-label">{item.label}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="sidebar-controls">
          <div className="preferences-control">
            <div className="language-switch" role="group" aria-label={t.language}>
              {(["en", "hu"] as Language[]).map((languageOption) => (
                <button
                  type="button"
                  key={languageOption}
                  aria-pressed={language === languageOption}
                  onClick={() => setLanguage(languageOption)}
                >
                  {languageOption.toUpperCase()}
                </button>
              ))}
            </div>
            <span className="preferences-divider" aria-hidden="true" />
            <button
              type="button"
              className="theme-cycle-button"
              onClick={() => setThemeMode(nextThemeMode)}
              aria-label={`${t.theme}: ${themeModeLabel(themeMode)}. ${language === "hu" ? "Váltás erre" : "Switch to"}: ${themeModeLabel(nextThemeMode)}`}
              title={`${t.theme}: ${themeModeLabel(themeMode)} → ${themeModeLabel(nextThemeMode)}`}
            >
              <ThemeIcon mode={themeMode} />
              <span className="theme-cycle-label">{themeModeLabel(themeMode)}</span>
            </button>
          </div>
        </div>
        <div className="sidebar-meta">
          <span>{t.dataUpdatedLabel}</span>
          <strong>
            {renderPrimaryValue(
              formatDateLabel(extractIsoDate(snapshot.updatedAtIso), language),
              "value-loading-skeleton sidebar-date-loading"
            )}
          </strong>
          {runtimeDataReady ? <small>{footerSources.slice(0, 4).map((source) => source.label.split(" · ").pop()).join(", ")}</small> : null}
        </div>
      </aside>

      <main id="main-content" tabIndex={-1} className={`app-shell dashboard-view dashboard-view-${activeView}`}>
        {activeView === "overview" ? (
          <Overview
            data={overviewData}
            language={language}
            dark={resolvedTheme === "dark"}
            ready={runtimeDataReady}
            titles={{
              hero: t.overviewDailyGlobalTemperatureAnomalyTitle,
              baseline: t.overviewPreindustrialSubtitle,
              earthNow: t.planetNowTitle,
              mapUnavailable: t.mapUnavailable,
            }}
            formatDate={(iso) => formatDateLabel(iso, language)}
            readout={(reading) => sparklineReadout(reading.metric, reading.title)}
            onTopic={openClimateSystemTopic}
            onMaps={(layer) => openMaps(layer)}
            onProjections={() => setDashboardView("projections")}
            showDock={!formFactor}
          />
        ) : null}

      {activeView === "climate-system" ? (
        <div className="ov is-system" id="climate-system">
          <IndicatorRail {...indicatorNavProps} />
          <section className="ov-pane ov-topic">
            <h1 className="ov-pane-title">{activeIndicatorTopicLabel}</h1>
            <p className="ov-page-lede">{language === "hu" ? activeIndicatorTopic.descriptionHu : activeIndicatorTopic.descriptionEn}</p>
            {runtimeDataReady && indicatorRecords.length ? (
              <p className="ov-topic-records">
                {language === "hu" ? "Rekord az évnek ebben a szakában: " : "At a record for the time of year: "}
                {indicatorRecords.map((chart) => (
                  <button key={chart.id} type="button" className="ov-link" onClick={() => jumpToIndicator(indicatorTopic, chart.id)}>
                    {chart.title}
                  </button>
                ))}
              </p>
            ) : null}
          </section>
          <IndicatorLocator {...indicatorNavProps} />
          {renderIndicatorSubsection(
            "globalTemperatures",
            t.globalTemperaturesSectionTitle,
            t.globalTemperaturesSectionNote,
            <>
            <div className="ov-cards">
              {globalTemperatureLines.map(({ metric }) => renderIndicatorPanel(metric))}
            </div>
            </>
          )}

          {renderIndicatorSubsection(
            "temperatureAnomalies",
            t.temperatureAnomalySectionTitle,
            t.temperatureAnomalySectionNote,
            <>
            <div className="ov-cards is-single">
              {anomalyTemperatureLines.map(({ metric }) => renderIndicatorPanel(metric))}
              {dailyGlobalMeanAnomalyMetric && dailyWarmingContext ? (
                <TrendContextPanel
                  anchorId="chart-daily-global-mean-anomaly"
                  title={t.dailyGlobalTemperatureAnomalyTitle}
                  subtitle={t.dailyGlobalTemperatureAnomalySubtitle}
                  data={dailyWarmingContext}
                  variant="warming-daily"
                  domain="temperature"
                  unit={cardUnitLabel(dailyGlobalMeanAnomalyMetric.key, dailyGlobalMeanAnomalyMetric.unit, language)}
                  decimals={dailyGlobalMeanAnomalyMetric.decimals}
                  language={language}
                  compact={compact}
                  dark={resolvedTheme === "dark"}
                  ready={runtimeDataReady}
                  referenceLabel="1850–1900"
                  freshnessLabel={dailyGlobalMeanAnomalyFreshness?.label}
                  freshnessTone={dailyGlobalMeanAnomalyFreshness?.tone}
                  expandLabel={t.chartFullscreenEnter}
                  collapseLabel={t.chartFullscreenExit}
                />
              ) : null}
              {dailyGlobalMeanAnomalyMetric && annualWarmingContext ? (
                <TrendContextPanel
                  anchorId="chart-annual-global-mean-anomaly"
                  title={t.annualGlobalTemperatureAnomalyTitle}
                  subtitle={t.annualGlobalTemperatureAnomalySubtitle}
                  data={annualWarmingContext}
                  variant="warming-annual"
                  domain="temperature"
                  unit={cardUnitLabel(dailyGlobalMeanAnomalyMetric.key, dailyGlobalMeanAnomalyMetric.unit, language)}
                  decimals={dailyGlobalMeanAnomalyMetric.decimals}
                  language={language}
                  compact={compact}
                  dark={resolvedTheme === "dark"}
                  ready={runtimeDataReady}
                  referenceLabel="1850–1900"
                  partialLatest={annualGlobalMeanAnomalyIsYtd}
                  freshnessLabel={dailyGlobalMeanAnomalyFreshness?.label}
                  freshnessTone={dailyGlobalMeanAnomalyFreshness?.tone}
                  expandLabel={t.chartFullscreenEnter}
                  collapseLabel={t.chartFullscreenExit}
                />
              ) : null}
            </div>
            </>
          )}

          {renderIndicatorSubsection(
            "regionalTemperatures",
            t.regionalTemperaturesSectionTitle,
            t.regionalTemperaturesSectionNote,
            <>
            <div className="ov-cards">
              {regionalTemperatureLines.map(({ metric }) => renderIndicatorPanel(metric))}
            </div>
            </>
          )}

          {renderIndicatorSubsection(
            "regionalTemperatureAnomalies",
            t.regionalTemperatureAnomaliesSectionTitle,
            t.regionalTemperatureAnomaliesSectionNote,
            <>
            <div className="ov-cards">
              {regionalTemperatureAnomalyLines.map(({ metric }) => renderIndicatorPanel(metric))}
            </div>
            </>
          )}

          {renderIndicatorSubsection(
            "oceans",
            t.oceansSectionTitle,
            t.oceansSectionNote,
            <>
            <div className="ov-cards">
              {oceanMetrics.map((metric) => renderTrendContextPanel(metric))}
            </div>
            </>
          )}

          {earthEnergyImbalanceMetric && earthEnergyImbalanceTrendPoints.length ? (
            renderIndicatorSubsection(
              "earthEnergyImbalance",
              t.earthEnergyImbalanceSectionTitle,
              t.earthEnergyImbalanceSectionNote,
              <>
              <div className="ov-cards is-single">
                {renderTrendContextPanel(earthEnergyImbalanceMetric, {
                  title: t.earthEnergyImbalanceTitle,
                  subtitle: t.earthEnergyImbalanceSubtitle,
                })}
              </div>
              </>
            )
          ) : null}

          {renderIndicatorSubsection(
            "seaIce",
            t.seaIceSectionTitle,
            t.seaIceSectionNote,
            <>
            <div className="ov-cards">
              {seaIceIndicatorLines.map(({ metric }) => renderIndicatorPanel(metric))}
            </div>
            </>
          )}

          {snowCoverIndicatorLines.length ? (
            renderIndicatorSubsection(
              "snowCover",
              t.snowCoverSectionTitle,
              t.snowCoverSectionNote,
              <>
              <div className="ov-cards">
                {snowCoverIndicatorLines.map(({ metric }) => renderIndicatorPanel(metric))}
              </div>
              </>
            )
          ) : null}

          {iceSheetAndGlacierMetrics.length ? (
            renderIndicatorSubsection(
              "iceSheetsAndGlaciers",
              t.iceSheetsAndGlaciersSectionTitle,
              t.iceSheetsAndGlaciersSectionNote,
              <>
              <p className="ov-figures-note">{t.seaLevelEquivalentSubtitle}</p>
              <div className="ov-figures is-three">
                {ICE_SHEET_SEA_LEVEL_EQUIVALENTS.map((estimate) => (
                  <div key={estimate.key}>
                    <h3>{language === "hu" ? estimate.nameHu : estimate.nameEn}</h3>
                    <p className="ov-number">
                      {formatNumericValue(estimate.valueMeters, 1, language, "-")}
                      <small> m</small>
                    </p>
                    <p className="ov-meta">{estimate.source}</p>
                  </div>
                ))}
              </div>
              <div className="ov-cards">
                {iceSheetAndGlacierMetrics.map((metric) => renderTrendContextPanel(metric))}
              </div>
              </>
            )
          ) : null}

          {renderIndicatorSubsection(
            "forcingGases",
            climateSystemSectionCopy.forcingGases.title,
            climateSystemSectionCopy.forcingGases.note,
            <div className="ov-cards">{forcingGasMetrics.map(renderForcingPanel)}</div>
          )}

          {forcingOtherMetrics.length
            ? renderIndicatorSubsection(
                "forcingCombined",
                climateSystemSectionCopy.forcingCombined.title,
                climateSystemSectionCopy.forcingCombined.note,
                <div className="ov-cards">{forcingOtherMetrics.map(renderForcingPanel)}</div>
              )
            : null}

          {renderIndicatorSubsection(
            "enso",
            climateSystemSectionCopy.enso.title,
            climateSystemSectionCopy.enso.note,
            <>
            {ensoOverviewRows.length ? (
              <div className="ov-figures" id="chart-enso-outlook" data-toc-anchor="">
                {ensoOverviewRows.map((row) => (
                  <div key={row.key} className={`is-${ensoConditionTone(row.window.condition)}`}>
                    <h3>{row.horizon}</h3>
                    <p className="ov-number">{runtimeDataReady ? `${row.window.probability ?? "-"}%` : renderLoadingValue("value-loading-skeleton ov-card-loading")}</p>
                    <span className="ov-share" aria-hidden="true">
                      <i style={{ width: `${runtimeDataReady ? row.window.probability ?? 0 : 0}%` }} />
                    </span>
                    <p>
                      <b>{formatEnsoConditionLabel(row.window.condition, t)}</b>
                      {runtimeDataReady ? ` ${formatEnsoTargetLabel(row.window.targetLabel, language)}` : null}
                    </p>
                  </div>
                ))}
              </div>
            ) : null}
            {runtimeDataReady && ensoOutlook ? (
              <div className="ov-synopsis">
                <p>
                  <b>{formatEnsoStatusLabel(ensoOutlook, language, t)}</b> {ensoOutlook.synopsis}
                </p>
                <p className="ov-meta ov-stamp">
                  {ensoOutlook.sourceUrl ? (
                    <a href={ensoOutlook.sourceUrl} target="_blank" rel="noreferrer">
                      {ensoOutlook.sourceLabel || "IRI"}
                    </a>
                  ) : (
                    ensoOutlook.sourceLabel || "IRI"
                  )}
                  {ensoOutlook.issuedDate ? `, ${formatDateLabel(ensoOutlook.issuedDate, language)}` : null}
                  {ensoOutlookFreshness && ensoOutlookFreshness.tone !== "fresh" ? <em className={`is-${ensoOutlookFreshness.tone}`}>{ensoOutlookFreshness.label}</em> : null}
                </p>
              </div>
            ) : null}
            <div className="ov-cards">
              {[dailyNino34Line, dailyNino34AnomalyLine].map((line) => (line ? renderIndicatorPanel(line.metric) : null))}
              {variabilityChartPanels.filter(({ metric }) => ENSO_INDEX_KEYS.has(metric.key)).map(renderVariabilityPanel)}
            </div>
            </>
          )}

          {renderIndicatorSubsection(
            "circulation",
            climateSystemSectionCopy.circulation.title,
            climateSystemSectionCopy.circulation.note,
            <div className="ov-cards">
              {variabilityChartPanels.filter(({ metric }) => !ENSO_INDEX_KEYS.has(metric.key)).map(renderVariabilityPanel)}
            </div>
          )}
          <PageFooter {...overviewData.footer} />
        </div>
      ) : null}

      {activeView === "energy-system" ? (
        <EnergyPage language={language} dark={resolvedTheme === "dark"} late={{ warning: t.freshnessLagging, stale: t.freshnessStale }} showDock={!formFactor} />
      ) : null}

      {activeView === "maps" ? (
        <MapsPage
          maps={{ air: overviewMap("map-2m-temperature") ?? null, ocean: overviewMap("map-sst") ?? null }}
          globes={mapGlobes}
          onGlobes={setMapGlobes}
          language={language}
          dark={resolvedTheme === "dark"}
          showDock={!formFactor}
          ready={runtimeDataReady}
          formatDate={(iso) => formatDateLabel(iso, language)}
          mapUnavailable={t.mapUnavailable}
          footer={overviewData.footer}
        />
      ) : null}

      {activeView === "projections" ? (
        <ProjectionsPage
          yearEnd={overviewData.yearEnd}
          estimate={
            projectedAnnualGlobalMeanAnomaly
              ? {
                  low: projectedAnnualGlobalMeanAnomaly.low,
                  high: projectedAnnualGlobalMeanAnomaly.high,
                  chanceRecord: formatChancePercent(projectedAnnualGlobalMeanAnomaly.probabilityWarmestOnRecord, language),
                  analogs: projectedAnnualGlobalMeanAnomaly.analogs,
                }
              : null
          }
          century={overviewData.century}
          tipping={tippingElements}
          measured={overviewData.headline?.stamp ?? null}
          pathwaySource={{ note: t.longRangeTemperatureTrendSource, label: t.cmip7ScenarioSourceLabel, url: CMIP7_SCENARIOMIP_TEMPERATURE_SOURCE_URL }}
          tippingSource={{ label: t.tippingPointsSourceLabel, url: MCKAY_TIPPING_POINTS_SOURCE_URL }}
          language={language}
          dark={resolvedTheme === "dark"}
          ready={runtimeDataReady}
          formatDate={(iso) => formatDateLabel(iso, language)}
          onMonths={() => {
            setDashboardView("overview");
            // After the Overview is on the page, and after the view change has scrolled to its top.
            window.setTimeout(() => document.getElementById("ov-year")?.scrollIntoView(), 60);
          }}
          showDock={!formFactor}
          footer={overviewData.footer}
        />
      ) : null}

      {activeView === "sources" ? (
        <SourcesPage
          sources={sourceEntries}
          notes={footerWarnings.filter((warning) => !seriesOfWarning(warning))}
          notesTitle={t.sourceWarningsTitle}
          refreshed={formatDateTimeLabel(snapshot.updatedAtIso, language)}
          mode={{ label: sourceModeLabel, note: sourceModeNote }}
          language={language}
          ready={runtimeDataReady}
          footer={overviewData.footer}
        />
      ) : null}
      </main>
      {formFactor ? (
        // iPhone Duo only: an app-style tab bar for the main destinations (duo.css shows it
        // at compact widths; Sources, language and theme stay in the menu).
        <nav className="duo-tab-bar" aria-label={t.dashboardNavigationAria}>
          {navItems
            .filter((item) => item.available && item.view !== "sources")
            .map((item) => (
              <button
                type="button"
                key={item.view}
                className={activeView === item.view ? "active" : ""}
                aria-current={activeView === item.view ? "page" : undefined}
                aria-label={item.label}
                onClick={() => {
                  if (activeView === item.view) window.scrollTo({ top: 0, behavior: "smooth" });
                  else setDashboardView(item.view);
                }}
              >
                <ToolkitIcon name={item.icon} className="duo-tab-icon" />
                <span className="duo-tab-label" aria-hidden="true">{DUO_TAB_LABELS[language][item.view]}</span>
              </button>
            ))}
        </nav>
      ) : null}
    </div>
  );
}
