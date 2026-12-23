import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ClimateMapImage } from "../components/ClimateMapImage";
import { Sparkline } from "../components/Sparkline";
import type { ClimateMetricKey } from "../domain/model";
import coastlineUrl from "./coastline.bin?url";
import { gridAt, type ClimateMapGrid } from "./climateMapGrid";
import { lineSegments, createGlobe, type GlobeHandle, type GlobePick, type GlobeRegion } from "./globeRenderer";
import { loadMap } from "./mapReader";
import { bandAt, BAND_COLORS, BAND_VALUES, bandLabel, LEGEND_TICKS, type MapLayer } from "./mapScale";
import type { OverviewCopy } from "./copy";
import type { OverviewData, OverviewFormat } from "./model";
import { Stamp } from "./Stamp";
import { hideTip, showTip } from "./tooltip";

const REGION_BY_METRIC: Partial<Record<ClimateMetricKey, "arctic" | "northern" | "southern" | "antarctic">> = {
  arctic_surface_temperature_anomaly: "arctic",
  northern_hemisphere_surface_temperature_anomaly: "northern",
  southern_hemisphere_surface_temperature_anomaly: "southern",
  antarctic_surface_temperature_anomaly: "antarctic",
};

/** What a summary item talks about, as a place and a layer on the globe. */
function summaryTarget(key: string, icon: string): { region: GlobeRegion | null; layer: MapLayer } {
  const id = key.toLowerCase();
  if (id.includes("north_atlantic")) return { region: "northAtlantic", layer: "ocean" };
  if (id.includes("nino") || id.includes("enso")) return { region: "nino34", layer: "ocean" };
  if (id.includes("antarctic")) return { region: "antarctic", layer: "air" };
  if (id.includes("arctic") || id.includes("greenland")) return { region: "arctic", layer: "air" };
  if (id.includes("northern_hemisphere")) return { region: "northern", layer: "air" };
  if (id.includes("southern_hemisphere")) return { region: "southern", layer: "air" };
  return { region: null, layer: icon === "sea-surface" || icon === "sea-level" ? "ocean" : "air" };
}

interface HeroProps {
  data: OverviewData;
  ready: boolean;
  copy: OverviewCopy;
  format: OverviewFormat;
  titles: { hero: string; baseline: string; earthNow: string; mapUnavailable: string };
  onTopic: (topic: string) => void;
  onMaps: (layer: MapLayer) => void;
}

export function Hero({ data, ready, copy, format, titles, onTopic, onMaps }: HeroProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const globeRef = useRef<GlobeHandle | null>(null);
  const gridRef = useRef<ClimateMapGrid | null>(null);
  const [layer, setLayer] = useState<MapLayer>("air");
  const [selected, setSelected] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  const bandName = (band: number) => bandLabel(layer, band, copy, format.number);
  // The renderer outlives renders, so it reads the current wording through a ref.
  const hoverRef = useRef<(pick: GlobePick | null, x: number, y: number) => void>(() => undefined);
  hoverRef.current = (pick, x, y) => {
    if (!pick || !gridRef.current) return hideTip();
    const [position, landShare] = gridAt(gridRef.current, pick.lon, pick.lat);
    const land = landShare > 0.5;
    const band = bandAt(position);
    const lat = `${format.number(Math.abs(pick.lat), 0)}° ${pick.lat < 0 ? copy.compass.s : copy.compass.n}`;
    const lon = `${format.number(Math.abs(pick.lon), 0)}° ${pick.lon < 0 ? copy.compass.w : copy.compass.e}`;
    showTip(x, y, { title: land ? copy.land : bandName(band), swatch: land ? "#a7a8c4" : BAND_COLORS[band], note: `${lat}, ${lon}` });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    let globe: GlobeHandle | null = null;
    try {
      globe = createGlobe({ canvas, stage, onHover: (pick, x, y) => hoverRef.current(pick, x, y) });
    } catch (error) {
      console.warn("Globe unavailable", error);
    }
    if (!globe) {
      setStatus("failed");
      return;
    }
    globeRef.current = globe;
    let active = true;
    fetch(coastlineUrl)
      .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(`Coastline ${response.status}`))))
      .then((file) => active && globe.setCoastline(lineSegments(file)))
      .catch((error) => console.warn("Coastline unavailable", error));
    return () => {
      active = false;
      globeRef.current = null;
      globe.destroy();
    };
  }, []);

  const map = data.maps[layer] ?? null;
  const { early } = data;
  const mapUrl = early.maps ? map?.urls[0] ?? null : null;
  useEffect(() => {
    if (!globeRef.current || !early.maps) return;
    if (!mapUrl) {
      setStatus("failed");
      return;
    }
    let active = true;
    loadMap(mapUrl, "anomaly")
      .then(({ grid }) => {
        if (!active || !globeRef.current) return;
        gridRef.current = grid;
        globeRef.current.setGrid(grid);
        setStatus("ready");
      })
      .catch((error) => {
        if (!active) return;
        console.warn("Map could not be read for the globe", error);
        setStatus("failed");
      });
    return () => {
      active = false;
    };
  }, [mapUrl, early.maps]);

  const failed = status === "failed";
  const select = (id: string, region: GlobeRegion | null, nextLayer: MapLayer) => {
    const same = selected === id;
    setSelected(same ? null : id);
    if (!same) setLayer(nextLayer);
    globeRef.current?.setRegion(same ? null : region);
  };
  const { headline, summary } = data;
  const steps = BAND_COLORS.length;

  return (
    <section className={`ov-pane ov-hero${failed ? " is-static" : ""}`} id="ov-today">
      <canvas
        ref={canvasRef}
        className={status === "ready" ? "is-ready" : ""}
        tabIndex={failed ? -1 : 0}
        role="img"
        aria-label={map ? copy.globeLabel(`${map.caption} ${map.baseline ?? ""}`.trim(), map.stamp?.text ?? "") : titles.earthNow}
        hidden={failed}
      />
      <div className="ov-stage" ref={stageRef}>
        {failed && map ? (
          <ClimateMapImage
            key={layer}
            imageUrls={map.urls}
            alt={map.alt}
            noImageLabel={titles.mapUnavailable}
            scaleStartLabel="°C"
            scaleEndLabel={map.baseline ?? undefined}
            scaleTicks={map.scaleTicks}
            loading={!early.maps}
          />
        ) : null}
      </div>

      <div className="ov-intro">
        <h1>{titles.hero}</h1>
        <p className="ov-figure">
          {early.headline && headline ? (
            <>
              {headline.value}
              <small>{headline.unit}</small>
            </>
          ) : (
            <span className="ov-loading">{copy.loading}</span>
          )}
        </p>
        <p className="ov-meta">
          {titles.baseline}
          {early.headline && headline ? (
            <>
              <br />
              <Stamp stamp={headline.stamp} />
              {headline.delta || !ready ? (
                <>
                  <br />
                  {headline.delta ?? "\u00a0"}
                </>
              ) : null}
              {data.isRecord ? (
                <>
                  <br />
                  <b>{copy.sinceRecord}</b>
                </>
              ) : null}
            </>
          ) : null}
        </p>
      </div>

      <div className="ov-summary">
        <h2>{summary.title}</h2>
        {early.summary
          ? summary.items.map((item) => {
              const target = summaryTarget(item.key, item.icon);
              return (
                <button type="button" key={item.key} aria-pressed={selected === item.key} disabled={failed} onClick={() => select(item.key, target.region, target.layer)}>
                  <b>{item.title}</b>
                  {item.detail}
                </button>
              );
            })
          : null}
        {early.summary && summary.stamp ? (
          <p className="ov-meta">
            <Stamp stamp={summary.stamp} />
            {summary.source ? `, ${copy.via[summary.source]}` : null}
          </p>
        ) : null}
      </div>

      <div className="ov-side">
        <h2>{titles.earthNow}</h2>
        {map ? (
          <p>
            {map.caption}, °C{map.baseline ? ` ${map.baseline}` : ""}.{" "}
            {map.stamp ? (
              <>
                <Stamp stamp={map.stamp} />,{" "}
              </>
            ) : null}
            {copy.dayMean}, {map.product}. Climate Reanalyzer, University of Maine
          </p>
        ) : null}
        <div className="ov-switch" role="group" aria-label={copy.mapLayer}>
          {(["air", "ocean"] as const).map((option) => (
            <button type="button" key={option} aria-pressed={layer === option} onClick={() => setLayer(option)}>
              {copy[option]}
            </button>
          ))}
        </div>
        {failed ? (
          <p>{copy.noGlobe}</p>
        ) : (
          <div className="ov-legend" role="group" aria-label={copy.legend}>
            {BAND_COLORS.map((color, band) => {
              const on = (element: HTMLElement) => {
                globeRef.current?.setBand(band);
                const box = element.getBoundingClientRect();
                showTip(box.left - 10, box.top + 6, { title: bandName(band) });
              };
              const off = () => {
                globeRef.current?.setBand(null);
                hideTip();
              };
              return (
                <button
                  type="button"
                  key={color}
                  style={{ "--band-color": color } as CSSProperties}
                  aria-label={bandName(band)}
                  onPointerEnter={(event) => on(event.currentTarget)}
                  onPointerLeave={off}
                  onFocus={(event) => on(event.currentTarget)}
                  onBlur={off}
                />
              );
            })}
            {BAND_VALUES[layer].map((value, i) =>
              LEGEND_TICKS[layer].includes(value) ? (
                <span key={value} className={value < 0 ? "is-below" : undefined} style={{ left: `${((i + 1) / steps) * 100}%` }} aria-hidden="true">
                  {format.number(value, 0)}
                </span>
              ) : null
            )}
          </div>
        )}
        <div className="ov-regions" role="group" aria-label={copy.regionsLabel}>
          {data.regions.map((region) => {
            const place = REGION_BY_METRIC[region.metric.key] ?? null;
            return (
            <button
              type="button"
              key={region.metric.key}
              aria-pressed={selected === region.metric.key}
              disabled={failed}
              onClick={() => select(region.metric.key, place, "air")}
            >
              <span>{place ? copy.regions[place] : region.title}</span>
              {ready ? <Sparkline points={region.metric.points} className="ov-spark" /> : <i />}
              <b>
                {ready ? region.value : "–"}
                <small> {region.unit}</small>
              </b>
            </button>
            );
          })}
        </div>
        <p className="ov-links">
          {copy.regionsNote}
          <button type="button" className="ov-link" onClick={() => onTopic("regions")}>
            {copy.allRegions}
          </button>
          <button type="button" className="ov-link" onClick={() => onMaps(layer)}>
            {copy.allMaps}
          </button>
        </p>
      </div>
    </section>
  );
}
