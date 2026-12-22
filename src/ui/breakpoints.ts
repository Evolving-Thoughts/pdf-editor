/** Viewport widths where the layout changes: one list for the media queries in the CSS and in the scripts.
 *  Each value is the widest viewport of the narrower layout, so `(max-width: N px)` is up to it and `(min-width: N+1 px)` above it.
 *  The CSS cannot import these numbers; tests/ui/breakpoints.test.ts holds every `@media` width in src to this list. */
export const WIDTHS = {
  /** Below 360 px „Breite“ moves into the zoom display. */
  tinyPhone: 359,
  /** „Text ändern“ gets a little more room in the tab bar. */
  smallPhone: 374,
  /** The narrowest phones (320–383 px, T28.5): bars move what is rare into „Mehr“ so that their row fits. */
  narrowPhone: 383,
  /** „Breite“ in the view row shows as its icon. */
  fitAsIcon: 400,
  /** Phone layout: tab bar, head of one row, panels as sheets. */
  phone: 640,
  /** The page manager stacks its panels. */
  pageManagerStacked: 700,
  /** Dialogs with two columns (page labels, OCR comparison) take one. */
  dialogOneColumn: 720,
  /** Narrow screens: the shell bar's task names become icons, „Text ändern“ brings the edited paragraph to the middle. */
  narrow: 760,
  /** The start page and the table panel in one column. */
  startOneColumn: 900,
  /** Narrow desktops: the open foil panel takes the page rail's room (T23.6), the search bar folds its options. */
  railYields: 1023,
  /** The redaction bar's buttons take their short words. */
  redactionShortWords: 1099,
  /** The start page's narrower two columns. */
  startNarrow: 1180,
  /** The open panel narrows, so the page keeps its place (T26.7). */
  panelNarrow: 1299,
  /** Narrower desktops: the shell bar wraps into two rows, key hints and the export icon go first. */
  barTwoRows: 1439,
  /** The shell bar between 1440 and 1599 px. */
  barMedium: 1599,
  /** From 1800 px the last tool from „Mehr“ shows its name. */
  barRecentName: 1799,
  /** The start page grows for very wide screens. */
  startWide: 2199,
} as const

/** Viewport heights where the layout changes, read like WIDTHS. */
export const HEIGHTS = {
  /** A phone held sideways: the signature dialog takes the whole screen. */
  shortLandscape: 520,
  /** „Mehr“ in one column would reach past the bottom edge: it takes two. */
  menuTwoColumns: 880,
} as const

const upTo = (width: number) => `(max-width: ${width}px)`
const above = (width: number) => `(min-width: ${width + 1}px)`

export const PHONE_QUERY = upTo(WIDTHS.phone)
export const NARROW_PHONE_QUERY = upTo(WIDTHS.narrowPhone)
export const NARROW_QUERY = upTo(WIDTHS.narrow)
/** Touch or a phone-sized screen: bigger targets, no hover. */
export const TOUCH_OR_PHONE_QUERY = `(pointer: coarse), ${PHONE_QUERY}`
/** Narrow desktops, where the open panel takes the page rail's room. */
export const RAIL_YIELDS_QUERY = `${above(WIDTHS.phone)} and ${upTo(WIDTHS.railYields)}`
