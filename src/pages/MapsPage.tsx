import { useEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from "react";
import { ClimateMapImage, ClimateMapScale, MAP_ROWS, useClimateMap } from "../components/ClimateMapImage";
import type { Language } from "../domain/model";
import { gridAt, LAND_COLOR, mapPosition, type MapReading } from "../overview/climateMapGrid";
import { overviewCopy } from "../overview/copy";
import { loadMap } from "../overview/mapReader";
import { bandAt, bandLabel, type MapLayer } from "../overview/mapScale";
import { temperatureAt } from "../overview/mapTemperature";
import { overviewFormat, type OverviewMap } from "../overview/model";
import { SectionDock } from "../overview/SectionDock";
import { Stamp } from "../overview/Stamp";
import { hideTip, showTip, TooltipLayer } from "../overview/tooltip";
import { mapsCopy } from "./copy";
import { MapsGlobe } from "./MapsGlobe";
import { PageFooter, type PageFooterProps } from "./PageFooter";
import "../overview/overview.css";
import "./pages.css";

const SOURCE_PAGE = "https://climatereanalyzer.org/wx/todays-weather/";
const MAP_WIDTH = 1100;
const MAP_HEIGHT = MAP_ROWS[1] - MAP_ROWS[0];

/** The page's maps: for each layer the temperature, then how far it is from normal. */
export type MapPaneKey = "air" | "airAnomaly" | "ocean" | "oceanAnomaly";
const PANES: Array<{ key: MapPaneKey; layer: MapLayer; anomaly: boolean }> = [
  { key: "air", layer: "air", anomaly: false },
  { key: "airAnomaly", layer: "air", anomaly: true },
  { key: "ocean", layer: "ocean", anomaly: false },
  { key: "oceanAnomaly", layer: "ocean", anomaly: true },
];

/** Where each map is on the page. */
export const MAP_PANES: Record<MapPaneKey, string> = { air: "ov-map-air", airAnomaly: "ov-map-air-anomaly", ocean: "ov-map-ocean", oceanAnomaly: "ov-map-ocean-anomaly" };
const SECTIONS = PANES.map(({ key }) => MAP_PANES[key]);

interface MapsPageProps {
  maps: Record<MapPaneKey, OverviewMap | null>;
  /** Which maps are on a globe instead of flat. */
  globes: Record<MapPaneKey, boolean>;
  onGlobes: (globes: Record<MapPaneKey, boolean>) => void;
  language: Language;
  dark: boolean;
  ready: boolean;
  formatDate: (iso: string) => string;
  mapUnavailable: string;
  /** Hidden where the app shows its own tab bar at the bottom. */
  showDock: boolean;
  footer: PageFooterProps;
}

const swatch = (color: number) => `#${color.toString(16).padStart(6, "0")}`;
const colorOf = ({ colors }: MapReading, position: number) => swatch(colors[Math.min(colors.length - 1, Math.max(0, Math.floor(position)))]);

/** The temperatures behind a map: null while they are being read, "failed" when they cannot be. */
function useMapValues(kind: MapLayer | "anomaly", url: string): MapReading | "failed" | null {
  const [values, setValues] = useState<MapReading | "failed" | null>(null);
  useEffect(() => {
    let active = true;
    hideTip();
    setValues(null);
    if (url) {
      loadMap(url, kind).then(
        (map) => active && setValues(map),
        (error) => {
          console.warn("Map values unavailable", error);
          if (active) setValues("failed");
        }
      );
    }
    return () => {
      active = false;
    };
  }, [kind, url]);
  return values;
}

/** True once an element is within a screen of being seen: four maps at once are a lot of work for a phone. */
function useNear(target: RefObject<HTMLElement>): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!target.current) return;
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setNear(true), { rootMargin: "100% 0px" });
    observer.observe(target.current);
    return () => observer.disconnect();
  }, []);
  return near;
}

export function MapsPage({ maps, globes, onGlobes, language, dark, ready, formatDate, mapUnavailable, showDock, footer }: MapsPageProps) {
  const copy = mapsCopy(language);
  const words = overviewCopy(language);
  return (
    <div className="ov">
      <h1 className="visually-hidden">{copy.title}</h1>
      {PANES.map(({ key, layer, anomaly }, index) => (
        <MapPane
          key={key}
          id={MAP_PANES[key]}
          layer={layer}
          anomaly={anomaly}
          map={maps[key]}
          globe={globes[key]}
          onGlobe={(globe) => onGlobes({ ...globes, [key]: globe })}
          language={language}
          ready={ready}
          formatDate={formatDate}
          mapUnavailable={mapUnavailable}
          footer={index === PANES.length - 1 ? footer : null}
        />
      ))}
      {showDock ? <SectionDock labels={copy.dock} targets={SECTIONS} label={words.dockLabel} dark={dark} /> : null}
      <TooltipLayer />
    </div>
  );
}

interface MapPaneProps extends Pick<MapsPageProps, "language" | "ready" | "formatDate" | "mapUnavailable"> {
  id: string;
  layer: MapLayer;
  anomaly: boolean;
  map: OverviewMap | null;
  globe: boolean;
  onGlobe: (globe: boolean) => void;
  /** The page's footer, in its last pane. */
  footer: PageFooterProps | null;
}

/** One map, flat or on a globe. */
function MapPane({ id, layer, anomaly, map, globe, onGlobe, language, ready, formatDate, mapUnavailable, footer }: MapPaneProps) {
  const copy = mapsCopy(language);
  const words = overviewCopy(language);
  const format = useMemo(() => overviewFormat(language, formatDate), [language]);
  const pane = useRef<HTMLElement>(null);
  const near = useNear(pane);
  const { url, processed, unavailable } = useClimateMap(map?.urls ?? [], !ready || !near);
  const read = useMapValues(anomaly ? "anomaly" : layer, processed ? url : "");
  const quantity = anomaly ? words.anomaly : copy.temperature;
  const values = read === "failed" ? null : read;
  const stage = useRef<HTMLDivElement>(null);

  const [noWebGl, setNoWebGl] = useState(false);
  const globeFailed = noWebGl || (ready && near && (unavailable || processed === null || read === "failed"));
  const onGlobeNow = globe && !globeFailed;

  /** The temperature at a place, in a tooltip at the pointer. */
  const showValue = (lon: number, lat: number, x: number, y: number) => {
    if (!values) return hideTip();
    const place = `${format.number(Math.abs(lat), 0)}° ${lat < 0 ? words.compass.s : words.compass.n}, ${format.number(Math.abs(lon), 0)}° ${lon < 0 ? words.compass.w : words.compass.e}`;
    const [position, land] = gridAt(values.grid, lon, lat);
    if (land > 0.5) return showTip(x, y, { title: words.land, swatch: swatch(LAND_COLOR), note: place });
    // The anomaly bar's steps are uneven, so a place is within a band rather than at a value.
    const value = anomaly ? bandLabel(layer, bandAt(position), words, format.number) : `${copy.about} ${format.number(temperatureAt(layer, position), 0)} °C`;
    showTip(x, y, { title: place, rows: [{ color: colorOf(values, position), label: quantity, value }] });
  };
  const readFlat = (event: PointerEvent<HTMLDivElement>) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    const x = ((event.clientX - box.left) / box.width) * MAP_WIDTH;
    const y = ((event.clientY - box.top) / box.height) * MAP_HEIGHT + MAP_ROWS[0];
    const position = mapPosition(x - 0.5, y - 0.5);
    if (!position) return hideTip();
    const [lon, lat] = position.map((angle) => (angle * 180) / Math.PI);
    showValue(lon, lat, event.clientX, event.clientY);
  };

  return (
    <section className="ov-pane ov-maps" id={id} ref={pane}>
      <div className="ov-maps-head">
        <h2 className="ov-pane-title">
          {words[layer]}
          <small>
            {quantity}
            {anomaly && map?.baseline ? ` ${map.baseline}` : null}
          </small>
        </h2>
        <div className="ov-switch" role="group" aria-label={`${copy.shapeLabel}: ${words[layer]}, ${quantity}`}>
          {[false, true].map((option) => (
            <button
              type="button"
              key={String(option)}
              aria-pressed={onGlobeNow === option}
              disabled={option && globeFailed}
              title={option && globeFailed ? words.noGlobe : undefined}
              onClick={() => {
                hideTip();
                onGlobe(option);
              }}
            >
              {option ? copy.globe : copy.flat}
            </button>
          ))}
        </div>
      </div>

      {onGlobeNow ? (
        <MapsGlobe
          map={values}
          label={copy.globeLabel(map?.caption ?? "", map?.stamp?.text ?? "")}
          copy={copy}
          onPick={(pick, x, y) => (pick ? showValue(pick.lon, pick.lat, x, y) : hideTip())}
          onFailed={() => setNoWebGl(true)}
        />
      ) : processed ? (
        <div
          className="ov-maps-stage"
          ref={stage}
          onPointerMove={readFlat}
          onPointerDown={readFlat}
          onPointerLeave={(event) => event.pointerType === "mouse" && hideTip()}
        >
          <img src={processed.mapUrl} alt={map?.alt ?? ""} draggable={false} />
        </div>
      ) : (
        <div className="ov-maps-single">
          <ClimateMapImage
            imageUrls={map?.urls ?? []}
            alt={map?.alt ?? ""}
            noImageLabel={mapUnavailable}
            scaleTicks={map?.scaleTicks}
            loading={!ready || !near || processed === undefined}
          />
        </div>
      )}

      {processed ? (
        <div className="ov-maps-scale">
          <h3>{quantity}, °C</h3>
          <ClimateMapScale processed={processed} scaleTicks={map?.scaleTicks} />
        </div>
      ) : null}

      <p className="ov-meta ov-maps-caption">
        <b>{map?.caption}</b>
        {ready && map?.stamp ? (
          <span>
            <Stamp stamp={map.stamp} />
          </span>
        ) : null}
        <span>
          {words.dayMean}, {copy.product[layer]}
        </span>
        {globe && globeFailed ? <span role="status">{words.noGlobe}</span> : null}
        <a href={SOURCE_PAGE} target="_blank" rel="noreferrer">
          Climate Reanalyzer, University of Maine
        </a>
      </p>
      {footer ? <PageFooter {...footer} /> : null}
    </section>
  );
}
