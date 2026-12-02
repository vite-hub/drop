#!/usr/bin/env node
// Opens a built Wrapped in Chromium and goes through every slide at each viewport: the active slide alone is visible,
// nothing overflows or is clipped, every number on screen equals its ledger entry, no digit appears outside one, text
// keeps its contrast and a readable size, no two lines of text sit on each other, text stays out of the band Drop's
// toolbar covers, a landscape slide uses the width, entrances settle and nothing changes after them, each move's lead
// flies from the slide it leaves (forward, back and when a move interrupts another) and leaves nothing behind, reduced
// motion cuts straight to the end, nothing moves on its own while keys, wheel, taps and the buttons move both ways, no
// name from brand.private or home folder is in the page, and the share card is a real 1080x1920 PNG. Screenshots go to
// <dir>/shots: a contact sheet of the phone run (contact-390.png), one frame of every move mid-flight
// (contact-cuts.png), and the share card (share.png).
// Usage: node check.mjs <dir> [--viewports 390x844,1200x676,1440x900] [--url <published url>]
// Run it from a folder where playwright is installed (npm i playwright && npx playwright install chromium).
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { DATE_SOURCES, allowedTexts, leaks, lint, publicationValues } from './lint.mjs'

const argv = process.argv.slice(2)
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d }
const flags = new Set(['--viewports', '--url'])
const dir = argv.find((a, i) => !a.startsWith('--') && !flags.has(argv[i - 1]))
if (!dir) {
  console.log('usage: node check.mjs <dir> [--viewports 390x844,1200x676,1440x900] [--url <published url>]')
  process.exit(1)
}
const root = path.resolve(dir)
const target = opt('--url', path.join(root, 'wrapped.html'))
const outDir = path.join(root, 'shots')
// 1200x676 is Drop's viewer frame on a laptop.
const VIEWPORTS = opt('--viewports', '390x844,1200x676,1440x900').split(',').map((s) => {
  const [width, height] = s.split('x').map(Number)
  return { name: s, width, height }
})
if (!/^https?:/.test(target) && !fs.existsSync(target)) {
  console.log(`error    ${target} doesn't exist: build it first with build.mjs`)
  process.exit(1)
}
const linted = lint(root)
if (linted.errors.length) {
  for (const e of linted.errors) console.log(`error    ${e}`)
  console.log('check: fix the build errors first')
  process.exit(1)
}
const ledger = linted.ledger
const ALLOWED = { year: linted.brand.year, phrases: [linted.brand.name, ...linted.brand.terms].sort((a, b) => b.length - a.length) }
const PHONE = { width: 390, height: 844 }
// Text at least this size, and a toplist's rows at least ROW_PX: rendered size, scales and zoom included.
const MIN_PX = 11
const ROW_PX = 20
// On a landscape screen the active slide's text runs across at least this share of the width.
const LANDSCAPE_SPAN = 0.85
// After a slide settles, nothing on it changes for this long: the reader sets the pace.
const STILL_MS = 2000

async function loadPlaywright() {
  const local = createRequire(path.join(process.cwd(), 'noop.js'))
  let at
  try { at = local.resolve('playwright') }
  catch {
    console.log('error    the check needs playwright: run it from a folder where it is installed (npm i playwright && npx playwright install chromium)')
    process.exit(1)
  }
  const pw = await import(pathToFileURL(at).href)
  return pw.chromium ? pw : pw.default
}

function pageUrl() {
  let u
  if (/^https?:\/\//.test(target)) u = new URL(target)
  else {
    const [p, q = ''] = target.split('?')
    u = pathToFileURL(path.resolve(p))
    u.search = q
  }
  return u.href
}

const failures = []
const warnings = []
const seen = new Set()
function fail(where, kind, msg) {
  const key = `${where}|${kind}|${msg}`
  if (seen.has(key)) return
  seen.add(key)
  failures.push({ where, kind, msg })
}
const warn = (where, msg) => warnings.push({ where, msg })
for (const w of linted.warnings) warn('build', w)

// ---------- in-page code (serialised by Playwright, must be self-contained) ----------

function auditInPage({ index, dateSources, allowed, minPx, rowPx, landscapeSpan }) {
  const res = { id: null, problems: [], stats: [], items: [], labels: [], entries: [], digits: [], small: [] }
  const slide = document.querySelector(`section.slide[data-slide="${index}"]`)
  if (!slide) { res.problems.push(['slide', `no section.slide[data-slide="${index}"]`]); return res }
  res.id = slide.dataset.id ?? null
  const vis = el => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, opacityProperty: true, visibilityProperty: true })
  if (!vis(slide)) res.problems.push(['slide', 'active slide is not visible'])
  for (const s of document.querySelectorAll('section.slide')) {
    if (s !== slide && vis(s)) res.problems.push(['slide', `slide ${s.dataset.slide} is visible too: only the active slide may be`])
  }
  const vw = window.innerWidth
  const vh = window.innerHeight
  const stage = (slide.closest('[data-stage], .stage') || slide).getBoundingClientRect()
  const hasBleed = !!slide.querySelector('[data-bleed="true"]')
  const doc = document.documentElement
  if (doc.scrollWidth > vw + 1) res.problems.push(['overflow', `page scrolls horizontally (${doc.scrollWidth} > ${vw})`])
  if (doc.scrollHeight > vh + 1) res.problems.push(['overflow', `page scrolls vertically (${doc.scrollHeight} > ${vh})`])
  if (!hasBleed) {
    if (slide.scrollWidth > slide.clientWidth + 1) res.problems.push(['overflow', `slide scrollWidth ${slide.scrollWidth} > clientWidth ${slide.clientWidth}`])
    if (slide.scrollHeight > slide.clientHeight + 1) res.problems.push(['overflow', `slide scrollHeight ${slide.scrollHeight} > clientHeight ${slide.clientHeight}`])
  }

  for (const el of document.querySelectorAll('[data-stat]')) {
    if (!vis(el)) continue
    res.stats.push({ id: el.dataset.stat, text: el.textContent.replace(/\s+/g, ' ').trim() })
  }
  for (const el of slide.querySelectorAll('[data-list][data-item]')) {
    if (!vis(el)) continue
    res.items.push({ id: el.dataset.list, item: Number(el.dataset.item), text: el.textContent.replace(/\s+/g, ' ').trim() })
  }
  for (const el of slide.querySelectorAll('[data-stat-label][data-item]')) {
    if (!vis(el)) continue
    res.labels.push({ id: el.dataset.statLabel, item: Number(el.dataset.item), field: el.dataset.field ?? null, text: el.textContent.replace(/\s+/g, ' ').trim() })
  }

  const dateRes = dateSources.map(s => new RegExp(s, 'g'))
  const describe = (el) => {
    let s = el.tagName.toLowerCase()
    if (el.dataset.stat) s += `[data-stat=${el.dataset.stat}]`
    else if (el.classList.length) s += `.${[...el.classList].slice(0, 2).join('.')}`
    return s
  }
  const tmp = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  tmp.canvas.width = tmp.canvas.height = 1
  const rgba = (css) => {
    tmp.clearRect(0, 0, 1, 1)
    tmp.fillStyle = '#000'
    tmp.fillStyle = css
    tmp.fillRect(0, 0, 1, 1)
    const d = tmp.getImageData(0, 0, 1, 1).data
    return [d[0], d[1], d[2], d[3] / 255]
  }

  // A glyph's client rect is the font's content area, which runs past the ink: cut each glyph's rect to the ink the
  // canvas measures for the same font, so tight display leading isn't an overlap.
  const texts = []
  const glyphRange = document.createRange()
  const inkRects = (el, node) => {
    const cs = getComputedStyle(el)
    tmp.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
    const up = cs.textTransform === 'uppercase'
    const out = []
    const s = node.nodeValue
    for (let i = 0; i < s.length; i++) {
      if (/\s/.test(s[i])) continue
      glyphRange.setStart(node, i)
      glyphRange.setEnd(node, i + 1)
      const r = [...glyphRange.getClientRects()].find(x => x.width > 0 && x.height > 0)
      if (!r) continue
      const m = tmp.measureText(up ? s[i].toUpperCase() : s[i])
      const em = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent
      if (!(em > 0)) continue
      const k = r.height / em
      const top = r.top + (m.fontBoundingBoxAscent - m.actualBoundingBoxAscent) * k
      const bottom = r.top + (m.fontBoundingBoxAscent + m.actualBoundingBoxDescent) * k
      if (bottom - top > 0.5) out.push({ left: r.left, right: r.right, top, bottom, height: bottom - top })
    }
    return out
  }
  let spanL = Infinity
  let spanR = -Infinity

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue
    if (!text.trim()) continue
    const el = node.parentElement
    if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TITLE)$/.test(el.tagName)) continue
    if (!vis(el)) continue
    range.selectNodeContents(node)
    const rects = [...range.getClientRects()].filter(r => r.width > 0 && r.height > 0)
    if (!rects.length) continue
    const box = {
      left: Math.min(...rects.map(r => r.left)),
      top: Math.min(...rects.map(r => r.top)),
      right: Math.max(...rects.map(r => r.right)),
      bottom: Math.max(...rects.map(r => r.bottom)),
    }
    const label = `${describe(el)} "${text.trim().slice(0, 28)}"`
    const bleed = !!el.closest('[data-bleed="true"]')
    const own = slide.contains(el) && !el.closest('[aria-hidden="true"]')
    if (own) {
      if (vw > vh && !bleed && el.closest('.content, footer.source')) {
        let host = el.closest('h1, h2') ?? el
        while (host && !host.matches('.content') && /^(inline|contents)/.test(getComputedStyle(host).display)) host = host.parentElement
        const bounds = host && !host.matches('.content') ? host.getBoundingClientRect() : box
        spanL = Math.min(spanL, Math.max(0, bounds.left))
        spanR = Math.max(spanR, Math.min(vw, bounds.right))
      }
      if (!bleed) texts.push({ label, rects: inkRects(el, node), foot: !!el.closest('footer.source') })
      // Rendered size: the computed font-size times every ancestor's transform, scale and zoom.
      let k = 1
      for (let a = el; a && a !== doc; a = a.parentElement) {
        const acs = getComputedStyle(a)
        if (acs.transform && acs.transform !== 'none') {
          const m = new DOMMatrix(acs.transform)
          k *= Math.sqrt(Math.abs(m.a * m.d - m.b * m.c))
        }
        if (acs.scale && acs.scale !== 'none') {
          const [sx, sy = sx] = acs.scale.split(/\s+/).map(parseFloat)
          k *= Math.sqrt(Math.abs(sx * sy))
        }
        if (acs.zoom && acs.zoom !== '1' && parseFloat(acs.zoom) > 0) k *= parseFloat(acs.zoom)
      }
      const px = parseFloat(getComputedStyle(el).fontSize) * k
      const row = !!el.closest('.tl-row')
      const need = row ? rowPx : minPx
      if (px < need - 0.01) res.small.push({ label, px: Math.round(px * 10) / 10, need, row })
    }

    if (!bleed) {
      const e = 1
      if (slide.contains(el) && (box.left < stage.left - e || box.right > stage.right + e || box.top < stage.top - e || box.bottom > stage.bottom + e)) {
        res.problems.push(['overflow', `${label} sits outside the stage (${Math.round(box.left)},${Math.round(box.top)} to ${Math.round(box.right)},${Math.round(box.bottom)} vs stage ${Math.round(stage.left)},${Math.round(stage.top)} to ${Math.round(stage.right)},${Math.round(stage.bottom)})`])
      }
      else if (box.left < -e || box.top < -e || box.right > vw + e || box.bottom > vh + e) {
        res.problems.push(['overflow', `${label} sits outside the viewport`])
      }
      for (let a = el; a && a !== doc; a = a.parentElement) {
        const cs = getComputedStyle(a)
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
        const r = a.getBoundingClientRect()
        const cutX = cs.overflowX !== 'visible' && (box.left < r.left - e || box.right > r.right + e)
        const cutY = cs.overflowY !== 'visible' && (box.top < r.top - e || box.bottom > r.bottom + e)
        if (cutX || cutY) {
          res.problems.push(['clipped', `${label} is clipped by ${describe(a)} (overflow ${cs.overflowX}/${cs.overflowY})`])
          break
        }
      }
    }

    // Drop's viewer floats its review toolbar over the bottom centre of a wide frame
    if (vw > vh) {
      const band = { left: vw / 2 - 190, right: vw / 2 + 190, top: vh - 64 }
      if (rects.some(r => r.right > band.left && r.left < band.right && r.bottom > band.top)) res.problems.push(['toolbar', `${label} sits where Drop's toolbar floats (the bottom ${vh - band.top}px of the middle ${band.right - band.left}px)`])
    }

    const ledgerLabel = el.closest('[data-stat-label][data-item]')
    if (!el.closest('[data-stat], [data-allow-digits]') && !slide.contains(ledgerLabel)) {
      let t = text
      for (const p of allowed.phrases) t = t.split(p).join(' ')
      if (el.closest('footer.source')) for (const re of dateRes) t = t.replace(re, ' ')
      const runs = (t.match(/\d+/g) || []).filter(d => d !== allowed.year)
      if (runs.length) res.digits.push(`${label} has digits ${runs.join(', ')}`)
    }

    const cs = getComputedStyle(el)
    let opacity = 1
    for (let a = el; a; a = a.parentElement) opacity *= parseFloat(getComputedStyle(a).opacity)
    const fill = cs.getPropertyValue('-webkit-text-fill-color') || cs.color
    const c = rgba(fill)
    if (c[3] * opacity > 0.01 && !el.closest('[aria-hidden="true"]')) {
      res.entries.push({ label, color: c, opacity, fontSize: parseFloat(cs.fontSize), rects: rects.map(r => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })) })
    }
  }
  // A wide screen gets a wide composition, not a phone column in the middle.
  if (vw > vh && spanR > spanL && (spanR - spanL) / vw < landscapeSpan - 1e-3) {
    res.problems.push(['landscape', `the slide's text layout spans ${Math.round(spanL)} to ${Math.round(spanR)}px, ${Math.round(100 * (spanR - spanL) / vw)}% of the ${vw}px width; a landscape slide needs ${Math.round(landscapeSpan * 100)}%`])
  }
  // No glyph sits on a glyph of the source footer, or on one of another text node by more than a quarter of the
  // shorter glyph. Glyphs of one text node aren't compared.
  for (let p = 0; p < texts.length; p++) {
    for (let q = p + 1; q < texts.length; q++) {
      const A = texts[p]
      const B = texts[q]
      const foot = A.foot !== B.foot
      let hit = null
      for (const a of A.rects) {
        for (const b of B.rects) {
          const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
          const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
          if (w <= 1 || h <= 1) continue
          if (foot || h > Math.max(2, 0.25 * Math.min(a.height, b.height))) { hit = { w, h }; break }
        }
        if (hit) break
      }
      if (hit) res.problems.push(['overlap', `${A.label} overlaps ${B.label} (${Math.round(hit.w)}x${Math.round(hit.h)}px)`])
    }
  }
  return res
}

async function contrastInPage({ png, entries }) {
  const img = new Image()
  img.src = `data:image/png;base64,${png}`
  await img.decode()
  const cv = document.createElement('canvas')
  cv.width = img.width
  cv.height = img.height
  const ctx = cv.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, 0, 0)
  const data = ctx.getImageData(0, 0, cv.width, cv.height).data
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  const out = []
  for (const en of entries) {
    const alpha = en.color[3] * en.opacity
    const ratios = []
    const NX = 14
    const NY = 6
    // each line box on its own: the union of a wrapped line's boxes covers whatever sits beside the text
    // only pixels wholly inside the box: a background snaps to whole pixels, so a rounded-out edge samples what's beyond it
    for (const box of en.rects) {
      const x0 = Math.max(0, Math.ceil(box.left))
      const x1 = Math.min(cv.width - 1, Math.floor(box.right) - 1)
      const y0 = Math.max(0, Math.ceil(box.top))
      const y1 = Math.min(cv.height - 1, Math.floor(box.bottom) - 1)
      if (x1 <= x0 || y1 <= y0) continue
      for (let iy = 0; iy < NY; iy++) {
        for (let ix = 0; ix < NX; ix++) {
          const x = Math.min(x1, x0 + Math.floor(((ix + 0.5) / NX) * (x1 - x0 + 1)))
          const y = Math.min(y1, y0 + Math.floor(((iy + 0.5) / NY) * (y1 - y0 + 1)))
          const o = (y * cv.width + x) * 4
          const bg = [data[o], data[o + 1], data[o + 2]]
          const fg = [0, 1, 2].map(k => en.color[k] * alpha + bg[k] * (1 - alpha))
          const l1 = lum(...fg)
          const l2 = lum(...bg)
          ratios.push((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05))
        }
      }
    }
    if (!ratios.length) continue
    ratios.sort((a, b) => a - b)
    const ratio = ratios[Math.floor(ratios.length * 0.05)]
    const need = en.fontSize >= 24 ? 3 : 4.5
    if (ratio < need) out.push({ label: en.label, ratio: Math.round(ratio * 100) / 100, need, fontSize: en.fontSize })
  }
  return out
}

// ---------- plumbing ----------

function wire(ctx, label, url) {
  const pageOrigin = new URL(url).origin
  const isFile = url.startsWith('file:')
  const mainDoc = url.split('?')[0].split('#')[0]
  ctx.on('request', (req) => {
    const u = new URL(req.url())
    if (['data:', 'blob:', 'about:'].includes(u.protocol)) return
    if (u.protocol === 'file:') {
      if (isFile && req.isNavigationRequest() && req.url().split('?')[0].split('#')[0] === mainDoc) return
      fail(label, 'request', `file request ${req.url()}`)
      return
    }
    if (!isFile && u.origin === pageOrigin) return
    fail(label, 'request', `external request ${req.method()} ${req.url().slice(0, 120)}`)
  })
  const hook = (page) => {
    page.on('console', (m) => { if (m.type() === 'error') fail(label, 'console', m.text().slice(0, 200)) })
    page.on('pageerror', e => fail(label, 'console', `pageerror: ${String(e.message ?? e).slice(0, 200)}`))
  }
  ctx.on('page', hook)
}

async function open(browser, { viewport, reducedMotion = 'no-preference', label }) {
  const url = pageUrl()
  const ctx = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: 1, reducedMotion })
  wire(ctx, label, url)
  const page = await ctx.newPage()
  await page.goto(url, { waitUntil: 'load' })
  try {
    await page.waitForFunction(() => window.wrapped, null, { timeout: 5000 })
    await page.evaluate(() => window.wrapped.ready)
  }
  catch (e) {
    fail(label, 'api', `window.wrapped did not become ready: ${e.message.split('\n')[0]}`)
    return { ctx, page, count: 0 }
  }
  const count = await page.evaluate(() => window.wrapped.count)
  return { ctx, page, count }
}

const sleep = ms => new Promise(r => setTimeout(r, ms))
const slug = s => String(s ?? 'x').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()

// ---------- passes ----------

async function slidePass(browser, vp, shots) {
  const label = vp.name
  const { ctx, page, count } = await open(browser, { viewport: vp, label })
  if (!count) { await ctx.close(); return }
  const sections = await page.evaluate(() => document.querySelectorAll('section.slide').length)
  if (sections !== count) fail(label, 'api', `wrapped.count is ${count} but the page has ${sections} section.slide`)
  fs.mkdirSync(path.join(outDir, vp.name), { recursive: true })

  for (let i = 0; i < count; i++) {
    const where = `${label} slide ${String(i).padStart(2, '0')}`
    await page.evaluate(n => window.wrapped.go(n), i)
    try {
      await page.waitForSelector(`section.slide[data-slide="${i}"][data-settled="true"]`, { timeout: 5000 })
    }
    catch {
      fail(where, 'settle', 'data-settled="true" never appeared within 5s')
    }
    const idx = await page.evaluate(() => window.wrapped.index)
    if (idx !== i) fail(where, 'api', `wrapped.go(${i}) left index at ${idx}`)
    const left = await page.evaluate(() => document.querySelectorAll('.lead-fly, [data-flown]').length)
    if (left) fail(where, 'flight', `${left} .lead-fly or [data-flown] element(s) left after the slide settled`)
    const lead = await page.evaluate(n => { try { return window.wrapped.lead(n) } catch (e) { return { error: e.message } } }, i)
    if (lead.error) fail(where, 'flight', `wrapped.lead(${i}) threw: ${lead.error}`)

    const a = await page.evaluate(auditInPage, { index: i, dateSources: DATE_SOURCES, allowed: ALLOWED, minPx: MIN_PX, rowPx: ROW_PX, landscapeSpan: LANDSCAPE_SPAN })
    const where2 = `${where} (${a.id})`
    for (const [kind, msg] of a.problems) fail(where2, kind, msg)
    for (const d of a.digits) fail(where2, 'digits', d)
    for (const s of a.small) fail(where2, 'font-size', `${s.label} renders at ${s.px}px, minimum ${s.need}px${s.row ? ' for a list row' : ''}: shorten the label or the line`)
    for (const s of a.stats) {
      const allowed = allowedTexts(ledger[s.id])
      if (!ledger[s.id]) fail(where2, 'stat', `data-stat="${s.id}" is not in the ledger`)
      else if (!allowed.length) warn(where2, `data-stat="${s.id}" has no display and no scalar value to compare`)
      else if (!allowed.includes(s.text)) fail(where2, 'stat', `data-stat="${s.id}" shows "${s.text}", ledger says ${allowed.map(x => `"${x}"`).join(' or ')}`)
    }
    for (const it of a.items) {
      const want = allowedTexts({ value: ledger[it.id]?.value?.[it.item]?.value })
      if (!want.includes(it.text)) fail(where2, 'stat', `${it.id}[${it.item}] shows "${it.text}", ledger says ${want.map(x => `"${x}"`).join(' or ') || 'nothing'}`)
    }
    // A row's label may carry digits ("Nuxt 4"), so it must read exactly as the ledger writes it.
    for (const l of a.labels) {
      const row = ledger[l.id]?.value?.[l.item]
      const want = String((row && typeof row === 'object' ? (l.field ? row[l.field] : row.label ?? row.month ?? row.name) : row) ?? '').replace(/\s+/g, ' ').trim()
      if (l.text !== want) fail(where2, 'stat', `${l.id}[${l.item}]${l.field ? `.${l.field}` : ''} label shows "${l.text}", ledger says "${want}"`)
    }

    const file = path.join(outDir, vp.name, `${String(i).padStart(2, '0')}-${slug(a.id)}.png`)
    const settledShot = await page.screenshot({ path: file })
    if (vp.width === PHONE.width && vp.height === PHONE.height) {
      shots.push(file)
      // The reader sets the pace: once the entrance settles, no second beat, loop or late reveal changes the slide.
      await sleep(STILL_MS)
      if (!settledShot.equals(await page.screenshot())) fail(where2, 'pace', `the slide changed within ${STILL_MS} ms of settling; everything arrives in the entrance and then holds still`)
    }

    // Contrast: sample the background with every glyph made transparent.
    await page.evaluate(() => {
      const st = document.createElement('style')
      st.id = '__chk_hide_text'
      st.textContent = '*{transition:none!important;color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important}text,tspan{fill:transparent!important}'
      document.head.appendChild(st)
      return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    })
    const bg = (await page.screenshot()).toString('base64')
    await page.evaluate(() => document.getElementById('__chk_hide_text')?.remove())
    const low = await page.evaluate(contrastInPage, { png: bg, entries: a.entries })
    for (const l of low) fail(where2, 'contrast', `${l.label} contrast ${l.ratio}:1 < ${l.need}:1 (${l.fontSize}px)`)
  }
  await ctx.close()
}

function privacyInPage(source) {
  const doc = source == null ? document : new DOMParser().parseFromString(source, 'text/html')
  const boundaries = /^(address|article|aside|blockquote|div|footer|h[1-6]|header|li|main|nav|ol|p|section|table|td|text|title|tr|ul)$/
  const values = []
  let run = ''
  const flush = () => { if (run.trim()) values.push(run); run = '' }
  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) { run += node.nodeValue; return }
    if (node.nodeType !== Node.ELEMENT_NODE || /^(script|style)$/.test(node.localName)) return
    if (node.localName === 'br') run += ' '
    const boundary = boundaries.test(node.localName)
    if (boundary) flush()
    for (const attr of node.attributes) values.push(attr.value)
    const children = node.localName === 'template' ? node.content.childNodes : node.childNodes
    for (const child of children) visit(child)
    if (boundary) flush()
  }
  visit(doc.documentElement)
  flush()
  return { values, data: doc.querySelector('#wrapped-data')?.textContent }
}

async function leakPass(browser) {
  const label = 'leak'
  const { ctx, page } = await open(browser, { viewport: PHONE, label })
  const scan = async (where, source) => {
    const { values, data } = await page.evaluate(privacyInPage, source)
    if (data?.trim()) {
      try { values.push(...publicationValues(JSON.parse(data))) }
      catch { fail(where, 'leak', 'could not inspect the embedded Wrapped data as JSON') }
    }
    for (const l of leaks(values, linted.privateTerms)) fail(where, 'leak', l)
  }
  if (!/^https?:\/\//.test(target)) {
    await scan(`${label} file`, fs.readFileSync(path.resolve(target.split('?')[0]), 'utf8'))
  }
  await scan(`${label} dom`)
  await ctx.close()
}

// A move's lead: right after go(), the flyer covers the lead of the slide being left, to within 2px. A lead that
// barely moves reads as a cut, so it warns. The phone run keeps one frame of each move at LEAD_AT + 250 ms.
const CUT_AT = 370
async function flightPass(browser, vp, cuts) {
  const label = `flight ${vp.name}`
  const { ctx, page, count } = await open(browser, { viewport: vp, label })
  if (count < 2) { await ctx.close(); return }
  const phone = vp.width === PHONE.width && vp.height === PHONE.height
  if (phone) fs.mkdirSync(path.join(outDir, 'cuts'), { recursive: true })
  const settle = n => page.waitForSelector(`section.slide[data-slide="${n}"][data-settled="true"]`, { timeout: 5000 }).then(() => true, () => false)
  const moves = [...Array.from({ length: count - 1 }, (_, i) => [i, i + 1]), ...Array.from({ length: count - 1 }, (_, i) => [count - 1 - i, count - 2 - i])]
  await page.evaluate(() => window.wrapped.go(0))
  await settle(0)
  for (const [a, b] of moves) {
    const where = `${label} ${a}->${b}`
    const r = await page.evaluate(({ a, b }) => {
      const from = window.wrapped.lead(a)
      window.wrapped.go(b)
      const { to, toClass, toColor } = window.wrapped.flight
      const f = document.querySelector('.lead-fly')
      const o = document.getElementById('stage').getBoundingClientRect()
      const fr = f && f.getBoundingClientRect()
      return { from, to: { rect: to, cls: toClass, color: toColor }, fly: fr && { x: fr.x - o.x, y: fr.y - o.y, w: fr.width, h: fr.height }, sw: o.width, sh: o.height }
    }, { a, b })
    if (r.fly) {
      const off = Math.max(...['x', 'y', 'w', 'h'].map(k => Math.abs(r.fly[k] - r.from.rect[k])))
      if (off > 2) fail(where, 'flight', `the flyer starts ${Math.round(off)}px off slide ${a}'s lead (${r.from.cls ?? 'floor'})`)
    }
    else if (r.from.color || r.to.color) fail(where, 'flight', 'no .lead-fly although a lead has a colour')
    const moved = Math.max(...['x', 'y', 'w', 'h'].map(k => Math.abs(r.to.rect[k] - r.from.rect[k]) / (k === 'x' || k === 'w' ? r.sw : r.sh)))
    if (moved < 0.05) warn(where, `the lead barely moves (${r.from.cls ?? 'floor'} to ${r.to.cls ?? 'floor'}, under 5% of the stage), so the move reads as a cut; give one of the slides another lead`)
    if (phone && a < b) {
      await page.evaluate(t => document.getAnimations().forEach(x => { x.pause(); x.currentTime = t }), CUT_AT)
      const file = path.join(outDir, 'cuts', `${String(a).padStart(2, '0')}-${String(b).padStart(2, '0')}.png`)
      await page.screenshot({ path: file })
      cuts.push(file)
      await page.evaluate(() => document.getAnimations().forEach(x => { try { x.finish() } catch {} }))
    }
    if (!await settle(b)) fail(where, 'settle', 'the move never settled')
  }
  // A move that interrupts another starts from wherever the flyer is, and still cleans up.
  await page.evaluate(() => window.wrapped.go(0))
  await settle(0)
  const interrupt = await page.evaluate(n => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const pixel = canvas.getContext('2d')
    const sample = (elapsed) => {
      const flyer = document.querySelector('.lead-fly')
      if (!flyer) return null
      for (const animation of flyer.getAnimations({ subtree: true })) animation.currentTime = elapsed
      pixel.clearRect(0, 0, 1, 1)
      for (const layer of [flyer, ...flyer.children]) {
        const style = getComputedStyle(layer)
        pixel.globalAlpha = Number(style.opacity)
        pixel.fillStyle = style.backgroundColor
        pixel.fillRect(0, 0, 1, 1)
      }
      const [red, green, blue, alpha] = pixel.getImageData(0, 0, 1, 1).data
      const { x, y, width, height } = flyer.getBoundingClientRect()
      return { rgba: [red * alpha / 255, green * alpha / 255, blue * alpha / 255, alpha], rect: [x, y, width, height] }
    }
    window.wrapped.go(1)
    const before = sample(300)
    window.wrapped.go(n)
    return { before, after: sample(0) }
  }, 2 % count)
  if (interrupt.before && (!interrupt.after || interrupt.before.rect.some((value, i) => Math.abs(value - interrupt.after.rect[i]) > 2)))
    fail(`${label} interrupt`, 'flight', 'the retargeted flyer starts more than 2px from the interrupted flyer')
  if (interrupt.before && (!interrupt.after || interrupt.before.rgba.some((value, i) => Math.abs(value - interrupt.after.rgba[i]) > 2)))
    fail(`${label} interrupt`, 'flight', 'the retargeted flyer does not keep the interrupted flyer’s visible fill')
  if (!await settle(2 % count)) fail(`${label} interrupt`, 'settle', 'the interrupted move never settled')
  else {
    const left = await page.evaluate(() => document.querySelectorAll('.lead-fly, [data-flown]').length)
    if (left) fail(`${label} interrupt`, 'flight', `${left} .lead-fly or [data-flown] element(s) left after an interrupted move`)
  }
  await ctx.close()
}

async function reducedMotionPass(browser) {
  const label = 'reduced-motion 390x844'
  const { ctx, page, count } = await open(browser, { viewport: PHONE, reducedMotion: 'reduce', label })
  await page.evaluate(() => {
    window.__flyers = 0
    new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.classList?.contains('lead-fly')) window.__flyers++ })
      .observe(document.body, { childList: true, subtree: true })
  })
  for (let i = 0; i < count; i++) {
    const ms = await page.evaluate(async (n) => {
      const t0 = performance.now()
      const sel = `section.slide[data-slide="${n}"]`
      const done = () => document.querySelector(sel)?.getAttribute('data-settled') === 'true'
      const go = window.wrapped.go(n)
      await go
      if (done()) return performance.now() - t0
      return new Promise((resolve) => {
        const tick = () => (done() ? resolve(performance.now() - t0) : performance.now() - t0 > 3000 ? resolve(Infinity) : requestAnimationFrame(tick))
        tick()
      })
    }, i)
    if (!(ms <= 100)) fail(`${label} slide ${String(i).padStart(2, '0')}`, 'reduced-motion', `settled after ${ms === Infinity ? 'more than 3000' : Math.round(ms)} ms, limit 100 ms`)
  }
  const flyers = await page.evaluate(() => window.__flyers)
  if (flyers) fail(label, 'reduced-motion', `${flyers} .lead-fly element(s) appeared; with reduced motion slides cut without a flight`)
  await ctx.close()
}

async function keyboardPass(browser) {
  const label = 'keyboard 390x844'
  const { ctx, page, count } = await open(browser, { viewport: PHONE, label })
  if (count) {
    await page.evaluate(() => window.wrapped.go(0))
    for (let k = 1; k < count; k++) {
      await page.keyboard.press('ArrowRight')
      try { await page.waitForFunction(n => window.wrapped.index === n, k, { timeout: 2000 }) }
      catch {
        const idx = await page.evaluate(() => window.wrapped.index)
        fail(label, 'keyboard', `ArrowRight #${k}: index is ${idx}, expected ${k}`)
        break
      }
    }
  }
  await ctx.close()
}

// The reader moves the story. Nothing advances on its own; each input moves one slide, forward and back.
async function navigationPass(browser) {
  for (const [k, vp] of VIEWPORTS.entries()) {
    const label = `navigation ${vp.name}`
    const { ctx, page, count } = await open(browser, { viewport: vp, label })
    if (count < 3) { await ctx.close(); continue }
    const at = () => page.evaluate(() => window.wrapped.index)
    const expect = async (n, how) => {
      try { await page.waitForFunction(k => window.wrapped.index === k, n, { timeout: 2000 }) }
      catch { fail(label, 'navigation', `${how}: index is ${await at()}, expected ${n}`) }
      await sleep(250)
    }
    await page.evaluate(() => window.wrapped.go(1))
    if (k === 0) {
      await sleep(4000)
      if (await at() !== 1) fail(label, 'navigation', `index moved to ${await at()} on its own: slides advance only when the reader asks`)
    }
    else await sleep(300)
    await page.keyboard.press('ArrowLeft'); await expect(0, 'ArrowLeft')
    await page.keyboard.press('ArrowRight'); await expect(1, 'ArrowRight')
    await page.keyboard.press('End'); await expect(count - 1, 'End')
    await page.keyboard.press('Home'); await expect(0, 'Home')
    const { width: w, height: h } = vp
    await page.mouse.move(w / 2, h / 2)
    // a trackpad fling: one gesture, many events, one slide
    for (let k = 0; k < 12; k++) { await page.mouse.wheel(0, 30); await sleep(16) }
    await expect(1, 'one wheel gesture down')
    await sleep(400)
    for (let k = 0; k < 12; k++) { await page.mouse.wheel(0, -30); await sleep(16) }
    await expect(0, 'one wheel gesture up')
    await page.mouse.click(w * 0.85, h * 0.45); await expect(1, 'a tap on the right side')
    await page.mouse.click(w * 0.1, h * 0.45); await expect(0, 'a tap on the left side')
    if (vp.width > vp.height) {
      const nav = await page.evaluate(() => {
        const b = document.querySelector('.nav-next')
        return b && b.checkVisibility() ? b.getBoundingClientRect().toJSON() : null
      })
      if (!nav) fail(label, 'navigation', 'the next button is not visible on a wide screen')
      else {
        await page.locator('.nav-next').click(); await expect(1, 'the next button')
        await page.locator('.nav-prev').click(); await expect(0, 'the previous button')
      }
    }
    await ctx.close()
  }
}

async function sharePass(browser) {
  const label = 'sharePNG 390x844'
  const { ctx, page, count } = await open(browser, { viewport: PHONE, label })
  if (count) {
    const r = await page.evaluate(async () => {
      const url = await window.wrapped.sharePNG()
      if (typeof url !== 'string' || !url.startsWith('data:image/png')) return { error: `not a PNG data URL (${typeof url === 'string' ? url.slice(0, 30) : typeof url})` }
      const img = new Image()
      img.src = url
      await img.decode()
      const cv = document.createElement('canvas')
      cv.width = img.naturalWidth
      cv.height = img.naturalHeight
      const ctx2 = cv.getContext('2d', { willReadFrequently: true })
      ctx2.drawImage(img, 0, 0)
      const d = ctx2.getImageData(0, 0, cv.width, cv.height).data
      let n = 0
      let sum = 0
      let sq = 0
      for (let p = 0; p < d.length; p += 4 * 97) {
        const l = 0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2]
        n++; sum += l; sq += l * l
      }
      const mean = sum / n
      return { url, w: cv.width, h: cv.height, sd: Math.sqrt(Math.max(0, sq / n - mean * mean)) }
    }).catch(e => ({ error: e.message.split('\n')[0] }))
    if (r.error) fail(label, 'share', r.error)
    else {
      fs.mkdirSync(outDir, { recursive: true })
      fs.writeFileSync(path.join(outDir, 'share.png'), Buffer.from(r.url.split(',')[1], 'base64'))
      if (r.w !== 1080 || r.h !== 1920) fail(label, 'share', `size is ${r.w}x${r.h}, expected 1080x1920`)
      if (r.sd < 3) fail(label, 'share', `image looks blank (luminance std dev ${r.sd.toFixed(2)})`)
    }
  }
  await ctx.close()
}

async function contactSheet(browser, files, name) {
  if (!files.length) return
  const cols = Math.min(files.length, 6)
  const tiles = files.map(f => `<img src="data:image/png;base64,${fs.readFileSync(f).toString('base64')}">`).join('')
  const page = await browser.newPage({ viewport: { width: cols * 200, height: 600 } })
  await page.setContent(`<style>body{margin:0;background:#111;display:grid;grid-template-columns:repeat(${cols},200px);gap:4px;padding:4px;width:max-content}img{width:200px;display:block}</style>${tiles}`)
  await page.waitForFunction(() => [...document.images].every(i => i.complete))
  await page.screenshot({ path: path.join(outDir, name), fullPage: true })
  await page.close()
}

// ---------- main ----------

fs.rmSync(outDir, { recursive: true, force: true })
fs.mkdirSync(outDir, { recursive: true })

const { chromium } = await loadPlaywright()
const browser = await chromium.launch()
const shots = []
const t0 = Date.now()
try {
  const cuts = []
  for (const vp of VIEWPORTS) await slidePass(browser, vp, shots)
  await leakPass(browser)
  for (const vp of VIEWPORTS) await flightPass(browser, vp, cuts)
  await reducedMotionPass(browser)
  await keyboardPass(browser)
  await navigationPass(browser)
  await sharePass(browser)
  await contactSheet(browser, shots.sort(), 'contact-390.png')
  await contactSheet(browser, cuts, 'contact-cuts.png')
}
finally {
  await browser.close()
}

console.log(`check: ${target}`)
console.log(`ledger: ${Object.keys(ledger).length} stats, screenshots: ${outDir}`)
for (const w of warnings) console.log(`warn  [${w.where}] ${w.msg}`)
const byWhere = new Map()
for (const f of failures) {
  if (!byWhere.has(f.where)) byWhere.set(f.where, [])
  byWhere.get(f.where).push(f)
}
for (const [where, list] of byWhere) {
  console.log(`\nFAIL ${where}`)
  for (const f of list) console.log(`  ${f.kind.padEnd(14)} ${f.msg}`)
}
const kinds = [...new Set(failures.map(f => f.kind))].sort()
console.log(`\n${failures.length ? 'RED' : 'GREEN'}: ${failures.length} failure(s), ${warnings.length} warning(s)${kinds.length ? ` [${kinds.join(', ')}]` : ''} in ${((Date.now() - t0) / 1000).toFixed(1)}s`)
process.exit(failures.length ? 1 : 0)
