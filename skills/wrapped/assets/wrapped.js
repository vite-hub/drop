// Wrapped engine: renders deck.json against ledger.json as a story of full-screen slides.
// One file so a page filled by hand runs it as is. Sections: util, motifs, motion, layouts, share, engine.
(() => {
'use strict'

// ---------- util ----------
const DATA = JSON.parse(document.getElementById('wrapped-data').textContent || 'null')
if (!DATA) {
  document.getElementById('wrapped-missing').textContent = "The data isn't in the page: paste {\"ledger\", \"deck\", \"brand\", \"logos\"} into <script id=\"wrapped-data\">, or build it with scripts/build.mjs."
  return
}
document.getElementById('wrapped-missing')?.remove()
const shell = document.getElementById('wrapped-shell')
shell?.replaceWith(shell.content)
const LEDGER = DATA.ledger
const DECK = DATA.deck
const BRAND = DATA.brand
const LOGOS = DATA.logos || {}
const YEAR = String(BRAND.year)
BRAND.title ||= `${BRAND.name} Wrapped ${YEAR}`
const DISPLAY = 'Wrapped Display'
// The brand's headline weight and case, which the CSS reads from the same fields.
const WD = BRAND.fonts?.weight || 900
const UP = t => BRAND.case === 'written' ? t : t.toUpperCase()
const MOTIFS = BRAND.motifs !== false
const TEXT = 'Wrapped Text'
const PARAMS = new URLSearchParams(location.search)
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches
const ERRORS = []

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

function reportError (msg) {
  ERRORS.push(msg)
  console.error(`[wrapped] ${msg}`)
}

function fmtNum (v) {
  if (typeof v !== 'number') return String(v)
  return v.toLocaleString('en-US', { maximumFractionDigits: Number.isInteger(v) ? 0 : 2 })
}

// The text a {{id}} renders: the ledger display, else the value formatted.
function statText (id) {
  const s = LEDGER[id]
  if (!s) return null
  if (s.display != null && s.display !== '') return String(s.display)
  if (Array.isArray(s.value)) return s.value.map(x => (x && typeof x === 'object') ? (x.label ?? x.month ?? '') : x).join(' · ')
  return fmtNum(s.value)
}

function missingStat (id) {
  reportError(`unknown stat id "${id}"`)
  return `<span class="stat-error" role="alert">Unknown stat: ${esc(id)}</span>`
}

function statSpan (id, cls = '') {
  const t = statText(id)
  if (t == null) return missingStat(id)
  return `<span data-stat="${esc(id)}"${cls ? ` class="${cls}"` : ''}>${esc(t)}</span>`
}

// Deck text → HTML. {{id}} becomes a stat span, *words* become a highlight block.
function rich (text) {
  if (text == null) return ''
  return esc(text)
    .replace(/\{\{\s*([^}\s]+)\s*\}\}/g, (_, id) => statSpan(id))
    .replace(/\*([^*]+)\*/g, '<mark class="hl">$1</mark>')
    .replace(/\n/g, '<br>')
}

const plain = text => String(text ?? '').replace(/\{\{\s*([^}\s]+)\s*\}\}/g, (_, id) => statText(id) ?? id).replace(/\*/g, '')

// A ledger list as [{ label, value, raw }]. Accepts {label,value}, {month,headline} and strings.
function listItems (id) {
  const s = LEDGER[id]
  if (!s) { reportError(`unknown list id "${id}"`); return [] }
  if (!Array.isArray(s.value)) { reportError(`stat "${id}" is not a list`); return [] }
  return s.value.map(x => {
    if (x && typeof x === 'object') return { label: String(x.label ?? x.month ?? x.name ?? ''), value: x.value ?? x.headline ?? null, raw: x }
    return { label: String(x), value: null, raw: x }
  })
}

const itemSpan = (id, i, v) => `<span data-list="${esc(id)}" data-item="${i}" data-allow-digits>${esc(fmtNum(v))}</span>`
const labelSpan = (id, i, label) => `<span data-stat-label="${esc(id)}" data-item="${i}" data-allow-digits>${esc(label)}</span>`

// Short ledger label: drop the parenthetical tail.
const shortLabel = id => (LEDGER[id]?.label ?? id).replace(/\s*\(.*$/, '').trim()

const stageBox = () => {
  const r = document.getElementById('stage').getBoundingClientRect()
  return { w: r.width, h: r.height }
}

const wait = ms => new Promise(r => setTimeout(r, ms))

// ---------- motifs ----------
// Motifs as SVG strings in stage pixels: the brand mark made huge, thick arcs,
// and signal nodes on dashed tracks. Classes pick theme colours.
// Without a mark, a thick broken ring stands in for it.
const ICON_PATHS = [...(LOGOS.mark || '').matchAll(/ d="([^"]+)"/g)].map(m => m[1])
const MARK_BOX = (() => {
  const v = (LOGOS.mark || '').match(/viewBox="\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/)
  return v ? { x: +v[1], y: +v[2], size: Math.max(+v[3], +v[4]) } : { x: 0, y: 0, size: 100 }
})()
const RING_SVG = '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 14a36 36 0 1 1-36 36" fill="none" stroke="currentColor" stroke-width="22"/></svg>'
const MARK_SVG = LOGOS.mark || RING_SVG

const rad = a => (a - 90) * Math.PI / 180
const polar = (cx, cy, r, a) => [cx + r * Math.cos(rad(a)), cy + r * Math.sin(rad(a))]

function arcPath (cx, cy, r, a0, a1) {
  const [x0, y0] = polar(cx, cy, r, a0)
  const [x1, y1] = polar(cx, cy, r, a1)
  const large = ((a1 - a0) % 360 + 360) % 360 > 180 ? 1 : 0
  return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`
}

const anim = (a, i) => a ? ` data-in="${a}" style="--i:${i ?? 0}"` : ''

// The brand mark, centred on (cx, cy), `size` px across. `cls` is a fill class (f-arc, f-arc2).
function symbol (cx, cy, size, cls, a, i, rot = 0) {
  if (!ICON_PATHS.length) {
    const r = size * 0.36
    const stroke = cls.replace(/^f-/, 's-')
    return `<g${anim(a, i)}><path class="${stroke}" d="${arcPath(cx, cy, r, 20 + rot, 290 + rot)}" fill="none" stroke-width="${(size * 0.2).toFixed(1)}"/></g>`
  }
  const { x, y, size: m } = MARK_BOX
  const k = size / m
  return `<g transform="translate(${(cx - size / 2).toFixed(1)} ${(cy - size / 2).toFixed(1)}) scale(${k.toFixed(4)}) translate(${-x} ${-y})"><g class="${cls}"${anim(a, i)}><g transform="rotate(${rot} ${x + m / 2} ${y + m / 2})">${ICON_PATHS.map(d => `<path d="${d}"/>`).join('')}</g></g></g>`
}

// A thick arc with round caps, like one stroke of the symbol.
function arc (cx, cy, r, a0, a1, width, cls, a, i) {
  return `<g${anim(a, i)}><path class="${cls}" d="${arcPath(cx, cy, r, a0, a1)}" fill="none" stroke-width="${width.toFixed(1)}" stroke-linecap="round"/></g>`
}

// A dashed track with a signal node at angle `at`.
function track (cx, cy, r, a0, a1, at, nodeR, a, i) {
  const [nx, ny] = polar(cx, cy, r, at)
  return `<g${anim(a, i)}><path class="m-track" d="${arcPath(cx, cy, r, a0, a1)}" fill="none"/>${node(nx, ny, nodeR)}</g>`
}

function node (x, y, r, a, i) {
  return `<g${anim(a, i)}><circle class="m-halo" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r * 2.1).toFixed(1)}"/><circle class="m-node" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}"/></g>`
}

function rect (x, y, w, h, cls, a, i) {
  return `<rect class="${cls}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"${anim(a, i)}/>`
}

const svgWrap = (w, h, inner) => `<svg class="deco" data-deco aria-hidden="true" focusable="false" viewBox="0 0 ${w.toFixed(1)} ${h.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}">${inner}</svg>`

// ---------- motion ----------
// Modelled on loadsheet's Wrapped (packages/ui/src/lib/wrapped/story.ts). Every slide has a lead, the one
// block it is built around (leads, below). Going to another slide, the old lead's words clear (LEAD_AT), then
// the block flies and reshapes into the new slide's lead (700 ms, EZ) while the new slide opens as a
// rectangle from where the block started. Meanwhile the new slide's other blocks open from their centre or an
// edge (30 ms apart), and words wipe in behind a short rise in the move's decelerating tail (T_SET), one line
// 70 ms after another, labels in a quick run after them. The old slide's words wipe out to the right (220 ms,
// T_OUT) and its blocks fold to their centre.
// Transform, opacity, colour and clip-path only. Elements opt in with data-in="<kind>", staggered by --i.
const EZ = 'cubic-bezier(.7,0,.2,1)' // the move
const EZ_RE = 'cubic-bezier(.2,.62,.25,1)' // a retarget: leaves with velocity, no dead stop
const EZ_RISE = 'cubic-bezier(.5,0,.12,1)' // a column climbing from the floor
const T_SET = 'cubic-bezier(.2,.75,.2,1)' // words arriving during a move
const T_OUT = 'cubic-bezier(.7,0,.84,0)'
const T_IN = 'cubic-bezier(.16,1,.3,1)'
const LEAD_AT = 120 // the old lead's words clear before it flies
const MOVE = 700
const BLOCK_AT = 210 // LEAD_AT + 90
const TEXT_AT = 414 // LEAD_AT + .42 × MOVE
const SWAP_AT = 470 // the chrome turns to the new theme
const RETARGET = { at: 0, ms: 520, ease: EZ_RE, text: 160, swap: 200 } // a press mid-flight
const STEP = 70 // words
const STAG = 30 // blocks

const OPEN = 'inset(-25% -8% -35% -8%)'
const SHUT_L = 'inset(-25% 108% -35% -8%)'
const SHUT_R = 'inset(-25% -8% -35% 108%)'
const SHUT_B = 'inset(135% -8% -35% -8%)'

let RISE = 16 // px, scaled to the stage
const setRise = (w, h) => { RISE = Math.max(10, 16 * Math.min(w / 1440, h / 900) * (w < h ? 2 : 1)) }

// role: 'text' lands on the word clock, 'label' in the quick run after it, 'block' on the block clock.
const KINDS = {
  rise: { role: 'text', d: 520, e: T_SET, k: () => [{ clipPath: SHUT_L, transform: `translateY(${RISE}px)` }, { clipPath: OPEN, transform: 'translateY(0)' }] },
  // a number climbs out of its own floor
  num: { role: 'text', d: 640, e: T_SET, k: () => [{ clipPath: SHUT_B, transform: `translateY(${RISE}px)` }, { clipPath: OPEN, transform: 'translateY(0)' }] },
  'wipe-r': { role: 'label', d: 420, e: T_SET, k: () => [{ clipPath: SHUT_L }, { clipPath: OPEN }] },
  'wipe-l': { role: 'label', d: 420, e: T_SET, k: () => [{ clipPath: SHUT_R }, { clipPath: OPEN }] },
  block: { role: 'block', d: 700, e: EZ, k: () => [{ clipPath: 'inset(50% 50% 50% 50%)' }, { clipPath: 'inset(0% 0% 0% 0%)' }] },
  'block-r': { role: 'block', d: 700, e: EZ, k: () => [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)' }] },
  'block-l': { role: 'block', d: 700, e: EZ, k: () => [{ clipPath: 'inset(0 0 0 100%)' }, { clipPath: 'inset(0 0 0 0%)' }] },
  'wipe-u': { role: 'block', d: 700, e: EZ, k: () => [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0% 0 0 0)' }] },
  'wipe-d': { role: 'block', d: 700, e: EZ, k: () => [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0% 0)' }] },
  // a track that runs down a tall slide and across a wide one
  flow: { role: 'block', d: 700, e: EZ, k: () => isWide() ? [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)' }] : [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0% 0)' }] },
  'grow-y': { role: 'block', d: 700, e: EZ_RISE, k: () => [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }] },
  'grow-x': { role: 'block', d: 700, e: EZ, k: () => [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }] },
  pop: { role: 'label', d: 520, e: T_SET, k: () => [{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(72% at 50% 50%)' }] },
  // the deco rings: turn into place while they open
  spin: { role: 'block', d: 900, e: EZ, k: () => [{ transform: 'rotate(-28deg) scale(.86)', opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'rotate(0) scale(1)', opacity: 1 }] },
  fade: { role: 'label', d: 320, e: 'linear', k: () => [{ opacity: 0 }, { opacity: 1 }] },
}

function entranceDelay (el, kind, base) {
  const i = parseFloat(el.style.getPropertyValue('--i')) || 0
  if (kind.role === 'block') return Math.min(BLOCK_AT, base) + i * STAG
  if (kind.role === 'label') return base + 110 + i * 40
  return base + i * STEP
}

// Runs every entrance in `root`. `textAt` is when the words start (ms from now). `flown` is a lead block
// the flyer brings: it skips its own entrance and its contents arrive as words. Returns { done, end }:
// done resolves when all have finished or were cancelled, end is when the last one does.
function playEntrances (root, run, textAt = TEXT_AT, flown = null) {
  const waits = []
  let end = 0
  const delays = new Map()
  const play = (el, kind, delay) => {
    const a = el.animate(kind.k(), { duration: kind.d, easing: kind.e, delay, fill: 'backwards' })
    end = Math.max(end, delay + kind.d)
    waits.push(a.finished.catch(() => {}))
    run.anims.push(a)
  }
  for (const el of root.querySelectorAll('[data-in]')) {
    const kind = KINDS[el.dataset.in]
    if (!kind) { reportError(`unknown entrance "${el.dataset.in}"`); continue }
    const delay = entranceDelay(el, kind, textAt)
    delays.set(el, delay)
    if (el === flown && kind.role === 'block') {
      for (const c of el.children) {
        if (c.hasAttribute('data-in')) continue
        const k = c.hasAttribute('data-deco') ? KINDS.fade : KINDS.rise
        play(c, k, entranceDelay(el, k, textAt))
      }
      continue
    }
    play(el, kind, delay)
  }
  for (const el of root.querySelectorAll('[data-count]')) {
    const host = el.closest('[data-in]')
    const delay = host ? delays.get(host) : textAt
    waits.push(countUp(el, run, delay))
    end = Math.max(end, delay + COUNT_MS)
  }
  return { done: Promise.all(waits), end }
}

// The old slide's words wipe out to the right; its blocks fold to their centre; its rings fade. Its lead
// keeps its block for the flyer to take over: only the words on it clear, by LEAD_AT.
function playExit (root, anims, lead) {
  const clear = el => anims.push(el.animate([{ color: getComputedStyle(el).color }, { color: 'transparent' }], { duration: LEAD_AT, easing: T_OUT, fill: 'forwards' }))
  if (lead) {
    clear(lead)
    for (const c of lead.children) anims.push(c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: LEAD_AT, easing: T_OUT, fill: 'forwards' }))
  }
  for (const el of root.querySelectorAll('.content [data-in], .deco-host')) {
    if (el.parentElement.closest('[data-in]') || el === lead) continue
    if (lead && el.contains(lead)) { clear(el); continue }
    const kind = KINDS[el.dataset.in]
    const k = !kind ? [{ opacity: 1 }, { opacity: 0 }]
      : kind.role === 'block' ? [{ clipPath: 'inset(0% 0% 0% 0%)', opacity: 1 }, { clipPath: 'inset(50% 50% 50% 50%)', opacity: 0 }]
        : [{ clipPath: OPEN }, { clipPath: SHUT_R }]
    anims.push(el.animate(k, { duration: kind?.role === 'block' ? 360 : 220, easing: T_OUT, fill: 'forwards' }))
  }
}

const COUNT_MS = 1100

// Cubic bezier as a function of x, for the count-up's own clock (loadsheet's solver, shortened).
function bezier (x1, y1, x2, y2) {
  const cx = 3 * x1; const bx = 3 * (x2 - x1) - cx; const ax = 1 - cx - bx
  const cy = 3 * y1; const by = 3 * (y2 - y1) - cy; const ay = 1 - cy - by
  const X = t => ((ax * t + bx) * t + cx) * t
  const Y = t => ((ay * t + by) * t + cy) * t
  return x => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let lo = 0; let hi = 1; let t = x
    for (let k = 0; k < 24; k++) { if (X(t) < x) lo = t; else hi = t; t = (lo + hi) / 2 }
    return Y(t)
  }
}
const COUNT_EZ = bezier(0.16, 1, 0.3, 1)

// Count-up from zero to the ledger display over 1.1 s, keeping its prefix, suffix and grouping.
function countUp (el, run, delay) {
  const final = el.textContent
  // the markup the fitters measure (.g groups), put back as it was so a second visit fits the same number
  const markup = el.innerHTML
  const nums = final.match(/\d[\d,]*(?:\.\d+)?/g)
  if (!nums || nums.length !== 1) return Promise.resolve()
  const raw = nums[0]
  const target = parseFloat(raw.replace(/,/g, ''))
  if (!(target > 0)) return Promise.resolve()
  const decimals = (raw.split('.')[1] || '').length
  const grouped = raw.includes(',')
  const at = final.indexOf(raw)
  const fmt = n => n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouped })
  const show = n => paint(el, final.slice(0, at) + fmt(n) + final.slice(at + raw.length))
  return new Promise(resolve => {
    let over = false
    const finish = () => { if (over) return; over = true; el.innerHTML = markup; resolve() }
    run.finish.push(finish)
    show(0)
    run.timers.push(setTimeout(() => {
      const t0 = performance.now()
      const tick = now => {
        if (over) return
        if (run.cancelled) return finish()
        const p = Math.min(1, (now - t0) / COUNT_MS)
        if (p >= 1) return finish()
        show(target * COUNT_EZ(p))
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    }, delay))
  })
}

// Split heads keep their stacked thousand-groups while counting.
const paint = (el, text) => { if ('split' in el.dataset) el.innerHTML = groupHTML(text); else el.textContent = text }

function cancelRun (run) {
  if (!run) return
  run.cancelled = true
  for (const a of run.anims) a.cancel()
  for (const t of run.timers) clearTimeout(t)
  for (const f of run.finish) f()
}

// ---------- layouts ----------
// Layouts. Each has html(slide) → content markup, and optionally
// fit(el, box, slide) to size type to the stage and deco(slide, box, el) → SVG.
// box = { w, h, pad } in stage pixels.

const ind = i => ` style="--i:${i}"`

const kicker = (s, i = 0) => s.kicker ? `<p class="kicker" data-in="wipe-r"${ind(i)}><i class="dot" aria-hidden="true"></i><span>${rich(s.kicker)}</span></p>` : ''
const bodyLines = (s, i, cls = 'body') => (Array.isArray(s.body) ? s.body : s.body ? [s.body] : [])
  .map((line, k) => `<p class="${cls}" data-in="rise"${ind(i + k)}>${rich(line)}</p>`).join('')
const MOMENT_ARC = '<svg class="moment-arc" data-deco aria-hidden="true" focusable="false" viewBox="0 0 100 100"><circle cx="100" cy="100" r="66" fill="none" stroke-width="24"/></svg>'
const moment = (s, i, a = 'wipe-u') => s.moment ? `<div class="moment" data-in="${a}"${ind(i)}>${MOTIFS ? MOMENT_ARC : ''}<p>${rich(s.moment)}</p></div>` : ''

const groupHTML = head => head.split(',').map((p, k, all) => `<span class="g">${esc(p)}${k < all.length - 1 ? ',' : ''}</span>`).join('<wbr>')

// A ledger number as giant type. Two thousand-groups ("107,085") stack on two lines.
function numHTML (id, { count = true, cls = '', split = true, a = 'num', i = 0 } = {}) {
  const t = statText(id)
  if (t == null) return missingStat(id)
  const m = t.match(/^(\S*\d\S*)(\s+)(.+)$/)
  const head = m ? m[1] : t
  const stack = split && /^\d{2,3},\d{3}$/.test(head)
  const headHTML = stack ? groupHTML(head) : `<span class="g">${esc(head)}</span>`
  const tail = m ? `${esc(m[2])}<span class="t">${esc(m[3])}</span>` : ''
  return `<span class="num ${cls}" data-stat="${esc(id)}"${a ? ` data-in="${a}"${ind(i)}` : ''}><span class="h"${count ? ' data-count' : ''}${stack ? ' data-split' : ''}>${headHTML}</span>${tail}</span>`
}

function fitNum (el, w, h, max = 480) {
  if (!el) return
  el.style.minHeight = ''
  el.style.fontSize = '100px'
  const widest = Math.max(...[...el.querySelectorAll('.g, .t')].map(p => p.getBoundingClientRect().width))
  if (!widest) return
  let s = Math.min(max, (100 * w) / widest * 0.97)
  el.style.fontSize = `${s.toFixed(2)}px`
  const got = el.getBoundingClientRect().height
  if (got > h) { s *= h / got; el.style.fontSize = `${s.toFixed(2)}px` }
  el.style.minHeight = `${el.getBoundingClientRect().height.toFixed(1)}px`
}

// One nowrap line scaled to the width (and optionally height) it may take.
function fitLine (el, w, h = Infinity, max = 480, min = 11) {
  if (!el) return
  el.style.fontSize = '100px'
  const r = el.getBoundingClientRect()
  if (!r.width) return
  const s = Math.max(min, Math.min(max, (100 * w) / r.width * 0.98, (100 * h) / r.height))
  el.style.fontSize = `${s.toFixed(2)}px`
}

// Largest font size (px) at which `el` fits its box, by bisection.
function fitBox (el, w, h, max, min = 11, prop = 'fontSize') {
  if (!el) return
  const fits = () => el.scrollWidth <= w + 1 && el.getBoundingClientRect().height <= h + 0.5 &&
    [...el.querySelectorAll('[data-fitword]')].every(x => x.getBoundingClientRect().width <= w + 1)
  let lo = min; let hi = max
  for (let k = 0; k < 14; k++) {
    const mid = (lo + hi) / 2
    el.style[prop] = `${mid}px`
    if (fits()) lo = mid; else hi = mid
  }
  el.style[prop] = `${lo.toFixed(2)}px`
}

// Free height for a flexible region: its own box once the layout has settled.
const room = el => el ? el.getBoundingClientRect().height : 0

// Splits deck text into word tokens for word-by-word entrances; *a b* stays one highlight run.
function wordsHTML (text, i0, a = 'rise') {
  let hl = false
  return String(text ?? '').split(/\s+/).filter(Boolean).map((tok, k) => {
    const open = tok.startsWith('*')
    const close = tok.endsWith('*') && (tok.length > 1 || !open)
    if (open) hl = true
    const word = rich(tok.replace(/^\*|\*$/g, ''))
    const out = `<span class="w${hl ? ' w-hl' : ''}" data-fitword data-in="${a}"${ind(i0 + k * 0.6)}>${word}</span>`
    if (close) hl = false
    return out
  }).join(' ')
}

const linesOf = (title, lead) => {
  const t = String(title ?? '')
  if (t.includes('\n')) return t.split('\n')
  const words = lead === 'title' ? t.match(/(?:\*[^*\n]+\*|[^\s*]|\*)+/g) || [] : t.split(/\s+/).filter(Boolean)
  return words.length <= 4 ? words : [t]
}

const LAYOUTS = {
  cover: {
    html: s => {
      let lines = linesOf(s.title || YEAR, s.lead)
      // a bare year gets the whole poster: 20 over 26
      const year = lines.length === 1 && lines[0].trim() === YEAR && YEAR.length === 4
      if (year) lines = [lines[0].trim().slice(0, 2), lines[0].trim().slice(2)]
      return `
        <div class="cv-top">${kicker(s, 0)}</div>
        <h1 class="cv-title${year ? ' cv-year' : ''}"${year ? ` aria-label="${esc(YEAR)}" data-allow-digits` : ''}>${lines.map((l, k) => `<span class="sl${k === lines.length - 1 ? ' sl-hl' : ''}" data-in="${k === lines.length - 1 ? 'num' : 'rise'}"${ind(1 + k * 1.4)}>${rich(l)}</span>`).join('')}</h1>
        <div class="cv-foot">${bodyLines(s, 6)}</div>
        ${moment(s, 9)}`
    },
    fit: (el, { w, h, pad, wide }) => {
      const lines = [...el.querySelectorAll('.sl')]
      const title = el.querySelector('.cv-title')
      const avail = room(title)
      const year = title.classList.contains('cv-year')
      const tw = title.clientWidth
      // a wide year sits as 20 and 26 side by side; any other title stacks its lines
      if (wide && year) for (const l of lines) fitLine(l, tw * 0.47, avail / 0.84, h * 0.62)
      else for (const l of lines) fitLine(l, l.classList.contains('sl-hl') ? tw + pad : tw, avail / lines.length / 0.92, wide ? h * 0.22 : year ? h * 0.34 : h * 0.2)
      // short stages: shrink until the title clears the body
      const foot = el.querySelector('.cv-foot')
      for (let k = 0; k < 8; k++) {
        const over = lines.at(-1).getBoundingClientRect().bottom - foot.getBoundingClientRect().top + 12
        if (over <= 0) break
        const f = Math.max(0.6, 1 - over / title.getBoundingClientRect().height)
        for (const l of lines) l.style.fontSize = `${(parseFloat(l.style.fontSize) * f).toFixed(2)}px`
      }
    },
    deco: (s, { w, h, wide }, el) => {
      // wide: the mark rises from the bottom-right corner, behind the year
      if (wide) return symbol(w * 0.9, h * 1.04, h * 1.25, 'f-arc', 'spin', 0, 0) + track(w * 0.9, h * 1.04, h * 0.8, 282, 345, 310, Math.max(7, h * 0.014), 'fade', 5)
      const t = el.querySelector('.cv-title').getBoundingClientRect()
      const top = t.bottom - el.getBoundingClientRect().top
      const S = Math.max(w * 1.25, (h - top) * 1.15)
      const cy = top + S * 0.28 + h * 0.02
      return symbol(w * 0.86, cy, S, 'f-arc', 'spin', 0, 0) +
        track(w * 0.86, cy, S * 0.64, 282, 345, 310, Math.max(7, w * 0.022), 'fade', 5)
    },
  },

  bignum: {
    html: s => `
      <div class="bn-head">${kicker(s, 0)}${s.title ? `<h2 class="title" data-in="rise"${ind(1)}>${rich(s.title)}</h2>` : ''}</div>
      <div class="bn-num">${numHTML(s.stat, { i: 2 })}</div>
      <div class="bn-rest">${s.title ? '' : `<p class="bn-label" data-in="rise"${ind(3)}>${esc(shortLabel(s.stat))}</p>`}${bodyLines(s, 4)}</div>
      ${moment(s, 6)}`,
    fit: (el, { w, h, pad, wide }) => {
      // runs to the right edge of the stage: the number bleeds, the text never clips
      const box = el.querySelector('.bn-num')
      if (wide) fitNum(el.querySelector('.num'), box.clientWidth, room(box) * 0.96, h * 0.8)
      else fitNum(el.querySelector('.num'), w - pad - 2, room(box), h * 0.34)
    },
  },

  stack: {
    html: s => {
      const ids = (s.stats || []).slice(0, 3).map(x => typeof x === 'string' ? { id: x } : x)
      return `
        <div class="st-head">${kicker(s, 0)}${s.title ? `<h2 class="title" data-in="rise"${ind(1)}>${rich(s.title)}</h2>` : ''}</div>
        <div class="st-bands">${ids.map((x, k) => `
          <div class="st-band st-b${k}" data-in="${k % 2 ? 'block-l' : 'block-r'}"${ind(2 + k * 2)}>
            ${numHTML(x.id, { split: false, i: 1 + k })}
            <p class="st-label">${x.label ? rich(x.label) : esc(shortLabel(x.id))}</p>
          </div>`).join('')}</div>
        ${s.moment ? `<p class="st-moment" data-in="rise"${ind(9)}>${rich(s.moment)}</p>` : ''}`
    },
    fit: (el, { h, wide }) => {
      for (const band of el.querySelectorAll('.st-band')) {
        const label = band.querySelector('.st-label')
        const cs = getComputedStyle(band)
        const iw = band.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
        const hh = band.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - (label ? label.getBoundingClientRect().height : 0) - 8
        // .num carries a .12em bottom margin for comma descenders: leave room for it
        fitNum(band.querySelector('.num'), iw, hh * 0.86, wide ? h * 0.3 : 220)
      }
    },
  },

  toplist: {
    html: s => {
      const items = listItems(s.list).slice(0, 5)
      const max = Math.max(...items.map(x => +x.value || 0), 1)
      return `
        <div class="tl-head">${kicker(s, 0)}${s.title ? `<h2 class="title" data-in="rise"${ind(1)}>${rich(s.title)}</h2>` : ''}</div>
        <ol class="tl">${items.map((x, k) => `
          <li class="tl-row">
            <span class="tl-rank" data-in="block"${ind(2 + k * 1.3)} aria-hidden="true"><span data-allow-digits>${k + 1}</span></span>
            <span class="tl-main" data-in="wipe-r"${ind(2.4 + k * 1.3)}>
              <span class="tl-label">${labelSpan(s.list, k, x.label)}</span>
              ${typeof x.value === 'number' ? `<span class="tl-meter"><i data-in="grow-x" style="--i:${3 + k * 1.3};width:${(100 * x.value / max).toFixed(1)}%"></i></span><span class="tl-val">${itemSpan(s.list, k, x.value)}</span>` : ''}
            </span>
          </li>`).join('')}</ol>
        ${moment(s, 10, 'rise')}`
    },
    fit: (el) => {
      for (const l of el.querySelectorAll('.tl-label')) {
        const span = l.firstElementChild
        span.style.fontSize = ''
        // a row stays readable: 20px at least
        fitLine(span, l.parentElement.getBoundingClientRect().width, Infinity, parseFloat(getComputedStyle(l).fontSize), 20)
        // short stages: the label shrinks until label, meter and value fit the row
        const row = l.closest('.tl-row')
        const main = l.parentElement
        for (let k = 0; k < 6; k++) {
          const over = main.scrollHeight - row.getBoundingClientRect().height
          if (over <= 1) break
          const fs = parseFloat(span.style.fontSize)
          const next = Math.max(20, fs - over / 0.9 - 1)
          if (next >= fs) break
          span.style.fontSize = `${next.toFixed(2)}px`
        }
      }
    },
    deco: (s, { w, wide }, el) => {
      if (wide) return ''
      const t = el.querySelector('.tl-head').getBoundingClientRect()
      const o = el.getBoundingClientRect()
      // the ring stays beside the title, clear of the first row
      const cy = Math.max(t.top - o.top + w * 0.26, t.bottom - o.top - w * 0.28)
      return arc(w * 1.04, cy, w * 0.2, 180, 360, w * 0.11, 's-arc', 'spin', 1) +
        node(w * 0.84, cy, Math.max(6, w * 0.02), 'pop', 3)
    },
  },

  bars: {
    html: s => {
      const items = listItems(s.list)
      const vals = items.map(x => +x.value || 0)
      // the peak is the data's own; the columns' scale never divides by zero
      const peak = vals.indexOf(Math.max(...vals))
      const max = vals[peak] > 0 ? vals[peak] : 1
      const every = items.length > 14 ? Math.ceil(items.length / 8) : 1
      const right = peak > (items.length - 1) / 2
      const pct = v => (100 * v / max).toFixed(2)
      return `
        <div class="br-head">${kicker(s, 0)}${s.title ? `<h2 class="title" data-in="rise"${ind(1)}>${rich(s.title)}</h2>` : ''}${bodyLines(s, 2)}</div>
        <div class="br-chart" style="--n:${items.length}">
          <div class="br-plot">
            <div class="br-callout ${right ? 'is-right' : ''}" style="--x:${((peak + (right ? 1 : 0)) / items.length * 100).toFixed(2)}%" data-in="num"${ind(2)}>
              <span class="br-peak">Peak · ${labelSpan(s.list, peak, items[peak]?.label ?? '')}</span>
              <span class="br-num"><span data-list="${esc(s.list)}" data-item="${peak}" data-allow-digits data-count>${esc(fmtNum(vals[peak]))}</span></span>
            </div>
            <i class="br-line" data-in="wipe-r"${ind(3 + items.length * 0.35)}></i>
            <div class="br-cols">${items.map((x, k) => `<span class="br-col${k === peak ? ' is-peak' : ''}" style="height:${pct(vals[k])}%"><i data-in="grow-y"${ind(2 + k * 0.35)}></i></span>`).join('')}</div>
            <i class="br-node" style="--x:${((peak + 0.5) / items.length * 100).toFixed(2)}%" data-in="pop"${ind(5 + items.length * 0.35)}></i>
          </div>
          <div class="br-axis">${items.map((x, k) => `<span>${k % every === 0 ? labelSpan(s.list, k, x.label) : ''}</span>`).join('')}</div>
        </div>`
    },
    fit: (el, { w, h, wide }) => {
      const num = el.querySelector('.br-num')
      if (!num) return
      // the callout lives in the plot's top margin, above the tallest column
      const plot = el.querySelector('.br-plot')
      const peak = el.querySelector('.br-peak').getBoundingClientRect().height
      const room = parseFloat(getComputedStyle(plot).marginTop) - 18 - peak - 8
      fitLine(num, plot.clientWidth * (wide ? 0.5 : 0.6), Math.max(20, room), wide ? h * 0.2 : w * 0.2)
    },
  },

  collage: {
    html: s => {
      const raw = listItems(s.list)
      const vals = raw.map(x => +x.value || 0)
      const max = Math.max(...vals, 1)
      const cells = []
      raw.forEach((x, k) => {
        const weight = vals[k] ? 0.75 + 0.85 * Math.sqrt(vals[k] / max) : [1.3, 0.9, 1.1, 0.8, 1.2][k % 5]
        const text = labelSpan(s.list, k, x.label)
        cells.push(`<span class="cw cw-v${k % 4}" style="--wt:${weight.toFixed(2)}" data-fitword data-in="pop"${ind(1 + k * 0.45)}>${text}</span>`)
        if (k % 6 === 4) cells.push(`<span class="cw cw-sym" aria-hidden="true" data-in="spin"${ind(1 + k * 0.45)}>${MARK_SVG}</span>`)
      })
      return `
        <div class="co-head">${kicker(s, 0)}${s.title ? `<h2 class="title" data-in="rise"${ind(1)}>${rich(s.title)}</h2>` : ''}</div>
        <div class="co-wall-box"><div class="co-wall">${cells.join(' ')}</div></div>
        ${moment(s, 3 + raw.length * 0.45, 'rise')}`
    },
    fit: (el, { w, h, wide }) => {
      const box = el.querySelector('.co-wall-box')
      // a name's glyphs run past its tight line box: keep a margin so the bottom row clears Drop's toolbar
      fitBox(el.querySelector('.co-wall'), box.clientWidth, room(box) * (wide ? 0.92 : 1), wide ? h * 0.12 : w * 0.16, 11, 'fontSize')
    },
  },

  statement: {
    html: s => `
      <div class="sm-top">${kicker(s, 0)}</div>
      <div class="stm-box"><p class="stm">${wordsHTML(s.title, 1)}</p></div>
      <div class="stm-foot">${bodyLines(s, 8)}</div>
      ${moment(s, 10)}`,
    fit: (el, { w, h, wide }) => {
      const box = el.querySelector('.stm-box')
      const cs = getComputedStyle(box)
      fitBox(el.querySelector('.stm'), box.clientWidth, box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom), wide ? h * 0.16 : w * 0.2, 14)
    },
    // a moment block brings its own arc; a free one would run under the body text
    deco: (s, { w, h, wide }) => s.moment ? '' : wide ? arc(w * 1.02, h * 1.04, h * 0.42, 270, 360, h * 0.15, 's-arc', 'spin', 2) : arc(-w * 0.05, h * 1.02, w * 0.42, 0, 120, w * 0.15, 's-arc', 'spin', 2),
  },

  awards: {
    html: s => {
      const items = (s.items || []).slice(0, 6)
      return `
        <div class="aw-head">${kicker(s, 0)}${s.title ? `<h2 class="title" data-in="rise"${ind(1)}>${rich(s.title)}</h2>` : ''}</div>
        <div class="aw-list">${items.map((x, k) => `
          <div class="aw-row aw-b${k % 3}" data-in="${k % 2 ? 'block-l' : 'block-r'}"${ind(2 + k * 1.2)}>
            <p class="aw-award">${rich(x.award)}</p>
            <p class="aw-name" data-in="rise"${ind(1 + k * 0.6)}><span>${rich(x.name)}</span></p>
            ${x.statId ? `<p class="aw-stat">${statSpan(x.statId)}</p>` : ''}
          </div>`).join('')}</div>`
    },
    fit: (el, { w, h, wide }) => {
      const rows = [...el.querySelectorAll('.aw-row')]
      const fitRows = () => rows.forEach(row => {
        const name = row.querySelector('.aw-name span')
        const cs = getComputedStyle(row)
        const iw = row.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
        const other = [...row.children].filter(c => !c.classList.contains('aw-name')).reduce((a, c) => a + c.getBoundingClientRect().height, 0)
        fitLine(name, iw, room(row) - other - 18, wide ? h * 0.09 : w * 0.17, 16)
      })
      el.classList.remove('aw-tight')
      fitRows()
      // short stages: smaller award lines buy the names their height back
      if (rows.some(r => r.scrollHeight > r.clientHeight + 1)) { el.classList.add('aw-tight'); fitRows() }
    },
  },

  timeline: {
    html: s => {
      const items = listItems(s.list)
      return `
        <div class="tm-head">${kicker(s, 0)}${s.title ? `<h2 class="title" data-in="rise"${ind(1)}>${rich(s.title)}</h2>` : ''}</div>
        <div class="tm-box"><ol class="tm">
          <i class="tm-track" data-in="flow"${ind(1.5)} aria-hidden="true"></i>
          ${items.map((x, k) => `<li class="tm-row${k === items.length - 1 ? ' is-last' : ''}">
            <i class="tm-node" data-in="pop"${ind(2 + k * 0.6)} aria-hidden="true"></i>
            <span class="tm-month" data-in="wipe-r"${ind(2 + k * 0.6)}><span data-stat-label="${esc(s.list)}" data-item="${k}"${x.raw?.month == null ? '' : ' data-field="month"'}>${esc(x.raw?.month ?? x.label)}</span></span>
            <span class="tm-text" data-in="wipe-r"${ind(2.3 + k * 0.6)}><span data-stat-label="${esc(s.list)}" data-item="${k}" data-field="headline" data-allow-digits>${esc(x.raw?.headline ?? x.value ?? '')}</span></span>
          </li>`).join('')}
        </ol></div>`
    },
    fit: (el, { w, h, wide }) => {
      const box = el.querySelector('.tm-box')
      // the rows spread down the box (min-height 100%), so a short list takes bigger type, not empty space
      fitBox(el.querySelector('.tm'), box.clientWidth, room(box), wide ? Math.max(17, h * 0.05) : Math.max(17, w * 0.058), 11)
    },
  },

  archetype: {
    html: s => {
      const lines = linesOf(s.title, s.lead)
      return `
        <div class="ar-top">${kicker(s, 0)}</div>
        <div class="ar-stage"></div>
        <h2 class="ar-name">${lines.map((l, k) => `<span class="sl" data-in="${k % 2 ? 'wipe-l' : 'wipe-r'}"${ind(5 + k)}>${rich(l)}</span>`).join('')}</h2>
        <div class="ar-rest">${bodyLines(s, 7)}</div>
        ${moment(s, 9)}`
    },
    fit: (el, { w, h, wide }) => {
      const name = el.querySelector('.ar-name')
      const lines = [...name.querySelectorAll('.sl')]
      for (const l of lines) fitLine(l, name.clientWidth, ((wide ? h * 0.4 : h * 0.26)) / lines.length, wide ? h * 0.18 : w * 0.3)
    },
    deco: (s, { w, h }, el) => {
      const st = el.querySelector('.ar-stage')
      const r = st.getBoundingClientRect(); const o = el.getBoundingClientRect()
      const cx = r.left - o.left + r.width / 2
      const cy = r.top - o.top + r.height / 2
      // everything stays inside the stage box: rings never reach the chrome or the name
      const S = Math.min(r.width * 0.9, r.height * 0.74)
      return arc(cx, cy, S * 0.6, 200, 520, S * 0.05, 's-arc2', 'spin', 1) +
        symbol(cx, cy, S * 0.86, 'f-arc', 'spin', 2) +
        track(cx, cy, S * 0.68, 0, 359.9, 135, Math.max(6, S * 0.024), 'spin', 4)
    },
  },

  summary: {
    html: s => {
      const ids = (s.stats || []).slice(0, 5).map(x => typeof x === 'string' ? { id: x } : x)
      return `
        <div class="su-head">
          <span class="su-logo" data-in="wipe-r"${ind(0)} aria-hidden="true">${LOGOS.logo || `<b>${esc(BRAND.name)}</b>`}</span>
          <h2 class="su-title" data-in="rise"${ind(1)}>${rich(s.title || `Wrapped ${YEAR}`)}</h2>
        </div>
        <div class="su-grid">${ids.map((x, k) => `
          <div class="su-cell su-c${k}" data-in="${k % 2 ? 'block-l' : 'block-r'}"${ind(2 + k)}>
            <p class="su-label">${x.label ? rich(x.label) : esc(shortLabel(x.id))}</p>
            ${numHTML(x.id, { split: false, count: false, a: null, cls: 'su-num' })}
          </div>`).join('')}</div>
        <div class="su-actions" data-in="rise"${ind(8)}>
          <button class="btn btn-solid" type="button" data-action="download">Download PNG</button>
          <button class="btn" type="button" data-action="share" hidden>Share</button>
        </div>`
    },
    fit: (el, { h, wide }) => {
      for (const c of el.querySelectorAll('.su-cell')) {
        const label = c.querySelector('.su-label')
        const cs = getComputedStyle(c)
        const iw = c.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
        const ih = c.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - label.getBoundingClientRect().height - 6
        const lead = c.classList.contains('su-c0')
        fitNum(c.querySelector('.num'), iw, ih, wide ? h * (lead ? 0.16 : 0.09) : lead ? 160 : 72)
      }
    },
  },
}

// ---------- share ----------
// The share card: a 1080×1920 PNG drawn locally on a canvas.
const CARD = { w: 1080, h: 1920, pad: 72 }
const FILE_NAME = `${BRAND.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120) || 'wrapped'}.png`

function cardStats () {
  const summary = DECK.find(s => s.layout === 'summary')
  if (summary?.stats?.length) return summary.stats.map(x => typeof x === 'string' ? { id: x } : x).filter(x => LEDGER[x.id]).slice(0, 5)
  // No summary slide yet: take the deck's headline stats, then its placeholders.
  const ids = []
  for (const s of DECK) for (const id of [s.stat, ...(s.stats || []).map(x => x.id ?? x)]) if (id) ids.push(id)
  for (const m of JSON.stringify(DECK).matchAll(/\{\{\s*([^}\s]+)\s*\}\}/g)) ids.push(m[1])
  return [...new Set(ids)].filter(id => LEDGER[id] && !Array.isArray(LEDGER[id].value) && statText(id).length < 14).slice(0, 5).map(id => ({ id }))
}

function fitFont (g, text, weight, family, maxPx, width) {
  g.font = `${weight} ${maxPx}px "${family}"`
  const m = g.measureText(text).width
  const px = m > width ? Math.floor(maxPx * width / m) : maxPx
  g.font = `${weight} ${px}px "${family}"`
  return px
}

// The logo as an image, painted in `color`, with its aspect ratio.
async function loadLogo (color) {
  if (!LOGOS.logo) return null
  const v = LOGOS.logo.match(/viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/)
  const ratio = v ? +v[1] / +v[2] : 4
  const img = new Image()
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(LOGOS.logo.replace(/currentColor/g, color).replace('<svg ', `<svg width="${Math.round(103 * ratio)}" height="103" `))}`
  await img.decode()
  return { img, ratio }
}

// The card paints with the page's own colours, so it matches whatever :root variables the page carries.
function themeColors () {
  const probe = document.createElement('div')
  probe.dataset.theme = 'primary'
  probe.hidden = true
  document.body.append(probe)
  const css = getComputedStyle(probe)
  const v = name => css.getPropertyValue(name).trim()
  const out = { primary: v('--c-primary'), deep: v('--c-deep'), onPrimary: v('--on-primary'), onDeep: v('--on-deep'), arc: v('--arc') }
  probe.remove()
  return out
}

async function drawCard () {
  await Promise.all([
    document.fonts.load(`${WD} 100px "${DISPLAY}"`),
    document.fonts.load(`700 30px "${TEXT}"`),
  ])
  const { w, h, pad } = CARD
  const C = themeColors()
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const g = c.getContext('2d')
  g.textBaseline = 'alphabetic'

  g.fillStyle = C.primary
  g.fillRect(0, 0, w, h)

  const ink = C.onPrimary
  if (MOTIFS) {
    // the mark, huge and cropped off the top right
    const S = 980
    const ox = w - S * 0.42
    const oy = -S * 0.18
    g.save()
    if (ICON_PATHS.length) {
      const { x, y, size } = MARK_BOX
      g.translate(ox, oy)
      g.scale(S / size, S / size)
      g.translate(-x, -y)
      g.fillStyle = C.arc
      for (const d of ICON_PATHS) g.fill(new Path2D(d))
    } else {
      g.strokeStyle = C.arc
      g.lineWidth = S * 0.2
      g.beginPath()
      g.arc(ox + S / 2, oy + S / 2, S * 0.36, Math.PI * 0.1, Math.PI * 1.6)
      g.stroke()
    }
    g.restore()

    // a signal node on a dashed track
    g.save()
    g.strokeStyle = ink
    g.globalAlpha = 0.55
    g.lineWidth = 4
    g.setLineDash([4, 18])
    g.lineCap = 'round'
    g.beginPath()
    g.arc(ox + S / 2, oy + S / 2, S * 0.62, Math.PI * 0.55, Math.PI * 1.05)
    g.stroke()
    g.restore()
    const na = Math.PI * 0.8
    const nx = ox + S / 2 + Math.cos(na) * S * 0.62
    const ny = oy + S / 2 + Math.sin(na) * S * 0.62
    g.fillStyle = ink
    g.globalAlpha = 0.22
    g.beginPath(); g.arc(nx, ny, 30, 0, Math.PI * 2); g.fill()
    g.globalAlpha = 1
    g.beginPath(); g.arc(nx, ny, 14, 0, Math.PI * 2); g.fill()
  }

  const logo = await loadLogo(ink)
  g.fillStyle = ink
  if (logo) {
    const lh = Math.min(64, 300 / logo.ratio)
    g.drawImage(logo.img, pad, pad + 8, lh * logo.ratio, lh)
  } else {
    g.letterSpacing = '-1px'
    fitFont(g, UP(BRAND.name), WD, DISPLAY, 56, w * 0.5)
    g.fillText(UP(BRAND.name), pad, pad + 56)
  }

  // Wrapped / year, stacked
  g.letterSpacing = '-6px'
  const px = fitFont(g, UP('Wrapped'), WD, DISPLAY, 260, w - pad * 2)
  g.fillText(UP('Wrapped'), pad - 4, 300 + px * 0.72)
  const yearTop = 300 + px * 0.86
  const ypx = Math.round(px * 0.92)
  g.letterSpacing = '-2px'
  g.font = `${WD} ${ypx}px "${DISPLAY}"`
  const yw = g.measureText(YEAR).width
  g.fillRect(pad - 4, yearTop, yw + 40, ypx * 0.86)
  g.fillStyle = C.primary
  g.fillText(YEAR, pad + 14, yearTop + ypx * 0.78)

  // five stats, as hard bands
  const stats = cardStats()
  const top = yearTop + ypx * 0.86 + 64
  const bottom = h - 140
  const rowH = (bottom - top) / Math.max(stats.length, 1)
  stats.forEach((x, k) => {
    const y = top + k * rowH
    const band = k % 2 === 1
    if (band) { g.fillStyle = C.deep; g.fillRect(0, y, w, rowH) }
    g.fillStyle = band ? C.onDeep : ink
    g.letterSpacing = '3px'
    let label = (x.label ? plain(x.label) : shortLabel(x.id)).toUpperCase()
    if (fitFont(g, label, 700, TEXT, 30, w - pad * 2) < 24) {
      g.font = `700 24px "${TEXT}"`
      while (label.length > 4 && g.measureText(label + '…').width > w - pad * 2) label = label.slice(0, -1).trimEnd()
      label += '…'
    }
    g.fillText(label, pad, y + 58)
    g.letterSpacing = '-4px'
    const v = statText(x.id)
    const vpx = fitFont(g, UP(v), WD, DISPLAY, Math.min(170, rowH * 0.62), w - pad * 2)
    g.fillText(UP(v), pad - 4, y + 70 + vpx * 0.86)
  })

  g.letterSpacing = '3px'
  g.fillStyle = ink
  g.font = `700 28px "${TEXT}"`
  g.fillText(`${BRAND.name} Wrapped ${YEAR}`.toUpperCase(), pad, h - 64, BRAND.tagline ? w / 2 - pad : w - pad * 2)
  if (BRAND.tagline) {
    g.textAlign = 'right'
    g.fillText(BRAND.tagline.toUpperCase(), w - pad, h - 64, w / 2 - pad - 16)
  }
  return c
}

async function sharePNG () {
  return (await drawCard()).toDataURL('image/png')
}

async function downloadPNG () {
  const card = await drawCard()
  if (window.parent !== window) {
    const image = await new Promise(resolve => card.toBlob(resolve, 'image/png'))
    if (image && !document.dispatchEvent(new CustomEvent('drop:download-png', {
      cancelable: true, detail: { name: FILE_NAME, image },
    }))) return
  }
  const a = document.createElement('a')
  a.href = card.toDataURL('image/png')
  a.download = FILE_NAME
  document.body.append(a)
  a.click()
  a.remove()
}

async function sharePNGFile () {
  const c = await drawCard()
  const blob = await new Promise(r => c.toBlob(r, 'image/png'))
  const file = new File([blob], FILE_NAME, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: BRAND.title })
  else await downloadPNG()
}

const canShareFiles = () => {
  try { return !!navigator.canShare?.({ files: [new File([''], 'x.png', { type: 'image/png' })] }) } catch { return false }
}

// ---------- engine ----------
// Runtime: renders the deck, picks the stage's shape, navigation, progress and window.wrapped.
// The reader moves the story: nothing advances on its own.
const THEMES = ['primary', 'deep', 'soft', 'ink', 'white', 'paper']
const root = document.documentElement
const stage = document.getElementById('stage')
const host = stage.querySelector('.slides')
const progress = stage.querySelector('.progress')
const navPrev = stage.querySelector('.nav-prev')
const navNext = stage.querySelector('.nav-next')
const DEV = location.protocol === 'file:' || /^(localhost|127\.|\[::1\])/.test(location.hostname) || PARAMS.has('dev')

const errorBox = msg => `<div class="slide-error" role="alert">${esc(msg)}</div>`

// The stage is the whole window. A landscape window gets the wide compositions (data-shape="wide"),
// anything taller the 9:16 ones. CSS and the layouts' fit() read it.
const WIDE_AT = 1.15
const shapeOf = () => innerWidth / Math.max(1, innerHeight) >= WIDE_AT ? 'wide' : 'tall'
root.dataset.shape = shapeOf()
function isWide () { return root.dataset.shape === 'wide' }

function buildSlide (s, i) {
  const el = document.createElement('section')
  el.className = 'slide'
  el.dataset.slide = String(i)
  el.dataset.id = s.id ?? `slide-${i}`
  el.dataset.layout = s.layout
  if (!THEMES.includes(s.theme)) reportError(`slide "${s.id}": unknown theme "${s.theme}"`)
  el.dataset.theme = THEMES.includes(s.theme) ? s.theme : 'primary'
  el.setAttribute('aria-roledescription', 'slide')
  el.setAttribute('aria-label', plain(s.kicker || s.title || s.id))
  const L = LAYOUTS[s.layout]
  let inner
  if (!L) { reportError(`slide "${s.id}": unknown layout "${s.layout}"`); inner = errorBox(`Unknown layout "${s.layout}"`) } else {
    try { inner = L.html(s) } catch (e) { reportError(`slide "${s.id}": ${e.message}`); inner = errorBox(e.message) }
  }
  el.innerHTML = `<div class="deco-host"></div><div class="content">${inner}</div>${s.source ? `<footer class="source">${rich(s.source)}</footer>` : ''}`
  return el
}

const slides = DECK.map(buildSlide)
host.append(...slides)
DECK.forEach((s, i) => { if (i && DECK[i - 1].theme === s.theme) console.warn(`[wrapped] slides ${i - 1} and ${i} share the theme "${s.theme}"`) })

progress.innerHTML = slides.map(() => '<span class="seg"><i></i></span>').join('')
const fills = [...progress.querySelectorAll('.seg i')]

function layoutSlide (el) {
  const s = DECK[+el.dataset.slide]
  const L = LAYOUTS[s.layout]
  if (!L) return
  const { w, h } = stageBox()
  setRise(w, h)
  const box = { w, h, wide: isWide(), pad: parseFloat(getComputedStyle(el.querySelector('.content')).paddingLeft) || w * 0.056 }
  try {
    L.fit?.(el, box, s)
    el.querySelector('.deco-host').innerHTML = L.deco && MOTIFS ? svgWrap(w, h, L.deco(s, box, el)) : ''
  } catch (e) { reportError(`slide "${s.id}" layout: ${e.message}`) }
}

// ---------- leads ----------
// A slide's lead is the block it is built around; it carries into the next slide. The deck's `lead` field
// picks "moment", "title" (the title's *highlight*) or "floor" instead of the layout's own. A slide without
// a lead has a floor: a 2 px line along the bottom of its hero, which a block lands on thin and a slide
// leaving from opens as a slit.
const HERO = '.bn-num .num, .st-bands, .tl, .br-plot, .co-wall, .stm, .aw-list, .tm, .ar-stage, .su-grid, .cv-title'
const TITLE_HL = ':is(.title, .stm, .cv-title, .ar-name, .su-title) :is(mark.hl, .w-hl)'
const area = el => { const r = el.getBoundingClientRect(); return r.width * r.height }
const biggest = els => [...els].sort((a, b) => area(b) - area(a))[0]
const LEADS = {
  cover: el => [el.querySelector('.sl-hl')],
  bignum: el => [el.querySelector('.moment'), el.querySelector('.title mark.hl')],
  stack: el => [el.querySelector('.st-b1')],
  toplist: el => [el.querySelector('.tl-row:first-child .tl-rank')],
  bars: el => [el.querySelector('.br-col.is-peak i')],
  collage: el => [biggest(el.querySelectorAll('.cw-v1, .cw-v2')), el.querySelector('.moment')],
  statement: el => [el.querySelector('.w-hl'), el.querySelector('.moment')],
  awards: el => [el.querySelector('.aw-b1')],
  timeline: el => [el.querySelector('.tm-row.is-last .tm-text > span')],
  archetype: el => [el.querySelector('.ar-name .sl')],
  summary: el => [el.querySelector('.su-c0')],
}
const PICKS = { moment: el => [el.querySelector('.moment')], title: el => el.querySelectorAll(TITLE_HL), floor: () => [] }
const opaque = c => !!c && c !== 'transparent' && !/^rgba\([^)]*,\s*0\)$/.test(c)

function local (r) {
  const o = stage.getBoundingClientRect()
  return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }
}

// { el, rect, color }: the slide's lead, or its floor with el and color null. Rects are in stage pixels.
function leadOf (slide) {
  const s = DECK[+slide.dataset.slide]
  const pick = PICKS[s.lead] || LEADS[s.layout]
  for (const el of pick ? pick(slide) : []) {
    if (!el) continue
    const rect = local(el.getBoundingClientRect())
    const color = getComputedStyle(el).backgroundColor
    if (rect.w >= 1 && rect.h >= 1 && opaque(color)) return { el, rect, color }
  }
  const r = local((slide.querySelector(HERO) || slide.querySelector('.content')).getBoundingClientRect())
  return { el: null, rect: { x: r.x, y: r.y + r.h - 2, w: r.w, h: 2 }, color: null }
}

const unflown = slide => { for (const e of slide.querySelectorAll('[data-flown]')) e.removeAttribute('data-flown') }

// The lead's flight. `next` opens as a rectangle from `from` while a block flies and reshapes from `from`
// into `to`, fading from the old lead's colour to the new one's. Both stay shut until `at`, while the old
// lead's words clear. Returns the window's animation.
function fly (next, from, to, { at, ms, ease }, run) {
  const { w, h } = stageBox()
  const f = at / (at + ms)
  const opts = { duration: at + ms, fill: 'backwards' }
  // a keyframe pair held until `at`, then eased to the end
  const hold = (a, b) => f ? [{ ...a, offset: 0 }, { ...a, offset: f, easing: ease }, { ...b, offset: 1 }] : [{ ...a, offset: 0, easing: ease }, { ...b, offset: 1 }]
  const inset = r => `inset(${r.y.toFixed(1)}px ${(w - r.x - r.w).toFixed(1)}px ${(h - r.y - r.h).toFixed(1)}px ${r.x.toFixed(1)}px)`
  const shut = f ? [{ clipPath: 'inset(50%)', offset: 0 }, { clipPath: 'inset(50%)', offset: f }] : []
  const win = next.animate([...shut, { clipPath: inset(from.rect), offset: f, easing: ease }, { clipPath: 'inset(0px)', offset: 1 }], opts)
  run.anims.push(win)
  if (!from.color && !to.color) return win
  const fl = document.createElement('i')
  fl.className = 'lead-fly'
  fl.setAttribute('aria-hidden', 'true')
  const t = to.rect
  Object.assign(fl.style, { left: `${t.x}px`, top: `${t.y}px`, width: `${t.w}px`, height: `${t.h}px`, background: to.color || 'transparent' })
  if (from.color && from.color !== to.color) {
    const gone = f + 0.45 * (1 - f)
    const start = { backgroundColor: from.color }
    const end = { backgroundColor: to.color || 'transparent' }
    run.anims.push(fl.animate([{ ...start, offset: 0 }, { ...start, offset: f }, { ...end, offset: gone }, { ...end, offset: 1 }], opts))
  }
  next.querySelector('.deco-host').after(fl)
  const r = from.rect
  const start = `translate(${(r.x - t.x).toFixed(1)}px, ${(r.y - t.y).toFixed(1)}px) scale(${(r.w / Math.max(1, t.w)).toFixed(4)}, ${(r.h / Math.max(1, t.h)).toFixed(4)})`
  run.anims.push(fl.animate(hold({ transform: start }, { transform: 'none' }), opts))
  return win
}

let index = -1
let run = null
let flight = null
const exits = new Map() // slide → its running exit animations

function setProgress () {
  fills.forEach((f, k) => {
    f.getAnimations().forEach(a => a.cancel())
    f.style.transform = `scaleX(${k <= index ? 1 : 0})`
  })
  if (!REDUCED) fills[index].animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 420, easing: T_IN })
  progress.setAttribute('aria-valuenow', String(index + 1))
  progress.setAttribute('aria-valuemax', String(slides.length))
  navPrev.disabled = index === 0
  navNext.disabled = index === slides.length - 1
}

const stopExit = el => { for (const a of exits.get(el) || []) a.cancel(); exits.delete(el) }

function go (i) {
  i = Math.max(0, Math.min(slides.length - 1, Math.round(+i) || 0))
  if (i === index) return
  const prev = slides[index]
  const next = slides[i]
  // a press mid-flight retargets it: the next flight starts at once from where the block is, with velocity
  const interrupted = !!run && !run.settled
  const flying = prev?.querySelector('.lead-fly')
  const snap = flying ? { el: null, rect: local(flying.getBoundingClientRect()), color: getComputedStyle(flying).backgroundColor } : null
  cancelRun(run)
  for (const s of slides) {
    s.removeAttribute('data-settled')
    s.querySelector('.lead-fly')?.remove()
    // the half-arrived slide keeps its lead see-through while it leaves: the new flyer covers it
    if (s !== prev || !snap) unflown(s)
    if (s !== prev) { s.classList.remove('is-leaving'); stopExit(s) }
  }
  stopExit(next)
  if (prev) { prev.classList.remove('is-active'); if (!REDUCED) prev.classList.add('is-leaving') }
  index = i
  next.classList.add('is-active')
  next.removeAttribute('aria-hidden')
  for (const s of slides) if (s !== next) s.setAttribute('aria-hidden', 'true')
  layoutSlide(next)
  setProgress()
  if (location.protocol !== 'about:') {
    const url = new URL(location.href)
    url.searchParams.set('slide', String(i))
    history.replaceState(null, '', url)
  }

  const thisRun = run = { anims: [], timers: [], finish: [], cancelled: false, settled: false }
  const settle = () => {
    if (thisRun.cancelled) return
    thisRun.settled = true
    next.querySelector('.lead-fly')?.remove()
    unflown(next)
    next.dataset.settled = 'true'
  }
  flight = null
  if (REDUCED || !prev) stage.dataset.theme = next.dataset.theme
  if (REDUCED) { if (prev) prev.classList.remove('is-leaving'); settle(); return }

  const waits = []
  const t = interrupted ? RETARGET : { at: LEAD_AT, ms: MOVE, ease: EZ, text: TEXT_AT, swap: SWAP_AT }
  let flown = null
  if (prev) {
    const from = snap || leadOf(prev)
    const to = leadOf(next)
    const win = fly(next, from, to, t, thisRun)
    flight = { from: from.rect, to: to.rect, toClass: to.el?.className ?? null, toColor: to.color }
    if (to.el) { to.el.setAttribute('data-flown', ''); flown = to.el }
    const out = []
    playExit(prev, out, snap ? null : from.el)
    exits.set(prev, out)
    const drop = () => { prev.classList.remove('is-leaving'); stopExit(prev); unflown(prev) }
    thisRun.finish.push(drop)
    waits.push(win.finished.then(drop, () => {}))
    thisRun.timers.push(setTimeout(() => { stage.dataset.theme = next.dataset.theme }, t.swap))
    thisRun.finish.push(() => { stage.dataset.theme = next.dataset.theme })
  }
  const { done, end } = playEntrances(next, thisRun, prev ? t.text : 120, flown)
  waits.push(done)
  Promise.all(waits).then(settle)
  // a backstop: whatever a browser drops, the slide settles soon after its last entrance
  thisRun.timers.push(setTimeout(() => {
    for (const f of thisRun.finish) f()
    settle()
  }, Math.max(end, prev ? t.at + t.ms : 0) + 600))
}

const next = () => go(index + 1)
const prev = () => go(index - 1)

// Input. Phone: tap the left or right side, or swipe either way. Desktop: arrow keys, Space, Page
// Up/Down, Home/End, the wheel or trackpad (one slide per gesture), clicks, and the prev/next buttons.
let down = null
stage.addEventListener('pointerdown', e => {
  if (e.target.closest('button, a') || (e.button ?? 0) !== 0) return
  down = { x: e.clientX, y: e.clientY }
})
stage.addEventListener('pointerup', e => {
  if (!down) return
  const dx = e.clientX - down.x
  const dy = e.clientY - down.y
  down = null
  if (Math.hypot(dx, dy) > 40) return (Math.abs(dx) >= Math.abs(dy) ? dx : dy) < 0 ? next() : prev()
  const r = stage.getBoundingClientRect()
  return (e.clientX - r.left) / r.width < 0.3 ? prev() : next()
})
stage.addEventListener('pointercancel', () => { down = null })
stage.addEventListener('contextmenu', e => e.preventDefault())

addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.target.closest?.('button, a') && (e.key === ' ' || e.key === 'Enter')) return
  if (e.key === ' ' && e.shiftKey) { e.preventDefault(); prev() }
  else if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); next() }
  else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); prev() }
  else if (e.key === 'Home') { e.preventDefault(); go(0) }
  else if (e.key === 'End') { e.preventDefault(); go(slides.length - 1) }
})

// Wheel and trackpad: deltas add up until they pass WHEEL_STEP, which moves one slide and locks.
// The lock holds while events keep arriving (a fling's momentum tail) and lifts after WHEEL_QUIET ms
// of silence.
const WHEEL_STEP = 40
const WHEEL_QUIET = 220
let wheelSum = 0
let wheelLast = 0
let wheelLockedAt = 0
addEventListener('wheel', e => {
  e.preventDefault()
  const now = performance.now()
  const d = (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? innerHeight : 1)
  const quiet = now - wheelLast > WHEEL_QUIET
  wheelLast = now
  if (wheelLockedAt) {
    if (!quiet) return
    wheelLockedAt = 0
  }
  if (quiet || Math.sign(d) !== Math.sign(wheelSum)) wheelSum = 0
  wheelSum += d
  if (Math.abs(wheelSum) < WHEEL_STEP) return
  wheelLockedAt = now
  const forward = wheelSum > 0
  wheelSum = 0
  forward ? next() : prev()
}, { passive: false })

navPrev.addEventListener('click', prev)
navNext.addEventListener('click', next)

stage.addEventListener('click', e => {
  const b = e.target.closest('button[data-action]')
  if (!b) return
  e.stopPropagation()
  const act = b.dataset.action === 'share' ? sharePNGFile : downloadPNG
  act().catch(err => { if (err?.name !== 'AbortError') reportError(`share: ${err.message}`) })
})
if (canShareFiles()) for (const b of stage.querySelectorAll('[data-action="share"]')) b.hidden = false

let resizeTimer = 0
addEventListener('resize', () => {
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => {
    root.dataset.shape = shapeOf()
    if (slides[index]) layoutSlide(slides[index])
  }, 80)
})

function showErrors () {
  if (!DEV || !ERRORS.length) return
  const bar = document.createElement('div')
  bar.className = 'dev-errors'
  bar.setAttribute('role', 'alert')
  bar.innerHTML = `<strong>Wrapped errors</strong><ul>${ERRORS.map(m => `<li>${esc(m)}</li>`).join('')}</ul>`
  document.body.append(bar)
}

const ready = (async () => {
  await Promise.all([
    document.fonts.load(`${WD} 100px "${DISPLAY}"`),
    document.fonts.load(`500 16px "${TEXT}"`),
    document.fonts.load(`700 16px "${TEXT}"`),
  ])
  await document.fonts.ready
  const start = parseInt(PARAMS.get('slide') ?? '0', 10)
  go(Number.isFinite(start) ? start : 0)
  showErrors()
  root.dataset.ready = 'true'
})()

window.wrapped = {
  get count () { return slides.length },
  get index () { return index },
  go,
  next,
  prev,
  ready,
  sharePNG,
  errors: ERRORS,
  // the last move's lead rects in stage pixels and destination fill and class, or null
  get flight () { return flight },
  // slide n's lead as the next move would take it: { floor, rect, color, cls }. The slide must be showing.
  lead (n) {
    const l = leadOf(slides[n])
    return { floor: !l.el, rect: l.rect, color: l.color, cls: l.el ? l.el.className || l.el.tagName.toLowerCase() : null }
  },
}
})()
