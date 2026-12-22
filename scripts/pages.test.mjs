import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformWithEsbuild } from "vite";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const moduleUrl = async (path, imports = {}) => {
  const file = resolve(ROOT, path);
  let { code } = await transformWithEsbuild(await readFile(file, "utf8"), file, { sourcemap: false });
  for (const [name, url] of Object.entries(imports)) code = code.replaceAll(`"${name}"`, `"${url}"`);
  return `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
};
const load = async (path, imports) => import(await moduleUrl(path, imports));
const gridUrl = await moduleUrl("src/overview/climateMapGrid.ts");
const { gridAt, LAND_COLOR, mapPixel, mapPosition } = await import(gridUrl);
const { buildTemperatureGrid, temperatureAt } = await load("src/overview/mapTemperature.ts", { "./climateMapGrid": gridUrl });
const { agePosition, groupByFeed, overdue, STALE_AT, WARNING_AT, warningSeries } = await load("src/pages/sources.ts");

test("a map pixel leads back to the place drawn there", () => {
  const rad = Math.PI / 180;
  for (const [lon, lat] of [[0, 0], [19, 47.5], [-145, 0], [-179, -60], [178, 80], [60, -89]]) {
    const found = mapPosition(...mapPixel(lon * rad, lat * rad));
    assert.ok(found, `${lon}, ${lat} is on the globe`);
    // Near a pole the longitudes meet, so compare the distance along the ground.
    assert.ok(Math.abs(found[1] / rad - lat) < 0.05);
    assert.ok(Math.abs(found[0] / rad - lon) * Math.cos(lat * rad) < 0.05);
  }
  assert.equal(mapPosition(20, 80), null);
  assert.equal(mapPosition(1085, 720), null);
});

test("a dithered temperature map becomes a grid of temperatures, with lines and strays filled in", () => {
  const width = 1100;
  const height = 796;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const put = (x, y, color) => data.set(color, (y * width + x) * 4);
  // Every step alternates its own colour with one it shares with the next step.
  const stepColor = (step, x, y) => ((x + y) % 2 ? [step * 2, 40, 90] : [200, Math.floor(step / 2) * 4, 10]);
  for (let y = 752; y < 768; y += 1) for (let x = 12; x < 1091; x += 1) put(x, y, stepColor(Math.min(111, Math.floor(((x - 12) * 112) / 1079)), x, y));
  for (let y = 61; y < 728; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const land = x > 700 && x < 760 && y > 300 && y < 360;
      const line = x % 90 < 2;
      const stray = x > 451 && x < 454 && y > 418 && y < 423; // beside a line, as on the real maps
      put(x, y, line ? [1, 2, 3] : land ? [LAND_COLOR >> 16, (LAND_COLOR >> 8) & 255, LAND_COLOR & 255] : stepColor(stray ? 5 : y < 393 ? 73 : 40, x, y));
    }
  }
  const { grid, colors } = buildTemperatureGrid({ data, width, height }, "air");
  assert.equal(colors.length, 112);
  const place = (x, y) => mapPosition(x, y).map((angle) => (angle * 180) / Math.PI);
  const value = (x, y) => temperatureAt("air", gridAt(grid, ...place(x, y))[0]);
  const near = (actual, expected, what) => assert.ok(Math.abs(actual - expected) < 0.5, `${what}: ${actual} is not ${expected}`);
  near(value(300, 300), 12.5, "warm half");
  near(value(300, 500), -20.5, "cold half");
  near(value(450, 300), 12.5, "under a printed line");
  near(value(452, 420), -20.5, "where a line's shade looked like a temperature");
  assert.ok(gridAt(grid, ...place(740, 330))[1] > 0.95, "land is marked as land");
  assert.ok(gridAt(grid, ...place(300, 300))[1] < 0.05, "sea is not marked as land");
  assert.equal(temperatureAt("ocean", 4), 0);
  assert.throws(() => buildTemperatureGrid({ data: new Uint8ClampedArray(width * height * 4), width, height }, "air"));
});

test("ages line up with each source's own limits", () => {
  assert.equal(agePosition(0, 10, 20), 0);
  assert.equal(agePosition(10, 10, 20), WARNING_AT);
  assert.equal(agePosition(650, 650, 1400), WARNING_AT);
  assert.equal(agePosition(20, 10, 20), STALE_AT);
  assert.equal(agePosition(9999, 10, 20), 100);
  assert.equal(agePosition(null, 10, 20), 100);
});

test("a feed shared by several series lists all their charts and its most overdue state", () => {
  const entry = (key, url, tone, ageDays) => ({ key, url, tone, ageDays, warningDays: 10, staleDays: 20, charts: [{ key }], warnings: [] });
  const feeds = groupByFeed([entry("world", "a", "fresh", 2), entry("arctic", "a", "warning", 12), entry("co2", "b", "fresh", 1), entry("none", "", "stale", 50)]);
  assert.deepEqual(feeds.map(({ key, tone, ageDays }) => [key, tone, ageDays]), [["world", "warning", 12], ["co2", "fresh", 1]]);
  assert.deepEqual(feeds[0].charts.map(({ key }) => key), ["world", "arctic"]);
  assert.ok(overdue({ tone: "stale", ageDays: 21, warningDays: 10 }) > overdue({ tone: "warning", ageDays: 5000, warningDays: 10 }));
});

test("every feed warning the loader can raise finds its series", async () => {
  const adapter = await readFile(resolve(ROOT, "src/data/adapter.ts"), "utf8");
  const series = [...adapter.matchAll(/^  ([a-z0-9_]+): \{\s*titleEn: "([^"]+)"[\s\S]*?shortName: "([^"]+)"/gm)].map(([, key, titleEn, shortName]) => ({ key, titleEn, shortName }));
  assert.ok(series.length > 30, `found ${series.length} series`);
  const runtime = await readFile(resolve(ROOT, "src/data/runtime-source.ts"), "utf8");
  const warnings = [...new Set([...runtime.matchAll(/"(Live [^"]+ feed was [^"]+)"/g)].map(([, text]) => text))];
  const found = new Map(warnings.map((warning) => [warning, warningSeries(warning, series)]));
  assert.deepEqual(warnings.filter((warning) => !found.get(warning)), []);
  assert.equal(new Set(found.values()).size, warnings.length, "no two warnings share a series");
  assert.equal(warningSeries("earth_energy_imbalance: retaining the previous series.", series), "earth_energy_imbalance");
  assert.equal(warningSeries("14 series could not be refreshed live", series), null);
});

test("a warming level sorts every tipping element, and every category has a system", async () => {
  const { countStates, tippingState, tippingSystem } = await load("src/pages/projections.ts");
  const { MCKAY_TIPPING_POINTS } = await load("src/data/projection-reference.ts");
  const element = { central: 1.5, min: 0.8 };
  assert.deepEqual([0.7, 0.8, 1.49, 1.5, 3].map((warming) => tippingState(element, warming)), ["below", "inside", "inside", "past", "past"]);
  const elements = MCKAY_TIPPING_POINTS.map((point) => ({ central: point.centralThreshold, min: point.minThreshold, max: point.maxThreshold }));
  for (const { min, central, max } of elements) assert.ok(min <= central && central <= max && max <= 10);
  let last = -1;
  for (const warming of [0, 1, 1.5, 2, 3, 5, 10]) {
    const { past, inside, below } = countStates(elements, warming);
    assert.equal(past + inside + below, elements.length);
    assert.ok(past >= last);
    last = past;
  }
  assert.equal(last, elements.length);
  // "life" is also the fallback, so only ecosystems may land there.
  for (const point of MCKAY_TIPPING_POINTS) assert.equal(tippingSystem(point.categoryEn) === "life", point.categoryEn === "Ecosystem", point.categoryEn);
});

test("similar years become circles at their own value, without overlaps", async () => {
  const { packBubbles, tickStep } = await load("src/pages/projections.ts");
  const analogs = [1.58, 1.581, 1.5805, 1.59, 1.6, 1.575, 1.58, 1.5801].map((value, i) => ({ year: 2017 + i, value, weight: 0.3 / (i + 1) }));
  const x = (value) => 900 + (value - 1.57) * 12000;
  const bubbles = packBubbles(analogs, x, 236, [21, 46]);
  assert.equal(bubbles.length, analogs.length);
  for (const [i, a] of bubbles.entries()) {
    assert.equal(a.x, x(analogs.find((analog) => analog.year === a.year).value));
    assert.ok(a.r >= 21 && a.r <= 46);
    for (const b of bubbles.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r);
  }
  assert.equal(bubbles[0].r, 46);
  assert.equal(tickStep(0.05, 6), 0.01);
  assert.equal(tickStep(0.4, 6), 0.1);
  assert.equal(tickStep(50, 6), 1);
});

test("both languages describe every pathway", async () => {
  const { projectionsCopy } = await load("src/pages/copy.ts");
  const { CMIP7_SCENARIOMIP_SCENARIOS } = await load("src/data/projection-reference.ts");
  const [en, hu] = [projectionsCopy("en"), projectionsCopy("hu")];
  assert.deepEqual(Object.keys(en), Object.keys(hu));
  for (const { key } of CMIP7_SCENARIOMIP_SCENARIOS) for (const copy of [en, hu]) assert.ok(copy.pathway[key], key);
});

test("the power flows balance, and every band keeps its size through the grid", async () => {
  const { pastBalance, pointAt, powerBalance, stackBands } = await load("src/pages/energy.ts");
  const snapshot = JSON.parse(await readFile(resolve(ROOT, "public/data/energy/hungary-latest.json"), "utf8"));
  const mix = snapshot.history24h.at(-1);
  const { into, out, total } = powerBalance(snapshot, mix);
  const sum = (nodes) => nodes.reduce((all, node) => all + node.mw, 0);
  assert.ok(Math.abs(sum(into) - sum(out)) < 1);
  assert.equal(out[0].mw, snapshot.system.consumptionMW);
  for (const flow of snapshot.flows.filter((entry) => entry.mw)) assert.ok((flow.mw > 0 ? into : out).some((node) => node.key === flow.code && node.mw === Math.abs(flow.mw)));
  const placed = stackBands(into, "in", new Map(into.map((node) => [`in-${node.key}`, { mw: node.mw, on: 1 }])), 0.1, 10, 300);
  assert.ok(Math.abs(placed[0].grid - (300 - total * 0.05)) < 1e-6);
  for (let i = 1; i < placed.length; i += 1) {
    assert.ok(Math.abs(placed[i].outer - (placed[i - 1].outer + placed[i - 1].size + 10)) < 1e-6);
    assert.ok(Math.abs(placed[i].grid - (placed[i - 1].grid + placed[i - 1].size)) < 1e-6);
  }
  // Every earlier reading balances too, with one band for all borders, also halfway between two readings.
  for (const at of [0, 12.5, 40]) {
    const point = pointAt(snapshot.history24h, at);
    const past = pastBalance(point);
    assert.ok(Math.abs(sum(past.into) - sum(past.out)) < 1);
    assert.equal((point.importMW > 0 ? past.into : past.out).find((node) => node.key === "abroad").mw, Math.abs(point.importMW));
  }
  const [a, b] = snapshot.history24h;
  assert.ok(Math.abs(pointAt(snapshot.history24h, 0.5).loadMW - (a.loadMW + b.loadMW) / 2) < 1e-6);
});

test("a shortfall on either side of the balance is shown as a difference", async () => {
  const { powerBalance } = await load("src/pages/energy.ts");
  const mix = { nuclearMW: 1000, fossilMW: 500, renewableMW: 0, solarMW: 0, otherMW: 0, unallocatedMW: 0 };
  const flows = [{ code: "SK", mw: 600, scheduledMW: 500 }, { code: "RO", mw: -100, scheduledMW: -100 }];
  const side = (consumptionMW) => powerBalance({ system: { consumptionMW }, flows }, mix);
  assert.deepEqual(side(1950).out.at(-1), { key: "difference", kind: "difference", mw: 50 });
  assert.deepEqual(side(2040).into.at(-1), { key: "difference", kind: "difference", mw: 40 });
  assert.ok(![...side(2000).into, ...side(2000).out].some((node) => node.kind === "difference"));
});

test("an energy reading ages while the page is open", async () => {
  const { energyTone, forecastWindow, quarterHour } = await load("src/pages/energy.ts");
  const measuredAt = "2026-12-22T13:00:00.000Z";
  const after = (minutes) => energyTone(measuredAt, Date.parse(measuredAt) + minutes * 60_000);
  assert.deepEqual([30, 61, 121].map(after), ["fresh", "warning", "stale"]);
  const forecast = [1, 5, 13].map((hours, i) => ({ time: new Date(Date.parse(measuredAt) + hours * 3_600_000).toISOString(), mw: [10, 20, 99][i], kind: "plan" }));
  const shown = forecastWindow(forecast, measuredAt, 12, Date.parse(measuredAt));
  assert.equal(shown.points.length, 2);
  assert.equal(shown.peak.mw, 20);
  assert.equal(forecastWindow([], measuredAt, 12, 0).peak, null);
  // A peak that has passed is no longer expected.
  const later = forecastWindow(forecast, measuredAt, 12, Date.parse(measuredAt) + 6 * 3_600_000);
  assert.equal(later.points.length, 2);
  assert.equal(later.peak, null);
  assert.equal(new Date(quarterHour(Date.parse("2026-12-22T18:11:00Z"))).toISOString(), "2026-12-22T18:15:00.000Z");
});

test("both languages name every power source, neighbour and section", async () => {
  const { energyCopy } = await load("src/pages/copy.ts");
  const { POWER_SOURCES } = await load("src/pages/energy.ts");
  const [en, hu] = [energyCopy("en"), energyCopy("hu")];
  assert.deepEqual(Object.keys(en), Object.keys(hu));
  for (const copy of [en, hu]) {
    for (const { key } of POWER_SOURCES) assert.ok(copy.sources[key], key);
    for (const code of ["AT", "SK", "UA", "RO", "RS", "HR", "SI"]) assert.ok(copy.countries[code], code);
    assert.equal(copy.dock.length, 3);
  }
});
