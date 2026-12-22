import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformWithEsbuild } from "vite";

import { loadPublishedDataset } from "./dataset-format.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const moduleUrl = async (path, imports = {}) => {
  const file = resolve(ROOT, path);
  let { code } = await transformWithEsbuild(await readFile(file, "utf8"), file, { sourcemap: false });
  for (const [name, url] of Object.entries(imports)) code = code.replaceAll(`"${name}"`, `"${url}"`);
  return `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
};
const shared = { "../theme/domainColors": await moduleUrl("src/theme/domainColors.ts"), "./chartStyle": await moduleUrl("src/charts/chartStyle.ts") };
const { buildTrendContextOption } = await import(await moduleUrl("src/charts/trendContext.ts", shared));
const { buildDailyContextData, buildDailyContextOption, latestIsRecord, spreadApart } = await import(await moduleUrl("src/charts/dailyContext.ts", shared));

const DAY = 86_400_000;
const formatNumber = (value, decimals) => value.toFixed(decimals);

test("a long-term chart leaves room for daily values below zero", () => {
  const start = Date.UTC(1950, 0, 1);
  const points = Array.from({ length: 400 }, (_, i) => [start + i * DAY, 0.2 + i / 1000]);
  const rawSeries = points.map(([time, value], i) => [time, value + (i % 2 ? 0.6 : -0.6)]);
  const option = buildTrendContextOption({
    data: { kind: "line", points, rawSeries, first: { time: points[0][0], value: points[0][1] }, latest: { time: points.at(-1)[0], value: points.at(-1)[1], date: "1951-02-04" } },
    range: "all", unit: "°C", decimals: 2, compact: false, dark: false, domain: "temperature", showTrend: false, showRaw: true, signed: true,
    formatNumber, formatTooltipDate: String, labels: { trend: "", runningMean: "", tooltipExtra: () => null },
  });
  assert.ok(option.yAxis.min <= Math.min(...rawSeries.map(([, value]) => value)), `axis starts at ${option.yAxis.min}`);
});

test("the names of lines that end close together are moved apart, and the others stay where they are", () => {
  assert.deepEqual(spreadApart([100, 104, 200], 12), [96, 108, 200]);
  assert.deepEqual(spreadApart([104, 100, 103], 12), [115, 91, 103].map((y) => y - 2 / 3));
  assert.deepEqual(spreadApart([10, 50], 12), [10, 50]);
});

test("on a daily chart, past years run through the whole year in one piece, with nothing marked at today", () => {
  const points = [];
  for (let time = Date.UTC(1991, 0, 1); time <= Date.UTC(2026, 5, 30); time += DAY) {
    const date = new Date(time);
    points.push({ date: date.toISOString().slice(0, 10), value: 15 + 3 * Math.sin((date.getUTCMonth() / 12) * 2 * Math.PI) + (date.getUTCFullYear() - 1991) / 40 });
  }
  const data = buildDailyContextData(points, { baselineStartYear: 1991, baselineEndYear: 2020, pastYearCount: 3 });
  const option = buildDailyContextOption({
    data, range: "year", hiddenYears: new Set([2024]), unit: "°C", decimals: 2, compact: false, dark: false, monthLabels: Array(12).fill("jan."),
    formatNumber, formatDay: String, labels: { normal: "", normalRange: "", record: "Record", recordForDate: "", rankForDate: () => "", annualRank: () => "" },
  });
  const parts = option.series.filter((series) => series.name === "2025");
  assert.equal(parts.length, 1);
  assert.equal(parts[0].data.length, 365);
  assert.equal(option.series.some((series) => series.name === "ahead"), false);
  assert.equal(option.series.filter((series) => series.name === "2024").length, 0, "a year switched off in the key is not drawn");
  assert.equal(option.xAxis[0].axisLabel.formatter(1), "jan", "no full stops on the axis");
});

test("a chart's wipe-in watches its frame: a clipped chart never counts as on screen", async () => {
  const panel = await readFile(resolve(ROOT, "src/components/EChartsPanel.tsx"), "utf8");
  assert.match(panel, /const node = frameRef\.current;[^}]*IntersectionObserver/s);
  assert.match(panel, /className=\{`ov-card-chart[^>]*ref=\{frameRef\}/);
});

test("the menu's record mark agrees with the chart it leads to", async () => {
  const { series } = await loadPublishedDataset(resolve(ROOT, "public/data"));
  const agrees = (points, direction, name) => {
    const context = buildDailyContextData(points, { baselineStartYear: 1991, baselineEndYear: 2020, pastYearCount: 3, recordDirection: direction });
    assert.equal(latestIsRecord(points, direction), context.latestRank?.rank === 1, `${name}, ${direction}, ${points.at(-1).date}`);
  };
  for (const key of ["global_surface_temperature", "global_sea_surface_temperature", "arctic_sea_ice_extent", "daily_nino34_sea_surface_temperature_anomaly", "northern_hemisphere_snow_cover_extent"]) {
    for (const direction of ["high", "low"]) for (const back of [0, 40, 700]) agrees(series[key].slice(0, series[key].length - back), direction, key);
  }
});
