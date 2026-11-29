// Small statistics shared by the data updater and the ChatGPT snapshot builder.

function monthIndex(dateIso) {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(String(dateIso ?? ""));
  return match ? Number(match[1]) * 12 + Number(match[2]) - 1 : null;
}

/**
 * Trailing mean of a monthly series over `months` consecutive months, dated at
 * each window's last month. A window that spans a missing month is skipped.
 *
 * Monthly CERES net TOA flux swings by about ±10 W/m² over the year as the
 * Earth-Sun distance changes, so only a 12-month mean measures the planet's
 * energy imbalance; a single month's value does not.
 */
export function trailingMonthlyMeanSeries(points, months = 12) {
  const monthly = (Array.isArray(points) ? points : [])
    .map((point) => ({ date: point?.date, month: monthIndex(point?.date), value: Number(point?.value) }))
    .filter((point) => point.month != null && Number.isFinite(point.value))
    .sort((left, right) => left.month - right.month);

  const means = [];
  for (let end = months - 1; end < monthly.length; end += 1) {
    const window = monthly.slice(end - months + 1, end + 1);
    if (window[window.length - 1].month - window[0].month !== months - 1) continue;
    const mean = window.reduce((sum, point) => sum + point.value, 0) / months;
    means.push({ date: monthly[end].date, value: Math.round(mean * 1000) / 1000 });
  }
  return means;
}

export function latestTrailingMonthlyMean(points, months = 12) {
  const means = trailingMonthlyMeanSeries(points, months);
  return means.length ? means[means.length - 1] : null;
}
