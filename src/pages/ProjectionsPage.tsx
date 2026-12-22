import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { Language } from "../domain/model";
import { CHART_WIDTH, Terminator, useNarrowWidth, Wave } from "../overview/Chart";
import { PATHWAY_COLORS, yearMean } from "../overview/charts";
import { overviewCopy } from "../overview/copy";
import { overviewFormat, type OverviewData, type OverviewStamp } from "../overview/model";
import { SectionDock } from "../overview/SectionDock";
import { Stamp } from "../overview/Stamp";
import { TooltipLayer } from "../overview/tooltip";
import { projectionsCopy } from "./copy";
import { PageFooter, type PageFooterProps } from "./PageFooter";
import { CENTURY_RIGHT, PathwayChart, pathwayEdge, RecordChart, RECORD_EDGE, warmingAt } from "./projectionCharts";
import type { TippingElement, YearEstimate } from "./projections";
import { TippingLadder } from "./TippingLadder";
import "../overview/overview.css";
import "./pages.css";
import "./projections.css";

const UNIT = "°C";
const SECTIONS = ["ov-outlook", "ov-pathways", "ov-tipping"];
const percent = (at: number) => (at / CHART_WIDTH) * 100;

interface ProjectionsPageProps {
  yearEnd: OverviewData["yearEnd"];
  estimate: YearEstimate | null;
  century: OverviewData["century"];
  tipping: TippingElement[];
  measured: OverviewStamp | null;
  pathwaySource: { note: string; label: string; url: string };
  tippingSource: { label: string; url: string };
  language: Language;
  dark: boolean;
  ready: boolean;
  formatDate: (iso: string) => string;
  /** Opens the Overview at this year's months. */
  onMonths: () => void;
  /** Hidden where the app shows its own tab bar at the bottom. */
  footer: PageFooterProps;
}

export function ProjectionsPage({ yearEnd, estimate, century, tipping, measured, pathwaySource, tippingSource, language, dark, ready, formatDate, onMonths, footer }: ProjectionsPageProps) {
  const copy = projectionsCopy(language);
  const words = overviewCopy(language);
  const format = useMemo(() => overviewFormat(language, formatDate), [language]);
  const { root, narrow } = useNarrowWidth();
  const [chosen, setChosen] = useState("medium");
  const [year, setYear] = useState(2050);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      element.style.setProperty("--chart-text", String(Math.min(1.25, Math.max(0.8, CHART_WIDTH / Math.max(element.clientWidth, 1100)))));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const degrees = (value: number) => `${format.number(value, 2, true)}\u00a0${UNIT}`;
  const shared = { copy, words, format, unit: UNIT };
  const pathways = century?.pathways;
  const scenario = pathways?.scenarios.find((candidate) => candidate.key === chosen) ?? pathways?.scenarios[0];
  const level = scenario ? warmingAt(scenario, year) : null;
  const edge = pathways ? percent(pathwayEdge(pathways)) : 30;

  const controls = pathways && scenario && (
    <div className="ov-choose" role="group" aria-label={copy.choosePathway}>
      {[...pathways.scenarios].sort((a, b) => b.end - a.end).map((option) => (
        <button type="button" key={option.key} aria-pressed={option === scenario} onClick={() => setChosen(option.key)} style={{ "--line": PATHWAY_COLORS[option.key] } as CSSProperties}>
          <i aria-hidden="true" />
          {option.label}
        </button>
      ))}
    </div>
  );
  const slider = (id: string) => {
    if (!pathways || !scenario || level == null) return null;
    const from = pathways.latest.year;
    return (
      <div className="ov-years">
        <label htmlFor={id}>
          {copy.chooseYear} <output htmlFor={id}>{year}</output>
        </label>
        <input
          type="range"
          id={id}
          min={from}
          max={pathways.endYear}
          value={year}
          aria-valuetext={`${copy.reading(scenario.label, year)}: ${degrees(level)}`}
          style={{ "--fill": `${((year - from) / (pathways.endYear - from)) * 100}%` } as CSSProperties}
          onChange={(event) => setYear(Number(event.target.value))}
        />
      </div>
    );
  };

  return (
    <div className="ov" ref={root}>
      <section className="ov-pane ov-cross is-outlook" id="ov-outlook" style={{ "--edge": `${percent(RECORD_EDGE)}%` } as CSSProperties}>
        <Terminator from={104} to={percent(RECORD_EDGE)} depth={16} lead={0.5} />
        <div className="ov-head">
          <div className="ov-measured">
            <h1 className="ov-pane-title">{copy.title}</h1>
            <p className="ov-page-lede">{copy.lede}</p>
            {pathways ? (
              <>
                <h3>{copy.everyYear(pathways.firstYear)}</h3>
                <p className="ov-meta">
                  {copy.everyMeta} {ready && measured ? <Stamp stamp={measured} /> : null}
                </p>
              </>
            ) : null}
          </div>
          <div className="ov-projected">
            <Wave />
            {yearEnd && estimate ? (
              <>
                <h2>{yearEnd.heading}</h2>
                <p className="ov-number is-projected">
                  {ready ? format.number(yearEnd.projected, 2, true) : "–"}
                  <small> {UNIT}</small>
                </p>
                {ready ? (
                  <>
                    <p>{copy.range(degrees(estimate.low), degrees(estimate.high))}</p>
                    <dl className="ov-chances">
                      <div>
                        <dt>{words.chance}</dt>
                        <dd>{yearEnd.chanceAboveOnePointFive}</dd>
                      </div>
                      <div>
                        <dt>{copy.chanceRecord}</dt>
                        <dd>{estimate.chanceRecord}</dd>
                      </div>
                    </dl>
                    <p className="ov-fact">{paceNote(yearEnd, copy, degrees)}</p>
                    <h3>{copy.analogTitle(yearEnd.year)}</h3>
                    <p className="ov-meta">{copy.analogMeta}</p>
                  </>
                ) : null}
              </>
            ) : (
              <p className="ov-fact">{ready ? words.noEstimate : words.loading}</p>
            )}
          </div>
        </div>
        {ready && century ? <RecordChart century={century} yearEnd={yearEnd} estimate={estimate} narrow={narrow} {...shared} /> : null}
        <div className="ov-exits">
          <button type="button" className="ov-link" onClick={onMonths}>
            {copy.monthly}
          </button>
          {ready && estimate ? <p className="ov-meta">{copy.method(estimate.analogs.length)}</p> : null}
        </div>
      </section>

      {century && pathways && scenario && level != null ? (
        <section className="ov-pane ov-cross is-pathways" id="ov-pathways" style={{ "--edge": `${edge}%`, "--right": `${100 - percent(CENTURY_RIGHT)}%` } as CSSProperties}>
          <Terminator from={percent(RECORD_EDGE)} to={edge} depth={22} lead={-1} />
          <div className="ov-head">
            <div className="ov-measured">
              <h2>{words.thisCentury}</h2>
              {ready && century.longTerm ? (
                <>
                  <p className="ov-number">
                    {format.number(century.longTerm.value, 2, true)}
                    <small> {UNIT}</small>
                  </p>
                  <p className="ov-fact">{words.longTerm(century.longTerm.through)}</p>
                </>
              ) : null}
            </div>
            <div className="ov-projected">
              <Wave />
              <h3>{words.pathways}</h3>
              {controls}
              <div className="ov-reading">
                <div>
                  <p className="ov-number" aria-live="polite">
                    {format.number(level, 2, true)}
                    <small> {UNIT}</small>
                  </p>
                  <p className="ov-meta">{copy.reading(scenario.label, year)}</p>
                </div>
                <div>
                  <p>
                    <b>{copy.pathway[scenario.key]}</b>
                  </p>
                  <p>{pathwayFact(scenario, words, degrees)}</p>
                </div>
              </div>
            </div>
          </div>
          {ready ? <PathwayChart century={century} chosen={scenario.key} year={year} onChoose={setChosen} narrow={narrow} {...shared} /> : null}
          {slider("ov-pathway-year")}
          <p className="ov-meta ov-credit">
            {pathwaySource.note}{" "}
            <a href={pathwaySource.url} target="_blank" rel="noreferrer">
              {pathwaySource.label}
            </a>
          </p>
        </section>
      ) : null}

      <section className="ov-pane ov-night-pane" id="ov-tipping">
        <Terminator from={edge} to={-6} depth={14} lead={0.3} />
        <div className="ov-tipping-head">
          <div>
            <h2 className="ov-pane-title">{copy.tipping}</h2>
            <p className="ov-page-lede">{copy.tippingLede}</p>
          </div>
          {scenario && level != null ? (
            <div>
              {controls}
              {slider("ov-tipping-year")}
              <p className="ov-tipping-level" aria-live="polite">
                <b>{degrees(level)}</b> {copy.reading(scenario.label, year)}
              </p>
            </div>
          ) : null}
        </div>
        {ready ? (
          <TippingLadder elements={tipping} today={century?.longTerm?.value ?? null} level={level} levelName={String(year)} scenarios={pathways?.scenarios ?? []} copy={copy} format={format} unit={UNIT} />
        ) : null}
        <p className="ov-meta ov-credit">
          {copy.caveat} {copy.thresholdsFrom}{" "}
          <a href={tippingSource.url} target="_blank" rel="noreferrer">
            {tippingSource.label}
          </a>
        </p>
      </section>
      <PageFooter {...footer} />

      <SectionDock labels={copy.dock} targets={SECTIONS} label={words.dockLabel} dark={dark} />
      <TooltipLayer />
    </div>
  );
}

/** What the latest month's pace would give, and why the estimate differs. */
function paceNote(yearEnd: NonNullable<OverviewData["yearEnd"]>, copy: ReturnType<typeof projectionsCopy>, degrees: (value: number) => string): string {
  const mean = yearMean(yearEnd, yearEnd.latestMonthMean);
  const pace = mean > yearEnd.recordValue ? copy.paceRecord(degrees(mean)) : copy.paceShort(degrees(mean));
  const gap = yearEnd.projected - mean;
  return Math.abs(gap) < 0.005 ? pace : `${pace} ${gap < 0 ? copy.coolerFinish : copy.warmerFinish}`;
}

function pathwayFact(scenario: NonNullable<OverviewData["century"]>["pathways"]["scenarios"][number], words: ReturnType<typeof overviewCopy>, degrees: (value: number) => string): string {
  if (scenario.crossing != null) return words.crossingOne(String(scenario.crossing));
  return scenario.peak.value - scenario.end >= 0.05
    ? words.peaks(scenario.label, degrees(scenario.peak.value), Math.floor(scenario.peak.year / 10) * 10, degrees(scenario.end))
    : words.below2(scenario.label, degrees(scenario.end));
}
