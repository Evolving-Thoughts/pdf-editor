let context: CanvasRenderingContext2D | null | undefined

/** Width in pixels of a line of UI text, to place a label before it is drawn (T26.8). */
export function textWidth(text: string, px: number, weight = 500): number {
  if (context === undefined) context = document.createElement('canvas').getContext('2d')
  if (!context) return text.length * px * 0.6
  context.font = `${weight} ${px}px 'Figtree Variable', system-ui, 'Segoe UI', sans-serif`
  return context.measureText(text).width
}
