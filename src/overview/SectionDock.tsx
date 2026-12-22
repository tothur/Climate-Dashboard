import { useEffect, useRef, useState, type CSSProperties } from "react";
import { clamp } from "./geometry";

const HEIGHT = 60;
const DROP_HEIGHT = 50;
/** How often, in ms, the letters look at what is behind them: often enough to seem immediate, and light while scrolling. */
const TONE_EVERY = 90;

/**
 * A displacement map shaped like a rounded lens, split slightly by colour, so
 * the page bends at the glass's rim. Chromium only (it alone accepts an SVG
 * filter as a backdrop); other browsers keep plain frosted glass.
 */
function lensFilter(id: string, width: number, height: number, bezel: number, strength: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return "";
  const image = context.createImageData(width, height);
  const radius = height / 2;
  for (let j = 0, q = 0; j < height; j += 1) {
    for (let i = 0; i < width; i += 1, q += 4) {
      const px = i + 0.5 - width / 2;
      const py = j + 0.5 - height / 2;
      const qx = Math.max(Math.abs(px) - (width / 2 - radius), 0) * Math.sign(px);
      const length = Math.hypot(qx, py) || 1;
      const rim = 1 - clamp((radius - length) / bezel, 0, 1);
      const bend = 1 - Math.sqrt(1 - rim * rim);
      image.data[q] = 128 - (qx / length) * bend * 127;
      image.data[q + 1] = 128 - (py / length) * bend * 127;
      image.data[q + 2] = 128;
      image.data[q + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const channels: Array<[number, string, string]> = [
    [1.12, "1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0", "r"],
    [1, "0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0", "g"],
    [0.88, "0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0", "b"],
  ];
  return `<filter id="${id}" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}" color-interpolation-filters="sRGB"><feImage href="${canvas.toDataURL()}" x="0" y="0" width="${width}" height="${height}" result="m"/>${channels
    .map(([scale, matrix, name]) => `<feDisplacementMap in="SourceGraphic" in2="m" scale="${strength * scale}" xChannelSelector="R" yChannelSelector="G"/><feColorMatrix values="${matrix}" result="${name}"/>`)
    .join("")}<feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="b" mode="screen"/></filter>`;
}

function luminance(color: string): number | null {
  const parts = /^rgba?\(/.test(color) ? color.match(/[\d.]+/g)?.map(Number) : null;
  if (!parts || parts.length < 3 || (parts[3] ?? 1) < 0.5) return null;
  const [r, g, b] = parts.slice(0, 3).map((channel) => {
    const c = channel / 255;
    return c <= 0.04 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Glass section scroller: tap a label, or drag the droplet to scrub through the page. */
export function SectionDock({ labels, targets, label, dark }: { labels: string[]; targets: string[]; label: string; dark: boolean }) {
  const dockRef = useRef<HTMLElement>(null);
  const dropRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<SVGSVGElement>(null);
  const [active, setActive] = useState(0);
  const names = labels.join("|");

  useEffect(() => {
    const dock = dockRef.current!;
    const drop = dropRef.current!;
    const links = [...dock.querySelectorAll<HTMLAnchorElement>("a")];
    const letters = [...dock.querySelectorAll<HTMLElement>("a i")];
    const count = links.length;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let held: { x: number; moved: boolean } | null = null;
    let want = 0;
    let at = 0;
    let speed = 0;
    let springFrame = 0;
    let toneFrame = 0;
    let toned = -TONE_EVERY;
    let then = 0;

    const optics = () => {
      if (!("chrome" in window) && !("userAgentData" in navigator)) return;
      if (!filterRef.current || !dock.offsetWidth) return;
      filterRef.current.innerHTML = lensFilter("ov-lens-dock", Math.round(dock.offsetWidth), HEIGHT, 22, 64) + lensFilter("ov-lens-drop", Math.round(drop.offsetWidth), DROP_HEIGHT, 11, 18);
      dock.classList.add("has-lens");
    };
    // Each letter turns white or ink by what lies behind it.
    const isDarkAt = (x: number, y: number): boolean => {
      for (const element of document.elementsFromPoint(x, y)) {
        if (dock.contains(element) || element.closest("text,.ov-cursor,.ov-tip")) continue;
        if (element.tagName === "CANVAS") return false;
        const style = getComputedStyle(element);
        const inChart = (element as SVGElement).ownerSVGElement != null;
        if (inChart && (!["path", "rect", "circle"].includes(element.tagName) || Number(style.fillOpacity) * Number(style.opacity) < 0.5)) continue;
        const light = luminance(inChart ? style.fill : style.backgroundColor);
        if (light != null) return light < 0.18;
      }
      return false;
    };
    const tone = () => {
      if (toneFrame || dark) return;
      const look = (time: number) => {
        if (time - toned < TONE_EVERY) {
          toneFrame = requestAnimationFrame(look);
          return;
        }
        toneFrame = 0;
        toned = time;
        const box = dock.getBoundingClientRect();
        // The glass blurs what is behind it, so go by most of its height, not one line.
        const behind = (x: number) => [0.25, 0.5, 0.75].filter((part) => isDarkAt(x, box.top + box.height * part)).length > 1;
        const states = letters.map((letter) => {
          const spot = letter.getBoundingClientRect();
          return behind(spot.left + spot.width / 2);
        });
        letters.forEach((letter, i) => letter.classList.toggle("is-white", states[i]));
        drop.classList.toggle("is-white", behind(box.left + (box.width * (at + 0.5)) / count));
      };
      toneFrame = requestAnimationFrame(look);
    };
    const paint = () => {
      const step = dock.offsetWidth / count;
      const stretch = clamp(Math.abs(speed) * 0.045, 0, 0.3);
      const lift = held ? 1.16 : 1;
      drop.style.transform = `translateX(${at * step + 5}px) scale(${lift * (1 + stretch)},${lift * (1 - stretch * 0.45)})`;
      dock.style.setProperty("--glint", `${-38 + at * 19 + clamp(speed * 9, -40, 40)}deg`);
      links.forEach((link, i) => link.style.setProperty("--zoom", String(1 + 0.09 * Math.max(0, 1 - Math.abs(i - at)) * (held ? 1.7 : 1))));
    };
    const spring = (time: number) => {
      const dt = Math.min((time - then) / 1000, 0.032);
      then = time;
      const stiffness = held ? 520 : 260;
      const damping = held ? 34 : 21;
      for (let i = 0; i < 4; i += 1) {
        speed += (((want - at) * stiffness - speed * damping) * dt) / 4;
        at += (speed * dt) / 4;
      }
      const settled = Math.abs(want - at) < 0.001 && Math.abs(speed) < 0.01;
      if (settled) {
        at = want;
        speed = 0;
      }
      paint();
      tone();
      springFrame = settled ? 0 : requestAnimationFrame(spring);
    };
    const moveTo = (position: number, snap = false) => {
      want = position;
      setActive(Math.round(position));
      if (calm || snap) {
        at = position;
        speed = 0;
        paint();
        tone();
      } else if (!springFrame) {
        then = performance.now();
        springFrame = requestAnimationFrame(spring);
      }
    };
    const tops = () => {
      const inset = parseFloat(getComputedStyle(dock).getPropertyValue("--ov-scroll-inset")) || 10;
      return targets.map((id) => (document.getElementById(id)?.getBoundingClientRect().top ?? 0) + window.scrollY - inset);
    };
    const end = () => document.documentElement.scrollHeight - window.innerHeight;
    const sync = (snap: boolean) => {
      if (held?.moved) return;
      const edges = tops();
      const y = window.scrollY + window.innerHeight * 0.45;
      let i = 0;
      while (i < count - 1 && y >= edges[i + 1]) i += 1;
      if (window.scrollY > 0 && window.scrollY >= end() - 4) i = count - 1;
      moveTo(i, snap);
      tone();
    };
    const jump = (i: number) => window.scrollTo({ top: i === 0 ? 0 : tops()[i], behavior: calm ? "auto" : "smooth" });
    const grab = (next: typeof held) => {
      held = next;
      dock.classList.toggle("is-held", !!next);
      moveTo(want);
    };

    const onScroll = () => sync(false);
    const onResize = () => {
      optics();
      sync(true);
    };
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      grab({ x: event.clientX, moved: false });
      dock.setPointerCapture(event.pointerId);
    };
    const onMove = (event: PointerEvent) => {
      if (!held) return;
      if (Math.abs(event.clientX - held.x) > 5) held.moved = true;
      if (!held.moved) return;
      const box = dock.getBoundingClientRect();
      const position = clamp(((event.clientX - box.left) / box.width) * count - 0.5, 0, count - 1);
      const edges = tops();
      const i = Math.min(Math.floor(position), count - 2);
      moveTo(position);
      window.scrollTo({ top: Math.min(edges[i] + (edges[i + 1] - edges[i]) * (position - i), end()), behavior: "instant" });
    };
    const onUp = (event: PointerEvent) => {
      if (!held) return;
      const box = dock.getBoundingClientRect();
      const i = clamp(Math.floor(((event.clientX - box.left) / box.width) * count), 0, count - 1);
      grab(null);
      jump(i);
    };
    const onCancel = () => {
      grab(null);
      sync(false);
    };
    // The addresses are page sections, not routes: keep the app's hash as it is.
    const onClick = (event: MouseEvent) => {
      event.preventDefault();
      if (event.detail !== 0) return;
      const i = links.indexOf((event.target as Element).closest("a") as HTMLAnchorElement);
      if (i >= 0) jump(i);
    };

    optics();
    sync(true);
    // Loading data changes the page under a dock that has not moved.
    const reflow = new ResizeObserver(() => sync(false));
    for (const id of targets) {
      const section = document.getElementById(id);
      if (section) reflow.observe(section);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    // A chart that wipes in changes what lies behind the letters after the page has stopped.
    document.addEventListener("animationend", tone);
    document.addEventListener("transitionend", tone);
    window.addEventListener("resize", onResize);
    dock.addEventListener("pointerdown", onDown);
    dock.addEventListener("pointermove", onMove);
    dock.addEventListener("pointerup", onUp);
    dock.addEventListener("pointercancel", onCancel);
    dock.addEventListener("click", onClick);
    return () => {
      reflow.disconnect();
      cancelAnimationFrame(springFrame);
      cancelAnimationFrame(toneFrame);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("animationend", tone);
      document.removeEventListener("transitionend", tone);
      window.removeEventListener("resize", onResize);
      dock.removeEventListener("pointerdown", onDown);
      dock.removeEventListener("pointermove", onMove);
      dock.removeEventListener("pointerup", onUp);
      dock.removeEventListener("pointercancel", onCancel);
      dock.removeEventListener("click", onClick);
    };
    // `names` stands for labels; targets never change.
  }, [names, dark]);

  return (
    <nav className="ov-dock" aria-label={label} ref={dockRef} style={{ "--sections": labels.length } as CSSProperties}>
      <div className="ov-glass" />
      <div className="ov-dock-labels">
        {labels.map((name, i) => (
          <a key={targets[i]} href={`#${targets[i]}`} aria-label={name} aria-current={active === i ? "true" : undefined} draggable={false}>
            {[...name].map((letter, k) => (
              <i key={k} aria-hidden="true">
                {letter}
              </i>
            ))}
          </a>
        ))}
      </div>
      <div className="ov-drop" ref={dropRef} />
      <svg width="0" height="0" ref={filterRef} aria-hidden="true" />
    </nav>
  );
}
