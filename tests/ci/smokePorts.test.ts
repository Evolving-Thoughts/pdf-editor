import { describe, expect, it } from 'vitest'
import { smokePorts } from '../../e2e/ports.mjs'

describe('smokePorts', () => {
  it('gives two checkouts different ports, and one checkout always the same', () => {
    const a = smokePorts('C:\\projects\\pdf-editor', {}), b = smokePorts('C:\\projects\\pdf-editor\\.claude\\worktrees\\other', {})
    expect(a).not.toEqual(b)
    expect(smokePorts('c:/projects/pdf-editor/', {})).toEqual(a)
  })

  it('keeps the pair together and outside the ports Windows hands out on its own', () => {
    for (const dir of ['/a', '/b', 'C:\\x', '/home/runner/work/pdf-editor/pdf-editor']) {
      const { dev, build } = smokePorts(dir, {})
      expect(build).toBe(dev + 1)
      expect(dev).toBeGreaterThanOrEqual(20000)
      expect(build).toBeLessThan(40000)
    }
  })

  it('takes QA_PORT when it is set', () => {
    expect(smokePorts('/a', { QA_PORT: '5334' })).toEqual({ dev: 5334, build: 5335 })
    expect(smokePorts('/a', { QA_PORT: 'x' })).toEqual(smokePorts('/a', {}))
  })
})
