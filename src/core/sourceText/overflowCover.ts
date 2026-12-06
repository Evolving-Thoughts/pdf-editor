import type { Box } from './space'

/** How wide the cover over an overflowing line reaches: the paragraph's frame, widened to the text
 * beneath that line where it overlaps the frame (the next paragraph can be wider). Text beside it stays. */
export function overflowCover(frame: Pick<Box, 'left' | 'right'>, band: Pick<Box, 'bottom' | 'top'>, beneath: readonly Box[]): { left: number; right: number } {
  let { left, right } = frame
  for (const box of beneath) {
    if (box.top <= band.bottom || box.bottom >= band.top || box.right <= frame.left || box.left >= frame.right) continue
    left = Math.min(left, box.left); right = Math.max(right, box.right)
  }
  return { left, right }
}
