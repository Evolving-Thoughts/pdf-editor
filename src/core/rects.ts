// The three kinds of rectangle in the app (T29.6). They share their edges and differ in the system they are measured in;
// the brand makes TypeScript report a rectangle of one system handed where another is expected. Only `viewport.ts`
// converts between them.

declare const system: unique symbol

interface Edges { left: number; top: number; right: number; bottom: number }

/** In page points, origin bottom left, y upwards (as in the PDF): `top` > `bottom`. */
export interface PageRect extends Edges { readonly [system]?: 'page' }
/** In text points: page points with the origin top left and y downwards, as the page text comes from PDF.js: `bottom` > `top`. */
export interface PageTextRect extends Edges { readonly [system]?: 'text' }
/** In CSS pixels on screen, y downwards: `bottom` > `top`. From the window or from a page's top left corner, as each use says. */
export interface ScreenRect extends Edges { readonly [system]?: 'screen' }

/** A model rectangle (`x`/`y` its lower left corner, in page points) by its edges: the same system, written otherwise. */
export const pageRectOf = (box: { x: number; y: number; width: number; height: number }): PageRect =>
  ({ left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height })

/** A measured box (a DOMRect) as a screen rectangle. */
export const screenRectOf = (box: { left: number; top: number; right: number; bottom: number }): ScreenRect =>
  ({ left: box.left, top: box.top, right: box.right, bottom: box.bottom })

/** A screen rectangle as CSS `left`, `top`, `width` and `height`, grown by `grow` pixels on every side. */
export const boxStyle = (rect: ScreenRect, grow = 0) =>
  ({ left: rect.left - grow, top: rect.top - grow, width: rect.right - rect.left + 2 * grow, height: rect.bottom - rect.top + 2 * grow })
