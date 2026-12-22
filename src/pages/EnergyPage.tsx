import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useEnergySnapshot, type EnergyHistoryPoint, type EnergySnapshot, type PaksPlant } from "../data/energy-source";
import type { Language } from "../domain/model";
import { CHART_WIDTH, Terminator, useNarrowWidth } from "../overview/Chart";
import { overviewCopy } from "../overview/copy";
import { overviewFormat, type OverviewFormat } from "../overview/model";
import { SectionDock } from "../overview/SectionDock";
import { Stamp } from "../overview/Stamp";
import { TooltipLayer } from "../overview/tooltip";
import { energyCopy, type EnergyCopy } from "./copy";
import { energyTone, forecastWindow, POWER_SOURCES, quarterHour } from "./energy";
import { DAY_EDGE, DayChart, HOURS_AHEAD, type EnergyTimes } from "./energyCharts";
import { PageFooter } from "./PageFooter";
import { PowerFlow } from "./PowerFlow";
import "../overview/overview.css";
import "./pages.css";
import "./energy.css";

const TIME_ZONE = "Europe/Budapest";
const SECTIONS = ["ov-day", "ov-flows", "ov-paks"];
const SYSTEM_URL = "https://www.mavir.hu/web/mavir/rendszerterheles";
/** Below this a unit only draws its own house load. */
const RUNNING_MW = 5;
const EDGE = `${(DAY_EDGE / CHART_WIDTH) * 100}%`;

interface EnergyPageProps {
  language: Language;
  dark: boolean;
  /** What to call data that is late, and data that is very late. */
  late: { warning: string; stale: string };
  /** Hidden where the app shows its own tab bar at the bottom. */
  showDock: boolean;
}

/** Times on this page are Hungarian, wherever it is read. */
function budapestTimes(language: Language): EnergyTimes & { stamp: (time: number) => string } {
  const zone = { timeZone: TIME_ZONE, hourCycle: "h23" } as const;
  const locale = language === "hu" ? "hu-HU" : "en-US";
  const clock = new Intl.DateTimeFormat(locale, { ...zone, hour: "2-digit", minute: "2-digit" });
  const day = new Intl.DateTimeFormat(locale, { ...zone, month: "short", day: "numeric" });
  const hour = new Intl.DateTimeFormat("en-GB", { ...zone, hour: "2-digit" });
  return {
    clock: (time) => clock.format(time),
    day: (time) => day.format(time),
    hour: (time) => Number(hour.format(time)),
    stamp: (time) => `${day.format(time)}${language === "hu" ? " " : ", "}${clock.format(time)}`,
  };
}

export function EnergyPage({ language, dark, late, showDock }: EnergyPageProps) {
  const { snapshot, loaded } = useEnergySnapshot(true);
  const { root, narrow } = useNarrowWidth();
  const copy = energyCopy(language);
  const format = useMemo(() => overviewFormat(language, (iso) => iso), [language]);
  const times = useMemo(() => budapestTimes(language), [language]);
  // A reading grows old while the page stays open, also when no new one arrives.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const stamp = (iso: string, limit = false) => {
    const tone = energyTone(iso, Math.max(now, Date.now()));
    return <Stamp stamp={{ text: copy.asOf(times.stamp(Date.parse(iso))), tone: limit ? "fresh" : tone, warning: tone === "fresh" ? null : late[tone] }} />;
  };
  const mix = snapshot?.history24h[snapshot.history24h.length - 1] ?? null;
  const number = (value: number) => format.number(value, 0);

  return (
    <div className="ov" ref={root}>
      <section className="ov-pane ov-cross is-day" id="ov-day" style={{ "--edge": EDGE } as CSSProperties}>
        <Terminator from={104} to={(DAY_EDGE / CHART_WIDTH) * 100} depth={16} lead={0.5} />
        <div className="ov-head">
          <div className="ov-measured">
            <h1 className="ov-pane-title">{copy.title}</h1>
            <p className="ov-page-lede">{copy.lede}</p>
            {snapshot ? (
              <>
                <Headline snapshot={snapshot} copy={copy} format={format} />
                <p className="ov-meta">{stamp(snapshot.measuredAt)}</p>
                {energyTone(snapshot.measuredAt, now) === "stale" ? <p className="ov-late">{copy.late(times.stamp(Date.parse(snapshot.measuredAt)))}</p> : null}
                <h3>{copy.past}</h3>
                <p className="ov-meta">{copy.pastMeta}</p>
              </>
            ) : (
              <p className="ov-page-lede" role="status">
                {loaded ? copy.unavailable : copy.loading}
              </p>
            )}
          </div>
          {snapshot ? <Ahead snapshot={snapshot} now={now} copy={copy} format={format} times={times} /> : null}
        </div>
        {snapshot && mix ? (
          <>
            <DayChart history={snapshot.history24h} forecast={snapshot.loadForecast} measuredAt={snapshot.measuredAt} now={now} times={times} copy={copy} format={format} narrow={narrow} />
            <ul className="ov-mix-key">
              {POWER_SOURCES.map((source) => (
                <li key={source.key}>
                  <i style={{ background: `var(--power-${source.key})` }} aria-hidden="true" />
                  {copy.sources[source.key]} <b>{number(source.mw(mix))} MW</b>
                </li>
              ))}
              <li>
                <i className="is-import" aria-hidden="true" />
                {snapshot.system.netImportMW < 0 ? copy.exported : copy.imported} <b>{number(Math.abs(snapshot.system.netImportMW))} MW</b>
              </li>
            </ul>
          </>
        ) : null}
      </section>

      {snapshot && mix ? (
        <section className="ov-pane ov-flows" id="ov-flows">
          <PowerFlow
            snapshot={snapshot}
            copy={copy}
            format={format}
            narrow={narrow}
            stamp={times.stamp}
            head={(past) => <Flows snapshot={snapshot} past={past} copy={copy} format={format} />}
          />
          <p className="ov-meta ov-credit">
            {copy.nowMeta} {copy.differenceNote}{" "}
            <a href={snapshot.source.systemUrl || SYSTEM_URL} target="_blank" rel="noreferrer">
              {copy.mavir}
            </a>
          </p>
        </section>
      ) : null}

      {snapshot?.paks ? (
        <section className="ov-pane ov-paks" id="ov-paks">
          <Paks plant={snapshot.paks} snapshot={snapshot} copy={copy} format={format} />
          <p className="ov-meta ov-credit">
            {stamp(snapshot.paks.measuredAt)}{" "}
            <a href={snapshot.paks.sourceUrl} target="_blank" rel="noreferrer">
              {copy.paksSource}
            </a>
          </p>
        </section>
      ) : null}

      <PageFooter credit={copy.credit} mode={copy.cadence} updated={snapshot ? copy.collected(times.stamp(Date.parse(snapshot.generatedAt))) : ""} />
      {showDock && snapshot?.paks ? <SectionDock labels={copy.dock} targets={SECTIONS} label={overviewCopy(language).dockLabel} dark={dark} /> : null}
      <TooltipLayer />
    </div>
  );
}

interface PartProps {
  snapshot: EnergySnapshot;
  copy: EnergyCopy;
  format: OverviewFormat;
}

function Headline({ snapshot: { system, movement15m }, copy, format }: PartProps) {
  const share = (mw: number) => copy.share(format.number((mw / system.consumptionMW) * 100, 0));
  const change = movement15m ? copy.movement(format.number(movement15m.consumptionMW, 0, true), Math.round(movement15m.elapsedMinutes)) : null;
  const parts = [
    { key: "used", name: copy.consumption, mw: system.consumptionMW, note: change },
    { key: "made", name: copy.generation, mw: system.generationMW, note: share(system.generationMW) },
    { key: "traded", name: system.netImportMW < 0 ? copy.exported : copy.imported, mw: Math.abs(system.netImportMW), note: share(Math.abs(system.netImportMW)) },
  ];
  return (
    <dl className="ov-power">
      {parts.map((part) => (
        <div key={part.key} className={`is-${part.key}`}>
          <dt>{part.name}</dt>
          <dd className="ov-number">
            {format.number(part.mw, 0)}
            <small> MW</small>
          </dd>
          {part.note ? <dd className="ov-meta">{part.note}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

function Ahead({ snapshot, now, copy, format, times }: PartProps & { now: number; times: EnergyTimes }) {
  const { points, peak } = forecastWindow(snapshot.loadForecast, snapshot.measuredAt, HOURS_AHEAD, now);
  return (
    <div className="ov-projected">
      <h2>{peak ? copy.peak : copy.ahead}</h2>
      {peak ? (
        <>
          <p className="ov-number is-projected">
            {format.number(peak.mw, 0)}
            <small> MW</small>
          </p>
          <p>{copy.peakAt(times.clock(quarterHour(Date.parse(peak.time))))}</p>
          <h3>{copy.ahead}</h3>
          <p className="ov-meta">{copy.forecastNote(points.some((point) => point.kind === "plan"), points.some((point) => point.kind === "estimate"))}</p>
        </>
      ) : (
        <p className="ov-meta">{points.length ? copy.outrun : copy.noForecast}</p>
      )}
    </div>
  );
}

function Flows({ snapshot: { system, flows }, past, copy, format }: PartProps & { past: EnergyHistoryPoint | null }) {
  const total = (sign: number) => flows.reduce((sum, flow) => sum + Math.max(0, flow.mw * sign), 0);
  const detour = flows.length ? flows.reduce((best, flow) => (Math.abs(flow.mw - flow.scheduledMW) > Math.abs(best.mw - best.scheduledMW) ? flow : best)) : null;
  const way = (mw: number) => copy.way(format.number(Math.abs(mw), 0), mw >= 0);
  const percent = (part: number, whole: number) => format.number((part / whole) * 100, 0);
  const home = past ? percent(past.generationMW, past.loadMW) : percent(system.generationMW, system.consumptionMW);
  const clean = past ? percent(past.nuclearMW + past.solarMW + past.renewableMW, past.generationMW) : format.number(system.lowCarbonSharePct, 0);
  const facts = [
    { key: "home", name: copy.home, value: home, unit: "%", note: copy.homeNote },
    { key: "clean", name: copy.lowCarbon, value: clean, unit: "%", note: copy.lowCarbonNote },
    past
      ? { key: "arriving", name: past.importMW < 0 ? copy.exported : copy.imported, value: format.number(Math.abs(past.importMW), 0), unit: " MW", note: copy.pastNote }
      : { key: "arriving", name: copy.arriving, value: format.number(total(1), 0), unit: " MW", note: copy.arrivingNote(format.number(total(-1), 0)) },
  ];
  return (
    <div className={`ov-flows-head${past ? " is-past" : ""}`}>
      <div>
        <h2 className="ov-pane-title">{copy.now}</h2>
        {detour && Math.abs(detour.mw - detour.scheduledMW) >= 100 ? <p className="ov-page-lede">{copy.detour(copy.countries[detour.code] ?? detour.code, way(detour.mw), way(detour.scheduledMW))}</p> : null}
      </div>
      <dl>
        {facts.map((fact) => (
          <div key={fact.key}>
            <dt>{fact.name}</dt>
            <dd className="ov-number">
              {fact.value}
              <small>{fact.unit}</small>
            </dd>
            <dd className="ov-meta">{fact.note}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Paks({ plant, snapshot, copy, format }: PartProps & { plant: PaksPlant }) {
  const number = (value: number) => format.number(value, 0);
  const { generationMW, consumptionMW } = snapshot.system;
  const unitCapacity = plant.capacityMW / plant.blocks.length;
  const nuclear = snapshot.history24h.map((point) => point.nuclearMW);
  return (
    <div className="ov-paks-body">
      <div>
        <h2 className="ov-pane-title">{copy.paks}</h2>
        <p className="ov-number">
          {number(plant.mw)}
          <small> MW</small>
        </p>
        <p>{copy.paksOf(number(plant.utilizationPct), number(plant.capacityMW))}</p>
        <p className="ov-fact">
          <b>{copy.running(plant.blocks.filter((block) => block.mw > RUNNING_MW).length, plant.blocks.length)}</b>{" "}
          {copy.paksShare(number((plant.mw / generationMW) * 100), number((plant.mw / consumptionMW) * 100))}
        </p>
        {nuclear.length ? <p className="ov-fact">{copy.steady(number(Math.min(...nuclear)), number(Math.max(...nuclear)))}</p> : null}
      </div>
      <ol className="ov-units">
        {plant.blocks.map((block) => {
          const running = block.mw > RUNNING_MW;
          const percent = Math.max(0, (block.mw / unitCapacity) * 100);
          return (
            <li key={block.block} className={running ? undefined : "is-stopped"} style={{ "--fill": `${Math.min(100, percent)}%` } as CSSProperties}>
              <div>
                {running ? (
                  <strong>
                    {number(block.mw)}
                    <small> MW</small>
                  </strong>
                ) : null}
              </div>
              <b>{copy.unit(block.block)}</b>
              <span>{running ? copy.unitOf(number(percent)) : copy.stopped}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
