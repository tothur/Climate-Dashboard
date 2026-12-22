/** What every canvas chart shares: the site's type, and a glass readout like the Overview's (.ov-tip). */
export const CHART_FONT = '"SF Pro", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';

/** Mirrors the page's own colours (overview.css), which a canvas cannot read. */
export function chartInk(dark: boolean) {
  return dark
    ? { ink: "#eeeefb", ink2: "#bdbce4", grid: "rgba(238, 238, 251, 0.13)", zero: "rgba(189, 188, 228, 0.6)", surface: "#3a3869", hot: "#ff7a55" }
    : { ink: "#17153a", ink2: "#4a4870", grid: "rgba(23, 21, 58, 0.11)", zero: "rgba(74, 72, 112, 0.6)", surface: "#f4f4f9", hot: "#d42a1e" };
}

/** An edge in the card's colour, so that a label stays readable where it crosses lines or bars. */
export const labelHalo = (surface: string) => ({ textBorderColor: surface, textBorderWidth: 3 });

export const TOOLTIP_MUTED = "#4a4870";

export function glassTooltip(pointer: string) {
  return {
    trigger: "axis" as const,
    confine: true,
    axisPointer: { type: "line" as const, lineStyle: { color: pointer, width: 1.5, type: "solid" as const } },
    backgroundColor: "rgba(247, 247, 253, 0.9)",
    borderWidth: 0,
    padding: [10, 14],
    textStyle: { color: "#17153a", fontFamily: CHART_FONT, fontSize: 14, lineHeight: 20 },
    extraCssText:
      "-webkit-backdrop-filter: blur(14px) saturate(1.8); backdrop-filter: blur(14px) saturate(1.8); border-radius: 16px;" +
      "box-shadow: inset 0 1px 0 #fff, 0 0 0 1px rgb(23 21 58 / .1), 0 10px 26px -8px rgb(23 21 58 / .4);",
  };
}

/** A colour that fades out towards the bottom (or the top), for the ground under a line. */
export function fade(color: string, up = false) {
  const stops = [
    { offset: 0, color },
    { offset: 1, color: "rgba(255, 255, 255, 0)" },
  ];
  return { type: "linear" as const, x: 0, y: up ? 1 : 0, x2: 0, y2: up ? 0 : 1, colorStops: stops };
}
