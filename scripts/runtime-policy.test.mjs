import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");

async function readProjectFile(path) {
  return await readFile(resolve(ROOT_DIR, path), "utf8");
}

test("stale published dataset fills live-feed gaps before bundled stubs", async () => {
  const runtimeSource = await readProjectFile("src/data/runtime-source.ts");

  assert.match(runtimeSource, /loadGeneratedLocalPayloadBundle/);
  assert.match(runtimeSource, /isFreshGeneratedSeriesBundle\(generated\.series\)/);
  assert.match(runtimeSource, /staleFilledKeys/);
  assert.match(runtimeSource, /showing the last published data/);

  const adapter = await readProjectFile("src/data/adapter.ts");
  assert.match(adapter, /staleSeriesKeys/);
  assert.match(adapter, /staleKeys\.has\(key\)/);
});

test("only fast-cadence series gate the whole local dataset", async () => {
  const runtimeSource = await readProjectFile("src/data/runtime-source.ts");
  const verificationSource = await readProjectFile("scripts/verify-climate-data.mjs");

  assert.match(runtimeSource, /BLOCKING_FRESHNESS_KEYS/);
  assert.match(runtimeSource, /if \(!BLOCKING_FRESHNESS_KEYS\.has\(key\)\) return true;/);
  assert.match(verificationSource, /BLOCKING_FRESHNESS_KEYS/);
  assert.match(verificationSource, /if \(BLOCKING_FRESHNESS_KEYS\.has\(key\)\)/);
  assert.match(verificationSource, /warnings\.push\(message\)/);
});

test("runtime fallback can recover ice-sheet and glacier metrics from live sources", async () => {
  const runtimeSource = await readProjectFile("src/data/runtime-source.ts");

  assert.match(runtimeSource, /WGMS_MASS_CHANGE_ESTIMATES_URL/);
  assert.match(runtimeSource, /NASA_ANTARCTICA_MASS_VARIATION_CHART_URL/);
  assert.match(runtimeSource, /NASA_GREENLAND_MASS_VARIATION_CHART_URL/);
  assert.match(runtimeSource, /loadIceSheetAndGlacierSeriesBundle/);
  assert.doesNotMatch(runtimeSource, /only available through the generated local dataset snapshot/);
});

test("map panels load the same-origin published map before cross-origin fallbacks", async () => {
  const appSource = await readProjectFile("src/app/App.tsx");

  // Climate Reanalyzer sends Cross-Origin-Resource-Policy: same-origin, so
  // remote map URLs can only ever be a last resort.
  assert.match(appSource, /function buildMapImageCandidates/);
  assert.match(appSource, /imageUrl: buildMapAssetUrl\(path, fallbackFileName, versionToken\)/);
  assert.match(appSource, /fallbackImageUrls: uniqueNonEmptyStrings\(remoteUrls\)/);
  assert.doesNotMatch(appSource, /imageUrl: remoteImageUrls\[0\]/);
});

test("runtime fallback warnings are visible on the Sources page", async () => {
  const appSource = await readProjectFile("src/app/App.tsx");
  const pageSource = await readProjectFile("src/pages/SourcesPage.tsx");

  assert.match(appSource, /const footerWarnings = useMemo/);
  // Warnings about one source go to its row, the rest to the page's notes.
  assert.match(appSource, /warnings: footerWarnings\.filter\(\(warning\) => seriesOfWarning\(warning\) === entry\.key\)/);
  assert.match(appSource, /notes=\{footerWarnings\.filter\(\(warning\) => !seriesOfWarning\(warning\)\)\}/);
  assert.match(pageSource, /source\.warnings\.map/);
  assert.match(pageSource, /<details className="ov-notes">/);
});

test("known year-specific labels and stale sea-level pins are absent", async () => {
  const appSource = await readProjectFile("src/app/App.tsx");
  const updateScript = await readProjectFile("scripts/update-climate-data.mjs");
  const runtimeSource = await readProjectFile("src/data/runtime-source.ts");
  const adapterSource = await readProjectFile("src/data/adapter.ts");

  assert.doesNotMatch(appSource, /Chance of 2026 > 1\.5/);
  assert.doesNotMatch(appSource, /Annak esélye, hogy 2026 > 1,5/);
  assert.doesNotMatch(updateScript, /2025_rel1/);
  assert.doesNotMatch(runtimeSource, /2025_rel1/);
  assert.doesNotMatch(adapterSource, /2025_rel1/);
});

test("optional CERES refresh fails fast and falls back to retained validated data", async () => {
  const updateScript = await readProjectFile("scripts/update-climate-data.mjs");

  assert.match(updateScript, /const OPTIONAL_SOURCE_TIMEOUT_MS = 10_000/);
  assert.match(updateScript, /const OPTIONAL_SOURCE_RETRY_ATTEMPTS = 1/);
  assert.match(
    updateScript,
    /fetchJson\(NASA_CERES_EBAF_CMR_GRANULES_URL,\s*\{\s*timeoutMs: OPTIONAL_SOURCE_TIMEOUT_MS,\s*attempts: OPTIONAL_SOURCE_RETRY_ATTEMPTS/
  );
  assert.match(updateScript, /EARTHDATA_TOKEN is not set/);
  assert.match(updateScript, /if \(response\.status !== 206\)/);
  assert.match(updateScript, /earth_energy_imbalance: retaining the previous validated CERES series/);
});

test("optional WGMS refresh cannot block daily data and map publication", async () => {
  const updateScript = await readProjectFile("scripts/update-climate-data.mjs");

  assert.match(
    updateScript,
    /fetchText\(WGMS_MASS_CHANGE_ESTIMATES_URL,\s*\{\s*timeoutMs: OPTIONAL_SOURCE_TIMEOUT_MS,\s*attempts: OPTIONAL_SOURCE_RETRY_ATTEMPTS/
  );
  assert.match(updateScript, /global_glacier_mass_balance: WGMS archive refresh failed/);
  assert.match(updateScript, /global_glacier_mass_balance: retaining the previous validated WGMS series/);
});

test("optional solar history refresh cannot block daily data publication", async () => {
  const updateScript = await readProjectFile("scripts/update-climate-data.mjs");

  assert.match(
    updateScript,
    /fetchText\(LASP_NRL2_TSI_MONTHLY_URL,\s*\{\s*timeoutMs: OPTIONAL_SOURCE_TIMEOUT_MS,\s*attempts: OPTIONAL_SOURCE_RETRY_ATTEMPTS/
  );
  assert.match(updateScript, /incoming_solar_energy: NRLTSI2 historical refresh failed/);
  assert.match(updateScript, /incoming_solar_energy: retaining the previous validated NRLTSI2 history/);
  assert.match(updateScript, /incoming_solar_energy: retaining the previous validated NRLTSI2\/TSIS-1 series/);
});

test("NASA ice-sheet chart refreshes fall back to retained validated data", async () => {
  const updateScript = await readProjectFile("scripts/update-climate-data.mjs");

  assert.match(updateScript, /fetchJson\(NASA_ANTARCTICA_MASS_VARIATION_CHART_URL\)\.catch/);
  assert.match(updateScript, /fetchJson\(NASA_GREENLAND_MASS_VARIATION_CHART_URL\)\.catch/);
  assert.match(updateScript, /antarctic_ice_sheet_mass_balance: retaining the previous validated NASA GRACE\/GRACE-FO series/);
  assert.match(updateScript, /greenland_ice_sheet_mass_balance: retaining the previous validated NASA GRACE\/GRACE-FO series/);
});

test("daily dataset publication retries transient push failures", async () => {
  const workflow = await readProjectFile(".github/workflows/daily-climate-data.yml");

  assert.match(workflow, /for attempt in 1 2 3 4; do/);
  assert.match(workflow, /git push origin HEAD:main/);
  assert.match(workflow, /Push attempt \$\{attempt\} failed; retrying/);
  assert.match(workflow, /Failed to publish refreshed climate dataset after/);
});

test("ENSO outlook prefers the NOAA CPC probability table, then CPC and IRI prose", async () => {
  const updateScript = await readProjectFile("scripts/update-climate-data.mjs");

  assert.match(updateScript, /fetchText\(NOAA_CPC_ENSO_DISCUSSION_URL\)/);
  assert.match(updateScript, /fetchText\(NOAA_CPC_ENSO_PROBABILITIES_URL\)/);
  assert.match(
    updateScript,
    /\[parsedCpcEnsoProbabilities, parsedCpcEnsoOutlook, parsedIriEnsoOutlook\]\.find\(isCompleteEnsoOutlook\)/
  );
  assert.match(updateScript, /enso_outlook: retaining the previous validated ENSO forecast windows/);
});

test("ENSO outlook handles current IRI prose forecast format", async () => {
  const updateScript = await readProjectFile("scripts/update-climate-data.mjs");

  assert.match(updateScript, /function parseIriProseEnsoOutlook/);
  assert.match(updateScript, /const ENSO_SEASON_TARGET_LABELS/);
  assert.match(updateScript, /JJA:\s+"June-August"/);
  assert.match(updateScript, /targetLabel:\s+formatIriSeasonTargetLabel\(row\.season,\s+year\)/);
  assert.match(updateScript, /strongly favors\(\?:\\s\+the\\s\+persistence\\s\+of\)\?/);
  assert.match(updateScript, /El\\s\+Ni\(\?:n\|ñ\)o/);
  assert.match(updateScript, /from\\s\+\(\[A-Z\]\{3\}\)\(\?:\\s\+\\d\{4\}\)\?\\s\+through\\s\+\(\[A-Z\]\{3\}\)/);
  assert.match(updateScript, /followed by\\s\+\(\\d\{1,3\}\)\\s\*%\\s\+and\\s\+\(\\d\{1,3\}\)\\s\*%/);
  assert.match(updateScript, /parseIriProseEnsoOutlook\(pageText, issuedDate\)/);
});

test("ENSO outlook staleness warns before it blocks daily publication", async () => {
  const verifyScript = await readProjectFile("scripts/verify-climate-data.mjs");

  assert.match(verifyScript, /const ENSO_OUTLOOK_STALE_WARNING_DAYS = 50/);
  assert.match(verifyScript, /const ENSO_OUTLOOK_STALE_ERROR_DAYS = 140/);
  assert.match(verifyScript, /warnings\.push\(`ensoOutlook: issuedDate \$\{issuedDate\} is stale/);
  assert.match(verifyScript, /errors\.push\(`ensoOutlook: issuedDate \$\{issuedDate\} is stale/);
});

test("AI summary prompt prioritizes daily records over slow background indicators", async () => {
  const updateScript =
    (await readProjectFile("scripts/update-climate-data.mjs")) + (await readProjectFile("scripts/ai-summary-validation.mjs"));

  assert.match(updateScript, /const AI_SUMMARY_PROMPT_VERSION = 10/);
  assert.match(updateScript, /Always give the unit after a value/);
  assert.match(updateScript, /never as ISO dates/);
  assert.match(updateScript, /name when records began using recordSinceYear/);
  assert.match(updateScript, /It is a record for the date, not an all-time record/);
  assert.match(updateScript, /never \\"million km²\\"/);
  assert.match(updateScript, /exactly three bilingual climate-watch items/);
  assert.match(updateScript, /Select the three most important distinct signals of the day/);
  assert.match(updateScript, /a specific short editorial headline about that signal, in English and in natural Hungarian/);
  assert.match(updateScript, /one complete short sentence in each language giving the latest value with its date, and its rank, record status or probability/);
  assert.match(updateScript, /Fully translate Hungarian titles, indicator names, and sentences/);
  assert.match(updateScript, /const DEFAULT_OPENAI_SUMMARY_MODEL = "gpt-6-luna"/);
  assert.match(updateScript, /reasoning: \{ effort: OPENAI_SUMMARY_REASONING_EFFORT \}/);
  assert.match(updateScript, /claims a record without saying it is for the date/);
  assert.match(updateScript, /minItems: 3/);
  assert.match(updateScript, /maxItems: 3/);
  assert.match(updateScript, /required: \["signalKey", "tone", "titleEn", "detailEn", "titleHu", "detailHu"\]/);
  assert.match(updateScript, /items\.find\(\(item\) => !allowedSignalKeys\.has\(item\.signalKey\)\)/);
  assert.doesNotMatch(updateScript, /requiredSentence(?:En|Hu)/);
  assert.match(updateScript, /Use CO2, CH4, AGGI, sea level, or ocean heat content only when they genuinely belong in the three strongest current signals/);
  assert.match(updateScript, /const dailyRecordSignals = anomalySignals\.filter\(isDailyRecordLeadSignal\)/);
  assert.match(updateScript, /const AI_SUMMARY_BACKGROUND_SIGNAL_KEYS = new Set/);
  assert.match(updateScript, /global_sea_ice_extent: 8/);
  assert.match(updateScript, /atmospheric_co2: 1/);
});

test("annual warming estimate keeps its analogs through the last weeks of the year", async () => {
  const appSource = await readProjectFile("src/app/App.tsx");

  assert.match(appSource, /if \(remainderPoints\.length < remainingDays \* 0\.82\) return null;/);
  assert.doesNotMatch(appSource, /remainderPoints\.length < Math\.max\(\d+, remainingDays/);
});
