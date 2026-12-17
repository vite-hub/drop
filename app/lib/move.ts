import type { MoveChange, MoveEdge, MovePlace, MoveRef } from "#shared/move-change"

export type MoveState = { rev: number; undo: boolean; redo: boolean; selected: string | null }
export type MoveEntry = { change: MoveChange; element: Element }
type MoveEnv = {
  layer: HTMLElement
  pathOf: (element: Element) => string
  labelOf: (element: Element) => string
  isPage: (element: Element) => boolean
  onChange?: (state: MoveState) => void
  onLeave?: () => void
  say?: (text: string) => void
}

// oxlint-disable unicorn/consistent-function-scoping
export function createMoveTool(env: MoveEnv) {
  type Slot = {
    parent: Element
    before: Element | null
    line: { x: number; y: number; w: number; h: number }
    far: number
  }
  type Guide = { edge: MoveEdge; toEdge: MoveEdge; to: Element; at: number; from: number; till: number }
  type Spot = { dx: number; dy: number; aligned: Guide[]; over: Element | null }
  type Op = { el: Element; kind: "move" | "shift" | "text" | "remove"; undo: () => void; redo: () => void }

  const doc = document
  const REPLACED =
    /^(img|svg|video|canvas|picture|iframe|input|textarea|select|button|object|embed|audio|meter|progress)$/i
  const PHRASING =
    /^(a|abbr|b|bdi|bdo|br|cite|code|data|dfn|em|i|kbd|mark|q|s|samp|small|span|strong|sub|sup|time|u|var|wbr)$/i
  const HINTS = [
    "data-testid",
    "data-component",
    "data-slot",
    "data-comment-id",
    "role",
    "aria-label",
    "href",
    "src",
    "alt",
    "name",
  ]
  const EASE = "cubic-bezier(0.645, 0.045, 0.355, 1)"
  const REACH = 24
  const SNAP = 6
  const HOLD = 12
  const NEAR = 160
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches
  const one = (text: string, max: number) =>
    text
      .replace(/[\s\p{Cc}]+/gu, " ")
      .trim()
      .slice(0, max)
  const wordsOf = (node: Node): string => {
    if (node.nodeType === 3) return node.nodeValue ?? ""
    if (node.nodeType !== 1 || /^(script|style|template)$/i.test(node.nodeName)) return ""
    const words = Array.from(node.childNodes, wordsOf).join("")
    return PHRASING.test(node.nodeName) ? words : ` ${words} `
  }
  const textOf = (el: Element) => one(wordsOf(el), 2000)
  const make = (tag: string, className: string) => Object.assign(doc.createElement(tag), { className })
  const icon = (path: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`

  const root = make("div", "mv")
  const surface = make("div", "mv-surface")
  const fx = make("div", "mv-fx")
  const bar = make("div", "mv-bar")
  bar.setAttribute("role", "toolbar")
  bar.setAttribute("aria-label", "Selected element")
  bar.innerHTML =
    `<span class="mv-name"></span><i></i>` +
    `<button type="button" data-do="parent" aria-label="Select the element that holds this one" title="Select parent (Shift Enter)">${icon('<path d="M20 20h-7a4 4 0 0 1-4-4V4"/><path d="m14 9-5-5-5 5"/>')}</button>` +
    `<button type="button" data-do="earlier" aria-label="Move earlier" title="Move earlier (arrow keys)">${icon('<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>')}</button>` +
    `<button type="button" data-do="later" aria-label="Move later" title="Move later (arrow keys)">${icon('<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>')}</button><i></i>` +
    `<button type="button" data-do="text" aria-label="Edit text" title="Edit text (double-click or Enter)">${icon('<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>')}</button>` +
    `<button type="button" data-do="remove" aria-label="Delete" title="Delete (Backspace)">${icon('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/>')}</button>`
  root.append(surface, fx, bar)

  let active = false
  let hovered: Element | null = null
  let selected: Element | null = null
  let press: { x: number; y: number; el: Element | null; under: Element | null; alt: boolean; mouse: boolean } | null =
    null
  let drag: {
    el: Element
    free: boolean
    forced: boolean
    deep: boolean
    origin: { x: number; y: number; w: number; h: number }
    opacity: string
    guides: Guide[]
    base: [number, number]
    startX: number
    startY: number
    x: number
    y: number
    dx: number
    dy: number
    slot: Slot | null
    restore: () => void
  } | null = null
  let editing: { el: Element; finish: (keep: boolean) => void } | null = null
  let lastClick: { el: Element | null; at: number } = { el: null, at: 0 }
  let frame = 0
  let scroller = 0
  let rev = 0
  let busy = false
  let settling = 0
  const glides = new Set<Animation>()
  const done: Op[] = []
  const undone: Op[] = []
  const shifts = new Map<Element, Spot & { base: [number, number]; inline: string }>()
  const removed = new Map<Element, { value: string; priority: string }>()

  // SAFETY: a page's elements are HTML, SVG or MathML elements, and all three carry style.
  const styleOf = (el: Element) => (el as HTMLElement).style
  const ownsText = (el: Element) =>
    Array.from(el.childNodes).some((node) => node.nodeType === 3 && node.nodeValue?.trim())
  const nameOf = (el: Element) => {
    const classes = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : []
    return el.tagName.toLowerCase() + (el.id ? `#${el.id}` : "") + classes.map((name) => `.${name}`).join("")
  }
  const movable = (el: Element | null): el is Element => !!el && el !== doc.body && el !== doc.documentElement
  const editable = (el: Element) =>
    !/^(img|svg|video|canvas|picture|iframe|input|textarea|select)$/i.test(el.tagName) &&
    ownsText(el) &&
    Array.from(el.querySelectorAll("*")).every((child) => PHRASING.test(child.tagName))
  const outOfFlow = (el: Element) => /^(absolute|fixed)$/.test(getComputedStyle(el).position)
  const shown = (el: Element) => {
    if (removed.has(el) || getComputedStyle(el).display === "none") return false
    const box = el.getBoundingClientRect()
    return box.width > 0 || box.height > 0
  }
  const flowChildren = (parent: Element, skip?: Element) =>
    Array.from(parent.children).filter(
      (child) => child !== skip && env.isPage(child) && shown(child) && !outOfFlow(child),
    )
  const translateOf = (el: Element): [number, number] => {
    const [x = 0, y = 0] = getComputedStyle(el)
      .translate.split(" ")
      .map((part) => parseFloat(part) || 0)
    return [x, y]
  }

  function pick(x: number, y: number, skip?: Element) {
    let el = doc.elementsFromPoint(x, y).find((hit) => env.isPage(hit) && !skip?.contains(hit)) ?? null
    if (!movable(el)) return null
    el = el.closest("svg") ?? el
    while (
      el.parentElement &&
      el.parentElement !== doc.body &&
      !REPLACED.test(el.tagName) &&
      getComputedStyle(el).display === "inline" &&
      ownsText(el.parentElement)
    )
      el = el.parentElement
    return el
  }

  function accepts(parent: Element, el: Element) {
    if (parent === doc.documentElement || parent === el || el.contains(parent)) return false
    const tag = el.tagName,
      into = parent.tagName
    if (tag === "LI") return /^(UL|OL|MENU)$/.test(into)
    if (tag === "TR") return /^(TBODY|THEAD|TFOOT|TABLE)$/.test(into)
    if (/^(TD|TH)$/.test(tag)) return into === "TR"
    if (/^(TBODY|THEAD|TFOOT)$/.test(tag)) return into === "TABLE"
    if (/^(UL|OL|MENU|TABLE|TBODY|THEAD|TFOOT|TR|SELECT)$/.test(into)) return false
    if (parent === el.parentElement) return true
    return !REPLACED.test(into) && parent.children.length > 0 && !ownsText(parent)
  }

  function among(parent: Element, el: Element, x: number, y: number): Slot {
    const kids = flowChildren(parent, el)
    if (!kids.length) {
      const box = parent.getBoundingClientRect()
      return {
        parent,
        before: null,
        line: { x: box.left + 4, y: box.top + 4, w: Math.max(8, box.width - 8), h: 2 },
        far: 0,
      }
    }
    const boxes = kids.map((kid) => kid.getBoundingClientRect())
    const far = (box: { left: number; top: number; right: number; bottom: number }) =>
      Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom))
    let i = 0
    boxes.forEach((box, n) => far(box) < far(boxes[i]!) && (i = n))
    const kid = kids[i]!,
      box = boxes[i]!,
      prev = boxes[i - 1],
      next = boxes[i + 1]
    const beside = (other?: DOMRect) =>
      !!other &&
      Math.min(other.bottom, box.bottom) - Math.max(other.top, box.top) > Math.min(other.height, box.height) / 2
    const across = beside(prev) || beside(next) || (kids.length === 1 && layoutOf(parent).startsWith("flex row"))
    const mid = (b: DOMRect) => (across ? b.left + b.width / 2 : b.top + b.height / 2)
    const first = (across ? x : y) < mid(box)
    const aligned = (other?: DOMRect) => !!other && (!across || beside(other))
    const reversed = aligned(next) ? mid(next!) < mid(box) : aligned(prev) ? mid(prev!) > mid(box) : false
    const domBefore = first !== reversed
    let before = domBefore ? kid : kid.nextElementSibling
    if (before === el) before = el.nextElementSibling
    const side = domBefore ? prev : next
    const edge = across ? (first ? box.left : box.right) : first ? box.top : box.bottom
    const gap = aligned(side) ? (first ? (across ? side!.right : side!.bottom) : across ? side!.left : side!.top) : null
    const at = gap !== null && (first ? gap <= edge : gap >= edge) ? (gap + edge) / 2 : edge + (first ? -4 : 4)
    const later = (other: DOMRect) =>
      other !== box && (other.top >= box.bottom - 1 || (across && beside(other) && other.left >= box.right - 1))
    const lead = drag
      ? { x: drag.origin.x + x - drag.startX, y: drag.origin.y + y - drag.startY }
      : { x: box.right, y: box.bottom }
    const landing = Math.hypot(
      across ? Math.max(0, lead.x - box.right) : Math.max(box.left - x, 0, x - box.right),
      across ? Math.max(box.top - y, 0, y - box.bottom) : Math.max(0, lead.y - box.bottom),
    )
    return {
      parent,
      before,
      line: across ? { x: at - 1, y: box.top, w: 2, h: box.height } : { x: box.left, y: at - 1, w: box.width, h: 2 },
      far: !first && !boxes.some(later) ? Math.min(far(box), landing) : far(box),
    }
  }

  const alike = (parent: Element, el: Element) =>
    Array.from(parent.children).some(
      (kid) =>
        kid !== el &&
        kid.tagName === el.tagName &&
        (!/^(DIV|SPAN)$/.test(el.tagName) || (el.classList.length > 0 && kid.classList[0] === el.classList[0])),
    )
  function slotAt(x: number, y: number, el: Element, deep: boolean): Slot | null {
    const chain: Element[] = []
    for (
      let node: Element | null = pick(x, y, el) ?? doc.body;
      node && node !== doc.documentElement;
      node = node.parentElement
    )
      chain.push(node)
    const home = !deep && chain.find((node) => node === el.parentElement || (accepts(node, el) && alike(node, el)))
    if (home) return among(home, el, x, y)
    for (const node of chain) {
      const box = node.getBoundingClientRect()
      const edge = Math.min(12, box.width / 4, box.height / 4)
      const inner = x > box.left + edge && x < box.right - edge && y > box.top + edge && y < box.bottom - edge
      const outside = node !== doc.body && !!node.parentElement && accepts(node.parentElement, el)
      if (accepts(node, el) && (inner || !outside)) return among(node, el, x, y)
      if (outside) return among(node.parentElement!, el, x, y)
    }
    return null
  }
  const stays = (slot: Slot | null, el: Element) =>
    !slot || (slot.parent === el.parentElement && (slot.before === el || slot.before === el.nextElementSibling))
  const reorders = (slot: Slot | null, el: Element) => (!!slot && !stays(slot, el) && slot.far <= REACH ? slot : null)

  function snapTo(el: Element, box: { x: number; y: number; w: number; h: number }, x: number, y: number) {
    const pool = new Map<Element, boolean>()
    const add = (node: Element, deep: number, home: boolean) => {
      if (pool.size >= 200 || node === el || pool.has(node) || !env.isPage(node) || !shown(node)) return
      pool.set(node, home)
      if (deep) for (const kid of node.children) add(kid, deep - 1, home)
    }
    for (
      let node = el.parentElement, up = 0;
      node && node !== doc.documentElement && up < 3;
      node = node.parentElement, up++
    )
      add(node, 2, !up)
    for (let node = pick(x, y, el), up = 0; node && up < 3; node = node.parentElement, up++) add(node, 1, false)
    const lines = (low: number, size: number, names: [MoveEdge, MoveEdge, MoveEdge]) =>
      [
        [names[0], low],
        [names[1], low + size / 2],
        [names[2], low + size],
      ] as const
    type Lead = Guide & { by: number; apart: number }
    const best: { x: Lead | null; y: Lead | null } = { x: null, y: null }
    const holder = el.parentElement === doc.body ? null : el.parentElement
    for (const [to, home] of pool) {
      const r = to.getBoundingClientRect()
      const other = { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }
      const apart = Math.hypot(
        Math.max(other.x - box.x - box.w, 0, box.x - other.x - other.w),
        Math.max(other.y - box.y - box.h, 0, box.y - other.y - other.h),
      )
      if (!home && apart > NEAR) continue
      for (const axis of ["x", "y"] as const) {
        const across = axis === "x"
        const names: [MoveEdge, MoveEdge, MoveEdge] = across ? ["left", "center", "right"] : ["top", "middle", "bottom"]
        const mine = across ? lines(box.x, box.w, names) : lines(box.y, box.h, names)
        const theirs = across ? lines(other.x, other.w, names) : lines(other.y, other.h, names)
        for (const [edge, own] of mine)
          for (const [toEdge, at] of theirs) {
            if ((edge === names[1]) !== (toEdge === names[1])) continue
            const by = at - own
            const lead = best[axis]
            const closer = !lead || Math.abs(by) < Math.abs(lead.by) - 0.5
            const nearer = !!lead && Math.abs(Math.abs(by) - Math.abs(lead.by)) <= 0.5 && apart < lead.apart
            if (Math.abs(by) > (to === holder ? HOLD : SNAP) || !(closer || nearer)) continue
            const from = across ? Math.min(box.y, other.y) : Math.min(box.x, other.x)
            const till = across
              ? Math.max(box.y + box.h, other.y + other.h)
              : Math.max(box.x + box.w, other.x + other.w)
            best[axis] = { edge, toEdge, to, at, from, till, by, apart }
          }
      }
    }
    return best
  }

  function put(el: Element, parent: Node, next: Node | null) {
    const before = next && next.parentNode === parent ? next : null
    // SAFETY: only an element, a document or a fragment has moveBefore, and each is a ParentNode.
    if ("moveBefore" in parent && el.isConnected && parent.isConnected) (parent as ParentNode).moveBefore(el, before)
    else parent.insertBefore(el, before)
  }
  function commit(op: Op) {
    done.push(op)
    undone.length = 0
    rev++
    changed()
  }
  function settle(before: Map<Element, DOMRect>) {
    if (still()) return
    for (const [el, was] of before) {
      const now = el.getBoundingClientRect()
      const dx = was.left - now.left,
        dy = was.top - now.top
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue
      const [x, y] = translateOf(el)
      settling++
      const glide = el.animate([{ translate: `${x + dx}px ${y + dy}px` }, { translate: `${x}px ${y}px` }], {
        duration: 220,
        easing: EASE,
      })
      glides.add(glide)
      const landed = () => {
        glides.delete(glide)
        settling--
        redraw()
      }
      glide.addEventListener("finish", landed)
      glide.addEventListener("cancel", landed)
    }
  }
  function land() {
    for (const glide of Array.from(glides)) glide.finish()
  }
  function moveTo(el: Element, slot: { parent: Element; before: Element | null }, animate: boolean, from?: DOMRect) {
    const origin = { parent: el.parentNode!, next: el.nextSibling }
    const rects = new Map<Element, DOMRect>()
    if (animate) {
      for (const mover of new Set([...flowChildren(el.parentElement!), ...flowChildren(slot.parent)]))
        rects.set(mover, mover.getBoundingClientRect())
      rects.set(el, from ?? el.getBoundingClientRect())
    }
    put(el, slot.parent, slot.before)
    settle(rects)
    commit({
      el,
      kind: "move",
      undo: () => put(el, origin.parent, origin.next),
      redo: () => put(el, slot.parent, slot.before),
    })
    const place = placeOf(el)
    env.say?.(`Moved to ${place.index} of ${place.of} in ${nameOf(slot.parent)}`)
  }
  function step(el: Element, by: -1 | 1) {
    const parent = el.parentElement
    if (!parent || outOfFlow(el)) return
    const kids = flowChildren(parent),
      to = kids[kids.indexOf(el) + by]
    if (to) moveTo(el, { parent, before: by < 0 ? to : to.nextElementSibling }, false)
  }
  function applyShift(el: Element, spot: Spot) {
    let shift = shifts.get(el)
    if (!shift) shifts.set(el, (shift = { ...spot, base: translateOf(el), inline: styleOf(el).translate }))
    Object.assign(shift, spot)
    const { dx, dy } = spot
    styleOf(el).translate = dx || dy ? `${shift.base[0] + dx}px ${shift.base[1] + dy}px` : shift.inline
  }
  function shiftBy(el: Element, dx: number, dy: number, landed?: { aligned: Guide[]; over: Element | null }) {
    if (!dx && !dy) return
    const was = shifts.get(el)
    const from: Spot = { dx: was?.dx ?? 0, dy: was?.dy ?? 0, aligned: was?.aligned ?? [], over: was?.over ?? null }
    const to: Spot = {
      dx: from.dx + dx,
      dy: from.dy + dy,
      aligned: landed?.aligned ?? [],
      over: landed ? landed.over : from.over,
    }
    applyShift(el, to)
    commit({ el, kind: "shift", undo: () => applyShift(el, from), redo: () => applyShift(el, to) })
    if (landed) env.say?.(`Placed ${to.dx}, ${to.dy} from where it was${to.aligned.length ? ", aligned" : ""}`)
  }
  function hide(el: Element, on: boolean) {
    const style = styleOf(el)
    if (on) {
      removed.set(el, { value: style.getPropertyValue("display"), priority: style.getPropertyPriority("display") })
      style.setProperty("display", "none", "important")
    } else {
      const was = removed.get(el)
      removed.delete(el)
      if (was?.value) style.setProperty("display", was.value, was.priority)
      else style.removeProperty("display")
    }
  }
  function remove(el: Element) {
    hide(el, true)
    if (selected === el) selected = null
    commit({ el, kind: "remove", undo: () => hide(el, false), redo: () => hide(el, true) })
    env.say?.(`Deleted ${nameOf(el)}`)
  }

  function editText(el: Element) {
    if (!editable(el) || editing) return
    const before = Array.from(el.childNodes)
    const from = textOf(el)
    const live = doc.createTextNode(from)
    el.replaceChildren(live)
    const field = Object.assign(doc.createElement("textarea"), { className: "mv-field" })
    field.value = from
    field.rows = 1
    field.spellcheck = false
    field.setAttribute("aria-label", `Text of ${nameOf(el)}`)
    const place = () => {
      const style = getComputedStyle(el),
        box = el.getBoundingClientRect()
      const range = doc.createRange()
      range.selectNodeContents(el)
      const words = range.getBoundingClientRect()
      const pad = (side: string) =>
        parseFloat(style.getPropertyValue(`padding-${side}`)) +
        parseFloat(style.getPropertyValue(`border-${side}-width`))
      const inner = { left: box.left + pad("left"), right: box.right - pad("right") }
      const lines = Math.round(words.height / (parseFloat(style.lineHeight) || words.height || 1))
      const wraps = lines > 1
      const left = wraps || !words.width ? inner.left : words.left,
        top = words.height ? words.top : box.top + pad("top")
      for (const name of [
        "font",
        "letter-spacing",
        "word-spacing",
        "text-transform",
        "text-indent",
        "line-height",
        "direction",
      ])
        field.style.setProperty(name, style.getPropertyValue(name))
      field.style.cssText += `;left:${left}px;top:${top}px;width:${wraps || !words.width ? inner.right - inner.left : words.width + 2}px;height:${Math.max(words.height, parseFloat(style.fontSize) * 1.2)}px;caret-color:${style.color};text-align:${wraps ? style.textAlign : "left"};white-space:${wraps ? "pre-wrap" : "pre"}`
    }
    const finish = (keep: boolean) => {
      if (editing?.el !== el) return
      editing = null
      field.remove()
      const to = one(field.value, 2000)
      if (!keep || !to || to === from) el.replaceChildren(...before)
      else {
        const after = doc.createTextNode(to)
        el.replaceChildren(after)
        commit({ el, kind: "text", undo: () => el.replaceChildren(...before), redo: () => el.replaceChildren(after) })
        env.say?.("Text changed")
      }
      redraw()
    }
    field.addEventListener("input", () => {
      live.data = field.value.replace(/\n/g, " ")
      place()
      redraw()
    })
    field.addEventListener("keydown", (e) => {
      e.stopPropagation()
      if (e.key === "Enter" || e.key === "Escape") {
        e.preventDefault()
        finish(e.key === "Enter")
      }
    })
    field.addEventListener("blur", () => finish(true))
    editing = { el, finish }
    root.append(field)
    place()
    field.focus()
    field.select()
    redraw()
  }

  function drawBox(className: string, left: number, top: number, width: number, height: number) {
    const el = make("div", className)
    el.style.cssText = `left:${left}px;top:${top}px;width:${Math.max(0, width)}px;height:${Math.max(0, height)}px`
    fx.append(el)
    return el
  }
  function drawTag(text: string, x: number, y: number) {
    const el = make("div", "mv-tag")
    el.textContent = text
    fx.append(el)
    el.style.left = `${Math.max(2, Math.min(innerWidth - el.offsetWidth - 2, x))}px`
    el.style.top = `${Math.max(2, Math.min(innerHeight - el.offsetHeight - 2, y))}px`
  }
  const outline = (el: Element, className: string) => {
    const r = el.getBoundingClientRect()
    drawBox(className, r.left, r.top, r.width, r.height)
    return r
  }
  function draw() {
    frame = 0
    fx.replaceChildren()
    if (hovered && !hovered.isConnected) hovered = null
    if (selected && (!selected.isConnected || removed.has(selected))) selected = null
    bar.hidden = !selected || !!drag || !!editing
    if (!active) return
    if (editing) return void outline(editing.el, "mv-editing")
    if (drag) {
      drawBox("mv-origin", drag.origin.x - scrollX, drag.origin.y - scrollY, drag.origin.w, drag.origin.h)
      if (drag.free) {
        const r = drag.el.getBoundingClientRect()
        const total = shifts.get(drag.el)
        const dx = (total?.dx ?? 0) + drag.dx,
          dy = (total?.dy ?? 0) + drag.dy
        for (const guide of drag.guides) {
          const upright = /^(left|center|right)$/.test(guide.edge)
          outline(guide.to, "mv-snap")
          if (upright)
            drawBox("mv-guide", guide.at - scrollX, guide.from - scrollY - 8, 1, guide.till - guide.from + 16)
          else drawBox("mv-guide", guide.from - scrollX - 8, guide.at - scrollY, guide.till - guide.from + 16, 1)
        }
        drawTag(`${dx < 0 ? "←" : "→"} ${Math.abs(dx)}  ${dy < 0 ? "↑" : "↓"} ${Math.abs(dy)}`, r.left, r.bottom + 6)
      } else if (drag.slot) {
        const { line, parent } = drag.slot
        if (parent !== drag.el.parentElement) {
          const r = outline(parent, "mv-into")
          drawTag(`into ${nameOf(parent)}`, r.left, r.top - 22)
        }
        drawBox("mv-line", line.x, line.y, line.w, line.h)
      }
      return
    }
    if (hovered && hovered !== selected) {
      const r = outline(hovered, "mv-hover")
      drawTag(nameOf(hovered), r.left, r.top - 20 < 2 ? r.top + 2 : r.top - 20)
    }
    if (settling) redraw()
    if (!selected) return
    const r = outline(selected, "mv-sel")
    const parent = selected.parentElement
    const kids = parent ? flowChildren(parent) : [],
      at = kids.indexOf(selected)
    const across =
      kids.length > 1 && Math.abs(kids[0]!.getBoundingClientRect().top - kids[1]!.getBoundingClientRect().top) < 4
    bar.dataset.axis = across ? "x" : "y"
    bar.querySelector(".mv-name")!.textContent = nameOf(selected)
    const able: Record<string, boolean> = {
      parent: movable(parent),
      earlier: at > 0,
      later: at > -1 && at < kids.length - 1,
      text: editable(selected),
      remove: true,
    }
    for (const button of bar.querySelectorAll("button")) button.disabled = !able[button.dataset.do!]
    const top = r.top - bar.offsetHeight - 8 > 4 ? r.top - bar.offsetHeight - 8 : r.bottom + 8
    bar.style.left = `${Math.max(4, Math.min(innerWidth - bar.offsetWidth - 4, r.left))}px`
    bar.style.top = `${Math.max(4, Math.min(innerHeight - bar.offsetHeight - 4, top))}px`
  }
  const redraw = () => {
    if (!frame) frame = requestAnimationFrame(draw)
  }
  function changed() {
    redraw()
    env.onChange?.({ rev, undo: done.length > 0, redo: undone.length > 0, selected: selected && nameOf(selected) })
  }
  function select(el: Element | null) {
    editing?.finish(true)
    selected = el
    el?.scrollIntoView({ block: "nearest", inline: "nearest" })
    changed()
  }

  function beginDrag(el: Element, forced: boolean, x: number, y: number) {
    const style = styleOf(el)
    const kept = ["translate", "transition", "pointer-events", "z-index", "position", "opacity", "will-change"].map(
      (name) => [name, style.getPropertyValue(name), style.getPropertyPriority(name)] as const,
    )
    const base = translateOf(el)
    const rect = el.getBoundingClientRect()
    const origin = { x: rect.left + scrollX, y: rect.top + scrollY, w: rect.width, h: rect.height }
    style.setProperty("transition", "none", "important")
    style.setProperty("pointer-events", "none", "important")
    style.setProperty("will-change", "translate")
    if (getComputedStyle(el).position === "static") style.setProperty("position", "relative")
    style.setProperty("z-index", "2147483000")
    selected = el
    hovered = null
    surface.dataset.drag = ""
    drag = {
      el,
      free: forced,
      forced,
      deep: false,
      origin,
      opacity: style.getPropertyValue("opacity"),
      guides: [],
      base,
      startX: x + scrollX,
      startY: y + scrollY,
      x,
      y,
      dx: 0,
      dy: 0,
      slot: null,
      restore: () => {
        for (const [name, value, priority] of kept) {
          if (name === "transition") continue
          if (value) style.setProperty(name, value, priority)
          else style.removeProperty(name)
        }
        el.getBoundingClientRect()
        const [, value, priority] = kept[1]!
        if (value) style.setProperty("transition", value, priority)
        else style.removeProperty("transition")
      },
    }
    scroller = requestAnimationFrame(autoScroll)
  }
  function updateDrag(x: number, y: number) {
    if (!drag) return
    drag.x = x
    drag.y = y
    drag.dx = Math.round(x + scrollX - drag.startX)
    drag.dy = Math.round(y + scrollY - drag.startY)
    drag.slot = drag.forced ? null : reorders(slotAt(x, y, drag.el, drag.deep), drag.el)
    drag.free = !drag.slot
    drag.guides = []
    if (drag.free) {
      const { origin } = drag
      if (Math.abs(drag.dx) <= SNAP) drag.dx = 0
      if (Math.abs(drag.dy) <= SNAP) drag.dy = 0
      const snap = snapTo(drag.el, { ...origin, x: origin.x + drag.dx, y: origin.y + drag.dy }, x, y)
      if (drag.dx && snap.x) drag.dx += Math.round(snap.x.by)
      if (drag.dy && snap.y) drag.dy += Math.round(snap.y.by)
      drag.guides = [drag.dx ? snap.x : null, drag.dy ? snap.y : null].flatMap((guide) => (guide ? [guide] : []))
    }
    const style = styleOf(drag.el)
    style.translate = `${drag.base[0] + drag.dx}px ${drag.base[1] + drag.dy}px`
    if (drag.free) style.setProperty("opacity", drag.opacity)
    else style.setProperty("opacity", "0.88")
    redraw()
  }
  function autoScroll() {
    if (!drag) return
    const EDGE = 56
    const speed = (near: number) => Math.ceil((Math.min(EDGE, near) / EDGE) * 16)
    const by =
      drag.y < EDGE ? -speed(EDGE - drag.y) : drag.y > innerHeight - EDGE ? speed(drag.y - (innerHeight - EDGE)) : 0
    if (by) {
      const was = scrollY
      scrollBy(0, by)
      if (scrollY !== was) updateDrag(drag.x, drag.y)
    }
    scroller = requestAnimationFrame(autoScroll)
  }
  function endDrag(keep: boolean) {
    if (!drag) return
    const { el, free, slot, dx, dy, guides, restore } = drag
    cancelAnimationFrame(scroller)
    const left = el.getBoundingClientRect()
    const holder = el.parentElement?.getBoundingClientRect()
    const cx = left.left + left.width / 2,
      cy = left.top + left.height / 2
    const out = !!holder && (cx < holder.left || cx > holder.right || cy < holder.top || cy > holder.bottom)
    const over = keep && free && out ? pick(cx, cy, el) : null
    drag = null
    delete surface.dataset.drag
    restore()
    if (keep && free) shiftBy(el, dx, dy, { aligned: guides, over })
    else if (keep && slot) moveTo(el, slot, true, left)
    else settle(new Map([[el, left]]))
    changed()
  }

  const within = (el: Element, x: number, y: number) => {
    const r = el.getBoundingClientRect()
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
  }
  surface.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || busy) return
    if (editing) return editing.finish(true)
    const under = pick(e.clientX, e.clientY)
    const el = selected && within(selected, e.clientX, e.clientY) ? selected : under
    press = { x: e.clientX, y: e.clientY, el, under, alt: e.altKey, mouse: e.pointerType !== "touch" }
    if (press.mouse) surface.setPointerCapture(e.pointerId)
  })
  surface.addEventListener("pointermove", (e) => {
    if (drag) {
      drag.deep = e.metaKey || e.ctrlKey
      drag.forced = e.altKey || outOfFlow(drag.el)
      return updateDrag(e.clientX, e.clientY)
    }
    if (press?.el && press.mouse && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) {
      beginDrag(press.el, press.alt || outOfFlow(press.el), press.x, press.y)
      return updateDrag(e.clientX, e.clientY)
    }
    if (press) return
    const over = pick(e.clientX, e.clientY)
    if (over !== hovered) {
      hovered = over
      redraw()
    }
  })
  surface.addEventListener("pointerup", (e) => {
    const was = press
    press = null
    if (drag) return endDrag(true)
    if (!was) return
    const again = was.under && lastClick.el === was.under && e.timeStamp - lastClick.at < 400
    lastClick = { el: was.under, at: e.timeStamp }
    if (again && was.under && editable(was.under)) return editText(was.under)
    select(was.under)
  })
  surface.addEventListener("pointercancel", () => {
    press = null
    endDrag(false)
  })
  surface.addEventListener("pointerleave", () => {
    if (press || drag) return
    hovered = null
    redraw()
  })

  const child = (el: Element) => Array.from(el.children).find((kid) => env.isPage(kid) && shown(kid)) ?? null
  function sibling(el: Element, by: -1 | 1) {
    const kids = el.parentElement
      ? Array.from(el.parentElement.children).filter((kid) => env.isPage(kid) && shown(kid))
      : []
    return kids[(kids.indexOf(el) + by + kids.length) % kids.length] ?? null
  }
  const acts: Record<string, (el: Element) => void> = {
    parent: (el) => movable(el.parentElement) && select(el.parentElement),
    earlier: (el) => step(el, -1),
    later: (el) => step(el, 1),
    text: (el) => editText(el),
    remove: (el) => remove(el),
  }
  bar.addEventListener("click", (e) => {
    const name = e.target instanceof Element ? e.target.closest("button")?.dataset.do : undefined
    if (name && selected) acts[name]!(selected)
  })
  function onKey(e: KeyboardEvent) {
    const from = e.composedPath()[0]
    if (busy) return
    if (from instanceof HTMLElement && (from.isContentEditable || /^(input|textarea|select)$/i.test(from.tagName)))
      return
    const onButton = from instanceof HTMLElement && from.tagName === "BUTTON"
    const mod = e.metaKey || e.ctrlKey
    let used = true
    if (e.key === "Escape") {
      if (drag) endDrag(false)
      else if (selected) select(null)
      else env.onLeave?.()
    } else if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) undo()
    else if (mod && /^[yz]$/i.test(e.key)) redo()
    else if (mod || !selected || drag) used = false
    else if (e.key.startsWith("Arrow")) {
      const dx = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0
      const dy = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0
      const by = e.shiftKey ? 10 : 1
      if (e.altKey || outOfFlow(selected)) shiftBy(selected, dx * by, dy * by)
      else step(selected, dx + dy < 0 ? -1 : 1)
    } else if (e.key === "Enter" && !onButton) {
      if (e.shiftKey) acts.parent!(selected)
      else if (editable(selected)) editText(selected)
      else if (child(selected)) select(child(selected))
    } else if (e.key === "Tab") select(sibling(selected, e.shiftKey ? -1 : 1))
    else if (e.key === "Backspace" || e.key === "Delete") remove(selected)
    else used = false
    if (!used) return
    e.preventDefault()
    e.stopPropagation()
  }

  function undo() {
    const op = done.pop()
    if (!op) return
    op.undo()
    undone.push(op)
    rev++
    changed()
  }
  function redo() {
    const op = undone.pop()
    if (!op) return
    op.redo()
    done.push(op)
    rev++
    changed()
  }
  const touched = () => Array.from(new Set(done.map((op) => op.el)))
  function layoutOf(parent: Element) {
    const style = getComputedStyle(parent)
    if (style.display.includes("flex"))
      return `flex ${style.flexDirection.replace("-", " ")}${style.flexWrap === "nowrap" ? "" : ", wraps"}`
    if (style.display.includes("grid"))
      return `grid, ${style.gridTemplateColumns.split(" ").filter(Boolean).length} columns`
    return style.display.startsWith("table") ? "table" : "block"
  }
  function placeOf(el: Element) {
    const parent = el.parentElement!
    const kids = Array.from(parent.children).filter((kid) => env.isPage(kid) && !removed.has(kid))
    const at = kids.indexOf(el)
    return {
      parent,
      kids,
      index: at + 1,
      of: kids.length,
      after: kids[at - 1],
      before: kids[at + 1],
      layout: layoutOf(parent),
    }
  }
  const pageBox = (el: Element) => {
    const r = el.getBoundingClientRect()
    return {
      x: Math.round(r.left + scrollX),
      y: Math.round(r.top + scrollY),
      w: Math.round(r.width),
      h: Math.round(r.height),
    }
  }
  function changes(): MoveEntry[] {
    editing?.finish(true)
    const els = touched()
    if (!els.length) return []
    land()
    const at = { x: scrollX, y: scrollY }
    const now = new Map(
      els.map((el) => [
        el,
        {
          place: placeOf(el),
          box: pageBox(el),
          text: textOf(el),
          gone: removed.has(el),
          dx: shifts.get(el)?.dx ?? 0,
          dy: shifts.get(el)?.dy ?? 0,
          aligned: shifts.get(el)?.aligned ?? [],
          over: shifts.get(el)?.over ?? null,
        },
      ]),
    )
    for (const op of done.toReversed()) op.undo()
    const names = new Map<Element, MoveRef>()
    const ref = (el: Element) =>
      names.get(el) ?? names.set(el, { selector: one(env.pathOf(el), 2000), label: one(env.labelOf(el), 200) }).get(el)!
    const where = (place: ReturnType<typeof placeOf>): MovePlace => ({
      parent: ref(place.parent),
      index: place.index,
      of: place.of,
      ...(place.after ? { after: ref(place.after) } : {}),
      ...(place.before ? { before: ref(place.before) } : {}),
      layout: place.layout,
    })
    const entries = els.flatMap((el): MoveEntry[] => {
      const was = { place: placeOf(el), box: pageBox(el), text: textOf(el) }
      const is = now.get(el)!
      const did = (kind: Op["kind"]) => done.some((op) => op.el === el && op.kind === kind)
      const moved =
        did("move") &&
        !is.gone &&
        (was.place.parent !== is.place.parent ||
          was.place.before !== is.place.before ||
          was.place.after !== is.place.after)
      const classes =
        typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 8) : []
      const attrs = HINTS.flatMap((name): [string, string][] => {
        const value = el.getAttribute(name)
        return value ? [[name, one(value, 160)]] : []
      }).slice(0, 6)
      const change: MoveChange = {
        target: {
          ...ref(el),
          tag: el.tagName.toLowerCase(),
          ...(el.id ? { id: one(el.id, 120) } : {}),
          ...(classes.length ? { classes: classes.map((name) => name.slice(0, 64)) } : {}),
          ...(attrs.length ? { attrs } : {}),
          ...(was.text ? { text: was.text.slice(0, 200) } : {}),
        },
        ...(moved
          ? {
              move: {
                from: where(was.place),
                to: where(is.place),
                order: is.place.kids.slice(0, 12).map((kid) => ref(kid).label),
              },
            }
          : {}),
        ...(is.dx || is.dy
          ? {
              shift: {
                dx: is.dx,
                dy: is.dy,
                ...(is.aligned.length
                  ? {
                      aligned: is.aligned.map(({ edge, toEdge, to }) => ({
                        edge,
                        toEdge,
                        to: ref(to),
                        ...(to === is.place.parent ? { holder: true as const } : {}),
                      })),
                    }
                  : {}),
                ...(is.over ? { over: ref(is.over) } : {}),
              },
            }
          : {}),
        ...(was.text !== is.text && did("text") ? { text: { from: was.text, to: is.text } } : {}),
        ...(is.gone ? { removed: true as const } : {}),
        box: { before: was.box, ...(is.gone ? {} : { after: is.box }) },
        viewport: { w: innerWidth, h: innerHeight },
      }
      return change.move || change.shift || change.text || change.removed ? [{ change, element: el }] : []
    })
    for (const op of done) op.redo()
    scrollTo(at.x, at.y)
    return entries
  }
  async function published<T>(read: () => Promise<T>) {
    editing?.finish(true)
    land()
    const at = { x: scrollX, y: scrollY }
    busy = true
    for (const op of done.toReversed()) op.undo()
    try {
      return await read()
    } finally {
      for (const op of done) op.redo()
      busy = false
      scrollTo(at.x, at.y)
    }
  }
  function revert(el: Element) {
    for (const op of done.toReversed()) op.undo()
    const rest = done.filter((op) => op.el !== el)
    done.length = undone.length = 0
    for (const op of rest) {
      op.redo()
      done.push(op)
    }
    rev++
    changed()
  }
  function reset() {
    editing?.finish(false)
    for (const op of done.toReversed()) op.undo()
    done.length = undone.length = 0
    selected = hovered = null
    rev++
    changed()
  }

  const onScroll = () => redraw()
  function start() {
    if (active) return
    active = true
    env.layer.append(root)
    addEventListener("keydown", onKey, true)
    addEventListener("scroll", onScroll, true)
    addEventListener("resize", onScroll)
    changed()
  }
  function stop() {
    if (!active) return
    editing?.finish(true)
    endDrag(false)
    active = false
    press = hovered = selected = null
    removeEventListener("keydown", onKey, true)
    removeEventListener("scroll", onScroll, true)
    removeEventListener("resize", onScroll)
    root.remove()
    changed()
  }

  return { start, stop, undo, redo, reset, revert, select, changes, published }
}

export const MOVE_CSS =
  ".mv{position:fixed;inset:0;pointer-events:none;font:500 11px/16px ui-sans-serif,system-ui,sans-serif;-webkit-font-smoothing:antialiased}" +
  ".mv-surface{position:fixed;inset:0;pointer-events:auto;cursor:default;user-select:none;touch-action:pan-x pan-y pinch-zoom}.mv-surface[data-drag]{cursor:grabbing;touch-action:none}" +
  ".mv-fx>*{position:fixed;box-sizing:border-box;pointer-events:none}" +
  ".mv-hover{outline:1.5px solid var(--hi);outline-offset:-.75px}.mv-sel{outline:2px solid var(--hi);outline-offset:-1px}.mv-editing{outline:2px solid var(--hi);outline-offset:3px;border-radius:2px}" +
  ".mv-origin{border:1.5px dashed color-mix(in oklab,var(--hi) 70%,transparent);border-radius:3px;background:color-mix(in oklab,var(--hi) 7%,transparent)}" +
  ".mv-into{outline:1.5px dashed var(--hi);outline-offset:2px;border-radius:3px;background:color-mix(in oklab,var(--hi) 5%,transparent)}" +
  ".mv-line{border-radius:2px;background:var(--hi);box-shadow:0 0 0 1.5px var(--sf)}" +
  ".mv-guide{background:var(--guide,#e5398c)}.mv-snap{outline:1px solid var(--guide,#e5398c);outline-offset:-.5px}" +
  ".mv-tag{padding:2px 5px;border-radius:4px;background:var(--hi-fill);color:#fff;font:500 10px/14px ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums;white-space:pre;max-width:60vw;overflow:hidden;text-overflow:ellipsis}" +
  ".mv-bar{position:fixed;display:flex;align-items:center;gap:1px;padding:3px;border-radius:9px;background:var(--sf);color:var(--ink);box-shadow:var(--float);pointer-events:auto;user-select:none}.mv-bar[hidden]{display:none}" +
  ".mv-bar button{all:unset;position:relative;display:grid;place-items:center;width:28px;height:28px;border-radius:6px;cursor:pointer;transition:scale 150ms ease-out}.mv-bar button::before{content:'';position:absolute;inset:-7px 0}" +
  "@media(hover:hover) and (pointer:fine){.mv-bar button:not(:disabled):hover{background:color-mix(in oklab,var(--ink) 8%,transparent)}}" +
  ".mv-bar button:focus-visible{outline:2px solid var(--hi);outline-offset:-2px}.mv-bar button:not(:disabled):active{scale:.96}.mv-bar button:disabled{opacity:.3;cursor:default}" +
  ".mv-bar svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}.mv-bar[data-axis=x] [data-do=earlier] svg,.mv-bar[data-axis=x] [data-do=later] svg{rotate:-90deg}" +
  ".mv-name{max-width:14rem;padding:0 6px;overflow:hidden;font:500 11px/28px ui-monospace,SFMono-Regular,Menlo,monospace;text-overflow:ellipsis;white-space:nowrap}" +
  ".mv-bar i{width:1px;height:16px;margin:0 3px;background:color-mix(in oklab,var(--ink) 14%,transparent)}" +
  ".mv-field{position:fixed;box-sizing:content-box;margin:0;padding:0;border:0;outline:0;background:none;color:transparent;-webkit-text-fill-color:transparent;resize:none;overflow:hidden;pointer-events:auto}" +
  ".mv-field::selection{background:color-mix(in oklab,var(--hi) 28%,transparent)}" +
  "@media(prefers-reduced-motion:reduce){.mv-bar button{transition:none}}"
