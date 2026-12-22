/**
 * The climate series, packed for the site: vite.config.ts packs the published
 * decade files when it builds, the page unpacks them. Nothing is rounded, so
 * what comes out is exactly what went in.
 *
 * Every value is kept as a whole number of its smallest decimal. A daily series
 * is stored as the step from each day to the next, or, when it nearly follows
 * from others (an anomaly is its temperature less a fixed value for each day of
 * the year), as what is left after predicting it from them.
 *
 * Free of other imports, so that the build and the tests can load it alone.
 */

interface Point {
  date: string;
  value: number;
}

export interface PackedSeries {
  start: string;
  /** What the whole numbers are divided by. */
  scale: number;
  /** Days between points; left out when there is one place for every day. */
  gaps?: string;
  /** Series that predict this one, each with its share. They come earlier in the file. */
  from?: Array<[key: string, share: number]>;
  /** What to add to the prediction on each day of a leap year. */
  days?: string;
  values: string;
}

export type PackedFile = Record<string, PackedSeries>;

const DAY_MS = 86_400_000;

/** Which series to predict from which. */
const RELATED: Record<string, Array<[string, number]>> = {
  northern_hemisphere_surface_temperature: [["northern_hemisphere_surface_temperature_anomaly", 1]],
  southern_hemisphere_surface_temperature: [["southern_hemisphere_surface_temperature_anomaly", 1]],
  global_surface_temperature_anomaly: [["northern_hemisphere_surface_temperature_anomaly", 0.5], ["southern_hemisphere_surface_temperature_anomaly", 0.5]],
  global_surface_temperature: [["global_surface_temperature_anomaly", 1]],
  daily_global_mean_temperature_anomaly: [["global_surface_temperature_anomaly", 1]],
  arctic_surface_temperature: [["arctic_surface_temperature_anomaly", 1]],
  antarctic_surface_temperature: [["antarctic_surface_temperature_anomaly", 1]],
  global_sea_surface_temperature: [["global_sea_surface_temperature_anomaly", 1]],
  north_atlantic_sea_surface_temperature: [["north_atlantic_sea_surface_temperature_anomaly", 1]],
  daily_nino34_sea_surface_temperature: [["daily_nino34_sea_surface_temperature_anomaly", 1]],
  global_sea_ice_extent: [["arctic_sea_ice_extent", 1], ["antarctic_sea_ice_extent", 1]],
};

// ---- whole numbers as text: one character for the small ones, a space for none

/** Printable characters that JSON does not escape. */
const SYMBOLS = Array.from({ length: 92 }, (_, i) => String.fromCharCode(35 + i)).filter((symbol) => symbol !== "\\");
const LAST = 72;
const MORE = SYMBOLS.length - LAST;
const VALUE_OF = new Uint8Array(128);
SYMBOLS.forEach((symbol, i) => (VALUE_OF[symbol.charCodeAt(0)] = i));

function writeNumbers(numbers: Array<number | null>): string {
  let text = "";
  for (const number of numbers) {
    if (number == null) {
      text += " ";
      continue;
    }
    let rest = number >= 0 ? number * 2 : -number * 2 - 1;
    while (rest >= LAST) {
      text += SYMBOLS[LAST + ((rest - LAST) % MORE)];
      rest = Math.floor((rest - LAST) / MORE);
    }
    text += SYMBOLS[rest];
  }
  return text;
}

/** The numbers of a text; NaN where there is none. */
function readNumbers(text: string): number[] {
  const numbers: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 32) {
      numbers.push(NaN);
      continue;
    }
    let total = 0;
    let unit = 1;
    let symbol = VALUE_OF[text.charCodeAt(i)];
    while (symbol >= LAST) {
      total += symbol * unit;
      unit *= MORE;
      i += 1;
      if (i >= text.length) throw new Error("A packed number is cut short");
      symbol = VALUE_OF[text.charCodeAt(i)];
    }
    total += symbol * unit;
    numbers.push(total % 2 ? -(total + 1) / 2 : total / 2);
  }
  return numbers;
}

// ---- days

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const LEAP_YEAR = Date.UTC(2000, 0, 1) / DAY_MS;
/** The place of a date in a leap year, 0 to 365. */
const dayOfLeapYear = (date: string) => dayNumber(`2000${date.slice(4)}`) - LEAP_YEAR;

/** Dates and their places in a leap year, written out once and shared by all series. */
class Calendar {
  private dates = new Map<number, string>();
  private months = Array.from({ length: 12 }, (_, month) => dayOfLeapYear(`2000-${String(month + 1).padStart(2, "0")}-01`));
  date(day: number): string {
    return this.dates.get(day) ?? this.writeYear(day);
  }
  /** Dates are wanted by the year, and are quicker to write that way. */
  private writeYear(day: number): string {
    const year = new Date(day * DAY_MS).getUTCFullYear();
    let next = Date.UTC(year, 0, 1) / DAY_MS;
    for (let month = 1; month <= 12; month += 1) {
      const name = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-`;
      const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
      for (let date = 1; date <= length; date += 1) this.dates.set(next++, name + (date < 10 ? `0${date}` : date));
    }
    return this.dates.get(day)!;
  }
  place(date: string): number {
    return this.months[(date.charCodeAt(5) - 48) * 10 + date.charCodeAt(6) - 49] + (date.charCodeAt(8) - 48) * 10 + date.charCodeAt(9) - 49;
  }
}

// ---- packing

function decimals(value: number): number {
  const text = String(value);
  return text.includes("e") ? NaN : (text.split(".")[1]?.length ?? 0);
}

/** Series by day number, as the page will have them when it needs one to predict another. */
const byDay = (points: Point[]) => new Map(points.map((point) => [dayNumber(point.date), point.value]));

export function packSeries(series: Record<string, Point[]>): PackedFile {
  const packed: PackedFile = {};
  const add = (key: string) => {
    if (packed[key] || !series[key]?.length) return;
    const points = series[key];
    const scale = 10 ** Math.max(...points.map((point) => decimals(point.value)));
    if (!Number.isFinite(scale)) throw new Error(`${key} cannot be written in decimals`);
    const from = RELATED[key]?.every(([other]) => series[other]?.length) ? RELATED[key] : null;
    from?.forEach(([other]) => add(other));

    const start = points[0].date;
    const first = dayNumber(start);
    const span = dayNumber(points[points.length - 1].date) - first + 1;
    const whole = (value: number) => Math.round(value * scale);
    if (span > points.length * 2.5) {
      let day = first;
      let before = 0;
      const gaps: number[] = [];
      const steps: number[] = [];
      for (const point of points) {
        gaps.push(dayNumber(point.date) - day);
        steps.push(whole(point.value) - before);
        day = dayNumber(point.date);
        before = whole(point.value);
      }
      packed[key] = { start, scale, gaps: writeNumbers(gaps), values: writeNumbers(steps) };
      return;
    }

    const own = byDay(points);
    const all = Array.from({ length: span }, (_, i) => own.get(first + i) ?? null);
    const others = from?.map(([other, share]) => ({ days: byDay(series[other]), share }));
    if (others && points.every((point) => others.every(({ days }) => days.has(dayNumber(point.date))))) {
      const calendar = new Calendar();
      const place = (i: number) => calendar.place(calendar.date(first + i));
      const left = all.map((value, i) => (value == null ? null : whole(value) - Math.round(others.reduce((sum, { days, share }) => sum + whole(days.get(first + i)!) * share, 0))));
      // The usual difference on each day of the year.
      const onDay = Array.from({ length: 366 }, () => [] as number[]);
      left.forEach((value, i) => value != null && onDay[place(i)].push(value));
      const usual = onDay.map((values) => values.sort((a, b) => a - b)[values.length >> 1] ?? 0);
      packed[key] = {
        start,
        scale,
        from: from!,
        days: writeNumbers(usual.map((value, i) => value - (usual[i - 1] ?? 0))),
        values: writeNumbers(left.map((value, i) => (value == null ? null : value - usual[place(i)]))),
      };
      return;
    }
    let before = 0;
    packed[key] = {
      start,
      scale,
      values: writeNumbers(
        all.map((value) => {
          if (value == null) return null;
          const step = whole(value) - before;
          before = whole(value);
          return step;
        })
      ),
    };
  };
  Object.keys(series).sort().forEach(add);
  return packed;
}

// ---- unpacking

/** The series of a packed file, each in order of its dates. Throws when the file is damaged. */
export function unpackSeries(packed: PackedFile): Record<string, Point[]> {
  const calendar = new Calendar();
  const series: Record<string, Point[]> = {};
  /** Values of the daily series from their first day on, for the ones predicted from them. */
  const daily = new Map<string, { first: number; values: Float64Array }>();
  for (const [key, { start, scale, gaps, from, days, values }] of Object.entries(packed)) {
    const first = dayNumber(start);
    if (!Number.isFinite(first) || !(scale >= 1)) throw new Error(`${key} is damaged`);
    const steps = readNumbers(values);
    const points: Point[] = [];
    if (gaps != null) {
      const between = readNumbers(gaps);
      if (between.length !== steps.length) throw new Error(`${key} is damaged`);
      let day = first;
      let value = 0;
      steps.forEach((step, i) => {
        day += between[i];
        value += step;
        points.push({ date: calendar.date(day), value: value / scale });
      });
      series[key] = points;
      continue;
    }
    const whole = new Float64Array(steps.length);
    if (from) {
      const others = from.map(([other, share]) => {
        const known = daily.get(other);
        if (!known) throw new Error(`${key} needs ${other}`);
        return { values: known.values, shift: first - known.first, share };
      });
      let sum = 0;
      const usual = readNumbers(days ?? "").map((step) => (sum += step));
      for (let i = 0; i < steps.length; i += 1) {
        if (steps[i] !== steps[i]) {
          whole[i] = NaN;
          continue;
        }
        let predicted = 0;
        for (const { values: known, shift, share } of others) predicted += Math.round(known[i + shift] * scale) * share;
        const date = calendar.date(first + i);
        whole[i] = Math.round(predicted) + usual[calendar.place(date)] + steps[i];
        points.push({ date, value: whole[i] / scale });
      }
    } else {
      let value = 0;
      for (let i = 0; i < steps.length; i += 1) {
        if (steps[i] !== steps[i]) {
          whole[i] = NaN;
          continue;
        }
        value += steps[i];
        whole[i] = value;
        points.push({ date: calendar.date(first + i), value: value / scale });
      }
    }
    for (let i = 0; i < whole.length; i += 1) whole[i] /= scale;
    daily.set(key, { first, values: whole });
    series[key] = points;
  }
  return series;
}
