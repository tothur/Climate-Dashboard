import type { OverviewStamp } from "./model";

export function Stamp({ stamp }: { stamp: OverviewStamp }) {
  return (
    <span className={`ov-stamp is-${stamp.tone}`}>
      {stamp.text}
      {stamp.warning ? <em>{stamp.warning}</em> : null}
    </span>
  );
}
