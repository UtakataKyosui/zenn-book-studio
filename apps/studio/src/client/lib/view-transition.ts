import { flushSync } from "react-dom";

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let updating = false;

/**
 * Runs a screen change inside the browser's View Transition, so the old screen cross-fades into
 * the new one instead of switching at once. React renders the change synchronously inside the
 * transition's callback, which is what the browser snapshots as the new screen.
 *
 * Without the API, with reduced motion, in a hidden tab, or when called from inside another
 * transition's update, the change is applied directly. The caller's work never waits for the
 * animation.
 */
export function withViewTransition(update: () => void) {
  if (
    updating ||
    typeof document.startViewTransition !== "function" ||
    reducedMotion.matches ||
    document.visibilityState !== "visible"
  ) {
    update();
    return;
  }
  const run = () => {
    updating = true;
    try {
      flushSync(update);
    } finally {
      updating = false;
    }
  };
  try {
    // A transition that is skipped (another one started, or the page was hidden) still runs `run`.
    document.startViewTransition(run).ready.catch(() => {});
  } catch {
    run();
  }
}
