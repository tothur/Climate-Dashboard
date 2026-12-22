import { useEffect, useMemo, useRef, useState } from "react";
import { sameDayPreviousYear, Sparkline, type SparklineReadout } from "../components/Sparkline";
import type { OverviewCopy } from "./copy";
import { sameDayRank, type OverviewFormat, type OverviewReading } from "./model";
import { Stamp } from "./Stamp";

/** Temperatures are drawn warm, as everywhere on the page; ice and greenhouse gases in their colours from the Climate system page. */
const TINTS: Partial<Record<OverviewReading["metric"]["key"], string>> = {
  global_surface_temperature_anomaly: "is-warm",
  global_sea_surface_temperature_anomaly: "is-warm",
  arctic_sea_ice_extent: "is-ice",
  atmospheric_co2: "is-gas",
};

interface VitalsProps {
  vitals: OverviewReading[];
  ready: boolean;
  copy: OverviewCopy;
  format: OverviewFormat;
  readout: (reading: OverviewReading) => SparklineReadout;
  onTopic: (topic: string) => void;
}

export function Vitals({ vitals, ready, copy, format, readout, onTopic }: VitalsProps) {
  const root = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!root.current) return;
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setSeen(true), { threshold: 0.15 });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div className={`ov-vitals${seen && ready ? " is-seen" : ""}`} ref={root}>
      {vitals.map((reading) => (
        <Vital key={reading.metric.key} reading={reading} ready={ready} copy={copy} format={format} readout={readout(reading)} onOpen={() => onTopic(reading.topic)} />
      ))}
    </div>
  );
}

function Vital({ reading, ready, copy, format, readout, onOpen }: Pick<VitalsProps, "ready" | "copy" | "format"> & { reading: OverviewReading; readout: SparklineReadout; onOpen: () => void }) {
  const { metric } = reading;
  /** What is remarkable about the value: its rank for the day, or for CO₂, which sets a record every year, the year's rise. */
  const note = useMemo(() => {
    const latest = ready ? metric.points[metric.points.length - 1] : undefined;
    if (!latest) return null;
    if (metric.key === "atmospheric_co2") {
      const before = sameDayPreviousYear(metric.points, latest);
      return before ? { text: copy.inAYear(`${format.number(latest.value - before.value, 1, true)} ${reading.unit}`), record: false } : null;
    }
    const low = metric.key === "arctic_sea_ice_extent";
    const { rank, total } = sameDayRank(metric.points, low);
    return rank <= 5 && total >= 20 ? { text: copy.dayRank(rank, format.day(latest.date), low), record: rank === 1 } : null;
  }, [metric, ready, copy, format]);
  return (
    <article className={`ov-vital ${TINTS[metric.key] ?? ""}`}>
      <h3>{reading.title}</h3>
      <p className="ov-number">
        {ready ? reading.value : "–"}
        <small> {reading.unit}</small>
      </p>
      <p className={`ov-vital-note${note?.record ? " is-record" : ""}`}>{note?.text}</p>
      <p className="ov-meta">
        {ready ? <Stamp stamp={reading.stamp} /> : null}
        {reading.subtitle ? <span>{reading.subtitle}</span> : null}
      </p>
      <div className="ov-vital-chart">{ready ? <Sparkline points={metric.points} readout={readout} strokeWidth={2} rich /> : null}</div>
      <button type="button" onClick={onOpen} aria-label={`${copy.explore}: ${reading.title}`} title={copy.explore}>
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M5.5 14.5l9-9M7.5 5.5h7v7" />
        </svg>
      </button>
    </article>
  );
}
