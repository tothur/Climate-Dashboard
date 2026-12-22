import { useEffect, useRef, useState, type ReactNode } from "react";
import type { EChartsOption } from "echarts";
import type { EChartsType } from "echarts/core";
import { loadChartEngine } from "../charts/engine";
import { PanelExpandButton } from "./PanelExpandButton";

type FreshnessTone = "fresh" | "warning" | "stale";

interface EChartsPanelProps {
  title: string;
  /** Where the data comes from; closes the card. */
  source?: string;
  /** Content between the title and the chart: the latest reading and the chart's controls. */
  intro?: ReactNode;
  /** Element id, so page navigation can jump to this card. */
  anchorId?: string;
  option: EChartsOption;
  /** False until the data has arrived; the frame then stays empty. */
  ready: boolean;
  expandLabel?: string;
  collapseLabel?: string;
  /** Shown only for data that is late. */
  freshnessLabel?: string;
  freshnessTone?: FreshnessTone;
}

/** A chart card. The page's other parts are in pages/system.css. */
export function EChartsPanel({
  title,
  source,
  intro,
  anchorId,
  option,
  ready,
  expandLabel,
  collapseLabel,
  freshnessLabel,
  freshnessTone = "fresh",
}: EChartsPanelProps) {
  const panelRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<EChartsType | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isFallbackExpanded, setIsFallbackExpanded] = useState(false);
  const [seen, setSeen] = useState(false);
  const [near, setNear] = useState(false);
  const [engine, setEngine] = useState<Awaited<ReturnType<typeof loadChartEngine>> | null>(null);

  const expandText = expandLabel ?? "Full screen";
  const collapseText = collapseLabel ?? "Exit full screen";
  const expanded = isFullscreen || isFallbackExpanded;

  // Charts wipe in once, left to right, the first time they are on screen (as on the Overview).
  // The frame is watched, not the chart: a chart that is still clipped never counts as on screen.
  useEffect(() => {
    const node = frameRef.current;
    if (!node) return;
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setSeen(true), { threshold: 0.15 });
    observer.observe(node);
    // A chart is drawn shortly before it comes on screen, so a page opens without waiting for the ones further down.
    const ahead = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      setNear(true);
      ahead.disconnect();
    }, { rootMargin: "75% 0px" });
    ahead.observe(node);
    return () => {
      observer.disconnect();
      ahead.disconnect();
    };
  }, []);

  useEffect(() => {
    let active = true;
    loadChartEngine().then(
      (loaded) => active && setEngine(loaded),
      (error) => console.warn("Charts unavailable", error)
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || !engine || !ready || !near) return;

    if (!chartRef.current) {
      chartRef.current = engine.init(node, undefined, { renderer: "canvas" });
    }

    chartRef.current.setOption(option, { notMerge: true, lazyUpdate: true });
    chartRef.current.resize();

    const resize = () => chartRef.current?.resize();
    let observer: ResizeObserver | null = null;

    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => resize());
      observer.observe(node);
    } else {
      window.addEventListener("resize", resize);
    }

    return () => {
      if (observer) {
        observer.disconnect();
        return;
      }
      window.removeEventListener("resize", resize);
    };
  }, [option, engine, ready, near]);

  useEffect(() => {
    return () => {
      chartRef.current?.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const handleFullscreenChange = () => {
      const panel = panelRef.current;
      const active = panel != null && document.fullscreenElement === panel;
      setIsFullscreen(active);
      chartRef.current?.resize();
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!isFallbackExpanded) {
      document.body.classList.remove("panel-expanded-lock");
      return;
    }

    document.body.classList.add("panel-expanded-lock");
    chartRef.current?.resize();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsFallbackExpanded(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.classList.remove("panel-expanded-lock");
    };
  }, [isFallbackExpanded]);

  const toggleExpanded = async () => {
    const panel = panelRef.current;
    if (!panel || typeof document === "undefined") return;

    const fullscreenActive = document.fullscreenElement === panel;
    if (fullscreenActive) {
      if (document.exitFullscreen) {
        await document.exitFullscreen();
      }
      return;
    }

    const canUseFullscreen = typeof panel.requestFullscreen === "function" && document.fullscreenEnabled;
    if (canUseFullscreen) {
      try {
        await panel.requestFullscreen();
        return;
      } catch {
        // Fall back to fixed-position expanded mode if fullscreen is blocked.
      }
    }

    setIsFallbackExpanded((open) => !open);
  };

  return (
    <article
      id={anchorId}
      data-toc-anchor={anchorId ? "" : undefined}
      className={`ov-card${isFallbackExpanded ? " is-expanded" : ""}`}
      ref={panelRef}
    >
      <header>
        <h3>{title}</h3>
        <PanelExpandButton
          expanded={expanded}
          expandLabel={expandText}
          collapseLabel={collapseText}
          onToggle={() => {
            void toggleExpanded();
          }}
        />
      </header>
      {intro}
      <div className={`ov-card-chart${seen && engine && ready ? " is-seen" : ""}`} ref={frameRef}>
        <div ref={containerRef} />
      </div>
      {source || freshnessTone !== "fresh" ? (
        <footer className="ov-stamp">
          {source}
          {freshnessLabel && freshnessTone !== "fresh" ? <em className={`is-${freshnessTone}`}>{freshnessLabel}</em> : null}
        </footer>
      ) : null}
    </article>
  );
}
