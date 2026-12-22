/** Band edges on the globe, as positions along the source map's colour bar (see climateMapGrid.ts). */
export const BAND_EDGES = [7, 9, 10, 11, 12, 13, 14, 15, 19, 20, 21, 22, 23, 24, 25, 26, 27, 29];
export const NEUTRAL_BAND = 8;
export const BAND_COLORS = [
  "#1a1c78", "#202794", "#2e3ebe", "#4157d8", "#5b73ea", "#7e93f2", "#9fb0f7", "#bfcbfa", "#f6f5f8", "#ffd5bd",
  "#ffbf9c", "#fea47a", "#fc8456", "#f4643b", "#e44429", "#ce2c22", "#af1b26", "#820e2e", "#500832",
];
export type MapLayer = "air" | "ocean";
/** The same edges in °C, as each source map prints them. */
export const BAND_VALUES: Record<MapLayer, number[]> = {
  air: [-14, -10, -8, -6, -4.5, -3, -2, -1, 1, 2, 3, 4.5, 6, 8, 10, 12, 14, 18],
  ocean: [-4, -3, -2.5, -2, -1.5, -1, -0.75, -0.5, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5],
};
export const LEGEND_TICKS: Record<MapLayer, number[]> = {
  air: [-10, -6, -3, -1, 1, 3, 6, 10, 14],
  ocean: [-3, -2, -1, 1, 2, 3, 4],
};

export function bandAt(position: number): number {
  let band = 0;
  while (band < BAND_EDGES.length && position >= BAND_EDGES[band]) band += 1;
  return band;
}

interface BandWords {
  below: (value: string) => string;
  above: (value: string) => string;
  within: (value: string) => string;
  between: (low: string, high: string) => string;
}

/** A band in words, such as "+2 to +3 °C". */
export function bandLabel(layer: MapLayer, band: number, words: BandWords, number: (value: number, decimals: number, signed: boolean) => string): string {
  const values = BAND_VALUES[layer];
  const plain = (value: number, signed = true) => number(value, Number.isInteger(value) ? 0 : Number.isInteger(value * 10) ? 1 : 2, signed);
  if (band === 0) return words.below(`${plain(values[0])} °C`);
  if (band === values.length) return words.above(`${plain(values[values.length - 1])} °C`);
  if (band === NEUTRAL_BAND) return words.within(`${plain(values[band], false)} °C`);
  return words.between(plain(values[band - 1]), `${plain(values[band])} °C`);
}
