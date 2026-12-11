import { useMemo, useSyncExternalStore, type MouseEvent } from "react";
import { appRoutePath, parseAppRoute, type AppRoute } from "../../shared/app-route.ts";
import { withViewTransition } from "./view-transition.ts";

export type { AppRoute };

const navigated = "studio:navigate";

function subscribe(listener: () => void) {
  window.addEventListener("popstate", listener);
  window.addEventListener(navigated, listener);
  return () => {
    window.removeEventListener("popstate", listener);
    window.removeEventListener(navigated, listener);
  };
}

/** The screen the address bar names. A path that is not a screen shows the dashboard. */
export function currentRoute(): AppRoute {
  return parseAppRoute(location.pathname) ?? { page: "dashboard" };
}

/** Re-renders when the address changes, whether by the app, or by the back and forward buttons. */
export function useRoute(): AppRoute {
  const pathname = useSyncExternalStore(subscribe, () => location.pathname);
  return useMemo(() => parseAppRoute(pathname) ?? { page: "dashboard" }, [pathname]);
}

/**
 * Shows a screen by changing the address. Nothing is added to the history when the address
 * already names it. With `transition`, the address changes at once and the screen follows inside
 * a view transition.
 */
export function navigate(
  route: AppRoute,
  options: { replace?: boolean; state?: unknown; transition?: boolean } = {},
) {
  const path = appRoutePath(route);
  if (path === location.pathname) return;
  if (options.replace) history.replaceState(options.state ?? null, "", path);
  else history.pushState(options.state ?? null, "", path);
  const notify = () => window.dispatchEvent(new Event(navigated));
  if (options.transition) withViewTransition(notify);
  else notify();
}

/**
 * Runs `go` for a plain click on a link. A click that opens a new tab or window is left to the
 * browser, which follows the link's own address.
 */
export function followLink(event: MouseEvent<HTMLAnchorElement>, go: () => void) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  go();
}
