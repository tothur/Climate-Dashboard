import { useEffect, useState, type ComponentType } from "react";

const RELOADED = "climate-dashboard-reloaded";

const RELOAD_AGAIN_MS = 10 * 60_000;

/** Whether the tab may reload for a missing file: not when it has just done so, or a file that stays missing would reload it forever. */
function mayReload(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED)) < RELOAD_AGAIN_MS) return false;
    sessionStorage.setItem(RELOADED, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

/**
 * A page whose code is not part of the first load. Once `preload` has fetched
 * it, it opens at once, like any other component.
 */
export function laterPage<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let Page: ComponentType<Props> | null = null;
  let pending: Promise<void> | null = null;
  const preload = () =>
    (pending ??= load().then(
      (loaded) => {
        Page = loaded;
      },
      (error) => {
        // Try again next time instead of keeping the failure.
        pending = null;
        throw error;
      }
    ));

  function LaterPage(props: Props) {
    const [, setLoaded] = useState(Page != null);
    useEffect(() => {
      if (Page) return;
      let active = true;
      preload().then(
        () => active && setLoaded(true),
        () => {
          // A deploy since this tab was opened has replaced the file: the new version of the site has its own.
          if (!active || !navigator.onLine || !mayReload()) return;
          window.location.reload();
        }
      );
      return () => {
        active = false;
      };
    }, []);
    return Page ? <Page {...props} /> : null;
  }
  return Object.assign(LaterPage, { preload });
}
