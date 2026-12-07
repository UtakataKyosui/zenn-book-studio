import { Bold, Code, Italic, Link, Strikethrough, type LucideIcon } from "lucide-react";
import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { isSelectionVisible, placeBubble, type Box } from "@/lib/selection-bubble";

const FORMATS: { name: string; label: string; icon: LucideIcon }[] = [
  { name: "bold", label: "太字", icon: Bold },
  { name: "italic", label: "斜体", icon: Italic },
  { name: "strike", label: "取り消し線", icon: Strikethrough },
  { name: "inline-code", label: "インラインコード", icon: Code },
  { name: "link", label: "リンク", icon: Link },
];

/** Waits for the selection to settle, so the bubble does not chase a handle or a mouse drag. */
const settleDelay = 200;

const touchQuery = "(pointer: coarse)";

function subscribeTouch(notify: () => void) {
  const query = window.matchMedia(touchQuery);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

const isTouch = () => window.matchMedia(touchQuery).matches;

interface Selected {
  first: Box;
  last: Box;
}

function toBox(rect: DOMRect): Box {
  return { top: rect.top, left: rect.left, right: rect.right, bottom: rect.bottom };
}

/** The first and last line boxes of a selection inside the WYSIWYG surface, or null. */
function readSelection(root: HTMLElement): Selected | null {
  const surface = root.querySelector<HTMLElement>(".vditor-wysiwyg .vditor-reset");
  const selection = document.getSelection();
  if (!surface || surface.getAttribute("contenteditable") !== "true") return null;
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!surface.contains(range.commonAncestorContainer)) return null;
  const anchor =
    range.commonAncestorContainer instanceof Element
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
  // Code blocks (including preserved Zenn blocks) have no inline formatting.
  if (anchor?.closest('[data-type="code-block"]')) return null;
  const area = selectionArea(surface);
  const rects = [...range.getClientRects()].filter((rect) => isSelectionVisible(rect, rect, area));
  if (rects.length === 0) return null;
  return { first: toBox(rects[0]), last: toBox(rects[rects.length - 1]) };
}

function visibleArea() {
  const viewport = window.visualViewport;
  return viewport
    ? {
        left: viewport.offsetLeft,
        top: viewport.offsetTop,
        width: viewport.width,
        height: viewport.height,
      }
    : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}

/** Intersects the viewport with each ancestor that clips the editor. */
function selectionArea(surface: HTMLElement) {
  const viewport = visibleArea();
  let { left, top } = viewport;
  let right = left + viewport.width;
  let bottom = top + viewport.height;
  for (
    let parent = surface.parentElement;
    parent && parent !== document.body;
    parent = parent.parentElement
  ) {
    const { overflowX, overflowY } = getComputedStyle(parent);
    if (overflowX === "visible" && overflowY === "visible") continue;
    const bounds = parent.getBoundingClientRect();
    if (overflowX !== "visible") {
      const clipLeft = bounds.left + parent.clientLeft;
      left = Math.max(left, clipLeft);
      right = Math.min(right, clipLeft + parent.clientWidth);
    }
    if (overflowY !== "visible") {
      const clipTop = bounds.top + parent.clientTop;
      top = Math.max(top, clipTop);
      bottom = Math.min(bottom, clipTop + parent.clientHeight);
    }
  }
  return { left, top, width: right - left, height: bottom - top };
}

/** Vditor listens for `touchstart` on iPhone and `click` elsewhere. */
const toolbarEventName = () => (navigator.userAgent.includes("iPhone") ? "touchstart" : "click");

/** Runs a format through the matching Vditor toolbar button, so it behaves like the toolbar. */
function applyFormat(root: HTMLElement, name: string) {
  const button = root.querySelector<HTMLElement>(`.vditor-toolbar [data-type="${name}"]`);
  if (!button || button.classList.contains("vditor-menu--disabled")) return;
  button.dispatchEvent(new Event(toolbarEventName(), { bubbles: true, cancelable: true }));
}

interface Props {
  /** The element Vditor is mounted in. */
  host: RefObject<HTMLElement | null>;
  disabled: boolean;
}

/**
 * Format buttons next to the selected text. On touch screens the toolbar above the editor is out of
 * reach or hidden behind the keyboard, and the OS menu sits above the selection, so the buttons
 * appear below it. With a mouse they appear above it.
 */
export function SelectionFormatBubble({ host, disabled }: Props) {
  const touch = useSyncExternalStore(subscribeTouch, isTouch, () => false);
  const [selected, setSelected] = useState<Selected | null>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const active = !disabled;

  useEffect(() => {
    if (!active) {
      setSelected(null);
      return;
    }
    let settle: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    const read = () => {
      const root = host.current;
      setSelected(root ? readSelection(root) : null);
    };
    const onSelectionChange = () => {
      clearTimeout(settle);
      setSelected(null);
      cancelAnimationFrame(frame);
      settle = setTimeout(() => {
        settle = undefined;
        read();
      }, settleDelay);
    };
    // The text moves under a fixed bubble when the page scrolls or the keyboard resizes the view.
    const follow = () => {
      cancelAnimationFrame(frame);
      if (settle === undefined) frame = requestAnimationFrame(read);
    };
    document.addEventListener("selectionchange", onSelectionChange);
    window.addEventListener("scroll", follow, { capture: true, passive: true });
    window.addEventListener("resize", follow);
    window.visualViewport?.addEventListener("resize", follow);
    window.visualViewport?.addEventListener("scroll", follow);
    return () => {
      clearTimeout(settle);
      cancelAnimationFrame(frame);
      document.removeEventListener("selectionchange", onSelectionChange);
      window.removeEventListener("scroll", follow, { capture: true });
      window.removeEventListener("resize", follow);
      window.visualViewport?.removeEventListener("resize", follow);
      window.visualViewport?.removeEventListener("scroll", follow);
    };
  }, [active, host]);

  useLayoutEffect(() => {
    const element = bubble.current;
    if (!element || !selected) return;
    const { width, height } = element.getBoundingClientRect();
    const place = placeBubble({
      first: selected.first,
      last: selected.last,
      bubble: { width, height },
      viewport: visibleArea(),
      // A mouse has no OS menu or handles to stay clear of, so the bubble sits just above the text.
      ...(touch ? {} : { prefer: "above" as const, aboveGap: 8, belowGap: 8 }),
    });
    element.style.top = `${place.top}px`;
    element.style.left = `${place.left}px`;
    element.dataset.placement = place.placement;
    element.style.visibility = "visible";
  }, [selected, touch]);

  if (!active || !selected) return null;
  return createPortal(
    <div
      ref={bubble}
      role="toolbar"
      aria-label="書式"
      data-testid="selection-format-bubble"
      className="fixed z-50 flex gap-0.5 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md select-none"
      style={{ top: 0, left: 0, visibility: "hidden" }}
      // Keep the selection and the keyboard: the buttons must not take focus.
      onPointerDown={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
    >
      {FORMATS.map(({ name, label, icon: Icon }) => (
        <button
          key={name}
          type="button"
          tabIndex={-1}
          aria-label={label}
          data-format={name}
          className={`grid place-items-center rounded-md hover:bg-accent active:bg-accent ${
            touch ? "size-11" : "size-8"
          }`}
          onClick={() => host.current && applyFormat(host.current, name)}
        >
          <Icon className={touch ? "size-5" : "size-4"} aria-hidden="true" />
        </button>
      ))}
    </div>,
    document.body,
  );
}
