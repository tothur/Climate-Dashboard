import { useState, type CSSProperties } from "react";
import type { PathwaysData } from "../charts/pathways";
import type { OverviewFormat } from "../overview/model";
import { hideTip, showTip } from "../overview/tooltip";
import type { ProjectionsCopy } from "./copy";
import { countStates, tippingState, type TippingElement, type TippingState, type TippingSystem } from "./projections";

const AXIS_MAX = 10;
const TICKS = [0, 2, 4, 6, 8, 10];
const STATES: TippingState[] = ["past", "inside", "below"];
const SYSTEMS: TippingSystem[] = ["ice", "circulation", "life"];
const along = (value: number) => `${Math.min(Math.max((value / AXIS_MAX) * 100, 0), 100)}%`;

interface TippingLadderProps {
  elements: TippingElement[];
  /** Long-term warming so far, and the warming chosen above. */
  today: number | null;
  level: number | null;
  levelName: string;
  scenarios: PathwaysData["scenarios"];
  copy: ProjectionsCopy;
  format: OverviewFormat;
  unit: string;
}

/** Every threshold on one warming scale, against today and the chosen warming. */
export function TippingLadder({ elements, today, level, levelName, scenarios, copy, format, unit }: TippingLadderProps) {
  const [grouped, setGrouped] = useState(false);
  const warming = level ?? today ?? 0;
  const counts = countStates(elements, warming);
  const sorted = [...elements].sort((a, b) => a.central - b.central || a.min - b.min);
  const range = (element: TippingElement) => `${format.number(element.min, 1)}–${format.number(element.max, 1)} ${unit}`;
  const passing = (element: TippingElement) => {
    const names = scenarios.filter((scenario) => scenario.peak.value >= element.central).sort((a, b) => a.end - b.end).map((scenario) => scenario.label);
    return !names.length ? copy.passedNone : names.length === scenarios.length ? copy.passedAll : copy.passedSome(names.join(", "));
  };

  const row = (element: TippingElement) => {
    const state = tippingState(element, warming);
    const tell = (x: number, y: number) =>
      showTip(x, y, {
        title: element.label,
        note: scenarios.length ? passing(element) : element.category,
        rows: [
          { color: "#ff7a55", label: copy.central, value: `${format.number(element.central, 1)} ${unit}` },
          { color: "#ffcf9f", label: copy.assessed, value: range(element) },
        ],
      });
    return (
      <li
        key={element.key}
        className={`is-${state}`}
        tabIndex={0}
        onPointerMove={(event) => tell(event.clientX, event.clientY)}
        onPointerLeave={(event) => event.pointerType === "mouse" && hideTip()}
        onFocus={(event) => {
          if (!event.currentTarget.matches(":focus-visible")) return;
          const box = event.currentTarget.getBoundingClientRect();
          tell(box.left + box.width * 0.3, box.top);
        }}
        onBlur={hideTip}
      >
        <div>
          <b>{element.label}</b>
          <span>{element.category}</span>
        </div>
        <div className="ov-ladder-track" aria-hidden="true">
          <i style={{ left: along(element.min), width: `calc(${along(element.max)} - ${along(element.min)})` }} />
          <em style={{ left: along(element.central) }} />
        </div>
        <div>
          <b>
            {format.number(element.central, 1)} {unit}
          </b>
          <span>{copy.stateShort[state]}</span>
        </div>
      </li>
    );
  };

  return (
    <>
      <div className="ov-ladder-top">
        <dl>
          {STATES.map((state) => (
            <div key={state} className={`is-${state}`}>
              <dt>{copy.states[state]}</dt>
              <dd>{counts[state]}</dd>
            </div>
          ))}
        </dl>
        <div className="ov-switch" role="group" aria-label={copy.order}>
          {[false, true].map((option) => (
            <button type="button" key={String(option)} aria-pressed={grouped === option} onClick={() => setGrouped(option)}>
              {option ? copy.bySystem : copy.byThreshold}
            </button>
          ))}
        </div>
      </div>
      <div className="ov-ladder" style={{ "--today": along(today ?? 0), "--level": along(warming) } as CSSProperties}>
        <div className="ov-ladder-axis" aria-hidden="true">
          <span>{copy.ladderHint}</span>
          <div className="ov-ladder-track">
            {TICKS.map((tick) => (
              <span key={tick} style={{ left: along(tick) }}>
                {tick} {unit}
              </span>
            ))}
            {today != null ? <b className="is-today">{copy.today}</b> : null}
            {level != null ? <b className="is-level">{levelName}</b> : null}
          </div>
        </div>
        {(grouped ? SYSTEMS : [null]).map((system) => (
          <div key={system ?? "all"}>
            {system ? <h3>{copy.systems[system]}</h3> : null}
            <ol>{sorted.filter((element) => !system || element.system === system).map(row)}</ol>
          </div>
        ))}
      </div>
    </>
  );
}
