import type {
  ClimateMetricKey,
  ClimateMapAssets,
  EnsoOutlook,
  ClimateMetricSeries,
  ClimateMetricSource,
  ClimateSeriesBundle,
  DashboardDataSource,
  DashboardSnapshot,
  DailyPoint,
} from "../domain/model";
import { createBundledClimateSeries, CLIMATE_METRIC_KEYS } from "./bundled-sample";
import { BUNDLED_ENSO_OUTLOOK } from "./bundled-enso";

// Exported for compatibility with copied files that still reference these symbols.
export const VIRO_ALL_KEY = "__all_series__";
export const INFLUENZA_ALL_KEY = "__unused_legacy_key__";

const INDICATOR_KEYS: ClimateMetricKey[] = [
  "global_surface_temperature",
  "global_sea_surface_temperature",
  "global_mean_sea_level",
  "ocean_heat_content",
  "earth_energy_imbalance",
  "global_glacier_mass_balance",
  "mountain_glacier_mass_balance",
  "antarctic_ice_sheet_mass_balance",
  "west_antarctic_ice_sheet_mass_balance",
  "greenland_ice_sheet_mass_balance",
  "northern_hemisphere_surface_temperature",
  "arctic_surface_temperature",
  "north_atlantic_sea_surface_temperature",
  "daily_nino34_sea_surface_temperature",
  "southern_hemisphere_surface_temperature",
  "antarctic_surface_temperature",
  "global_surface_temperature_anomaly",
  "global_sea_surface_temperature_anomaly",
  "northern_hemisphere_surface_temperature_anomaly",
  "arctic_surface_temperature_anomaly",
  "north_atlantic_sea_surface_temperature_anomaly",
  "daily_nino34_sea_surface_temperature_anomaly",
  "southern_hemisphere_surface_temperature_anomaly",
  "antarctic_surface_temperature_anomaly",
  "daily_global_mean_temperature_anomaly",
  "global_sea_ice_extent",
  "arctic_sea_ice_extent",
  "antarctic_sea_ice_extent",
  "northern_hemisphere_snow_cover_extent",
  "nino34_index",
  "nao_index",
  "pna_index",
  "soi_index",
  "arctic_oscillation_index",
];

const FORCING_KEYS: ClimateMetricKey[] = [
  "atmospheric_co2",
  "atmospheric_ch4",
  "atmospheric_n2o",
  "atmospheric_aggi",
  "incoming_solar_energy",
];

interface ClimateMetricMetadata {
  titleEn: string;
  titleHu: string;
  unit: string;
  decimals: number;
  source: ClimateMetricSource;
}

const METRIC_METADATA: Record<ClimateMetricKey, ClimateMetricMetadata> = {
  global_surface_temperature: {
    titleEn: "Global Surface Temperature",
    titleHu: "Globális felszíni hőmérséklet",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (ERA5)",
      descriptionEn: "ERA5 daily global 2m air temperature, published by Climate Reanalyzer.",
      descriptionHu: "ERA5 napi globális 2 m levegőhőmérséklet, a Climate Reanalyzer közlésében.",
      url: "https://climatereanalyzer.org/clim/t2_daily/",
    },
  },
  global_sea_surface_temperature: {
    titleEn: "Global Sea Surface Temperature",
    titleHu: "Globális tengerfelszíni hőmérséklet",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (NOAA OISST v2.1)",
      descriptionEn: "NOAA OISST v2.1 daily global SST, published by Climate Reanalyzer.",
      descriptionHu: "NOAA OISST v2.1 napi globális tengerfelszíni hőmérséklet, a Climate Reanalyzer közlésében.",
      url: "https://climatereanalyzer.org/clim/sst_daily/",
    },
  },
  global_mean_sea_level: {
    titleEn: "Global Mean Sea Level",
    titleHu: "Globális átlagos tengerszint-emelkedés (1993 óta)",
    unit: "mm",
    decimals: 1,
    source: {
      shortName: "CU Sea Level Research Group",
      descriptionEn: "Global mean sea-level anomaly time series from the University of Colorado Sea Level Research Group.",
      descriptionHu: "Globális átlagos tengerszint-anomália idősor a műholdas korszak kezdetétől (1993-tól), a Coloradói Egyetem Sea Level Research Group adatai alapján.",
      url: "https://sealevel.colorado.edu/",
    },
  },
  ocean_heat_content: {
    titleEn: "Ocean Heat Content (0-2000m)",
    titleHu: "Óceáni hőtartalom (0-2000 m)",
    unit: "10^22 J",
    decimals: 2,
    source: {
      shortName: "NOAA NCEI",
      descriptionEn: "Global 0-2000m ocean heat content (10^22 joules) from NOAA NCEI.",
      descriptionHu: "Globális 0-2000 m óceáni hőtartalom (10^22 joule) a NOAA NCEI adatai alapján.",
      url: "https://www.ncei.noaa.gov/data/oceans/woa/DATA_ANALYSIS/3M_HEAT_CONTENT/DATA/basin/3month/ohc2000m_levitus_climdash_seasonal.csv",
    },
  },
  earth_energy_imbalance: {
    titleEn: "Earth Energy Imbalance",
    titleHu: "A Föld energiatöbblete",
    unit: "W/m²",
    decimals: 2,
    source: {
      shortName: "NASA CERES EBAF",
      descriptionEn:
        "Global monthly top-of-atmosphere net flux from NASA CERES EBAF, used here as an Earth energy imbalance indicator.",
      descriptionHu:
        "A NASA CERES EBAF globális havi légkör teteji nettó sugárzási fluxusa, a Föld energiaegyensúlyának felborulását jelző mutatóként.",
      url: "https://asdc.larc.nasa.gov/project/CERES/CERES_EBAF-TOA_Edition4.2.1",
    },
  },
  incoming_solar_energy: {
    titleEn: "Incoming Solar Energy",
    titleHu: "Beérkező napsugárzás",
    unit: "W/m²",
    decimals: 2,
    source: {
      shortName: "LASP LISIRD NRLTSI2 + TSIS-1",
      descriptionEn:
        "Monthly NRLTSI2 total solar irradiance reconstruction at 1 AU, extended with overlap-adjusted TSIS-1 observations.",
      descriptionHu:
        "Havi NRLTSI2 teljes napsugárzás-rekonstrukció 1 csillagászati egységnél, átfedés alapján igazított TSIS-1 megfigyelésekkel kiegészítve.",
      url: "https://lasp.colorado.edu/lisird/data/nrl2_tsi_P1M",
    },
  },
  global_glacier_mass_balance: {
    titleEn: "Global Glacier Mass Balance",
    titleHu: "Globális gleccser-tömegmérleg",
    unit: "Gt",
    decimals: 1,
    source: {
      shortName: "WGMS annual estimates",
      descriptionEn:
        "Annual global glacier mass-change estimates in gigatons from the World Glacier Monitoring Service.",
      descriptionHu:
        "A gleccserek éves globális tömegváltozási becslései gigatonnában a World Glacier Monitoring Service adatai alapján.",
      url: "https://wgms.ch/mass_change_estimates/",
    },
  },
  mountain_glacier_mass_balance: {
    titleEn: "Mountain Glacier Mass Balance",
    titleHu: "Hegyi gleccserek tömegmérlege",
    unit: "m w.e.",
    decimals: 2,
    source: {
      shortName: "WGMS reference glaciers",
      descriptionEn:
        "Annual specific mass balance of WGMS reference glaciers, converted from millimetres to metres water equivalent.",
      descriptionHu:
        "A WGMS referencia-gleccserek éves fajlagos tömegmérlege, milliméter vízegyenértékből méter vízegyenértékre átszámítva.",
      url: "https://wgms.ch/data/faq/mb_ref.csv",
    },
  },
  antarctic_ice_sheet_mass_balance: {
    titleEn: "Antarctic Ice Sheet Mass Loss",
    titleHu: "Antarktiszi jégtakaró tömegvesztesége",
    unit: "Gt",
    decimals: 1,
    source: {
      shortName: "NASA GRACE/GRACE-FO (derived)",
      descriptionEn:
        "Cumulative Antarctic ice-sheet mass loss since 2002, derived from NASA Vital Signs GRACE/GRACE-FO mass-variation data.",
      descriptionHu:
        "A NASA Vital Signs GRACE/GRACE-FO tömegváltozási adatsorából származtatott kumulatív antarktiszi jégtakaró-tömegveszteség 2002 óta.",
      url: "https://science.nasa.gov/earth/explore/earth-indicators/ice-sheets/",
    },
  },
  west_antarctic_ice_sheet_mass_balance: {
    titleEn: "West Antarctic Ice Sheet Mass Loss",
    titleHu: "Nyugat-antarktiszi jégtakaró tömegvesztesége",
    unit: "Gt",
    decimals: 1,
    source: {
      shortName: "IMBIE / UK Polar Data Centre",
      descriptionEn:
        "Cumulative West Antarctic Ice Sheet mass loss since 1992, derived from IMBIE reconciled regional cumulative mass balance.",
      descriptionHu:
        "A nyugat-antarktiszi jégtakaró 1992 óta halmozott tömegvesztesége, az IMBIE egyeztetett regionális kumulatív tömegmérlegéből származtatva.",
      url: "https://doi.org/10.5285/77b64c55-7166-4a06-9def-2e400398e452",
    },
  },
  greenland_ice_sheet_mass_balance: {
    titleEn: "Greenland Ice Sheet Mass Loss",
    titleHu: "Grönlandi jégtakaró tömegvesztesége",
    unit: "Gt",
    decimals: 1,
    source: {
      shortName: "NASA GRACE/GRACE-FO (derived)",
      descriptionEn:
        "Cumulative Greenland ice-sheet mass loss since 2002, derived from NASA Vital Signs GRACE/GRACE-FO mass-variation data.",
      descriptionHu:
        "A NASA Vital Signs GRACE/GRACE-FO tömegváltozási adatsorából származtatott kumulatív grönlandi jégtakaró-tömegveszteség 2002 óta.",
      url: "https://science.nasa.gov/earth/explore/earth-indicators/ice-sheets/",
    },
  },
  northern_hemisphere_surface_temperature: {
    titleEn: "Northern Hemisphere Surface Temperature",
    titleHu: "Északi félteke felszíni hőmérséklete",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (ERA5)",
      descriptionEn: "ERA5 daily Northern Hemisphere 2m air temperature, published by Climate Reanalyzer.",
      descriptionHu: "ERA5 napi északi félteki 2 m levegőhőmérséklet, a Climate Reanalyzer közlésében.",
      url: "https://climatereanalyzer.org/clim/t2_daily/",
    },
  },
  southern_hemisphere_surface_temperature: {
    titleEn: "Southern Hemisphere Surface Temperature",
    titleHu: "Déli félteke felszíni hőmérséklete",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (ERA5)",
      descriptionEn: "ERA5 daily Southern Hemisphere 2m air temperature, published by Climate Reanalyzer.",
      descriptionHu: "ERA5 napi déli félteki 2 m levegőhőmérséklet, a Climate Reanalyzer közlésében.",
      url: "https://climatereanalyzer.org/clim/t2_daily/",
    },
  },
  arctic_surface_temperature: {
    titleEn: "Arctic Surface Temperature",
    titleHu: "Arktiszi felszíni hőmérséklet",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (ERA5)",
      descriptionEn: "ERA5 daily Arctic 2m air temperature, published by Climate Reanalyzer.",
      descriptionHu: "ERA5 napi arktiszi 2 m levegőhőmérséklet, a Climate Reanalyzer közlésében.",
      url: "https://climatereanalyzer.org/clim/t2_daily/",
    },
  },
  antarctic_surface_temperature: {
    titleEn: "Antarctic Surface Temperature",
    titleHu: "Antarktiszi felszíni hőmérséklet",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (ERA5)",
      descriptionEn: "ERA5 daily Antarctic 2m air temperature, published by Climate Reanalyzer.",
      descriptionHu: "ERA5 napi antarktiszi 2 m levegőhőmérséklet, a Climate Reanalyzer közlésében.",
      url: "https://climatereanalyzer.org/clim/t2_daily/",
    },
  },
  north_atlantic_sea_surface_temperature: {
    titleEn: "North Atlantic Sea Surface Temperature",
    titleHu: "Észak-atlanti tengerfelszíni hőmérséklet",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (NOAA OISST v2.1)",
      descriptionEn: "NOAA OISST v2.1 daily North Atlantic SST, published by Climate Reanalyzer.",
      descriptionHu: "NOAA OISST v2.1 napi észak-atlanti tengerfelszíni hőmérséklet, a Climate Reanalyzer közlésében.",
      url: "https://climatereanalyzer.org/clim/sst_daily/",
    },
  },
  daily_nino34_sea_surface_temperature: {
    titleEn: "Daily Sea Surface Temperature, Niño 3.4",
    titleHu: "Napi tengerfelszíni hőmérséklet, Niño 3.4",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (NOAA OISST v2.1)",
      descriptionEn:
        "NOAA OISST v2.1 daily sea surface temperature for the Niño 3.4 region (5°S-5°N, 120-170°W), published by Climate Reanalyzer.",
      descriptionHu:
        "NOAA OISST v2.1 napi tengerfelszíni hőmérséklet a Niño 3.4 régióban (5°D-5°É, 120-170°Ny), a Climate Reanalyzer közlésében.",
      url: "https://climatereanalyzer.org/clim/sst_daily/?dm_id=nino3.4",
    },
  },
  global_surface_temperature_anomaly: {
    titleEn: "Global Surface Temperature Anomaly",
    titleHu: "Globális felszíni hőmérsékleti anomália",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (ERA5, 1991-2020 baseline)",
      descriptionEn:
        "Daily global surface-air temperature anomaly derived from ERA5 daily values relative to the 1991-2020 climatology in the same feed.",
      descriptionHu:
        "Napi globális felszíni levegőhőmérséklet-anomália az ERA5 napi értékei és az ugyanebben az adatforrásban szereplő 1991-2020-as klimatológia különbségeként.",
      url: "https://climatereanalyzer.org/clim/t2_daily/",
    },
  },
  global_sea_surface_temperature_anomaly: {
    titleEn: "Global Sea Surface Temperature Anomaly",
    titleHu: "Globális tengerfelszíni hőmérsékleti anomália",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (OISST v2.1, 1991-2020 baseline)",
      descriptionEn:
        "Daily global SST anomaly derived from NOAA OISST v2.1 daily values relative to the 1991-2020 climatology in the same feed.",
      descriptionHu:
        "Napi globális tengerfelszíni hőmérséklet-anomália a NOAA OISST v2.1 napi értékei és az ugyanebben az adatforrásban szereplő 1991-2020-as klimatológia különbségeként.",
      url: "https://climatereanalyzer.org/clim/sst_daily/",
    },
  },
  northern_hemisphere_surface_temperature_anomaly: {
    titleEn: "Northern Hemisphere Surface Temperature Anomaly",
    titleHu: "Északi félteke felszíni hőmérsékleti anomáliája",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (ERA5, 1991-2020 baseline)",
      descriptionEn:
        "Daily Northern Hemisphere surface-air temperature anomaly derived from ERA5 daily values relative to the 1991-2020 climatology in the same feed.",
      descriptionHu:
        "Napi északi félteki felszíni levegőhőmérséklet-anomália az ERA5 napi értékei és az ugyanebben az adatforrásban szereplő 1991-2020-as klimatológia különbségeként.",
      url: "https://climatereanalyzer.org/clim/t2_daily/",
    },
  },
  southern_hemisphere_surface_temperature_anomaly: {
    titleEn: "Southern Hemisphere Surface Temperature Anomaly",
    titleHu: "Déli félteke felszíni hőmérsékleti anomáliája",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (ERA5, 1991-2020 baseline)",
      descriptionEn:
        "Daily Southern Hemisphere surface-air temperature anomaly derived from ERA5 daily values relative to the 1991-2020 climatology in the same feed.",
      descriptionHu:
        "Napi déli félteki felszíni levegőhőmérséklet-anomália az ERA5 napi értékei és az ugyanebben az adatforrásban szereplő 1991-2020-as klimatológia különbségeként.",
      url: "https://climatereanalyzer.org/clim/t2_daily/",
    },
  },
  arctic_surface_temperature_anomaly: {
    titleEn: "Arctic Surface Temperature Anomaly",
    titleHu: "Arktiszi felszíni hőmérsékleti anomália",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (ERA5, 1991-2020 baseline)",
      descriptionEn:
        "Daily Arctic surface-air temperature anomaly derived from ERA5 daily values relative to the 1991-2020 climatology in the same feed.",
      descriptionHu:
        "Napi arktiszi felszíni levegőhőmérséklet-anomália az ERA5 napi értékei és az ugyanebben az adatforrásban szereplő 1991-2020-as klimatológia különbségeként.",
      url: "https://climatereanalyzer.org/clim/t2_daily/",
    },
  },
  antarctic_surface_temperature_anomaly: {
    titleEn: "Antarctic Surface Temperature Anomaly",
    titleHu: "Antarktiszi felszíni hőmérsékleti anomália",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (ERA5, 1991-2020 baseline)",
      descriptionEn:
        "Daily Antarctic surface-air temperature anomaly derived from ERA5 daily values relative to the 1991-2020 climatology in the same feed.",
      descriptionHu:
        "Napi antarktiszi felszíni levegőhőmérséklet-anomália az ERA5 napi értékei és az ugyanebben az adatforrásban szereplő 1991-2020-as klimatológia különbségeként.",
      url: "https://climatereanalyzer.org/clim/t2_daily/",
    },
  },
  north_atlantic_sea_surface_temperature_anomaly: {
    titleEn: "North Atlantic Sea Surface Temperature Anomaly",
    titleHu: "Észak-atlanti tengerfelszíni hőmérsékleti anomália",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (OISST v2.1, 1991-2020 baseline)",
      descriptionEn:
        "Daily North Atlantic SST anomaly derived from NOAA OISST v2.1 daily values relative to the 1991-2020 climatology in the same feed.",
      descriptionHu:
        "Napi észak-atlanti tengerfelszíni hőmérséklet-anomália a NOAA OISST v2.1 napi értékei és az ugyanebben az adatforrásban szereplő 1991-2020-as klimatológia különbségeként.",
      url: "https://climatereanalyzer.org/clim/sst_daily/",
    },
  },
  daily_nino34_sea_surface_temperature_anomaly: {
    titleEn: "Daily Sea Surface Temperature Anomaly, Niño 3.4",
    titleHu: "Napi tengerfelszíni hőmérsékleti anomália, Niño 3.4",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "Climate Reanalyzer (OISST v2.1, 1991-2020 baseline)",
      descriptionEn:
        "Daily Niño 3.4 SST anomaly (5°S-5°N, 120-170°W) derived from NOAA OISST v2.1 daily values relative to the 1991-2020 climatology in the same feed.",
      descriptionHu:
        "Napi Niño 3.4 tengerfelszíni hőmérséklet-anomália (5°D-5°É, 120-170°Ny) a NOAA OISST v2.1 napi értékei és az ugyanebben az adatforrásban szereplő 1991-2020-as klimatológia különbségeként.",
      url: "https://climatereanalyzer.org/clim/sst_daily/?dm_id=nino3.4",
    },
  },
  daily_global_mean_temperature_anomaly: {
    titleEn: "Daily Global Mean Temperature Anomaly",
    titleHu: "Napi globális átlaghőmérséklet-anomália",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "ECMWF ERA5 Climate Pulse (preindustrial estimate)",
      descriptionEn:
        "Daily global mean 2m air-temperature anomaly derived from ERA5 Climate Pulse (ano_91-20) and shifted by +0.88C to approximate an 1850-1900 preindustrial baseline.",
      descriptionHu:
        "Napi globális átlagos 2 m levegőhőmérséklet-anomália az ERA5 Climate Pulse (ano_91-20) adatsorából, +0,88 C eltolással, az 1850-1900-as iparosodás előtti bázis közelítésére.",
      url: "https://pulse.climate.copernicus.eu/",
    },
  },
  global_sea_ice_extent: {
    titleEn: "Global Sea Ice Extent",
    titleHu: "Globális tengerijég-kiterjedés",
    unit: "million km²",
    decimals: 2,
    source: {
      shortName: "NSIDC Sea Ice Index v4",
      descriptionEn: "Daily Arctic + Antarctic extent derived from NSIDC Sea Ice Index v4.",
      descriptionHu: "Napi globális tengeri jégkiterjedés az arktiszi és antarktiszi adatok összegéből (NSIDC Sea Ice Index v4).",
      url: "https://nsidc.org/data/seaice_index/archives",
    },
  },
  arctic_sea_ice_extent: {
    titleEn: "Arctic Sea Ice Extent",
    titleHu: "Arktiszi tengerijég-kiterjedés",
    unit: "million km²",
    decimals: 2,
    source: {
      shortName: "NSIDC Sea Ice Index v4 (North)",
      descriptionEn: "Daily Arctic sea-ice extent from NSIDC Sea Ice Index v4 north file.",
      descriptionHu: "Napi arktiszi tengeri jégkiterjedés az NSIDC Sea Ice Index v4 északi állományából.",
      url: "https://noaadata.apps.nsidc.org/NOAA/G02135/north/daily/data/",
    },
  },
  antarctic_sea_ice_extent: {
    titleEn: "Antarctic Sea Ice Extent",
    titleHu: "Antarktiszi tengerijég-kiterjedés",
    unit: "million km²",
    decimals: 2,
    source: {
      shortName: "NSIDC Sea Ice Index v4 (South)",
      descriptionEn: "Daily Antarctic sea-ice extent from NSIDC Sea Ice Index v4 south file.",
      descriptionHu: "Napi antarktiszi tengeri jégkiterjedés az NSIDC Sea Ice Index v4 déli állományából.",
      url: "https://noaadata.apps.nsidc.org/NOAA/G02135/south/daily/data/",
    },
  },
  northern_hemisphere_snow_cover_extent: {
    titleEn: "Northern Hemisphere Snow Cover Extent",
    titleHu: "Az északi félteke hótakarójának kiterjedése",
    unit: "million km²",
    decimals: 2,
    source: {
      shortName: "Rutgers Global Snow Lab",
      descriptionEn:
        "Monthly Northern Hemisphere land snow-cover extent from the Rutgers Global Snow Lab climate data record.",
      descriptionHu:
        "Havi északi féltekei szárazföldi hóborítottsági kiterjedés a Rutgers Global Snow Lab éghajlati adatsorából.",
      url: "https://climate.rutgers.edu/snowcover/",
    },
  },
  atmospheric_co2: {
    titleEn: "Atmospheric CO2 (Mauna Loa)",
    titleHu: "Légköri CO2 (Mauna Loa)",
    unit: "ppm",
    decimals: 2,
    source: {
      shortName: "NOAA GML",
      descriptionEn: "Daily in-situ CO2 concentration at Mauna Loa, NOAA Global Monitoring Laboratory.",
      descriptionHu: "Napi helyszíni CO2-koncentráció a Mauna Loa állomáson (NOAA GML).",
      url: "https://gml.noaa.gov/ccgg/trends/",
    },
  },
  atmospheric_ch4: {
    titleEn: "Atmospheric CH4 (Global)",
    titleHu: "Légköri CH4 (globális)",
    unit: "ppb",
    decimals: 2,
    source: {
      shortName: "NOAA GML",
      descriptionEn: "Monthly global CH4 mole fraction from NOAA Global Monitoring Laboratory trend products.",
      descriptionHu: "Havi globális CH4-móltört a NOAA Global Monitoring Laboratory trendtermékei alapján.",
      url: "https://gml.noaa.gov/ccgg/trends_ch4/",
    },
  },
  atmospheric_n2o: {
    titleEn: "Atmospheric N2O (Global)",
    titleHu: "Légköri N2O (globális)",
    unit: "ppb",
    decimals: 2,
    source: {
      shortName: "NOAA GML",
      descriptionEn: "Monthly global N2O mole fraction from NOAA Global Monitoring Laboratory trend products.",
      descriptionHu: "Havi globális N2O-móltört a NOAA Global Monitoring Laboratory trendtermékei alapján.",
      url: "https://gml.noaa.gov/ccgg/trends_n2o/",
    },
  },
  atmospheric_aggi: {
    titleEn: "NOAA Annual Greenhouse Gas Index",
    titleHu: "NOAA éves üvegházhatásúgáz-index",
    unit: "index",
    decimals: 3,
    source: {
      shortName: "NOAA GML AGGI",
      descriptionEn: "Annual NOAA Atmospheric Greenhouse Gas Index (1990 = 1) from NOAA GML.",
      descriptionHu: "Éves NOAA légköri üvegházhatásúgáz-index (AGGI, 1990 = 1) a NOAA GML adatai alapján.",
      url: "https://gml.noaa.gov/aggi/AGGI_Table.csv",
    },
  },
  nino34_index: {
    titleEn: "Relative Oceanic Niño Index",
    titleHu: "Relatív óceáni Niño-index",
    unit: "°C",
    decimals: 2,
    source: {
      shortName: "NOAA CPC RONI",
      descriptionEn:
        "Relative Oceanic Niño Index from NOAA CPC: the centred 3-month Niño 3.4 SST anomaly minus the tropical-mean anomaly, the index CPC classifies ENSO with.",
      descriptionHu:
        "Relatív óceáni Niño-index a NOAA CPC adatai alapján: a középre igazított háromhavi Niño 3.4 SST-anomália a trópusi átlaganomáliához képest; a CPC ezzel minősíti az ENSO-t.",
      url: "https://www.cpc.ncep.noaa.gov/data/indices/RONI.ascii.txt",
    },
  },
  nao_index: {
    titleEn: "North Atlantic Oscillation Index",
    titleHu: "Észak-atlanti oszcillációs index",
    unit: "index",
    decimals: 2,
    source: {
      shortName: "NOAA CPC NAO",
      descriptionEn: "Monthly standardized North Atlantic Oscillation index from NOAA Climate Prediction Center.",
      descriptionHu: "Havi standardizált észak-atlanti oszcilláció index a NOAA Climate Prediction Center adatai alapján.",
      url: "https://www.cpc.ncep.noaa.gov/products/precip/CWlink/pna/nao.shtml",
    },
  },
  pna_index: {
    titleEn: "Pacific-North American Index",
    titleHu: "Csendes-óceáni–észak-amerikai index",
    unit: "index",
    decimals: 2,
    source: {
      shortName: "NOAA CPC PNA",
      descriptionEn: "Monthly standardized Pacific-North American teleconnection index from NOAA Climate Prediction Center.",
      descriptionHu:
        "Havi standardizált csendes-óceáni-észak-amerikai telekapcsolati index a NOAA Climate Prediction Center adatai alapján.",
      url: "https://www.cpc.ncep.noaa.gov/products/precip/CWlink/pna/pna.shtml",
    },
  },
  soi_index: {
    titleEn: "Southern Oscillation Index",
    titleHu: "Déli oszcillációs index",
    unit: "index",
    decimals: 2,
    source: {
      shortName: "NOAA PSL SOI",
      descriptionEn: "Monthly standardized Southern Oscillation Index from NOAA Physical Sciences Laboratory.",
      descriptionHu: "Havi standardizált déli oszcilláció index a NOAA Physical Sciences Laboratory adatai alapján.",
      url: "https://psl.noaa.gov/data/correlation/soi.data",
    },
  },
  arctic_oscillation_index: {
    titleEn: "Arctic Oscillation Index",
    titleHu: "Arktikus oszcillációs index",
    unit: "index",
    decimals: 2,
    source: {
      shortName: "NOAA CPC AO",
      descriptionEn: "Monthly standardized Arctic Oscillation index from NOAA Climate Prediction Center.",
      descriptionHu: "Havi standardizált arktikus oszcilláció index a NOAA Climate Prediction Center adatai alapján.",
      url: "https://www.cpc.ncep.noaa.gov/products/precip/CWlink/daily_ao_index/ao.shtml",
    },
  },
};

/**
 * De-duplicates points by date (last value wins), drops invalid dates and
 * values, and returns them in chronological order. YYYY-MM-DD strings sort
 * chronologically as plain text, and published series are almost always
 * already in order, so the sort is skipped when it isn't needed.
 */
export function normalizePoints(points: DailyPoint[]): DailyPoint[] {
  if (normalized.has(points)) return points;
  const result = isNormal(points) ? points : rebuildPoints(points);
  normalized.add(result);
  return result;
}

/** Series that are known to be in order. A series passes through here several times on its way to a chart, and is never changed. */
const normalized = new WeakSet<DailyPoint[]>();

/** For series that were put in order, and checked, when they were made. */
export function knownNormal(points: DailyPoint[]): DailyPoint[] {
  normalized.add(points);
  return points;
}

function isNormal(points: DailyPoint[]): boolean {
  let previous = "";
  for (const { date, value } of points) {
    if (typeof date !== "string" || typeof value !== "number" || !Number.isFinite(value) || !(date > previous) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    previous = date;
  }
  return true;
}

function rebuildPoints(points: DailyPoint[]): DailyPoint[] {
  const bucket = new Map<string, number>();
  for (const point of points) {
    const date = String(point.date ?? "").trim();
    const value = Number(point.value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (!Number.isFinite(value)) continue;
    bucket.set(date, value);
  }

  const entries = Array.from(bucket.entries());
  for (let index = 1; index < entries.length; index += 1) {
    if (entries[index - 1][0] > entries[index][0]) {
      entries.sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));
      break;
    }
  }

  return entries.map(([date, value]) => ({ date, value }));
}

function buildSeriesForKey(key: ClimateMetricKey, points: DailyPoint[]): ClimateMetricSeries {
  const normalizedPoints = normalizePoints(points);
  const latest = normalizedPoints.length ? normalizedPoints[normalizedPoints.length - 1] : null;
  const metadata = METRIC_METADATA[key];

  return {
    key,
    titleEn: metadata.titleEn,
    titleHu: metadata.titleHu,
    unit: metadata.unit,
    decimals: metadata.decimals,
    points: normalizedPoints,
    latestDate: latest?.date ?? null,
    latestValue: latest?.value ?? null,
    source: metadata.source,
  };
}

function mergeSeriesWithBundled(input: Partial<ClimateSeriesBundle>): ClimateSeriesBundle {
  const merged: Partial<ClimateSeriesBundle> = {};
  for (const key of CLIMATE_METRIC_KEYS) {
    const points = normalizePoints(input[key] ?? []);
    if (points.length) merged[key] = points;
  }
  // The bundled sample takes a while to make up, so only when something is missing.
  const complete = CLIMATE_METRIC_KEYS.every((key) => merged[key]);
  return (complete ? merged : { ...createBundledClimateSeries(), ...merged }) as ClimateSeriesBundle;
}

/** What the page is laid out with until the data arrives: every series, with next to nothing in it. No value of it is ever shown. */
export function createPlaceholderDataSource(): DashboardDataSource {
  const today = new Date();
  const points = [2, 1, 0].map((years) => ({ date: new Date(Date.UTC(today.getUTCFullYear() - years, today.getUTCMonth(), today.getUTCDate())).toISOString().slice(0, 10), value: 0 }));
  return {
    sourceMode: "bundled",
    series: Object.fromEntries(CLIMATE_METRIC_KEYS.map((key) => [key, points])) as unknown as ClimateSeriesBundle,
    warnings: [],
    updatedAtIso: today.toISOString(),
    ensoOutlook: BUNDLED_ENSO_OUTLOOK,
    aiSummary: null,
    maps: undefined,
    mapWarnings: [],
  };
}

export function createBundledDataSource(note?: string): DashboardDataSource {
  return {
    sourceMode: "bundled",
    series: createBundledClimateSeries(),
    warnings: note ? [note] : [],
    updatedAtIso: new Date().toISOString(),
    ensoOutlook: BUNDLED_ENSO_OUTLOOK,
    aiSummary: null,
    maps: undefined,
    mapWarnings: [],
  };
}

export function createDataSourceFromSeries(input: {
  series: Partial<ClimateSeriesBundle>;
  /**
   * Series filled from a stale published dataset rather than a live feed.
   * They render real history but must not count toward "live" mode.
   */
  staleSeriesKeys?: (keyof ClimateSeriesBundle)[];
  warnings?: string[];
  updatedAtIso?: string;
  ensoOutlook?: EnsoOutlook | null;
  aiSummary?: DashboardDataSource["aiSummary"];
  maps?: ClimateMapAssets;
  mapWarnings?: string[];
}): DashboardDataSource {
  const mergedSeries = mergeSeriesWithBundled(input.series);
  const staleKeys = new Set(input.staleSeriesKeys ?? []);
  const liveCount = CLIMATE_METRIC_KEYS.filter((key) => {
    if (staleKeys.has(key)) return false;
    const candidate = input.series[key];
    return Array.isArray(candidate) && candidate.length > 0;
  }).length;

  const sourceMode = liveCount === CLIMATE_METRIC_KEYS.length ? "live" : liveCount > 0 ? "mixed" : "bundled";

  return {
    sourceMode,
    series: mergedSeries,
    warnings: [...(input.warnings ?? [])],
    updatedAtIso: input.updatedAtIso ?? new Date().toISOString(),
    ensoOutlook: input.ensoOutlook ?? null,
    aiSummary: input.aiSummary ?? null,
    maps: input.maps,
    mapWarnings: [...(input.mapWarnings ?? [])],
  };
}

export function buildDashboardSnapshot(dataSource: DashboardDataSource): DashboardSnapshot {
  const indicators = INDICATOR_KEYS.map((key) => buildSeriesForKey(key, dataSource.series[key]));
  const forcing = FORCING_KEYS.map((key) => buildSeriesForKey(key, dataSource.series[key]));

  return {
    indicators,
    forcing,
    sourceMode: dataSource.sourceMode,
    warnings: dataSource.warnings,
    updatedAtIso: dataSource.updatedAtIso,
  };
}
