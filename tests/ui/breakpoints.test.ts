import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { HEIGHTS, NARROW_PHONE_QUERY, PHONE_QUERY, RAIL_YIELDS_QUERY, TOUCH_OR_PHONE_QUERY, WIDTHS } from '../../src/ui/breakpoints'

const src = fileURLToPath(new URL('../../src', import.meta.url))
const cssFiles = (readdirSync(src, { recursive: true }) as string[]).filter(name => name.endsWith('.css'))

type Bound = { file: string; query: string; side: 'min' | 'max'; axis: 'width' | 'height'; px: number }
const bounds: Bound[] = cssFiles.flatMap(file => {
  const css = readFileSync(join(src, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  return [...css.matchAll(/@media([^{]*)\{/g)].flatMap(([, query]) =>
    [...query.matchAll(/(min|max)-(width|height)\s*:\s*([\d.]+)px/g)].map(([, side, axis, px]) =>
      ({ file, query: query.trim(), side: side as Bound['side'], axis: axis as Bound['axis'], px: Number(px) })))
})
/** A layout change at N: up to N with max-width, above it with min-width N+1. */
const boundary = (b: Bound) => b.side === 'max' ? b.px : b.px - 1

describe('breakpoints: CSS and scripts share one list', () => {
  it('reads the media queries of the app styles', () => {
    expect(cssFiles.length).toBeGreaterThan(1)
    expect(bounds.length).toBeGreaterThan(50)
  })

  it('names every @media width and height in src/**/*.css in breakpoints.ts', () => {
    const widths = new Set<number>(Object.values(WIDTHS)), heights = new Set<number>(Object.values(HEIGHTS))
    const unnamed = bounds.filter(b => !(b.axis === 'width' ? widths : heights).has(boundary(b)))
      .map(b => `${b.file}: @media ${b.query}`)
    expect(unnamed).toEqual([])
  })

  it('keeps no name that no stylesheet uses', () => {
    const used = new Set(bounds.map(b => `${b.axis}:${boundary(b)}`))
    const unused = [...Object.entries(WIDTHS).map(([name, px]) => [name, `width:${px}`]), ...Object.entries(HEIGHTS).map(([name, px]) => [name, `height:${px}`])]
      .filter(([, key]) => !used.has(key)).map(([name]) => name)
    expect(unused).toEqual([])
  })

  it('builds the queries the scripts match as the CSS writes them', () => {
    expect(PHONE_QUERY).toBe('(max-width: 640px)')
    expect(NARROW_PHONE_QUERY).toBe('(max-width: 383px)')
    expect(TOUCH_OR_PHONE_QUERY).toBe('(pointer: coarse), (max-width: 640px)')
    expect(RAIL_YIELDS_QUERY).toBe('(min-width: 641px) and (max-width: 1023px)')
    const queries = new Set(bounds.map(b => b.query.replace(/\s+/g, ' ')))
    for (const query of [PHONE_QUERY, NARROW_PHONE_QUERY, TOUCH_OR_PHONE_QUERY, RAIL_YIELDS_QUERY]) expect(queries).toContain(query)
  })
})
