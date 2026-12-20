import { describe, expect, it } from 'vitest'
import { watchNear } from '../../src/ui/nearView'

function fakeObserver() {
  let deliver: IntersectionObserverCallback = () => {}
  const observed: Element[] = []
  let disconnected = false
  class Fake {
    constructor(callback: IntersectionObserverCallback) { deliver = callback }
    observe(element: Element) { observed.push(element) }
    disconnect() { disconnected = true }
  }
  const send = (...changes: [Element, boolean][]) =>
    deliver(changes.map(([target, isIntersecting]) => ({ target, isIntersecting }) as IntersectionObserverEntry), {} as IntersectionObserver)
  return { Fake, send, observed, disconnected: () => disconnected }
}

describe('watchNear', () => {
  const element = {} as Element

  it('takes the last of several changes delivered together', () => {
    const io = fakeObserver(), seen: boolean[] = []
    watchNear(element, null, '0px', near => seen.push(near), io.Fake)
    io.send([element, false], [element, true])
    expect(seen).toEqual([true])
    io.send([element, true], [element, false])
    expect(seen).toEqual([true, false])
  })

  it('observes the element and stops on cleanup', () => {
    const io = fakeObserver()
    const stop = watchNear(element, null, '0px', () => {}, io.Fake)
    expect(io.observed).toEqual([element])
    stop()
    expect(io.disconnected()).toBe(true)
  })
})
