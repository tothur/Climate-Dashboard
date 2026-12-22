export type MapPaneKey = "air" | "airAnomaly" | "ocean" | "oceanAnomaly";

/** The place of each map on the Maps page. */
export const MAP_PANES: Record<MapPaneKey, string> = { air: "ov-map-air", airAnomaly: "ov-map-air-anomaly", ocean: "ov-map-ocean", oceanAnomaly: "ov-map-ocean-anomaly" };
