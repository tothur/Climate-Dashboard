import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { clamp } from "./geometry";

export interface TipContent {
  title: string;
  swatch?: string;
  note?: string;
  rows?: Array<{ color: string; label: string; value: string }>;
}
type TipState = { x: number; y: number; content: TipContent } | null;

let publish: ((state: TipState) => void) | null = null;
export const showTip = (x: number, y: number, content: TipContent) => publish?.({ x, y, content });
export const hideTip = () => publish?.(null);

/** The one readout the globe, its legend and all charts share. */
export function TooltipLayer() {
  const [state, setState] = useState<TipState>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    publish = setState;
    window.addEventListener("scroll", hideTip, { passive: true });
    return () => {
      publish = null;
      window.removeEventListener("scroll", hideTip);
    };
  }, []);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !state) return;
    const { width, height } = element.getBoundingClientRect();
    const left = state.x + 16 + width > window.innerWidth - 8 ? state.x - width - 16 : state.x + 16;
    element.style.transform = `translate(${clamp(left, 8, window.innerWidth - width - 8)}px,${clamp(state.y - height - 14, 8, window.innerHeight - height - 8)}px)`;
  }, [state]);
  return (
    <div className="ov-tip" role="status" ref={ref} hidden={!state}>
      {state ? (
        <>
          <b>
            {state.content.swatch ? <i style={{ background: state.content.swatch }} /> : null}
            {state.content.title}
          </b>
          {state.content.note}
          {state.content.rows?.map((row) => (
            <span key={row.label}>
              <i style={{ background: row.color }} />
              {row.label}
              <em>{row.value}</em>
            </span>
          ))}
        </>
      ) : null}
    </div>
  );
}
