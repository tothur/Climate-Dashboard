/**
 * Chart colours for the Climate system page's topic domains, light and dark.
 *
 * Charts where the sign carries meaning use the diverging pair instead:
 * warm / loss in the temperature red, cool / gain in the ocean blue.
 */

export type ChartDomain = "temperature" | "ocean" | "ice" | "forcing";

const DOMAIN_COLORS: Record<ChartDomain, { light: string; dark: string }> = {
  temperature: { light: "#d42a1e", dark: "#ff7a55" },
  ocean: { light: "#3353cf", dark: "#8fa6ff" },
  ice: { light: "#0f7f93", dark: "#5cc8d6" },
  forcing: { light: "#b4500b", dark: "#ffb454" },
};

export function domainColor(domain: ChartDomain, dark: boolean): string {
  return dark ? DOMAIN_COLORS[domain].dark : DOMAIN_COLORS[domain].light;
}

export function domainColorAlpha(domain: ChartDomain, dark: boolean, alpha: number): string {
  const hex = domainColor(domain, dark).slice(1);
  const [red, green, blue] = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

/** Diverging pair for sign-coded charts: positive warm / negative cool by default. */
export function divergingColors(dark: boolean): { warm: string; cool: string } {
  return { warm: domainColor("temperature", dark), cool: domainColor("ocean", dark) };
}
