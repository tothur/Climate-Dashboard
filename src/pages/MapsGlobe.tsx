import { useEffect, useRef, useState } from "react";
import bordersUrl from "../overview/borders.bin?url";
import coastlineUrl from "../overview/coastline.bin?url";
import type { MapReading } from "../overview/climateMapGrid";
import { createGlobe, lineSegments, MAX_ZOOM, type GlobeHandle, type GlobePick } from "../overview/globeRenderer";
import { hideTip } from "../overview/tooltip";
import type { MapsCopy } from "./copy";

interface MapsGlobeProps {
  /** Null while the map is being read; the globe then keeps what it shows. */
  map: MapReading | null;
  label: string;
  copy: MapsCopy;
  onPick: (pick: GlobePick | null, x: number, y: number) => void;
  onFailed: () => void;
}

/** A map in its published colours on a globe that turns and zooms. */
export function MapsGlobe({ map, label, copy, onPick, onFailed }: MapsGlobeProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const globeRef = useRef<GlobeHandle | null>(null);
  const [zoom, setZoom] = useState(1);
  const [drawn, setDrawn] = useState(false);
  // The renderer outlives renders, so it calls back through a ref.
  const calls = useRef({ onPick, onFailed });
  calls.current = { onPick, onFailed };

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    let globe: GlobeHandle | null = null;
    try {
      globe = createGlobe({
        canvas,
        stage,
        onHover: (pick, x, y) => calls.current.onPick(pick, x, y),
        published: { onZoom: setZoom },
      });
    } catch (error) {
      console.warn("Globe unavailable", error);
    }
    if (!globe) {
      calls.current.onFailed();
      return;
    }
    globeRef.current = globe;
    let active = true;
    const loadLines = (url: string, show: (segments: Float32Array) => void) =>
      fetch(url)
        .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(`${url} ${response.status}`))))
        .then((file) => active && show(lineSegments(file)))
        .catch((error) => console.warn("Map lines unavailable", error));
    void loadLines(coastlineUrl, globe.setCoastline);
    void loadLines(bordersUrl, globe.setBorders);
    return () => {
      active = false;
      globeRef.current = null;
      hideTip();
      globe.destroy();
    };
  }, []);

  useEffect(() => {
    if (!map || !globeRef.current) return;
    globeRef.current.setMap(map);
    setDrawn(true);
  }, [map]);

  return (
    <div className="ov-maps-stage is-globe" ref={stageRef} aria-busy={!map}>
      <canvas ref={canvasRef} className={drawn ? (map ? "is-ready" : "is-waiting") : ""} tabIndex={0} role="img" aria-label={label} />
      <div className="ov-maps-zoom" role="group" aria-label={copy.zoom}>
        <button type="button" aria-label={copy.zoomIn} title={copy.zoomIn} disabled={zoom > MAX_ZOOM * 0.99} onClick={() => globeRef.current?.zoomBy(1.5)}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 8h10M8 3v10" />
          </svg>
        </button>
        <button type="button" aria-label={copy.zoomOut} title={copy.zoomOut} disabled={zoom < 1.01} onClick={() => globeRef.current?.zoomBy(1 / 1.5)}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 8h10" />
          </svg>
        </button>
      </div>
    </div>
  );
}
