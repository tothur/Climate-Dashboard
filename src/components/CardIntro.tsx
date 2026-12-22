import type { ReactNode } from "react";

export interface CardFact {
  text: string;
  /** The one or two facts that matter most: records, and moves in the warming direction. */
  alert?: boolean;
}

interface CardIntroProps<Range extends string> {
  /** False while the dashboard still shows bundled placeholder data. */
  ready: boolean;
  /** The reading's date and what it measures. */
  kicker: string;
  value: string | null;
  unit: string;
  /** The value is a record for its date: it takes the hot colour. */
  isRecord?: boolean;
  facts: CardFact[];
  range?: { label: string; value: Range; options: Array<{ value: Range; label: string }>; onChange: (value: Range) => void };
  /** The chart's key, right above it. */
  children: ReactNode;
}

/** The top of a chart card: the latest reading, what it means, and the chart's controls. */
export function CardIntro<Range extends string>({ ready, kicker, value, unit, isRecord = false, facts, range, children }: CardIntroProps<Range>) {
  return (
    <div className="ov-card-intro">
      <div className="ov-card-reading">
        <p className="ov-meta">{ready ? kicker : "\u00a0"}</p>
        <p className={`ov-number${ready && isRecord ? " is-record" : ""}`}>
          {ready && value != null ? (
            <>
              {value}
              {unit ? <small> {unit}</small> : null}
            </>
          ) : (
            <span className="value-loading-skeleton ov-card-loading" aria-hidden="true" />
          )}
        </p>
      </div>
      {range ? (
        <div className="ov-switch" role="group" aria-label={range.label}>
          {range.options.map((option) => (
            <button key={option.value} type="button" aria-pressed={range.value === option.value} onClick={() => range.onChange(option.value)}>
              {option.label}
            </button>
          ))}
        </div>
      ) : null}
      <ul className="ov-card-facts">
        {ready
          ? facts.map((fact) => (
              <li key={fact.text} className={fact.alert ? "is-alert" : undefined}>
                {fact.text}
              </li>
            ))
          : null}
      </ul>
      <div className="ov-card-key">{children}</div>
    </div>
  );
}
