import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

/**
 * Page navigation for the Climate system page: one table of contents (topics → sections → charts, each chart
 * with its latest value) shown two ways, both glass:
 * - IndicatorRail: floats over the left of the page on wide screens
 * - IndicatorLocator: a "where am I" pill that drops the same list down on narrower screens
 * useIndicatorScrollSpy tracks which section and chart are in view for both. Styles: pages/system.css.
 */

export interface IndicatorNavChart {
  /** Element id of the chart card on the page. */
  id: string;
  title: string;
  value?: string;
  /** The latest value is a record for the time of year. */
  record?: boolean;
}

export interface IndicatorNavSection {
  /** Element id of the section on the page. */
  id: string;
  title: string;
  charts: IndicatorNavChart[];
}

export interface IndicatorNavTopic {
  key: string;
  label: string;
  /** Group heading the topic sits under (state of the climate, drivers, natural variability). */
  group?: string;
  sections: IndicatorNavSection[];
}

const COPY = {
  en: { navLabel: "Page contents", openSheet: "Topics and charts", recordKey: "Record for the time of year", records: (count: number) => `${count} at a record for the time of year` },
  hu: { navLabel: "Az oldal tartalma", openSheet: "Témák és grafikonok", recordKey: "Rekord az évnek ebben a szakában", records: (count: number) => `${count} rekord az évnek ebben a szakában` },
} as const;

/** The topic's readings at a record. An anomaly repeats the record of the series it comes from, so it does not count twice. */
export function recordCharts(topic: IndicatorNavTopic | undefined): IndicatorNavChart[] {
  const records = (topic?.sections ?? []).flatMap((section) => section.charts).filter((chart) => chart.record);
  const ids = new Set(records.map((chart) => chart.id));
  return records.filter((chart) => !(chart.id.endsWith("_anomaly") && ids.has(chart.id.replace(/_anomaly$/, ""))));
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Offset below which content counts as "in view": the sticky header plus breathing room. */
function viewportTopOffset(): number {
  const header = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--app-header-height")) || 0;
  return header + 96;
}

/**
 * The section and chart currently at the top of the viewport for the active
 * topic. Recomputed on scroll (throttled to animation frames) and whenever
 * the topic's anchors change.
 */
export function useIndicatorScrollSpy(topic: IndicatorNavTopic | undefined): { sectionId: string | null; chartId: string | null } {
  const [active, setActive] = useState<{ sectionId: string | null; chartId: string | null }>({ sectionId: null, chartId: null });
  const anchors = useMemo(
    () =>
      (topic?.sections ?? []).flatMap((section) => [
        { id: section.id, sectionId: section.id, chartId: null as string | null },
        ...section.charts.map((chart) => ({ id: chart.id, sectionId: section.id, chartId: chart.id as string | null })),
      ]),
    [topic]
  );

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const limit = viewportTopOffset();
      let current = anchors[0] ?? null;
      for (const anchor of anchors) {
        const element = document.getElementById(anchor.id);
        if (!element) continue;
        if (element.getBoundingClientRect().top <= limit) current = anchor;
        else break;
      }
      // At the very bottom, the last chart may never reach the top; treat it as current.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4 && anchors.length) {
        current = anchors[anchors.length - 1];
      }
      setActive((previous) =>
        previous.sectionId === (current?.sectionId ?? null) && previous.chartId === (current?.chartId ?? null)
          ? previous
          : { sectionId: current?.sectionId ?? null, chartId: current?.chartId ?? null }
      );
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [anchors]);

  return active;
}

/**
 * Jumping to a chart in another topic has to wait for that topic to render.
 * Returns a jump function and runs pending jumps once their target exists.
 */
export function useIndicatorJump(activeTopic: string, selectTopic: (key: string) => void) {
  const pending = useRef<string | null>(null);

  const scrollTo = (id: string, behavior: ScrollBehavior) => {
    const element = document.getElementById(id);
    if (!element) return false;
    element.scrollIntoView({ behavior, block: "start" });
    return true;
  };

  // A jump into another topic lands once that topic has committed. It is
  // instant: the new topic's charts change the page height as they mount,
  // which would cut a smooth scroll short. One correction follows once they
  // have settled.
  useEffect(() => {
    const id = pending.current;
    if (!id || !scrollTo(id, "auto")) return;
    pending.current = null;
    const timer = window.setTimeout(() => scrollTo(id, "auto"), 300);
    return () => window.clearTimeout(timer);
  }, [activeTopic]);

  return (topicKey: string, id: string) => {
    if (topicKey !== activeTopic) {
      pending.current = id;
      selectTopic(topicKey);
      return;
    }
    scrollTo(id, prefersReducedMotion() ? "auto" : "smooth");
  };
}

interface NavigatorProps {
  topics: IndicatorNavTopic[];
  activeTopic: string;
  active: { sectionId: string | null; chartId: string | null };
  ready: boolean;
  language: "en" | "hu";
  onSelectTopic: (key: string) => void;
  onJump: (topicKey: string, id: string) => void;
}

/** Every topic, with the open one's sections and charts. A drop of glass marks the chart in view and slides along. */
function TopicList({ topics, activeTopic, active, ready, language, onSelectTopic, onJump }: NavigatorProps) {
  const copy = COPY[language];
  const list = useRef<HTMLUListElement>(null);
  const [drop, setDrop] = useState<{ top: number; height: number } | null>(null);

  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const measure = () => {
      const current = element.querySelector<HTMLElement>("[aria-current]");
      if (!current) return setDrop(null);
      // Its place in the layout, which holds while the drop-down is still scaling into view.
      const top = current.offsetTop;
      setDrop((previous) => (previous?.top === top && previous.height === current.offsetHeight ? previous : { top, height: current.offsetHeight }));
      // Keep it in sight when the list itself scrolls.
      const box = element.parentElement;
      if (box && box.scrollHeight > box.clientHeight) {
        if (top < box.scrollTop + 60) box.scrollTop = top - 60;
        else if (top + current.offsetHeight > box.scrollTop + box.clientHeight - 60) box.scrollTop = top + current.offsetHeight - box.clientHeight + 60;
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [active.chartId, activeTopic, topics, ready]);

  const anyRecord = ready && topics.some((topic) => recordCharts(topic).length > 0);
  return (
    <>
      <ul className="ov-nav" ref={list}>
        {drop ? <li className="ov-nav-drop" aria-hidden="true" style={{ height: drop.height, transform: `translateY(${drop.top}px)` }} /> : null}
        {topics.map((topic, index) => {
          const open = topic.key === activeTopic;
          const records = ready ? recordCharts(topic).length : 0;
          return (
            <li key={topic.key} className={open ? "is-open" : undefined}>
              {topic.group && topic.group !== topics[index - 1]?.group ? <p className="ov-nav-group">{topic.group}</p> : null}
              <button type="button" className="ov-nav-topic" aria-expanded={open} onClick={() => onSelectTopic(topic.key)}>
                <span>{topic.label}</span>
                {records ? (
                  <b title={copy.records(records)}>
                    <span aria-hidden="true">{records}</span>
                    <span className="visually-hidden">{copy.records(records)}</span>
                  </b>
                ) : null}
              </button>
              {open
                ? topic.sections.map((section) => (
                    <div key={section.id}>
                      {topic.sections.length > 1 ? (
                        <button type="button" className={`ov-nav-section${active.sectionId === section.id ? " is-current" : ""}`} onClick={() => onJump(topic.key, section.id)}>
                          {section.title}
                        </button>
                      ) : null}
                      {section.charts.map((chart) => (
                        <button
                          key={chart.id}
                          type="button"
                          className="ov-nav-chart"
                          aria-current={active.chartId === chart.id ? "location" : undefined}
                          onClick={() => onJump(topic.key, chart.id)}
                        >
                          <span>{chart.title}</span>
                          {ready && chart.value ? <b className={chart.record ? "is-record" : undefined}>{chart.value}</b> : null}
                        </button>
                      ))}
                    </div>
                  ))
                : null}
            </li>
          );
        })}
      </ul>
      {anyRecord ? <p className="ov-nav-key">{copy.recordKey}</p> : null}
    </>
  );
}

export function IndicatorRail(props: NavigatorProps) {
  return (
    <div className="ov-rail-track">
      <nav className="ov-rail" aria-label={COPY[props.language].navLabel}>
        <div className="ov-nav-scroll">
          <TopicList {...props} />
        </div>
      </nav>
    </div>
  );
}

export function IndicatorLocator(props: NavigatorProps) {
  const { topics, activeTopic, active, language, onSelectTopic, onJump } = props;
  const copy = COPY[language];
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const topic = topics.find((entry) => entry.key === activeTopic);
  const section = topic?.sections.find((entry) => entry.id === active.sectionId) ?? topic?.sections[0];

  const close = () => {
    setOpen(false);
    // preventScroll: focusing must not cancel the smooth scroll of a jump.
    toggle.current?.focus({ preventScroll: true });
  };
  const show = () => {
    const box = root.current?.getBoundingClientRect();
    if (box) {
      // Low on the page there is no room to drop into: bring the pill to its place at the top first.
      const inset = Number.parseFloat(getComputedStyle(root.current!).top) || 0;
      if (window.innerHeight - box.bottom < 460 && box.top > inset) window.scrollBy({ top: box.top - inset, behavior: "instant" });
      root.current!.style.setProperty("--sheet-top", `${root.current!.getBoundingClientRect().bottom + 8}px`);
    }
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <div className={`ov-locator${open ? " is-open" : ""}`} ref={root}>
      {open ? <div className="ov-locator-veil" onClick={close} aria-hidden="true" /> : null}
      <button ref={toggle} type="button" className="ov-locator-pill" aria-expanded={open} aria-controls="ov-locator-sheet" onClick={open ? close : show}>
        <span className="visually-hidden">{copy.openSheet}: </span>
        <b>{topic?.label}</b>
        {section && section.title !== topic?.label ? <span>{section.title}</span> : null}
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open ? (
        <nav id="ov-locator-sheet" className="ov-locator-sheet" aria-label={copy.navLabel}>
          <div className="ov-nav-scroll">
            <TopicList
              {...props}
              onSelectTopic={(key) => {
                close();
                onSelectTopic(key);
              }}
              onJump={(key, id) => {
                close();
                onJump(key, id);
              }}
            />
          </div>
        </nav>
      ) : null}
    </div>
  );
}
