import { useEffect, useMemo, type CSSProperties } from "react";
import type { SparklineReadout } from "../components/Sparkline";
import type { Language } from "../domain/model";
import { CHART_WIDTH, Terminator, useNarrowWidth } from "./Chart";
import { CenturyChart, centuryEdge, YearLineChart } from "./charts";
import { overviewCopy } from "./copy";
import { Enso } from "./Enso";
import { Hero } from "./Hero";
import { overviewFormat, type OverviewData, type OverviewReading } from "./model";
import type { MapLayer } from "./mapScale";
import { SectionDock } from "./SectionDock";
import { TooltipLayer } from "./tooltip";
import { Vitals } from "./Vitals";
import { Year } from "./Year";
import "./overview.css";

const SECTIONS = ["ov-today", "ov-signs", "ov-enso", "ov-year", "ov-century"];
const UNIT = "°C";

interface OverviewProps {
  data: OverviewData;
  language: Language;
  dark: boolean;
  ready: boolean;
  titles: { hero: string; baseline: string; earthNow: string; mapUnavailable: string };
  formatDate: (iso: string) => string;
  readout: (reading: OverviewReading) => SparklineReadout;
  onTopic: (topic: string) => void;
  onMaps: (layer: MapLayer) => void;
  onProjections: () => void;
  /** Hidden where the app shows its own tab bar at the bottom. */
  showDock: boolean;
}

export function Overview({ data, language, dark, ready, titles, formatDate, readout, onTopic, onMaps, onProjections, showDock }: OverviewProps) {
  const copy = overviewCopy(language);
  const format = useMemo(() => overviewFormat(language, formatDate), [language]);
  const { root, narrow } = useNarrowWidth();

  // Chart text is sized in the drawing's units: scale it so it stays legible on narrower windows.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const width = Math.max(element.clientWidth, 1100);
      element.style.setProperty("--chart-text", String(Math.min(1.25, Math.max(0.8, CHART_WIDTH / width))));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const { headline, yearEnd, century } = data;
  const footerEdge = century ? centuryEdge(century.pathways) / 14.4 : 49;

  return (
    <div className="ov" ref={root}>
      <Hero data={data} ready={ready} copy={copy} format={format} titles={titles} onTopic={onTopic} onMaps={onMaps} />

      <section className="ov-pane" id="ov-signs">
        <h2 className="ov-pane-title">{copy.heatAndIce}</h2>
        {ready && headline ? (
          <div className="ov-year-line">
            <p>{copy.pastYear}</p>
            <YearLineChart points={headline.metric.points} unit={headline.unit} label={copy.pastYear} copy={copy} format={format} narrow={narrow} />
          </div>
        ) : null}
        <Vitals vitals={data.vitals} ready={ready} copy={copy} format={format} readout={readout} onTopic={onTopic} />
      </section>

      <Enso data={data} ready={ready} copy={copy} format={format} onTopic={onTopic} />

      <Year data={data} ready={ready} dark={dark} copy={copy} format={format} onProjections={onProjections} />

      {century ? (
        <section className="ov-pane ov-cross is-century" id="ov-century" style={{ "--edge": `${footerEdge}%` } as CSSProperties}>
          <Terminator from={104} to={footerEdge} depth={22} lead={0.6} />
          <div className="ov-head">
            <div className="ov-measured">
              <h2>{copy.thisCentury}</h2>
              <h3>{century.title}</h3>
              <p className="ov-meta">{century.subtitle}</p>
              {ready && century.longTerm ? (
                <>
                  <p className="ov-number">
                    {format.number(century.longTerm.value, 2, true)}
                    <small> {UNIT}</small>
                  </p>
                  <p className="ov-fact">{copy.longTerm(century.longTerm.through)}</p>
                </>
              ) : null}
            </div>
            <div className="ov-projected">
              <h3>{copy.pathways}</h3>
              {pathwayFacts(century.pathways.scenarios, copy, (value) => `${format.number(value, 2, true)} ${UNIT}`).map((fact, i) => (
                <p className="ov-fact" key={fact}>
                  {i === 0 ? <b>{fact}</b> : fact}
                </p>
              ))}
              <button type="button" className="ov-link" onClick={onProjections}>
                {copy.pathwaysLink}
              </button>
            </div>
          </div>
          {ready ? (
            <CenturyChart data={century} projected={yearEnd ? { year: yearEnd.year, value: yearEnd.projected } : null} unit={UNIT} copy={copy} format={format} narrow={narrow} />
          ) : null}
        </section>
      ) : (
        <section className="ov-pane" id="ov-century">
          <h2 className="ov-pane-title">{copy.thisCentury}</h2>
        </section>
      )}

      <footer className="ov-pane ov-footer">
        <Terminator from={footerEdge} to={-6} depth={88} lead={0.3} />
        <div>
          <span>{data.footer.credit}</span>
          <span>
            {data.footer.mode}. {ready ? data.footer.updated : null}
          </span>
        </div>
      </footer>

      {showDock ? <SectionDock labels={copy.dock} targets={SECTIONS} label={copy.dockLabel} dark={dark} /> : null}
      <TooltipLayer />
    </div>
  );
}

function pathwayFacts(scenarios: NonNullable<OverviewData["century"]>["pathways"]["scenarios"], copy: ReturnType<typeof overviewCopy>, degrees: (value: number) => string): string[] {
  const crossing = scenarios.filter((scenario) => scenario.crossing != null).sort((a, b) => a.crossing! - b.crossing!);
  const entry = (scenario: (typeof scenarios)[number]) => `${scenario.crossing} (${scenario.label})`;
  const facts = crossing.length > 1 ? [copy.crossing(entry(crossing[0]), entry(crossing[crossing.length - 1]))] : crossing.length ? [copy.crossingOne(entry(crossing[0]))] : [];
  for (const scenario of scenarios.filter((candidate) => candidate.crossing == null)) {
    facts.push(
      scenario.peak.value - scenario.end >= 0.05
        ? copy.peaks(scenario.label, degrees(scenario.peak.value), Math.floor(scenario.peak.year / 10) * 10, degrees(scenario.end))
        : copy.below2(scenario.label, degrees(scenario.end))
    );
  }
  return facts;
}
