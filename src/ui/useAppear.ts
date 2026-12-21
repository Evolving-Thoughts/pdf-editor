import { useLayoutEffect, type RefObject } from 'react'
import { Appearances, appearFrames, type AppearMotion } from '../core/appear'
import { cssTime } from '../core/paragraphZoom'

const appearances = new Appearances()

/**
 * The element fades in (in `--dur` with `--ease`, a short rise; with reduced motion only the fade) when `state` is new:
 * once per state, not on every render or key (`data-appear` while it runs). `state` null: nothing new to show.
 */
export function useAppear(ref: RefObject<HTMLElement | null>, state: object | null | undefined) {
  useLayoutEffect(() => {
    const element = ref.current
    if (!element || !state || !appearances.first(state) || typeof element.animate !== 'function') return
    const style = getComputedStyle(element), duration = cssTime(style.getPropertyValue('--dur'))
    if (!duration) return
    const motion: AppearMotion = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'fade' : 'rise'
    element.dataset.appear = motion
    const animation = element.animate(appearFrames(motion), { duration, easing: style.getPropertyValue('--ease').trim() || 'ease-out' })
    const done = () => { delete element.dataset.appear }
    animation.onfinish = done
    animation.oncancel = done
  }, [ref, state])
}
