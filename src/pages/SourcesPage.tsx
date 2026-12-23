import { useState, type CSSProperties } from "react";
import type { Language } from "../domain/model";
import { sourcesCopy } from "./copy";
import { PageFooter, type PageFooterProps } from "./PageFooter";
import { agePosition, overdue, STALE_AT, WARNING_AT, type SourceEntry } from "./sources";

interface SourcesPageProps {
  sources: SourceEntry[];
  /** Pipeline warnings that are not about one source. */
  notes: string[];
  notesTitle: string;
  refreshed: string;
  mode: { label: string; note: string };
  language: Language;
  ready: boolean;
  footer: PageFooterProps;
}

/** For searching: capitals do not matter, and CO₂ is found by typing CO2. */
const plain = (text: string) => text.normalize("NFKC").toLocaleLowerCase();
const DAYS_PER_MONTH = 30.44;
const DAYS_PER_YEAR = 365.25;

export function SourcesPage({ sources, notes, notesTitle, refreshed, mode, language, ready, footer }: SourcesPageProps) {
  const copy = sourcesCopy(language);
  const [query, setQuery] = useState("");
  const needle = plain(query.trim());

  const oneDecimal = new Intl.NumberFormat(language === "hu" ? "hu-HU" : "en-US", { maximumFractionDigits: 1 });
  const age = (days: number | null) =>
    days == null
      ? copy.noDate
      : days <= 90
        ? copy.days(days)
        : days < 700
          ? copy.months(Math.round(days / DAYS_PER_MONTH))
          : copy.years(oneDecimal.format(days / DAYS_PER_YEAR));
  const limit = (days: number) =>
    days < 90
      ? `${days} ${copy.short.day}`
      : days < 700
        ? `${Math.round(days / DAYS_PER_MONTH)} ${copy.short.month}`
        : `${oneDecimal.format(days / DAYS_PER_YEAR)} ${copy.short.year}`;

  const counts = { fresh: 0, warning: 0, stale: 0, total: sources.length };
  for (const source of sources) counts[source.tone] += 1;
  const late = sources.filter((source) => source.tone !== "fresh").sort((a, b) => overdue(b) - overdue(a));
  const found = sources.filter((source) =>
    plain([source.title, source.provider, source.sectionTitle, ...source.charts.map((chart) => chart.label)].join(" ")).includes(needle)
  );
  const topics = [...new Map(found.map((source) => [source.section, source.sectionTitle]))].map(([section, title]) => ({
    section,
    title,
    sources: found.filter((source) => source.section === section),
  }));

  const row = (source: SourceEntry, chartsLabel: string) => (
    <li key={source.key} className={`ov-source is-${source.tone}`}>
      <div>
        <h4>
          <a href={source.url} target="_blank" rel="noreferrer">
            {source.title}
          </a>
        </h4>
        <p className="ov-meta">{source.provider}</p>
        {source.warnings.map((warning) => (
          <p className="ov-source-note" key={warning}>
            {/^Live .+ feed\b/.test(warning) ? copy.feedDown : `${copy.updateNote} ${warning.replace(/^[a-z0-9_]+:\s*/, "")}`}
          </p>
        ))}
      </div>
      <p className="ov-source-charts">
        {source.charts.length ? <span>{chartsLabel}</span> : null}
        {source.charts.map((chart) => (
          <button type="button" className="ov-link" key={chart.key} onClick={chart.open}>
            {chart.label}
          </button>
        ))}
      </p>
      <div className="ov-source-age">
        <p>
          <b>{age(source.ageDays)}</b>
          <span>
            {source.date ?? "–"}, {source.cadence}
          </span>
        </p>
        <div
          className="ov-age"
          role="img"
          aria-label={copy.ageLabel(age(source.ageDays), copy.zones[source.tone], limit(source.warningDays), limit(source.staleDays))}
          style={{ "--age": `${agePosition(source.ageDays, source.warningDays, source.staleDays)}%` } as CSSProperties}
        >
          <i />
          <span style={{ left: `${WARNING_AT}%` }}>{limit(source.warningDays)}</span>
          <span style={{ left: `${STALE_AT}%` }}>{limit(source.staleDays)}</span>
        </div>
      </div>
    </li>
  );
  const zones = (
    <p className="ov-zones" aria-hidden="true">
      <span style={{ width: `${WARNING_AT}%` }}>{copy.zones.fresh}</span>
      <span style={{ width: `${STALE_AT - WARNING_AT}%` }}>{copy.zones.warning}</span>
      <span>{copy.zones.stale}</span>
    </p>
  );

  return (
    <div className="ov">
      <section className="ov-pane ov-sources-top" id="sources">
        <h1>{copy.title}</h1>
        <p className="ov-pane-title" role="status">
          {ready ? copy.summary(counts) : copy.loading}
        </p>
        <div className="ov-sources-facts">
          <p>{copy.summaryNote}</p>
          {ready ? (
            <p>
              <b>
                {copy.refreshed}: {refreshed}
              </b>
              <br />
              {mode.label}. {mode.note}
            </p>
          ) : null}
        </div>
      </section>

      {ready ? (
        <section className="ov-pane ov-sources" aria-labelledby="ov-late">
          <header>
            <div>
              <h2 id="ov-late">{copy.problems}</h2>
              <p className="ov-meta">{late.length ? copy.problemsNote : copy.noProblems}</p>
            </div>
            {late.length ? zones : null}
          </header>
          {late.length ? <ul>{late.map((source) => row(source, copy.affects))}</ul> : null}
          {notes.length ? (
            <details className="ov-notes">
              <summary>
                {notesTitle} ({notes.length})
              </summary>
              <ul>
                {notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      ) : null}

      <section className="ov-pane ov-sources" aria-labelledby="ov-all">
        <header>
          <div>
            <h2 id="ov-all">{copy.all}</h2>
            <label className="ov-search">
              <span>{copy.search}</span>
              <input type="search" value={query} placeholder={copy.searchHint} onChange={(event) => setQuery(event.target.value)} />
            </label>
            <p className="ov-meta" role="status">
              {copy.found(found.length, sources.length)}
            </p>
          </div>
          {ready ? zones : null}
        </header>
        {ready
          ? topics.map((topic) => (
              <div key={topic.section}>
                <h3>{topic.title}</h3>
                <ul>{topic.sources.map((source) => row(source, copy.usedIn))}</ul>
              </div>
            ))
          : null}
      </section>

      <section className="ov-pane ov-methods" aria-labelledby="ov-methods">
        <h2 id="ov-methods">{copy.methods}</h2>
        <div>
          {copy.method.map((item) => (
            <article key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </article>
          ))}
        </div>
      </section>
      <PageFooter {...footer} />
    </div>
  );
}
