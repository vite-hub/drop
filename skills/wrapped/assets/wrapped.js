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
// Entrances: transform, opacity and clip-path only, each under 600 ms, staggered
// by --i. Elements opt in with data-in="<kind>".
const SLAM = 'cubic-bezier(0.16, 1, 0.3, 1)'
const SNAP = 'cubic-bezier(0.7, 0, 0.2, 1)'
const STAMP = 'cubic-bezier(0.3, 1.5, 0.5, 1)'

const KINDS = {
  // type rising out of its own baseline mask
  rise: { d: 460, e: SLAM, k: [{ transform: 'translateY(100%)', clipPath: 'inset(-20% -8% 100% -8%)' }, { transform: 'translateY(0)', clipPath: 'inset(-20% -8% -20% -8%)' }] },
  'wipe-r': { d: 280, e: SNAP, k: [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)' }] },
  'wipe-l': { d: 280, e: SNAP, k: [{ clipPath: 'inset(0 0 0 100%)' }, { clipPath: 'inset(0 0 0 0%)' }] },
  'wipe-u': { d: 280, e: SNAP, k: [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0% 0 0 0)' }] },
  'wipe-d': { d: 280, e: SNAP, k: [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0% 0)' }] },
  slam: { d: 340, e: STAMP, k: [{ transform: 'scale(1.35)', opacity: 0 }, { opacity: 1, offset: 0.35 }, { transform: 'scale(1)', opacity: 1 }] },
  pop: { d: 300, e: SLAM, k: [{ transform: 'scale(0.9)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }] },
  'grow-y': { d: 420, e: SLAM, k: [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }] },
  'grow-x': { d: 520, e: SLAM, k: [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }] },
  spin: { d: 560, e: SLAM, k: [{ transform: 'rotate(-75deg) scale(0.92)', opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'rotate(0) scale(1)', opacity: 1 }] },
  'slide-l': { d: 420, e: SLAM, k: [{ transform: 'translateX(-104%)' }, { transform: 'translateX(0)' }] },
  'slide-r': { d: 420, e: SLAM, k: [{ transform: 'translateX(104%)' }, { transform: 'translateX(0)' }] },
  'slide-u': { d: 460, e: SLAM, k: [{ transform: 'translateY(100%)' }, { transform: 'translateY(0)' }] },
  fade: { d: 300, e: 'ease-out', k: [{ opacity: 0 }, { opacity: 1 }] },
}

const STEP = 70 // ms between staggered elements
const BASE = 140 // ms after the slide cut

// Runs every entrance in `root`; resolves when all have finished or were cancelled.
function playEntrances (root, run) {
  const anims = []
  for (const el of root.querySelectorAll('[data-in]')) {
    const kind = KINDS[el.dataset.in]
    if (!kind) { reportError(`unknown entrance "${el.dataset.in}"`); continue }
    const i = parseFloat(el.style.getPropertyValue('--i')) || 0
    const a = el.animate(kind.k, { duration: kind.d, easing: kind.e, delay: BASE + i * STEP, fill: 'backwards' })
    anims.push(a)
    run.anims.push(a)
  }
  const counts = [...root.querySelectorAll('[data-count]')].map(el => countUp(el, run))
  return Promise.all([...anims.map(a => a.finished.catch(() => {})), ...counts])
}

// Stepped count-up from zero to the ledger display, keeping its prefix and suffix.
function countUp (el, run) {
  const final = el.textContent
  const nums = final.match(/\d[\d,]*(?:\.\d+)?/g)
  if (!nums || nums.length !== 1) return Promise.resolve()
  const raw = nums[0]
  const target = parseFloat(raw.replace(/,/g, ''))
  if (!(target > 0)) return Promise.resolve()
  const decimals = (raw.split('.')[1] || '').length
  const grouped = raw.includes(',')
  const at = raw === final ? null : final.indexOf(raw)
  const fmt = n => n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouped })
  const steps = 9
  const delay = BASE + (parseFloat(el.style.getPropertyValue('--i')) || 0) * STEP
  const per = 52
  return new Promise(resolve => {
    let k = 0
    run.finish.push(() => { paint(el, final); resolve() })
    const tick = () => {
      if (run.cancelled) { paint(el, final); return resolve() }
      k++
      if (k >= steps) { paint(el, final); return resolve() }
      const t = 1 - Math.pow(1 - k / steps, 3)
      const n = fmt(target * t)
      paint(el, at == null ? n : final.slice(0, at) + n + final.slice(at + raw.length))
      run.timers.push(setTimeout(tick, per))
    }
    paint(el, at == null ? fmt(0) : final.slice(0, at) + fmt(0) + final.slice(at + raw.length))
    run.timers.push(setTimeout(tick, delay))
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
const moment = (s, i, a = 'wipe-u') => s.moment ? `<div class="moment" data-in="${a}"${ind(i)}>${MOMENT_ARC}<p>${rich(s.moment)}</p></div>` : ''

const groupHTML = head => head.split(',').map((p, k, all) => `<span class="g">${esc(p)}${k < all.length - 1 ? ',' : ''}</span>`).join('<wbr>')

// A ledger number as giant type. Two thousand-groups ("107,085") stack on two lines.
function numHTML (id, { count = true, cls = '', split = true, a = 'rise', i = 0 } = {}) {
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
function fitLine (el, w, h = Infinity, max = 480, min = 10) {
  if (!el) return
  el.style.fontSize = '100px'
  const r = el.getBoundingClientRect()
  if (!r.width) return
  const s = Math.max(min, Math.min(max, (100 * w) / r.width * 0.98, (100 * h) / r.height))
  el.style.fontSize = `${s.toFixed(2)}px`
}

// Largest font size (px) at which `el` fits its box, by bisection.
function fitBox (el, w, h, max, min = 10, prop = 'fontSize') {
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

const linesOf = title => {
  const t = String(title ?? '')
  if (t.includes('\n')) return t.split('\n')
  const words = t.split(/\s+/).filter(Boolean)
  return words.length <= 4 ? words : [t]
}

const LAYOUTS = {
  cover: {
    html: s => {
      let lines = linesOf(s.title || YEAR)
      // a bare year gets the whole poster: 20 over 26
      const year = lines.length === 1 && lines[0].trim() === YEAR && YEAR.length === 4
      if (year) lines = [lines[0].trim().slice(0, 2), lines[0].trim().slice(2)]
      return `
        <div class="cv-top">${kicker(s, 0)}</div>
        <h1 class="cv-title${year ? ' cv-year' : ''}"${year ? ` aria-label="${esc(YEAR)}" data-allow-digits` : ''}>${lines.map((l, k) => `<span class="sl${k === lines.length - 1 ? ' sl-hl' : ''}" data-in="${k === lines.length - 1 ? 'slam' : 'rise'}"${ind(1 + k * 1.4)}>${rich(l)}</span>`).join('')}</h1>
        <div class="cv-foot">${bodyLines(s, 6)}<p class="cv-hint" data-in="fade"${ind(8)}>Tap to start <span aria-hidden="true">→</span></p></div>
        ${moment(s, 9)}`
    },
    fit: (el, { w, h, pad }) => {
      const lines = [...el.querySelectorAll('.sl')]
      const title = el.querySelector('.cv-title')
      const avail = room(title)
      const cap = title.classList.contains('cv-year') ? h * 0.34 : h * 0.2
      for (const l of lines) fitLine(l, l.classList.contains('sl-hl') ? w - pad : w - pad * 2, avail / lines.length / 0.92, cap)
      // short stages (desktop 9:16): shrink until the title clears the body
      const foot = el.querySelector('.cv-foot')
      for (let k = 0; k < 8; k++) {
        const over = lines.at(-1).getBoundingClientRect().bottom - foot.getBoundingClientRect().top + 12
        if (over <= 0) break
        const f = Math.max(0.6, 1 - over / title.getBoundingClientRect().height)
        for (const l of lines) l.style.fontSize = `${(parseFloat(l.style.fontSize) * f).toFixed(2)}px`
      }
    },
    deco: (s, { w, h }, el) => {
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
    fit: (el, { w, h, pad }) => {
      // runs to the right edge of the stage: the number bleeds, the text never clips
      fitNum(el.querySelector('.num'), w - pad - 2, room(el.querySelector('.bn-num')), h * 0.34)
    },
  },

  stack: {
    html: s => {
      const ids = (s.stats || []).slice(0, 3).map(x => typeof x === 'string' ? { id: x } : x)
      return `
        <div class="st-head">${kicker(s, 0)}${s.title ? `<h2 class="title" data-in="rise"${ind(1)}>${rich(s.title)}</h2>` : ''}</div>
        <div class="st-bands">${ids.map((x, k) => `
          <div class="st-band st-b${k}" data-in="${k % 2 ? 'wipe-l' : 'wipe-r'}"${ind(2 + k * 2)}>
            ${numHTML(x.id, { split: false, i: 2.5 + k * 2, a: 'rise' })}
            <p class="st-label">${x.label ? rich(x.label) : esc(shortLabel(x.id))}</p>
          </div>`).join('')}</div>
        ${s.moment ? `<p class="st-moment" data-in="rise"${ind(9)}>${rich(s.moment)}</p>` : ''}`
    },
    fit: (el, { w, pad }) => {
      for (const band of el.querySelectorAll('.st-band')) {
        const label = band.querySelector('.st-label')
        const hh = room(band) - (label ? label.getBoundingClientRect().height : 0) - 28
        // .num carries a .12em bottom margin for comma descenders: leave room for it
        fitNum(band.querySelector('.num'), w - pad * 2, hh * 0.86, 220)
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
            <span class="tl-rank" data-in="slam"${ind(2 + k * 1.3)} aria-hidden="true"></span>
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
        fitLine(span, l.parentElement.getBoundingClientRect().width, Infinity, parseFloat(getComputedStyle(l).fontSize))
        // short stages: the label shrinks until label, meter and value fit the row
        const row = l.closest('.tl-row')
        const main = l.parentElement
        for (let k = 0; k < 6; k++) {
          const over = main.scrollHeight - row.getBoundingClientRect().height
          if (over <= 1) break
          const fs = parseFloat(span.style.fontSize)
          const next = Math.max(10, fs - over / 0.9 - 1)
          if (next >= fs) break
          span.style.fontSize = `${next.toFixed(2)}px`
        }
      }
    },
    deco: (s, { w }, el) => {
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
            <div class="br-callout ${right ? 'is-right' : ''}" style="--x:${((peak + (right ? 1 : 0)) / items.length * 100).toFixed(2)}%" data-in="slam"${ind(4 + items.length * 0.35)}>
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
    fit: (el, { w }) => {
      const num = el.querySelector('.br-num')
      if (num) fitLine(num, w * 0.6, Infinity, w * 0.2)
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
    fit: (el, { w, pad }) => {
      const box = el.querySelector('.co-wall-box')
      fitBox(el.querySelector('.co-wall'), w - pad * 2, room(box), w * 0.16, 8, 'fontSize')
    },
  },

  statement: {
    html: s => `
      <div class="sm-top">${kicker(s, 0)}</div>
      <div class="stm-box"><p class="stm">${wordsHTML(s.title, 1)}</p></div>
      <div class="stm-foot">${bodyLines(s, 8)}</div>
      ${moment(s, 10)}`,
    fit: (el, { w, h, pad }) => fitBox(el.querySelector('.stm'), w - pad * 2, room(el.querySelector('.stm-box')), w * 0.2, 14),
    // a moment block brings its own arc; a free one would run under the body text
    deco: (s, { w, h }) => s.moment ? '' : arc(-w * 0.05, h * 1.02, w * 0.42, 0, 120, w * 0.15, 's-arc', 'spin', 2),
  },

  awards: {
    html: s => {
      const items = (s.items || []).slice(0, 6)
      return `
        <div class="aw-head">${kicker(s, 0)}${s.title ? `<h2 class="title" data-in="rise"${ind(1)}>${rich(s.title)}</h2>` : ''}</div>
        <div class="aw-list">${items.map((x, k) => `
          <div class="aw-row aw-b${k % 3}" data-in="${k % 2 ? 'wipe-l' : 'wipe-r'}"${ind(2 + k * 1.2)}>
            <p class="aw-award">${rich(x.award)}</p>
            <p class="aw-name" data-in="rise"${ind(2.6 + k * 1.2)}><span>${rich(x.name)}</span></p>
            ${x.statId ? `<p class="aw-stat">${statSpan(x.statId)}</p>` : ''}
          </div>`).join('')}</div>`
    },
    fit: (el, { w, pad }) => {
      const rows = [...el.querySelectorAll('.aw-row')]
      const fitRows = () => rows.forEach(row => {
        const name = row.querySelector('.aw-name span')
        const other = [...row.children].filter(c => !c.classList.contains('aw-name')).reduce((a, c) => a + c.getBoundingClientRect().height, 0)
        fitLine(name, w - pad * 2, room(row) - other - 18, w * 0.17, 16)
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
          <i class="tm-track" data-in="wipe-d"${ind(1.5)} aria-hidden="true"></i>
          ${items.map((x, k) => `<li class="tm-row${k === items.length - 1 ? ' is-last' : ''}">
            <i class="tm-node" data-in="pop"${ind(2 + k * 0.6)} aria-hidden="true"></i>
            <span class="tm-month" data-in="wipe-r"${ind(2 + k * 0.6)}><span data-stat-label="${esc(s.list)}" data-item="${k}"${x.raw?.month == null ? '' : ' data-field="month"'}>${esc(x.raw?.month ?? x.label)}</span></span>
            <span class="tm-text" data-in="wipe-r"${ind(2.3 + k * 0.6)}><span data-stat-label="${esc(s.list)}" data-item="${k}" data-field="headline" data-allow-digits>${esc(x.raw?.headline ?? x.value ?? '')}</span></span>
          </li>`).join('')}
        </ol></div>`
    },
    fit: (el, { w, pad }) => fitBox(el.querySelector('.tm'), w - pad * 2, room(el.querySelector('.tm-box')), 17, 9),
  },

  archetype: {
    html: s => {
      const lines = linesOf(s.title)
      return `
        <div class="ar-top">${kicker(s, 0)}</div>
        <div class="ar-stage"></div>
        <h2 class="ar-name">${lines.map((l, k) => `<span class="sl" data-in="${k % 2 ? 'wipe-l' : 'wipe-r'}"${ind(5 + k)}>${rich(l)}</span>`).join('')}</h2>
        <div class="ar-rest">${bodyLines(s, 7)}</div>
        ${moment(s, 9)}`
    },
    fit: (el, { w, h, pad }) => {
      const lines = [...el.querySelectorAll('.ar-name .sl')]
      for (const l of lines) fitLine(l, w - pad * 2, (h * 0.26) / lines.length, w * 0.3)
    },
    deco: (s, { w, h }, el) => {
      const st = el.querySelector('.ar-stage')
      const r = st.getBoundingClientRect(); const o = el.getBoundingClientRect()
      const cy = r.top - o.top + r.height / 2
      // everything stays inside the stage box: rings never reach the chrome or the name
      const S = Math.min(w * 0.86, r.height * 0.74)
      return arc(w / 2, cy, S * 0.6, 200, 520, w * 0.045, 's-arc2', 'spin', 1) +
        symbol(w / 2, cy, S * 0.86, 'f-arc', 'slam', 2) +
        track(w / 2, cy, S * 0.68, 0, 359.9, 135, Math.max(6, w * 0.02), 'spin', 4)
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
          <div class="su-cell su-c${k}" data-in="${k % 2 ? 'wipe-l' : 'wipe-r'}"${ind(2 + k)}>
            <p class="su-label">${x.label ? rich(x.label) : esc(shortLabel(x.id))}</p>
            ${numHTML(x.id, { split: false, count: false, a: null, cls: 'su-num' })}
          </div>`).join('')}</div>
        <div class="su-actions" data-in="rise"${ind(8)}>
          <button class="btn btn-solid" type="button" data-action="download">Download PNG</button>
          <button class="btn" type="button" data-action="share" hidden>Share</button>
        </div>`
    },
    fit: (el) => {
      for (const c of el.querySelectorAll('.su-cell')) {
        const label = c.querySelector('.su-label')
        const cs = getComputedStyle(c)
        const iw = c.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
        const ih = c.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - label.getBoundingClientRect().height - 6
        fitNum(c.querySelector('.num'), iw, ih, c.classList.contains('su-c0') ? 160 : 72)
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
    document.fonts.load(`900 100px "${DISPLAY}"`),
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
  const ink = C.onPrimary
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

  const logo = await loadLogo(ink)
  g.fillStyle = ink
  if (logo) {
    const lh = Math.min(64, 300 / logo.ratio)
    g.drawImage(logo.img, pad, pad + 8, lh * logo.ratio, lh)
  } else {
    g.letterSpacing = '-1px'
    fitFont(g, BRAND.name.toUpperCase(), 900, DISPLAY, 56, w * 0.5)
    g.fillText(BRAND.name.toUpperCase(), pad, pad + 56)
  }

  // WRAPPED / year, stacked
  g.letterSpacing = '-6px'
  const px = fitFont(g, 'WRAPPED', 900, DISPLAY, 260, w - pad * 2)
  g.fillText('WRAPPED', pad - 4, 300 + px * 0.72)
  const yearTop = 300 + px * 0.86
  const ypx = Math.round(px * 0.92)
  g.letterSpacing = '-2px'
  g.font = `900 ${ypx}px "${DISPLAY}"`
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
    const vpx = fitFont(g, v.toUpperCase(), 900, DISPLAY, Math.min(170, rowH * 0.62), w - pad * 2)
    g.fillText(v.toUpperCase(), pad - 4, y + 70 + vpx * 0.86)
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
  // Drop's viewer frames the page without downloads and offers the PNG itself when asked; another host ignores the
  // message, and the link below downloads it.
  if (window.parent !== window) {
    const image = await new Promise(resolve => card.toBlob(resolve, 'image/png'))
    if (image) window.parent.postMessage({ __drop: true, type: 'download-png', name: FILE_NAME, image }, '*')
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
// Runtime: renders the deck, navigation, progress, autoplay and window.wrapped.
const THEMES = ['primary', 'deep', 'soft', 'ink', 'white', 'paper']
const SLIDE_MS = 6000
const stage = document.getElementById('stage')
const host = stage.querySelector('.slides')
const progress = stage.querySelector('.progress')
const pausedChip = stage.querySelector('.chrome-paused')
const DEV = location.protocol === 'file:' || /^(localhost|127\.|\[::1\])/.test(location.hostname) || PARAMS.has('dev')

const errorBox = msg => `<div class="slide-error" role="alert">${esc(msg)}</div>`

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
  const i = +el.dataset.slide
  const s = DECK[i]
  const L = LAYOUTS[s.layout]
  if (!L) return
  const { w, h } = stageBox()
  const box = { w, h, pad: parseFloat(getComputedStyle(el.querySelector('.content')).paddingLeft) || w * 0.056 }
  try {
    L.fit?.(el, box, s)
    el.querySelector('.deco-host').innerHTML = L.deco ? svgWrap(w, h, L.deco(s, box, el)) : ''
  } catch (e) { reportError(`slide "${s.id}" layout: ${e.message}`) }
}

let index = -1
let run = null
let autoAnim = null
let manualPause = false
let holding = false
const autoplay = PARAMS.get('autoplay') !== '0'

function setProgress () {
  autoAnim?.cancel()
  autoAnim = null
  fills.forEach((f, k) => { f.style.transform = `scaleX(${k < index ? 1 : 0})` })
  const f = fills[index]
  if (!autoplay) { f.style.transform = 'scaleX(1)'; return }
  autoAnim = f.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: SLIDE_MS, easing: 'linear', fill: 'forwards' })
  const at = index
  autoAnim.onfinish = () => { if (index === at && index < slides.length - 1) go(index + 1) }
  syncPause()
}

function syncPause () {
  const paused = manualPause || holding || document.hidden
  if (autoAnim) paused ? autoAnim.pause() : autoAnim.play()
  pausedChip.hidden = !(autoplay && (manualPause || holding))
}

function go (i) {
  i = Math.max(0, Math.min(slides.length - 1, Math.round(+i) || 0))
  if (i === index) return
  const dir = i > index ? 1 : -1
  const prev = slides[index]
  const next = slides[i]
  cancelRun(run)
  for (const s of slides) { s.classList.remove('is-leaving'); s.removeAttribute('data-settled') }
  if (prev) { prev.classList.remove('is-active'); if (!REDUCED) prev.classList.add('is-leaving') }
  index = i
  next.classList.add('is-active')
  next.removeAttribute('aria-hidden')
  for (const s of slides) if (s !== next) s.setAttribute('aria-hidden', 'true')
  stage.dataset.theme = next.dataset.theme
  layoutSlide(next)
  setProgress()
  if (location.protocol !== 'about:') {
    const url = new URL(location.href)
    url.searchParams.set('slide', String(i))
    history.replaceState(null, '', url)
  }

  const thisRun = run = { anims: [], timers: [], finish: [], cancelled: false }
  if (REDUCED) { next.dataset.settled = 'true'; return }
  if (prev) {
    const cut = next.animate([{ clipPath: dir > 0 ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 260, easing: SNAP })
    thisRun.anims.push(cut)
    cut.finished.then(() => prev.classList.remove('is-leaving'), () => {})
  }
  playEntrances(next, thisRun).then(() => { if (!thisRun.cancelled) next.dataset.settled = 'true' })
}

const next = () => go(index + 1)
const prev = () => go(index - 1)

// Input: thirds, swipe, hold to pause, keys.
let down = null
stage.addEventListener('pointerdown', e => {
  if (e.target.closest('button, a') || (e.button ?? 0) !== 0) return
  down = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { holding = true; syncPause() }, 220) }
  // a hold released outside the stage still ends here
  try { stage.setPointerCapture(e.pointerId) } catch {}
})
stage.addEventListener('pointerup', e => {
  if (!down) return
  clearTimeout(down.timer)
  const dx = e.clientX - down.x
  const dy = e.clientY - down.y
  down = null
  if (holding) { holding = false; syncPause(); return }
  if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) return dx < 0 ? next() : prev()
  const r = stage.getBoundingClientRect()
  return (e.clientX - r.left) / r.width < 1 / 3 ? prev() : next()
})
stage.addEventListener('pointercancel', () => { if (down) clearTimeout(down.timer); down = null; holding = false; syncPause() })
stage.addEventListener('contextmenu', e => e.preventDefault())

addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === 'ArrowRight' || (e.key === ' ' && !e.target.closest?.('button'))) { e.preventDefault(); next() }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); prev() }
  else if (e.key === 'p' || e.key === 'P') { manualPause = !manualPause; syncPause() }
})
document.addEventListener('visibilitychange', syncPause)
document.querySelector('.desk-prev').addEventListener('click', prev)
document.querySelector('.desk-next').addEventListener('click', next)

stage.addEventListener('click', e => {
  const b = e.target.closest('button[data-action]')
  if (!b) return
  e.stopPropagation()
  const act = b.dataset.action === 'share' ? sharePNGFile : downloadPNG
  act().catch(err => { if (err?.name !== 'AbortError') reportError(`share: ${err.message}`) })
})
if (canShareFiles()) for (const b of stage.querySelectorAll('[data-action="share"]')) b.hidden = false

let resizeFrame = 0
addEventListener('resize', () => {
  cancelAnimationFrame(resizeFrame)
  resizeFrame = requestAnimationFrame(() => { if (slides[index]) layoutSlide(slides[index]) })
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
    document.fonts.load(`900 100px "${DISPLAY}"`),
    document.fonts.load(`500 16px "${TEXT}"`),
    document.fonts.load(`700 16px "${TEXT}"`),
  ])
  await document.fonts.ready
  const start = parseInt(PARAMS.get('slide') ?? '0', 10)
  go(Number.isFinite(start) ? start : 0)
  showErrors()
  document.documentElement.dataset.ready = 'true'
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
}
})()
