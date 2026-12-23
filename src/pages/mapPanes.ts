import type { MapLayer } from "../overview/mapScale";

/** The place of each map on the Maps page. */
export const MAP_PANES: Record<MapLayer, string> = { air: "ov-map-air", ocean: "ov-map-ocean" };

/** How a map is shown: on a globe or flat, and how far from normal or the temperature itself. */
export interface MapView {
  globe: boolean;
  anomaly: boolean;
}
