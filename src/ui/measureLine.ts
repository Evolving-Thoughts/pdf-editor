import type { MeasureLine } from '../core/foilSearch'
import { FONT_CSS } from './fontStacks'

// Browser font measurement follows the editor fonts, so a hit in a textbox lies on its letters.
export function measureLine(): MeasureLine | undefined {
  const context = document.createElement('canvas').getContext('2d')
  if (!context) return undefined
  return (text, box) => {
    context.font = `${box.italic ? 'italic' : 'normal'} ${box.bold ? 'bold' : 'normal'} ${box.fontSize}px ${FONT_CSS[box.font]}`
    return context.measureText(text).width
  }
}
