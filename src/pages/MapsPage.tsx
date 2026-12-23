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
import { MAP_PANES, type MapView } from "./mapPanes";
import { MapsGlobe } from "./MapsGlobe";
import { PageFooter, type PageFooterProps } from "./PageFooter";

const SOURCE_PAGE = "https://climatereanalyzer.org/wx/todays-weather/";
const MAP_WIDTH = 1100;
const MAP_HEIGHT = MAP_ROWS[1] - MAP_ROWS[0];

const LAYERS: MapLayer[] = ["air", "ocean"];
const SECTIONS = LAYERS.map((layer) => MAP_PANES[layer]);

/** What one pane switches between: the temperature, and how far it is from normal. */
interface MapPair {
  temperature: OverviewMap | null;
  anomaly: OverviewMap | null;
}

interface MapsPageProps {
  maps: Record<MapLayer, MapPair>;
  views: Record<MapLayer, MapView>;
  onViews: (views: Record<MapLayer, MapView>) => void;
  language: Language;
  dark: boolean;
  ready: boolean;
  formatDate: (iso: string) => string;
  mapUnavailable: string;
  footer: PageFooterProps;
}

const swatch = (color: number) => `#${color.toString(16).padStart(6, "0")}`;
const colorOf = ({ colors }: MapReading, position: number) => swatch(colors[Math.min(colors.length - 1, Math.max(0, Math.floor(position)))]);

/** The temperatures behind a map: null while they are being read, "failed" when they cannot be. */
function useMapValues(kind: MapLayer | "anomaly", url: string): MapReading | "failed" | null {
  const [values, setValues] = useState<MapReading | "failed" | null>(null);
  useEffect(() => {
    let active = true;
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

/** One published map: its picture and the temperatures behind it, once it is wanted. */
function useMapSource(map: OverviewMap | null, kind: MapLayer | "anomaly", wanted: boolean) {
  const { url, processed, unavailable } = useClimateMap(map?.urls ?? [], !wanted);
  const read = useMapValues(kind, processed ? url : "");
  return { map, processed, unavailable, read, settled: wanted && (unavailable || processed === null || read !== null) };
}

/** True once an element is within a screen of being seen: every map at once is a lot of work for a phone. */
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

export function MapsPage({ maps, views, onViews, language, dark, ready, formatDate, mapUnavailable, footer }: MapsPageProps) {
  const copy = mapsCopy(language);
  const words = overviewCopy(language);
  return (
    <div className="ov">
      <h1 className="visually-hidden">{copy.title}</h1>
      {LAYERS.map((layer) => (
        <MapPane
          key={layer}
          layer={layer}
          maps={maps[layer]}
          view={views[layer]}
          onView={(view) => onViews({ ...views, [layer]: view })}
          language={language}
          ready={ready}
          formatDate={formatDate}
          mapUnavailable={mapUnavailable}
        />
      ))}
      <PageFooter {...footer} />
      <SectionDock labels={copy.dock} targets={SECTIONS} label={words.dockLabel} dark={dark} />
      <TooltipLayer />
    </div>
  );
}

interface MapPaneProps extends Pick<MapsPageProps, "language" | "ready" | "formatDate" | "mapUnavailable"> {
  layer: MapLayer;
  maps: MapPair;
  view: MapView;
  onView: (view: MapView) => void;
}

/** The temperature or its anomaly, flat or on a globe. */
function MapPane({ layer, maps, view, onView, language, ready, formatDate, mapUnavailable }: MapPaneProps) {
  const copy = mapsCopy(language);
  const words = overviewCopy(language);
  const format = useMemo(() => overviewFormat(language, formatDate), [language]);
  const pane = useRef<HTMLElement>(null);
  const near = useNear(pane);
  const { globe, anomaly } = view;
  // The map in view comes first. The other follows, so that switching is immediate.
  const [settled, setSettled] = useState(false);
  const wanted = ready && near;
  const temperatures = useMapSource(maps.temperature, layer, wanted && (!anomaly || settled));
  const anomalies = useMapSource(maps.anomaly, "anomaly", wanted && (anomaly || settled));
  const shown = anomaly ? anomalies : temperatures;
  const { map, processed, unavailable, read } = shown;
  useEffect(() => {
    if (shown.settled) setSettled(true);
  }, [shown.settled]);
  // Until the map switched to has loaded, the other keeps its place, dimmed.
  const other = anomaly ? temperatures : anomalies;
  const waiting = processed === undefined && Boolean(other.processed);
  const scale = processed ? shown : waiting ? other : null;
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
  const show = (change: Partial<MapView>) => {
    hideTip();
    if (change.anomaly !== undefined) setSettled(true);
    onView({ ...view, ...change });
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
    <section className="ov-pane ov-maps" id={MAP_PANES[layer]} ref={pane}>
      <div className="ov-maps-head">
        <div className="ov-maps-name">
          <h2 className="ov-pane-title">{words[layer]}</h2>
          <div className="ov-switch" role="group" aria-label={`${copy.quantityLabel}: ${words[layer]}`}>
            {[false, true].map((option) => (
              <button type="button" key={String(option)} aria-pressed={anomaly === option} onClick={() => show({ anomaly: option })}>
                {option ? words.anomaly : copy.temperature}
              </button>
            ))}
          </div>
        </div>
        <div className="ov-switch ov-maps-shape" role="group" aria-label={`${copy.shapeLabel}: ${words[layer]}`}>
          {[false, true].map((option) => (
            <button
              type="button"
              key={String(option)}
              aria-pressed={onGlobeNow === option}
              disabled={option && globeFailed}
              title={option && globeFailed ? words.noGlobe : undefined}
              onClick={() => show({ globe: option })}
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
      ) : scale ? (
        <div
          className="ov-maps-stage"
          aria-busy={waiting}
          ref={stage}
          onPointerMove={readFlat}
          onPointerDown={readFlat}
          onPointerLeave={(event) => event.pointerType === "mouse" && hideTip()}
        >
          {[temperatures, anomalies].map((source, i) =>
            source.processed ? (
              <img
                key={i}
                src={source.processed.mapUrl}
                className={source !== scale ? "is-off" : waiting ? "is-waiting" : undefined}
                alt={source === scale ? (source.map?.alt ?? "") : ""}
                draggable={false}
              />
            ) : null
          )}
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

      {scale?.processed ? (
        <div className={`ov-maps-scale${waiting ? " is-waiting" : ""}`}>
          <h3>
            {quantity}
            {anomaly && map?.baseline ? ` ${map.baseline}` : null}, °C
          </h3>
          <ClimateMapScale processed={scale.processed} scaleTicks={scale.map?.scaleTicks} />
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
    </section>
  );
}
