import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from './Icon'
import { usePageCarry, type CarryLayer } from './carryDrag'
import { usePopoverPlace } from './usePopoverPlace'
import { t } from '../i18n'

/** „Auf Seite … verschieben“ in an object's bar (T31.2): for the keyboard, the phone and pages far away. */
/** `labelled`: in a list of choices it carries its words beside the icon. */
export function PageMoveButton({ ids, layer, className, labelled = false }: { ids: readonly string[]; layer: CarryLayer; className?: string; labelled?: boolean }) {
  const carry = usePageCarry()
  const [open, setOpen] = useState(false)
  const state = carry?.store.state
  const pageCount = state?.pages?.length ?? 0
  const items: readonly { id: string; pageId: string }[] = (layer === 'redaction' ? state?.redactions : state?.overlays) ?? []
  const pageId = items.find(item => ids.includes(item.id))?.pageId
  const pageIndex = Math.max(0, state?.pages?.findIndex(page => page.id === pageId) ?? 0)
  const suggested = pageIndex + 1 < pageCount ? pageIndex + 2 : pageIndex
  const [number, setNumber] = useState(String(suggested))
  const trigger = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const popover = usePopoverPlace(open)
  const hint = useId()
  useEffect(() => { if (open) input.current?.select() }, [open])
  if (!carry || pageCount < 2) return null
  const wanted = Number(number)
  const valid = Number.isInteger(wanted) && wanted >= 1 && wanted <= pageCount && wanted !== pageIndex + 1
  const close = (focusTrigger: boolean) => { setOpen(false); if (focusTrigger) trigger.current?.focus() }
  const submit = () => {
    if (!valid) return
    setOpen(false)
    carry.carry(ids, layer, wanted - 1, { reveal: true })
  }
  return <div className={`group-pop page-move${className ? ` ${className}` : ''}`}>
    <button ref={trigger} type="button" aria-haspopup="true" aria-expanded={open} aria-label={t.objects.carry.button} data-tip={t.objects.carry.button}
      onClick={() => { setNumber(String(suggested)); setOpen(!open) }}><Icon name="to-page" />{labelled && <span>{t.objects.carry.button}</span>}</button>
    {open && <div ref={popover} className="group-popover page-move-popover" role="group" aria-label={t.objects.carry.button}
      onBlur={event => {
        const next = event.relatedTarget
        if (next instanceof Node && !event.currentTarget.parentElement?.contains(next)) setOpen(false)
      }}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true) } else event.stopPropagation() }}>
      <form onSubmit={event => { event.preventDefault(); submit() }}>
      <label className="group-field">{t.objects.carry.page}
        <input ref={input} type="number" inputMode="numeric" min={1} max={pageCount} value={number} aria-describedby={hint}
          onChange={event => setNumber(event.target.value)} />
      </label>
      <span id={hint} className="group-hint">{t.objects.carry.of(pageCount)}</span>
      <button type="submit" className="group-choice page-move-go" disabled={!valid}>{t.objects.carry.go}</button>
      </form>
    </div>}
  </div>
}
