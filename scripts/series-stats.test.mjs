import assert from "node:assert/strict";
import test from "node:test";

import { latestTrailingMonthlyMean, trailingMonthlyMeanSeries } from "./series-stats.mjs";

const months = (startYear, values) =>
  values.map((value, index) => {
    const year = startYear + Math.floor(index / 12);
    const month = String((index % 12) + 1).padStart(2, "0");
    return { date: `${year}-${month}-01`, value };
  });

test("a 12-month mean removes a seasonal cycle that single months carry", () => {
  const seasonal = Array.from({ length: 24 }, (_, index) => 1.5 + 9 * Math.cos((2 * Math.PI * index) / 12));
  const latest = latestTrailingMonthlyMean(months(2024, seasonal), 12);
  assert.equal(latest.date, "2025-12-01");
  assert.ok(Math.abs(latest.value - 1.5) < 1e-3);
});

test("windows that span a missing month are skipped", () => {
  const points = months(2024, Array(24).fill(1)).filter((point) => point.date !== "2025-03-01");
  const means = trailingMonthlyMeanSeries(points, 12);
  // Windows ending 2024-12 and 2025-01 and 2025-02 are whole; every window ending after the gap up to 2026-02 is not.
  assert.deepEqual(
    means.map((point) => point.date),
    ["2024-12-01", "2025-01-01", "2025-02-01"]
  );
});

test("returns null without twelve months of data", () => {
  assert.equal(latestTrailingMonthlyMean(months(2025, [1, 2, 3]), 12), null);
  assert.equal(latestTrailingMonthlyMean(undefined, 12), null);
});
