import { useEffect, useLayoutEffect, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import type { Language, ThemeMode } from "../domain/model";
import { ThemeIcon } from "./ThemeIcon";
import "./mobile-menu.css";

/** As in the styles: wider windows have the navigation in the header. */
const WIDE = "(min-width: 901px)";
const THEMES: ThemeMode[] = ["light", "dark", "system"];

interface MobileMenuProps<View extends string> {
  id: string;
  open: boolean;
  /** The button in the top bar: the menu drops from under that bar, and focus returns to the button. */
  button: RefObject<HTMLButtonElement>;
  items: Array<{ view: View; label: string; icon: ReactNode }>;
  active: View;
  language: Language;
  theme: ThemeMode;
  labels: { navigation: string; language: string; theme: string; themeName: (mode: ThemeMode) => string };
  onView: (view: View) => void;
  onLanguage: (language: Language) => void;
  onTheme: (mode: ThemeMode) => void;
  onClose: () => void;
}

/** The phone's navigation: a sheet of glass that drops from the menu button. */
export function MobileMenu<View extends string>({ id, open, button, items, active, language, theme, labels, onView, onLanguage, onTheme, onClose }: MobileMenuProps<View>) {
  const [top, setTop] = useState(64);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => setTop(button.current?.closest("header")?.getBoundingClientRect().bottom ?? 64);
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => {
      onClose();
      button.current?.focus({ preventScroll: true });
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    const wide = window.matchMedia(WIDE);
    const onWide = () => wide.matches && onClose();
    document.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    return () => {
      document.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
    };
  }, [open]);

  return (
    <div className={`glass-menu${open ? " is-open" : ""}`} style={{ "--menu-top": `${top}px` } as CSSProperties}>
      {/* A tap beside the menu closes it; the menu button and Escape do the same. */}
      <div className="glass-menu-veil" onClick={onClose} />
      <div className="glass-menu-sheet" id={id}>
        <nav aria-label={labels.navigation}>
          {items.map((item, i) => (
            <button
              type="button"
              key={item.view}
              style={{ "--i": i } as CSSProperties}
              aria-current={item.view === active ? "page" : undefined}
              onClick={() => {
                onView(item.view);
                button.current?.focus({ preventScroll: true });
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="glass-menu-settings" style={{ "--i": items.length } as CSSProperties}>
          <div role="group" aria-label={labels.language}>
            {(["en", "hu"] as Language[]).map((option) => (
              <button type="button" key={option} aria-pressed={option === language} onClick={() => onLanguage(option)}>
                {option.toUpperCase()}
              </button>
            ))}
          </div>
          <div role="group" aria-label={labels.theme}>
            {THEMES.map((mode) => (
              <button type="button" key={mode} aria-pressed={mode === theme} aria-label={labels.themeName(mode)} title={labels.themeName(mode)} onClick={() => onTheme(mode)}>
                <ThemeIcon mode={mode} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
