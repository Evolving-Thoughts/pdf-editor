import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

// WCAG AA for the token pairs the UI uses: text 4.5:1, large text and UI parts (focus, control borders) 3:1.
const css = readFileSync(new URL('../../src/ui/tokens.css', import.meta.url), 'utf8')
const block = (from: number) => css.slice(css.indexOf('{', from) + 1, css.indexOf('}', from))
const declarations = (text: string) => new Map([...text.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]))
const light = declarations(block(css.indexOf(':root')))
const dark = new Map([...light, ...declarations(block(css.indexOf(':root', css.indexOf('prefers-color-scheme: dark'))))])

type Rgba = [number, number, number, number]
function color(tokens: Map<string, string>, name: string): Rgba {
  let value = tokens.get(name)
  for (let guard = 0; value?.startsWith('var('); guard++) value = tokens.get(value.slice(6, -1))
  if (!value) throw new Error(`unknown token --${name}`)
  const hex = value.match(/^#([\da-f]{3}|[\da-f]{6})$/i)
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map(c => c + c).join('') : hex[1]
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(1) as Rgba
  }
  const rgba = value.match(/^rgba\(([^)]+)\)$/)
  if (rgba) return rgba[1].split(',').map(Number) as Rgba
  throw new Error(`not a colour: --${name}: ${value}`)
}
const over = ([r, g, b, a]: Rgba, [R, G, B]: Rgba): Rgba => [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a), 1]
const luminance = ([r, g, b]: Rgba) => {
  const channel = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}
/** Contrast of `fg` on `bg`, `bg` itself laid on `base` when translucent. */
function contrast(tokens: Map<string, string>, fg: string, bg: string, base = 'paper') {
  const ground = over(color(tokens, bg), color(tokens, base)), ink = over(color(tokens, fg), ground)
  const [a, b] = [luminance(ink), luminance(ground)].sort((x, y) => y - x)
  return (a + 0.05) / (b + 0.05)
}

const TEXT_ON = ['paper', 'surf', 'canvas', 'ground']
const pairs: [fg: string, bg: string, min: number][] = [
  ...['ink', 'ink2', 'mut', 'acc-ink', 'red', 'warn'].flatMap(fg => TEXT_ON.map(bg => [fg, bg, 4.5] as [string, string, number])),
  ['ink', 'wash', 4.5], ['acc-ink', 'wash', 4.5], ['ink2', 'wash', 4.5],
  ['acc-ink', 'select', 4.5], ['ink', 'select', 4.5],
  ['red', 'red-wash', 4.5], ['warn', 'warn-wash', 4.5], ['ink', 'warn-wash', 4.5],
  ['on-acc', 'acc-btn', 4.5], ['on-acc', 'acc-btn-hover', 4.5], ['paper', 'red', 4.5],
  ['on', 'shell', 4.5], ['on', 'shell2', 4.5], ['on', 'shell3', 4.5], ['on2', 'shell', 4.5], ['on2', 'shell2', 4.5],
  ['focus', 'paper', 3], ['focus', 'surf', 3], ['focus', 'canvas', 3], ['focus-on-shell', 'shell', 3], ['focus-on-shell', 'shell2', 3],
  ['acc', 'paper', 3],
  ['foil-sheet-edge', 'canvas', 3], ['foil-sheet-edge', 'ground', 3],
  // Own radio rings in the signature dialog (T25.6).
  ['mut', 'paper', 3],
  // The track of a switch that is off, wherever switches stand, and the white knob on it (T26.13).
  ['switch-off', 'paper', 3], ['switch-off', 'surf', 3], ['switch-off', 'canvas', 3], ['switch-off', 'paper-sheet', 3],
  // The edge of every input, text area and select, on its own paper and on the surfaces around it (T27.5).
  ['field-edge', 'paper', 3], ['field-edge', 'surf', 3], ['field-edge', 'canvas', 3],
]

// Small quiet text on --wash (selected foil entry, switched-on shortcut card) with room above the line: the critique
// measured 4.64:1 in the dark scheme (T25.6).
const WITH_ROOM: [fg: string, bg: string, min: number][] = [['mut', 'wash', 5], ['ink2', 'wash', 5]]

for (const [scheme, tokens] of [['light', light], ['dark', dark]] as const) {
  test(`${scheme}: token text and UI pairs meet WCAG AA`, () => {
    const failing = [...pairs, ...WITH_ROOM].flatMap(([fg, bg, min]) => {
      const ratio = contrast(tokens, fg, bg)
      return ratio + 1e-9 < min ? [`--${fg} on --${bg}: ${ratio.toFixed(2)} < ${min}`] : []
    })
    expect(failing).toEqual([])
  })
}

test('marks on the white page keep their contrast in both schemes', () => {
  // The page stays white; pin numbers are white on --pin.
  const page = new Map([...light, ['white', '#fff']])
  expect(contrast(page, 'white', 'pin', 'white')).toBeGreaterThanOrEqual(4.5)
  expect(contrast(page, 'on-page-acc', 'white', 'white')).toBeGreaterThanOrEqual(3)
  // The note preview beside a pin (T22.6): dark text on the foil wash, the same in both schemes.
  for (const tokens of [light, dark]) expect(contrast(new Map([...tokens, ['white', '#fff']]), 'on-page-ink', 'on-page-wash', 'white')).toBeGreaterThanOrEqual(4.5)
  // Quiet text on the white signature pad and the start page demo (T23.7): the pad is paper in both schemes.
  for (const tokens of [light, dark]) expect(contrast(new Map([...tokens, ['white', '#fff']]), 'on-page-mut', 'white', 'white')).toBeGreaterThanOrEqual(4.5)
})

test('the bar stands off the workspace in both schemes (T25.6)', () => {
  // Surfaces, not text: a clear step in lightness, so the full bar stays the identity in the dark scheme too.
  for (const tokens of [light, dark]) expect(contrast(tokens, 'shell', 'canvas', 'canvas')).toBeGreaterThanOrEqual(1.5)
})
