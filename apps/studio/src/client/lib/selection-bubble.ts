export interface Box {
  top: number;
  left: number;
  right: number;
  bottom: number;
}

export interface BubbleSize {
  width: number;
  height: number;
}

export interface BubblePlacementInput {
  /** Selection on its first line, in layout-viewport coordinates. */
  first: Box;
  /** Selection on its last line, in layout-viewport coordinates. */
  last: Box;
  bubble: BubbleSize;
  /** The area the user can see, in layout-viewport coordinates: `visualViewport` offset and size. */
  viewport: { left: number; top: number; width: number; height: number };
  /** Distance from the selection when the bubble sits below it. Leaves room for the selection handles. */
  belowGap?: number;
  /** Distance from the selection when the bubble sits above it. Leaves room for the OS menu. */
  aboveGap?: number;
  /** Distance kept from every edge of the visible area. */
  margin?: number;
}

export interface BubblePlacement {
  top: number;
  left: number;
  placement: "below" | "above" | "inside";
}

const defaultBelowGap = 28;
const defaultAboveGap = 60;
const defaultMargin = 8;

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * Chooses where the bubble goes. iOS and Android show their own menu above the selection, so the
 * bubble goes below it. It moves above (past the OS menu) only when there is no room below, and
 * stays inside the visible area when neither fits.
 */
export function placeBubble(input: BubblePlacementInput): BubblePlacement {
  const { first, last, bubble, viewport } = input;
  const belowGap = input.belowGap ?? defaultBelowGap;
  const aboveGap = input.aboveGap ?? defaultAboveGap;
  const margin = input.margin ?? defaultMargin;

  const minLeft = viewport.left + margin;
  const maxLeft = viewport.left + viewport.width - margin - bubble.width;
  const minTop = viewport.top + margin;
  const maxTop = viewport.top + viewport.height - margin - bubble.height;

  const belowTop = last.bottom + belowGap;
  if (belowTop <= maxTop) {
    return {
      top: belowTop,
      left: clamp((last.left + last.right - bubble.width) / 2, minLeft, maxLeft),
      placement: "below",
    };
  }

  const aboveTop = first.top - aboveGap - bubble.height;
  if (aboveTop >= minTop) {
    return {
      top: aboveTop,
      left: clamp((first.left + first.right - bubble.width) / 2, minLeft, maxLeft),
      placement: "above",
    };
  }

  return {
    top: clamp(maxTop, minTop, maxTop),
    left: clamp((last.left + last.right - bubble.width) / 2, minLeft, maxLeft),
    placement: "inside",
  };
}

/**
 * Whether any part of the selection is inside the visible area. A bubble for a selection that
 * scrolled away would float over unrelated text.
 */
export function isSelectionVisible(
  first: Box,
  last: Box,
  viewport: { left: number; top: number; width: number; height: number },
) {
  const { left, top, width, height } = viewport;
  return (
    width > 0 &&
    height > 0 &&
    last.bottom > top &&
    first.top < top + height &&
    Math.max(first.right, last.right) > left &&
    Math.min(first.left, last.left) < left + width
  );
}
