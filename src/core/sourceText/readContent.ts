/** Reading a page's content streams: every text show becomes a measured run, every painting and annotation
 * an obstacle. Unknown operators refuse the page. This is not a general PDF interpreter. */
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFString } from 'pdf-lib'
import type { PDFDocument, PDFPage } from 'pdf-lib'
import { msg, type Msg } from '../../i18n'
import type { PageRect } from '../rects'
import type { PageBounds } from './checkedBounds'
import { copy, glyphs, initial, name, numeric, textString } from './contentState'
import type { Run, State } from './contentState'
import { contentTokens } from './contentTokens'
import type { ContentToken } from './contentTokens'
import { readPageFont } from './fontReader'
import { fail, innerReason } from './refusal'
import { box, identity, mul, pageRect, point, textScale } from './sourceGeometry'
import type { Matrix, Rect } from './sourceGeometry'
import type { SourceFont, SourceRun } from './sourceTypes'
import { union } from './space'
import { streamText } from './streams'
import type { structureLocks } from './structureLocks'

const n = PDFName.of

export async function readContent(doc: PDFDocument, page: PDFPage, pageIndex: number, bounds: PageBounds, structure: ReturnType<typeof structureLocks>) {
  // /Rotate and UserUnit only change how the page is shown: the analysis runs in its unturned user space (T38).
  // Text drawn turned stays a protected obstacle like any rotated text.
  const resources = page.node.Resources(),
    objects = resources?.lookupMaybe(n('XObject'), PDFDict),
    obstacles: Rect[] = annotationObstacles(page, bounds),
    runs: Run[] = []
  const annotationCount = obstacles.length
  const contents = page.node.get(n('Contents')),
    resolved = doc.context.lookup(contents),
    refs =
      resolved instanceof PDFArray
        ? resolved.asArray()
        : contents
          ? [contents]
          : []
  if (refs.length > 128) fail(msg('sourceText.pdf.tooManyStreams'))
  let glyphBudget = 0,
    glyphCount = 0
  let state = initial(),
    inText = false,
    markDepth = 0,
    total = 0,
    path: Rect | undefined,
    pendingClip = false,
    rectangularPath = false,
    btId = 0,
    mcCounter = 0,
    paint = 0
  const marks: Mark[] = [],
    spans = new Map<number, number>(),
    barriers: PageRect[] = []
  const stack: State[] = [],
    fonts = new Map<string, SourceFont>(),
    ops: ContentToken[] = []
  for (let streamIndex = 0; streamIndex < refs.length; streamIndex++) {
    const ref = refs[streamIndex],
      raw = doc.context.lookup(ref)
    if (!(ref instanceof PDFRef) || !(raw instanceof PDFRawStream))
      fail(msg('sourceText.pdf.streamReference'))
    const text = await streamText(raw),
      stream = { ref, text, index: streamIndex }
    total += text.length
    if (total > 2 * 1024 * 1024)
      fail(msg('sourceText.pdf.contentLimit'))
    for (const token of contentTokens(text)) {
      if (token.kind !== 'operator') {
        if (ops.length >= 32) fail(msg('sourceText.pdf.tooManyOperands'))
        ops.push(token)
        continue
      }
      const op = token.raw,
        nums = (count: number) => {
          if (ops.length !== count)
            fail(msg('sourceText.pdf.operandCount', op))
          return ops.map(numeric)
        }
      const addPoint = (x: number, y: number) => {
        const p = point(state.ctm, x, y),
          r = { left: p[0], right: p[0], bottom: p[1], top: p[1] }
        path = path ? union(path, r) : r
      }
      const paintCount = () => paint++
      const finishPath = (paint: boolean, stroke = false) => {
        if (path && paint) {
          paintCount()
          barriers.push(path)
          // Fills paint exactly their path; strokes reach at most half the
          // line width times the miter limit (or a square cap) beyond it.
          const pad = stroke
            ? (Math.max(state.lineWidth, 1) / 2) *
              Math.max(state.miter, Math.SQRT2) *
              (Math.hypot(state.ctm[0], state.ctm[1]) +
                Math.hypot(state.ctm[2], state.ctm[3]))
            : 0
          obstacles.push({
            left: path.left - pad,
            right: path.right + pad,
            bottom: path.bottom - pad,
            top: path.top + pad,
            decor: true,
          })
        }
        if (pendingClip) {
          if (!path) fail(msg('sourceText.pdf.clipWithoutPath'))
          // A non-rectangular clip is bounded by its box; text drawn under it
          // could be cut by the real shape and therefore stays unchanged.
          if (!rectangularPath)
            state.locked = msg('sourceText.locked.clip')
          state.clip = state.clip
            ? {
                left: Math.max(state.clip.left, path.left),
                right: Math.min(state.clip.right, path.right),
                bottom: Math.max(state.clip.bottom, path.bottom),
                top: Math.min(state.clip.top, path.top),
              }
            : path
        }
        path = undefined
        pendingClip = false
        rectangularPath = false
      }
      switch (op) {
        case 'q':
          nums(0)
          if (inText || stack.length >= 32)
            fail(msg('sourceText.pdf.stateDepth'))
          stack.push(copy(state))
          break
        case 'Q':
          nums(0)
          if (inText || !stack.length)
            fail(msg('sourceText.pdf.stateBalance'))
          state = stack.pop()!
          break
        case 'cm': {
          const v = nums(6) as Matrix
          if (inText)
            fail(
              msg('sourceText.pdf.transformInText'),
            )
          state.ctm = mul(state.ctm, v)
          break
        }
        case 'BT':
          nums(0)
          if (inText)
            fail(msg('sourceText.pdf.nestedText'))
          inText = true
          btId++
          state.tm = identity()
          state.lm = identity()
          state.dx = 0
          break
        case 'ET':
          nums(0)
          if (!inText) fail(msg('sourceText.pdf.textBalance'))
          inText = false
          break
        case 'Tf': {
          if (!inText || ops.length !== 2)
            fail(msg('sourceText.pdf.fontSwitch'))
          const key = name(ops[0])
          if (!fonts.has(key) && fonts.size >= 32)
            fail(msg('sourceText.pdf.tooManyFonts'))
          state.fontRaw = ops[0].raw
          state.size = numeric(ops[1])
          if (state.size <= 0 || state.size > 512)
            fail(msg('sourceText.pdf.fontSize'))
          try {
            state.font = fonts.get(key) ?? (await readPageFont(page, key))
            if (!fonts.has(key)) {
              glyphBudget += state.font.decode.size
              if (glyphBudget > 131072)
                fail(
                  msg('sourceText.pdf.glyphBudget'),
                )
            }
            fonts.set(key, state.font)
          } catch (error) {
            fail(msg('sourceText.pdf.font', pageIndex + 1, key, innerReason(error, msg('sourceText.pdf.fontUnsupported'))))
          }
          break
        }
        case 'Tm':
          if (!inText) fail(msg('sourceText.pdf.positionOutside'))
          state.tm = nums(6) as Matrix
          state.lm = [...state.tm]
          state.dx = 0
          break
        case 'Td':
        case 'TD': {
          if (!inText) fail(msg('sourceText.pdf.moveOutside'))
          const [x, y] = nums(2)
          if (op === 'TD') state.leading = -y
          state.lm = mul(state.lm, [1, 0, 0, 1, x, y])
          state.tm = [...state.lm]
          state.dx = 0
          break
        }
        case 'T*':
          nums(0)
          if (!inText) fail(msg('sourceText.pdf.lineOutside'))
          state.lm = mul(state.lm, [1, 0, 0, 1, 0, -state.leading])
          state.tm = [...state.lm]
          state.dx = 0
          break
        case 'TL':
          state.leading = nums(1)[0]
          break
        case 'Tc':
          state.tc = nums(1)[0]
          break
        case 'Tw':
          state.tw = nums(1)[0]
          break
        case 'Tz':
          state.hz = nums(1)[0] / 100
          if (state.hz <= 0 || state.hz > 10)
            fail(msg('sourceText.pdf.horizontalScale'))
          break
        case 'Ts':
          state.rise = nums(1)[0]
          break
        case 'Tr':
          state.render = nums(1)[0]
          if (!Number.isInteger(state.render) || state.render < 0 || state.render > 7)
            fail(msg('sourceText.pdf.renderMode'))
          break
        case "'":
        case '"':
        case 'Tj':
        case 'TJ': {
          const quoted = op === '"' ? 3 : 1
          if (!inText || !state.font || ops.length !== quoted)
            fail(msg('sourceText.pdf.showState'))
          let quote: Run['quote']
          if (op === '"') {
            quote = { aw: numeric(ops[0]), ac: numeric(ops[1]) }
            state.tw = quote.aw
            state.tc = quote.ac
          }
          if (op === "'" || op === '"') {
            state.lm = mul(state.lm, [1, 0, 0, 1, 0, -state.leading])
            state.tm = [...state.lm]
            state.dx = 0
          }
          const target = ops[quoted - 1],
            font = state.font,
            { codes, adjustments } = showCodes(op, target, font)
          // ActualText spans own the meaning of the glyphs they enclose.
          // A span whose text equals the decoded glyphs adds no meaning.
          const span = [...marks].reverse().find((m) => m.actual !== undefined)
          const decoded = codes.map((c) => font.decode.get(c) ?? '\ufffd').join(''),
            override = span && span.actual !== decoded ? span.actual : undefined
          const measured = glyphs(font, codes, adjustments, state, override),
            matrix = mul(state.ctm, state.tm)
          if (!codes.length) {
            // A number-only TJ only moves the text position.
            state.tm = mul(state.tm, [1, 0, 0, 1, measured.advance, 0])
            state.dx += measured.advance
            break
          }
          if (runs.length >= 20000)
            fail(msg('sourceText.pdf.tooManyRuns'))
          if (++glyphCount > 200000)
            fail(msg('sourceText.pdf.tooManyChars'))
          const structural = [...marks].reverse().find((m) => m.actual === undefined)
          const scale = textScale(matrix)
          const locked = runLock(state, marks, font, structural, structure)
          const view: SourceRun = {
            id: `mixed:${pageIndex}:${runs.length}`,
            pageIndex,
            text: measured.text,
            fontName: font.name,
            fontSize: state.size * (scale ?? 1),
            x: matrix[4],
            baseline: matrix[5] + state.rise * matrix[3],
            width: measured.width * (scale ?? 1),
          }
          runs.push({
            view,
            bounds: measured.bounds,
            clip: state.clip,
            font,
            state: copy(state),
            stream,
            token: op === 'TJ' || op === 'Tj' ? target : ops[0],
            end: token.end,
            advance: measured.advance,
            adjustments,
            codes,
            fontRaw: state.fontRaw ?? '',
            fill: state.fill,
            bt: btId,
            mc: structural?.id ?? 0,
            tagged: !!structural?.tagged,
            mcid: structural?.mcid,
            paint,
            locked,
            actual: override,
            span: override !== undefined ? span!.id : undefined,
            op,
            quote,
            scale,
          })
          if (override !== undefined) spans.set(span!.id, (spans.get(span!.id) ?? 0) + 1)
          state.tm = mul(state.tm, [1, 0, 0, 1, measured.advance, 0])
          state.dx += measured.advance
          break
        }
        case 'Do': {
          if (inText || ops.length !== 1)
            fail(msg('sourceText.pdf.xobjectCall'))
          const r = xobjectBox(objects, ops[0], state.ctm)
          obstacles.push(r)
          barriers.push(r)
          paintCount()
          break
        }
        case 'gs': {
          if (ops.length !== 1) fail(msg('sourceText.pdf.graphicsState'))
          graphicsState(resources, ops[0], state)
          break
        }
        case 'm':
        case 'l': {
          rectangularPath = false
          const v = nums(2)
          addPoint(v[0], v[1])
          break
        }
        case 'c':
        case 'v':
        case 'y': {
          rectangularPath = false
          const v = nums(op === 'c' ? 6 : 4)
          for (let j = 0; j < v.length; j += 2) addPoint(v[j], v[j + 1])
          break
        }
        case 're': {
          rectangularPath =
            !path &&
            Math.abs(state.ctm[1]) < 1e-8 &&
            Math.abs(state.ctm[2]) < 1e-8
          const [x, y, w, h] = nums(4)
          addPoint(x, y)
          addPoint(x + w, y + h)
          addPoint(x + w, y)
          addPoint(x, y + h)
          break
        }
        case 'h':
          nums(0)
          break
        case 'W':
        case 'W*':
          nums(0)
          pendingClip = true
          break
        case 'n':
          nums(0)
          finishPath(false)
          break
        case 'S':
        case 's':
        case 'f':
        case 'F':
        case 'f*':
        case 'B':
        case 'B*':
        case 'b':
        case 'b*':
          nums(0)
          finishPath(true, op !== 'f' && op !== 'F' && op !== 'f*')
          break
        case 'w':
          state.lineWidth = nums(1)[0]
          if (state.lineWidth < 0) fail(msg('sourceText.pdf.lineWidth'))
          break
        case 'J':
        case 'j':
          nums(1)
          break
        case 'M':
          state.miter = Math.max(1, nums(1)[0])
          if (state.miter > 1000) fail(msg('sourceText.pdf.miter'))
          break
        case 'd':
          if (
            ops.length !== 2 ||
            ops[0].kind !== 'array' ||
            ops[0].items?.some((t) => t.kind !== 'number')
          )
            fail(msg('sourceText.pdf.dash'))
          numeric(ops[1])
          break
        case 'rg':
        case 'g':
        case 'k':
          nums(op === 'rg' ? 3 : op === 'g' ? 1 : 4)
          state.fill = `${ops.map((t) => t.raw).join(' ')} ${op}`
          state.fillSpace = undefined
          state.pattern = false
          break
        case 'RG':
          nums(3)
          break
        case 'G':
          nums(1)
          break
        case 'K':
          nums(4)
          break
        case 'ri':
          if (ops.length !== 1) fail(msg('sourceText.pdf.intent'))
          name(ops[0])
          break
        case 'BMC':
          if (ops.length !== 1) fail(msg('sourceText.pdf.tag'))
          name(ops[0])
          if (++markDepth > 64) fail(msg('sourceText.pdf.tagDepth'))
          marks.push({ id: ++mcCounter, tagged: false })
          break
        case 'BDC': {
          const mark = markedContent(ops, resources, ++mcCounter)
          if (++markDepth > 64) fail(msg('sourceText.pdf.tagDepth'))
          marks.push(mark)
          break
        }
        case 'EMC':
          nums(0)
          if (--markDepth < 0) fail(msg('sourceText.pdf.tagBalance'))
          marks.pop()
          break
        case 'MP':
        case 'DP':
        case 'BX':
        case 'EX':
        case 'i':
        case 'd0':
        case 'd1':
          break
        case 'cs':
          if (ops.length !== 1) fail(msg('sourceText.pdf.colorSpace'))
          state.fillSpace = ops[0].raw
          state.fill = `${ops[0].raw} cs`
          state.pattern = ops[0].raw === '/Pattern'
          break
        case 'sc':
        case 'scn':
          if (!ops.length || ops.length > 33) fail(msg('sourceText.pdf.fillColor'))
          if (ops.some((t) => t.kind !== 'number' && t.kind !== 'name')) fail(msg('sourceText.pdf.fillColor'))
          state.fill = `${state.fillSpace ? `${state.fillSpace} cs ` : ''}${ops.map((t) => t.raw).join(' ')} ${op}`
          state.pattern = ops.some((t) => t.kind === 'name')
          break
        case 'CS':
        case 'SC':
        case 'SCN':
          break
        case 'sh': {
          if (ops.length !== 1) fail(msg('sourceText.pdf.shading'))
          const area = state.clip ?? pageRect(page.getMediaBox())
          obstacles.push(area)
          paintCount()
          break
        }
        case 'BI': {
          // The lexer delivers an inline image as one operator with its data.
          obstacles.push(box(state.ctm, 0, 0, 1, 1))
          paintCount()
          break
        }
        default:
          fail(msg('sourceText.pdf.operator', pageIndex + 1, op))
      }
      ops.length = 0
    }
    if (ops.length)
      fail(
        msg('sourceText.pdf.splitOperands'),
      )
  }
  if (inText || stack.length || markDepth || pendingClip || path)
    fail(
      msg('sourceText.pdf.openState'),
    )
  // An ActualText span maps to exactly one glyph (ligature, no-break space);
  // anything else cannot be split into editable characters and stays locked.
  for (const run of runs)
    if (run.span !== undefined && (spans.get(run.span)! > 1 || run.codes.length !== 1))
      run.locked ??= msg('sourceText.locked.actualSpan')
  return { runs, obstacles, annotationCount, barriers, refs }
}
interface Mark {
  id: number
  tagged: boolean
  mcid?: number
  actual?: string
  lock?: Msg
}
/** Every annotation (links, comments, form widgets, stamps) and every applied redaction is a protected area. */
function annotationObstacles(page: PDFPage, bounds: PageBounds) {
  const obstacles: Rect[] = []
  // Every annotation (links, comments, form widgets, stamps) is a protected
  // area: corrected text may neither grow into it nor reduce its distance.
  const annots = page.node.Annots()
  for (let i = 0; i < Math.min(annots?.size() ?? 0, 5000); i++) {
    const a = annots!.lookup(i)
    if (!(a instanceof PDFDict) || a.lookup(n('Subtype'))?.toString() === '/Popup') continue
    const r = a.lookup(n('Rect'))
    if (!(r instanceof PDFArray) || r.size() !== 4)
      fail(msg('sourceText.pdf.annotationBounds'))
    const v = r
      .asArray()
      .map((x) => (x instanceof PDFNumber ? x.asNumber() : NaN))
    if (!v.every(Number.isFinite)) fail(msg('sourceText.pdf.annotationArea'))
    obstacles.push({
      left: Math.min(v[0], v[2]),
      right: Math.max(v[0], v[2]),
      bottom: Math.min(v[1], v[3]),
      top: Math.max(v[1], v[3]),
      decor: true,
    })
  }
  // Applied redactions: nothing may be set under them, they count like annotations.
  for (const r of bounds.keepOut ?? []) obstacles.push({ ...r, decor: true, keep: true })
  return obstacles
}
/** The marked-content sequence a BDC opens: its MCID, its ActualText, or why it locks its text. */
function markedContent(ops: readonly ContentToken[], resources: PDFDict | undefined, id: number): Mark {
  if (ops.length !== 2) fail(msg('sourceText.pdf.tag'))
  name(ops[0])
  const props = ops[1],
    mark: Mark = { id, tagged: false }
  if (props.kind === 'dict') {
    const items = props.items ?? []
    for (let k = 0; k + 1 < items.length; k += 2) {
      const key = items[k].raw,
        value = items[k + 1]
      if (key === '/MCID' && value.kind === 'number') {
        mark.tagged = true
        mark.mcid = Number(value.raw)
      } else if (key === '/ActualText') {
        const text = value.kind === 'string' && value.bytes ? textString(value.bytes) : undefined
        if (text === undefined) mark.lock = msg('sourceText.locked.actualUnreadable')
        else mark.actual = text
      } else if (key === '/Alt' || key === '/E')
        mark.lock = msg('sourceText.locked.altText')
    }
  } else if (props.kind === 'name') {
    const prop = resources
      ?.lookupMaybe(n('Properties'), PDFDict)
      ?.lookup(n(name(props)))
    if (!(prop instanceof PDFDict)) mark.lock = msg('sourceText.locked.properties')
    else {
      const type = prop.lookup(n('Type'))?.toString()
      if (type === '/OCG' || type === '/OCMD')
        mark.lock = msg('sourceText.locked.optional')
      const id = prop.lookup(n('MCID'))
      if (id instanceof PDFNumber) {
        mark.tagged = true
        mark.mcid = id.asNumber()
      }
      const actual = prop.lookup(n('ActualText'))
      if (actual instanceof PDFString || actual instanceof PDFHexString) mark.actual = actual.decodeText()
      if (prop.has(n('Alt')) || prop.has(n('E')))
        mark.lock = msg('sourceText.locked.altText')
    }
  } else fail(msg('sourceText.pdf.tag'))
  return mark
}
/** The page area an image or form XObject paints. */
function xobjectBox(objects: PDFDict | undefined, operand: ContentToken, ctm: Matrix): Rect {
  const object = objects?.lookup(n(name(operand)))
  if (!(object instanceof PDFRawStream))
    fail(msg('sourceText.pdf.xobjectResolve'))
  const subtype = object.dict.lookup(n('Subtype'))?.toString()
  let r: Rect
  if (subtype === '/Image') r = box(ctm, 0, 0, 1, 1)
  else if (subtype === '/Form') {
    const b = object.dict.lookup(n('BBox')),
      m = object.dict.lookup(n('Matrix'))
    if (
      !(b instanceof PDFArray) ||
      b.size() !== 4 ||
      (m && (!(m instanceof PDFArray) || m.size() !== 6))
    )
      fail(msg('sourceText.pdf.formBounds'))
    const v = b
        .asArray()
        .map((x) => (x instanceof PDFNumber ? x.asNumber() : NaN)),
      mv =
        m instanceof PDFArray
          ? m
              .asArray()
              .map((x) => (x instanceof PDFNumber ? x.asNumber() : NaN))
          : identity()
    if (
      ![...v, ...mv].every(Number.isFinite) ||
      v[2] < v[0] ||
      v[3] < v[1]
    )
      fail(msg('sourceText.pdf.formBoundsInvalid'))
    r = box(
      mul(ctm, mv as Matrix),
      v[0],
      v[1],
      v[2] - v[0],
      v[3] - v[1],
    )
  } else fail(msg('sourceText.pdf.xobjectType'))
  return r
}
/** Applies an ExtGState to the text state: compositing that members must share, line width, soft-mask lock. */
function graphicsState(resources: PDFDict | undefined, operand: ContentToken, state: State) {
  const g = resources
    ?.lookupMaybe(n('ExtGState'), PDFDict)
    ?.lookup(n(name(operand)))
  if (!(g instanceof PDFDict))
    fail(msg('sourceText.pdf.graphicsStateResolve'))
  // Corrections are written at the original position in the stream, so
  // transparency, blend and overprint settings apply unchanged. Only
  // states that redefine the font or mask by shape lock the text.
  // Effective compositing parameters (not the operator history).
  const effective = new Map<string, string>(state.gs ? (JSON.parse(state.gs) as [string, string][]) : [])
  for (const [key, val] of g.entries())
    if (!['/Type', '/LW', '/LC', '/LJ', '/ML', '/D', '/RI', '/FL', '/SM', '/SA'].includes(key.toString()))
      effective.set(key.toString(), val.toString())
  // Default values are equivalent to never having set them.
  const defaults: Record<string, string> = { '/BM': '/Normal', '/CA': '1', '/ca': '1', '/SMask': '/None', '/AIS': 'false', '/OP': 'false', '/op': 'false', '/OPM': '0', '/TK': 'true' }
  for (const [k, v] of effective) if (defaults[k] === v) effective.delete(k)
  state.gs = effective.size ? JSON.stringify([...effective].sort()) : ''
  for (const [key, val] of g.entries()) {
    const k = key.toString()
    if (k === '/Font') fail(msg('sourceText.pdf.graphicsStateFont'))
    if (k === '/LW' && val instanceof PDFNumber) state.lineWidth = Math.max(0, val.asNumber())
    if (k === '/SMask' && val.toString() !== '/None')
      state.locked = msg('sourceText.locked.softMask')
  }
}
/** Character codes and TJ adjustments of a text-show operand. */
function showCodes(op: string, target: ContentToken, font: SourceFont) {
  const items =
      op === 'TJ' && target.kind === 'array'
        ? target.items
        : op !== 'TJ' && target.kind === 'string'
          ? [target]
          : undefined
  if (!items) fail(msg('sourceText.pdf.arrayItems'))
  const codes: number[] = [],
    adjustments: number[] = []
  for (const item of items) {
    if (item.kind === 'number') {
      adjustments[codes.length] =
        (adjustments[codes.length] ?? 0) + numeric(item)
      continue
    }
    if (
      item.kind !== 'string' ||
      !item.bytes ||
      item.bytes.length % font.codeBytes
    )
      fail(msg('sourceText.pdf.arrayCodes'))
    for (let k = 0; k < item.bytes.length; k += font.codeBytes)
      codes.push(
        font.codeBytes === 1
          ? item.bytes[k]
          : item.bytes[k] * 256 + item.bytes[k + 1],
      )
  }
  if (codes.length > 4096)
    fail(msg('sourceText.pdf.runLength'))
  return { codes, adjustments }
}
/** Why a run is only a protected obstacle, if it is: graphics state, pattern, marked content, font, render mode, structure. */
function runLock(state: State, marks: readonly Mark[], font: SourceFont, structural: Mark | undefined, structure: ReturnType<typeof structureLocks>): Msg | undefined {
  const { lockedMcids, lockAllTagged } = structure
  return (
    state.locked ??
    (state.pattern ? msg('sourceText.locked.pattern') : undefined) ??
    marks.find((m) => m.lock)?.lock ??
    font.locked ??
    (state.render !== 0
      ? msg('sourceText.locked.invisible')
      : undefined) ??
    (structural?.mcid !== undefined && lockedMcids.has(structural.mcid)
      ? msg('sourceText.locked.structureAlt')
      : undefined) ??
    (lockAllTagged && structural?.tagged
      ? msg('sourceText.locked.structureSize')
      : undefined)
  )
}
