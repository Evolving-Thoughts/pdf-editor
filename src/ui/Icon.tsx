import type { ReactNode } from 'react'

/* Stroke icons from docs/design/mischung.html (viewBox 24, stroke 1.75, round caps). */
const ICONS = {
  type: <path d="M5 7V5h14v2M12 5v14M9 19h6" />,
  sign: <path d="M3 16c2.5-3 4.5-8 6.5-8s-.5 8 2 8 3-4 4.5-4 1 2.5 2.5 2.5H21M3 20h18" />,
  comment: <path d="M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-7.5L7 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V6A1.5 1.5 0 0 1 5 4.5z" />,
  'chevron-down': <path d="M6 9l6 6 6-6" />,
  'chevron-up': <path d="M6 15l6-6 6 6" />,
  'chevron-left': <path d="M15 6l-6 6 6 6" />,
  'chevron-right': <path d="M9 6l6 6-6 6" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.6-3.6" /></>,
  undo: <path d="M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />,
  redo: <path d="M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />,
  download: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  upload: <path d="M12 16V4M7 9l5-5 5 5M5 20h14" />,
  share: <path d="M12 15V4M8 8l4-4 4 4M7.5 11H6a1.5 1.5 0 0 0-1.5 1.5v6A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5v-6A1.5 1.5 0 0 0 18 11h-1.5" />,
  print: <path d="M7 9V4h10v5M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9h14a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 19 17h-2M7 14h10v6H7z" />,
  lock: <><rect x="5" y="11" width="14" height="9.5" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  file: <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" />,
  redact: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M7 10.5h10M7 13.5h10" strokeWidth="3" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.6 9.4a2.5 2.5 0 0 1 4.85.85c0 1.7-2.45 2.2-2.45 3.75M12 17h.01" /></>,
  retext: <><path d="M4 6h9M4 10h7M4 14h4" /><path d="M11 20v-2.5l7-7 2.5 2.5-7 7z" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></>,
  jump: <path d="M8 16L16 8M9.5 8H16v6.5" />,
  layers: <><rect x="3.5" y="7" width="12" height="13.5" rx="2" /><path d="M8 3.5h10.5a2 2 0 0 1 2 2V16" /></>,
  plus: <path d="M12 6v12M6 12h12" />,
  minus: <path d="M6 12h12" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  device: <><rect x="3" y="4.5" width="18" height="12" rx="2" /><path d="M8.5 20h7M12 16.5V20" /></>,
  panel: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M14.5 4.5v15" /></>,
  trash: <path d="M4 7h16M9.5 7V4.5h5V7M6 7l.9 12.6A1.5 1.5 0 0 0 8.4 21h7.2a1.5 1.5 0 0 0 1.5-1.4L18 7M10 11v6M14 11v6" />,
  warning: <path d="M12 4L2.8 19.5h18.4zM12 10v4.5M12 17.2h.01" />,
  select: <path d="M5.5 4l5.2 15 2.3-6.2 6.5-2.4z" />,
  'arrow-up': <path d="M12 19V5M6 11l6-6 6 6" />,
  'arrow-down': <path d="M12 5v14M6 13l6 6 6-6" />,
  rect: <rect x="4" y="5.5" width="16" height="13" rx="1.5" />,
  ellipse: <ellipse cx="12" cy="12" rx="8.5" ry="6.5" />,
  line: <path d="M5 19L19 5" />,
  arrow: <path d="M5 19L19 5M10 5h9v9" />,
  marker: <path d="M5.5 14.5l8.5-9 5 5-8.5 9H7zM4 21h9" />,
  pen: <path d="M4.5 19.5l1-4.5L15.8 4.7a2.1 2.1 0 0 1 3 3L8.5 18zM13.8 6.7l3 3" />,
  eraser: <path d="M4.5 14.5l9-9 6 6-9 9H8zM9 10l6 6M11.5 20.5H20" />,
  image: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="10" r="1.75" /><path d="M20.5 16l-4.5-4.5-8.5 8" /></>,
  symbol: <><rect x="4" y="4" width="16" height="16" rx="2.5" /><path d="M8 12.5l2.8 2.8L16 9.5" /></>,
  stamp: <path d="M9.5 4.5h5l-.8 6.5H20v4.5H4V11h6.3zM5.5 19.5h13" />,
  table: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M3.5 9.5h17M3.5 14.5h17M10 9.5v10" /></>,
  checkbox: <><rect x="3" y="6" width="12" height="12" rx="2" /><path d="M6 12.2l2.3 2.3L12 10.5M17.5 12H21" /></>,
  field: <path d="M3.5 7.5h17v9h-17zM7 10.5v3M14 18.5h6.5M17.5 5.5v13" />,
  ocr: <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M8 9h8M12 9v7" />,
  back: <path d="M10 6l-6 6 6 6M4 12h16" />,
  'to-page': <><path d="M13 3.5H6.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2H9" /><path d="M13 3.5l4.5 4.5V11" /><path d="M12 17.5h8.5M17.5 14.5l3 3-3 3" /></>,
  move: <path d="M12 3v18M3 12h18M9.5 5.5L12 3l2.5 2.5M9.5 18.5L12 21l2.5-2.5M5.5 9.5L3 12l2.5 2.5M18.5 9.5L21 12l-2.5 2.5" />,
  camera: <><path d="M4.5 7.5h3l1.6-2.5h5.8l1.6 2.5h3a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V9a1.5 1.5 0 0 1 1.5-1.5z" /><circle cx="12" cy="13" r="3.5" /></>,
  /* A sheet set straight: the tilted outline and the upright page (T39.10). */
  straighten: <><path d="M7.5 3.5l9.8 1.7-2.6 15.3-9.8-1.7z" strokeDasharray="2 2.5" /><rect x="6" y="4" width="12" height="16" rx="1" /></>,
  'fit-width': <path d="M3.5 5v14M20.5 5v14M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3" />,
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof ICONS

/** Decorative icon; the surrounding control carries the accessible name. With `word` it stands for that word itself: an image
 *  with that name and that tooltip (T28.6, the save line's check where the word gives way). */
export function Icon({ name, size = 20, className, word }: { name: IconName; size?: number; className?: string; word?: string }) {
  return (
    <svg
      className={className ? `icon ${className}` : 'icon'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={word ? undefined : true}
      role={word ? 'img' : undefined}
      aria-label={word}
      data-tip={word}
      focusable="false"
    >
      {ICONS[name]}
    </svg>
  )
}
