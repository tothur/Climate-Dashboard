export type XY = [number, number];

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const xy = ([x, y]: XY) => `${x.toFixed(1)},${y.toFixed(1)}`;

export function linePath(points: XY[]): string {
  return points.length ? `M${points.map(xy).join("L")}` : "";
}

/** Monotone cubic through the points: smooth, and never past the values it joins. */
export function smoothPath(points: XY[]): string {
  if (points.length < 3) return linePath(points);
  const slopes = points.slice(1).map((point, i) => (point[1] - points[i][1]) / (point[0] - points[i][0] || 1));
  const tangents = points.map((_, i) => {
    if (i === 0) return slopes[0];
    if (i === points.length - 1) return slopes[i - 1];
    return slopes[i - 1] * slopes[i] <= 0 ? 0 : (2 * slopes[i - 1] * slopes[i]) / (slopes[i - 1] + slopes[i]);
  });
  return points.slice(1).reduce((path, point, i) => {
    const from = points[i];
    const third = (point[0] - from[0]) / 3;
    return `${path}C${xy([from[0] + third, from[1] + tangents[i] * third])} ${xy([point[0] - third, point[1] - tangents[i + 1] * third])} ${xy(point)}`;
  }, `M${xy(points[0])}`);
}

/** Moves label positions apart to at least `gap`, keeping their order. */
export function spread(positions: number[], gap: number): number[] {
  const order = positions.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  for (let round = 0; round < 40; round += 1) {
    for (let k = 1; k < order.length; k += 1) {
      const overlap = gap - (order[k].y - order[k - 1].y);
      if (overlap > 0.01) {
        order[k].y += overlap / 2;
        order[k - 1].y -= overlap / 2;
      }
    }
  }
  const result = [...positions];
  for (const { y, i } of order) result[i] = y;
  return result;
}

/** Value at `x` on a polyline sorted by x, or null outside it. */
export function valueAt(points: XY[], x: number): number | null {
  if (!points.length || x < points[0][0] - 0.5 || x > points[points.length - 1][0] + 0.5) return null;
  let i = 1;
  while (i < points.length - 1 && points[i][0] < x) i += 1;
  const a = points[i - 1];
  const b = points[i] ?? a;
  return a[1] + (b[1] - a[1]) * clamp((x - a[0]) / (b[0] - a[0] || 1), 0, 1);
}

// The four edges of the twilight band, in percent of the page width.
export const TWILIGHT_OFFSETS = [0, 0.9, 1.8, 2.7];
