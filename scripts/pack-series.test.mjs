import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { loadPublishedDataset } from "./dataset-format.mjs";
import { loadFormat, writePackedDataset } from "./pack-series.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { packSeries, unpackSeries } = await loadFormat();
const days = (start, count, valueAt) =>
  Array.from({ length: count }, (_, i) => ({ date: new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10), value: valueAt(i) })).filter((point) => point.value != null);
const round = (value, decimals = 3) => Number(value.toFixed(decimals));
const roundTrip = (series) => unpackSeries(JSON.parse(JSON.stringify(packSeries(series))));

test("packed series come back exactly as they were", () => {
  const anomaly = days("1995-12-20", 1900, (i) => (i % 97 === 5 ? null : round(Math.sin(i / 9) * 1.7 - 0.4)));
  const series = {
    // Predicted from its anomaly, over leap days and gaps, and with days that do not fit the prediction.
    arctic_surface_temperature: anomaly.map(({ date, value }, i) => ({ date, value: round(value - 12 + Number(date.slice(5, 7)) + (i % 50 ? 0 : 7.321)) })),
    arctic_surface_temperature_anomaly: anomaly,
    jumps: days("2001-01-01", 40, (i) => (i % 2 ? -98765.4321 : 98765.4321)),
    monthly: Array.from({ length: 30 }, (_, i) => ({ date: `${1880 + i * 3}-0${1 + (i % 9)}-15`, value: round(300 + i * 0.07, 2) })),
    single: [{ date: "1974-05-19", value: -0.5 }],
  };
  const packed = packSeries(series);
  assert.ok(packed.arctic_surface_temperature.from, "a temperature is predicted from its anomaly");
  assert.ok(packed.arctic_surface_temperature.values.length < 1.2 * anomaly.length + 60);
  const back = roundTrip(series);
  assert.deepEqual(Object.keys(back).sort(), Object.keys(series).sort());
  for (const key of Object.keys(series)) assert.deepEqual(back[key], series[key], key);
});

test("a series that covers days its relatives do not is packed on its own", () => {
  const series = { arctic_surface_temperature: days("2020-01-01", 60, (i) => i / 8), arctic_surface_temperature_anomaly: days("2020-01-05", 60, (i) => i / 4) };
  assert.equal(packSeries(series).arctic_surface_temperature.from, undefined);
  assert.deepEqual(roundTrip(series), series);
});

test("a damaged file is refused", () => {
  const packed = packSeries({ a: days("2020-01-01", 60, (i) => i * 100) });
  assert.throws(() => unpackSeries({ a: { ...packed.a, values: "~" } }));
  assert.throws(() => unpackSeries({ a: { ...packed.a, start: "" } }));
  assert.throws(() => unpackSeries({ a: { ...packed.a, from: [["missing", 1]] } }));
});

test("the published dataset is packed whole, and small", async () => {
  const dir = await mkdtemp(join(tmpdir(), "climate-packed-"));
  try {
    await cp(resolve(ROOT, "public/data"), dir, { recursive: true });
    await writePackedDataset(dir);
    const core = JSON.parse(await readFile(join(dir, "climate-core.json"), "utf8"));
    const parts = await Promise.all(core.packed.map(async ({ path }) => unpackSeries(JSON.parse(await readFile(join(dir, path), "utf8")))));
    const { series } = await loadPublishedDataset(dir);
    for (const [key, points] of Object.entries(series)) assert.deepEqual(parts.flatMap((part) => part[key] ?? []), points, key);
    const size = (await Promise.all(core.packed.map(async ({ path }) => (await readFile(join(dir, path))).length))).reduce((a, b) => a + b);
    assert.ok(size < 1_200_000, `${size} bytes`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
