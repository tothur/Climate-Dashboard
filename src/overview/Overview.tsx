import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Sparkline, type SparklineReadout } from "../components/Sparkline";
import type { Language } from "../domain/model";
import { CHART_WIDTH, Terminator, useNarrowWidth } from "./Chart";
import { CenturyChart, centuryEdge, SeasonChart, SEASON_EDGE, whatIfRange, YearChart, YearLineChart, yearMean, YEAR_EDGE } from "./charts";
import { overviewCopy } from "./copy";
import { Hero } from "./Hero";
import { overviewFormat, type OverviewData, type OverviewReading } from "./model";
import type { MapLayer } from "./mapScale";
import { SectionDock } from "./SectionDock";
import { Stamp } from "./Stamp";
import { TooltipLayer } from "./tooltip";
import "./overview.css";

const SECTIONS = ["ov-today", "ov-signs", "ov-season", "ov-year", "ov-century"];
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

  const { headline, nino, enso, yearEnd, century } = data;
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
        <div className="ov-vitals">
          {data.vitals.map((reading) => (
            <article key={reading.metric.key}>
              <h3>{reading.title}</h3>
              <p className="ov-meta">{reading.subtitle}</p>
              <p className="ov-number">
                {ready ? reading.value : "–"}
                <small> {reading.unit}</small>
              </p>
              {ready ? <Sparkline points={reading.metric.points} className="ov-spark is-large" readout={readout(reading)} /> : null}
              {ready ? (
                <p className="ov-meta">
                  <Stamp stamp={reading.stamp} />
                  {reading.delta ? (
                    <>
                      <br />
                      {reading.delta}
                    </>
                  ) : null}
                </p>
              ) : null}
              <button type="button" className="ov-link" onClick={() => onTopic(reading.topic)} aria-label={`${copy.explore}: ${reading.title}`}>
                {copy.explore}
              </button>
            </article>
          ))}
        </div>
      </section>

      <section className="ov-pane ov-cross" id="ov-season" style={{ "--edge": `${(SEASON_EDGE / CHART_WIDTH) * 100}%` } as CSSProperties}>
        <Terminator from={104} to={(SEASON_EDGE / CHART_WIDTH) * 100} depth={23} lead={0.6} />
        <p className="ov-lede">{dark ? copy.ledeDark : copy.lede}</p>
        <div className="ov-head">
          <div className="ov-measured">
            <h2>{copy.thisSeason}</h2>
            {nino ? (
              <>
                <h3>{nino.reading.title}</h3>
                <p className="ov-meta">
                  {nino.reading.subtitle}, {ready ? <Stamp stamp={nino.reading.stamp} /> : null}
                </p>
                <p className="ov-number">
                  {ready ? nino.reading.value : "–"}
                  <small> {nino.reading.unit}</small>
                </p>
                {ready && nino.context.latestRank && nino.context.latest ? (
                  <p className="ov-fact">
                    <b>
                      {nino.context.latestRank.rank === 1
                        ? copy.warmestDay(format.day(nino.context.latest.date))
                        : copy.rankDay(nino.context.latestRank.rank, nino.context.latestRank.total, format.day(nino.context.latest.date))}
                    </b>{" "}
                    {nino.note}.
                  </p>
                ) : null}
              </>
            ) : (
              <p className="ov-fact">{copy.dataUnavailable}</p>
            )}
          </div>
          <div className="ov-projected">
            <h3>{enso.title}</h3>
            <p className="ov-meta">{enso.source}</p>
            <p className="ov-number">{ready ? enso.condition : "–"}</p>
            {ready ? (
              <p className="ov-fact">
                {enso.strength ? <b>{copy.phase(enso.strength)}</b> : null} {enso.facts.join(" ")}
              </p>
            ) : null}
          </div>
        </div>
        {ready && nino ? <SeasonChart nino={nino} enso={enso} copy={copy} format={format} narrow={narrow} /> : null}
        <div className="ov-exits">
          <button type="button" className="ov-link" onClick={() => onTopic("enso")}>
            {copy.exploreVariability}
          </button>
          <button type="button" className="ov-link" onClick={() => onTopic("enso")}>
            {copy.exploreOutlook}
          </button>
        </div>
      </section>

      <YearSection data={data} ready={ready} copy={copy} format={format} narrow={narrow} onProjections={onProjections} />

      {century ? (
        <section className="ov-pane ov-cross is-century" id="ov-century" style={{ "--edge": `${footerEdge}%` } as CSSProperties}>
          <Terminator from={(YEAR_EDGE / CHART_WIDTH) * 100} to={footerEdge} depth={22} lead={-1} />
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

function YearSection({ data, ready, copy, format, narrow, onProjections }: { data: OverviewData; ready: boolean; copy: ReturnType<typeof overviewCopy>; format: ReturnType<typeof overviewFormat>; narrow: number | null; onProjections: () => void }) {
  const { yearEnd, headline } = data;
  const [chosen, setChosen] = useState<number | null>(null);
  if (!yearEnd) {
    return (
      <section className="ov-pane" id="ov-year">
        <h2 className="ov-pane-title">{copy.thisYear}</h2>
        <p className="ov-empty">{ready ? copy.noEstimate : copy.loading}</p>
      </section>
    );
  }
  const degrees = (value: number) => `${format.number(value, 2, true)} ${UNIT}`;
  const [low, high] = whatIfRange(yearEnd);
  const pace = Math.round(yearEnd.latestMonthMean * 100) / 100;
  const value = Math.min(high, Math.max(low, chosen ?? pace));
  const mean = yearMean(yearEnd, value);
  const gap = Math.round(mean * 100) - Math.round(yearEnd.recordValue * 100);
  const need = Math.round(yearEnd.requiredAverage * 100) / 100;
  const monthDate = `${yearEnd.year}-${String(yearEnd.latestMonth).padStart(2, "0")}-01`;
  const monthList = yearEnd.months
    .filter((month) => !month.needed)
    .map((month) => `${format.month(`${yearEnd.year}-${String(month.month).padStart(2, "0")}-01`)} ${format.number(month.value)}`)
    .join(", ");
  return (
    <section className="ov-pane ov-cross is-year" id="ov-year" style={{ "--edge": `${(YEAR_EDGE / CHART_WIDTH) * 100}%` } as CSSProperties}>
      <Terminator from={(SEASON_EDGE / CHART_WIDTH) * 100} to={(YEAR_EDGE / CHART_WIDTH) * 100} depth={19} />
      <div className="ov-head">
        <div className="ov-measured">
          <h2>{copy.thisYear}</h2>
          <h3>{copy.monthByMonth(yearEnd.year)}</h3>
          <p className="ov-meta">
            {copy.yearMeta} {headline && ready ? headline.stamp.text : ""}
          </p>
          {ready ? <p className="ov-fact">{copy.beat(yearEnd.recordYear, yearEnd.remainingDays, degrees(yearEnd.requiredAverage))}</p> : null}
        </div>
        <div className="ov-projected">
          <h3>{yearEnd.heading}</h3>
          <div className="ov-pair">
            <div>
              <p className="ov-number is-projected">
                {ready ? format.number(yearEnd.projected, 2, true) : "–"}
                <small> {UNIT}</small>
              </p>
              <p>{copy.projected(yearEnd.year)}</p>
            </div>
            <div>
              <p className="ov-number">
                {ready ? format.number(yearEnd.recordValue, 2, true) : "–"}
                <small> {UNIT}</small>
              </p>
              <p>{copy.record(yearEnd.recordYear)}</p>
            </div>
            <p>
              <b>{ready ? yearEnd.chanceAboveOnePointFive : "–"}</b>
              {copy.chance}
            </p>
            <p>
              <b>{ready ? yearEnd.verdict : "–"}</b>
              {copy.pace}
            </p>
          </div>
        </div>
      </div>
      {ready ? (
        <>
          <YearChart data={yearEnd} unit={UNIT} whatIf={value} label={`${copy.monthByMonth(yearEnd.year)}: ${monthList}. ${copy.needed(degrees(yearEnd.requiredAverage))}.`} copy={copy} format={format} narrow={narrow} />
          <div className="ov-what">
            <label htmlFor="ov-what-if">
              {copy.whatIf(yearEnd.remainingDays)} <output htmlFor="ov-what-if">{degrees(value)}</output>
            </label>
            <input
              type="range"
              id="ov-what-if"
              min={low}
              max={high}
              step={0.01}
              value={value}
              aria-valuetext={degrees(value)}
              style={{ "--fill": `${((value - low) / (high - low)) * 100}%` } as CSSProperties}
              onChange={(event) => setChosen(Number(event.target.value))}
            />
            <div className="ov-presets">
              <button type="button" onClick={() => setChosen(need)}>
                {copy.neededButton}, {format.number(need)}
              </button>
              <button type="button" onClick={() => setChosen(pace)}>
                {copy.paceButton(format.month(monthDate), yearEnd.latestMonthComplete)}, {format.number(pace)}
              </button>
            </div>
            <p aria-live="polite">
              {copy.endsAt(yearEnd.year)} <b>{degrees(mean)}</b>.{" "}
              <span className={gap > 0 ? "is-hot" : ""}>{gap === 0 ? copy.level(yearEnd.recordYear) : gap > 0 ? copy.newRecord(yearEnd.recordYear) : copy.short(yearEnd.recordYear)}</span>
            </p>
          </div>
        </>
      ) : null}
      <div className="ov-exits">
        <span />
        <button type="button" className="ov-link" onClick={onProjections}>
          {copy.estimateLink}
        </button>
      </div>
    </section>
  );
}
