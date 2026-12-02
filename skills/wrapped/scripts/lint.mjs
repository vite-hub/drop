// Checks a Wrapped folder before it is built: ledger.json (every number, with where it came from) and wrapped.json
// (the brand and the slides). Each message names the field and the fix. The build runs it; so does check.mjs.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

export const THEMES = ["primary", "deep", "soft", "ink", "white", "paper"]
export const LAYOUTS = {
  cover: [],
  bignum: ["stat"],
  stack: ["stats"],
  toplist: ["list"],
  bars: ["list"],
  collage: ["list"],
  statement: ["title"],
  awards: ["items"],
  timeline: ["list"],
  archetype: ["title"],
  summary: ["stats"],
}
const DEFAULT_COLORS = { primary: "#FF5A1F", deep: "#1A1446", soft: "#FFD6C2", ink: "#15141C" }
const LEDGER_FIELDS = ["value", "label", "source", "method", "readAt", "window", "confidence"]
const REF_KEYS = new Set(["id", "theme", "layout", "stat", "stats", "list", "statId", "lead"])
const LEADS = ["moment", "title", "floor"]
const MOMENT_BLOCK_LAYOUTS = new Set(["cover", "bignum", "toplist", "collage", "statement", "archetype"])
const TITLE_HIGHLIGHT = /\*[^*\n]*[^\s*][^*\n]*\*/
const titleHasLead = (slide) => {
  const title = String(slide.title ?? "")
  if (!TITLE_HIGHLIGHT.test(title)) return false
  if (slide.layout !== "statement") return true
  return title.split(/\s+/).some((word) => {
    const text = word.replace(/^\*|\*$/g, "")
    return (word.startsWith("*") && text !== "") || TITLE_HIGHLIGHT.test(text)
  })
}
// A hedge in the copy: "at least", "roughly" and "~" anywhere, "about" and its kin just before a number or at the
// end of a line the layout's number follows.
const HEDGE = /\b(?:at least|roughly|approximately)\b|~|\b(?:about|around|almost|nearly|more than)\b(?=(?:\s+(?!(?:the|a|an|my|our|your|their|its|this|that)\b)[^\s{]+){0,2}\s*\{\{|\s*[.,:]?\s*$)/i
const MUSIC = /\b(?:songs?|listeners?|most[- ]played|on repeat|playlists?)\b/i
// The domain ends in letters, so a package version such as nuxt@3.12 isn't one.
const EMAIL = /[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}\b/
const MONTH =
  "(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)\\.?"
// In a slide's `source`, a day next to a month name ("read on 2 Dec") is a date, not a statistic. Elsewhere "In May 12
// people joined" would hide a number, so copy takes no dates.
const DAY = "(?:3[01]|[12]\\d|0?[1-9])(?:st|nd|rd|th)?"
export const DATE_SOURCES = [`\\b${DAY}\\s+${MONTH}(?![a-z])`, `\\b${MONTH}\\s+${DAY}\\b`]
// Copy a reader reads on the slide; `source` is the footer and counts for neither words nor echoes.
const COPY = ["kicker", "title", "body", "moment"]
// About this many words of copy per slide: a title, a number and one short line.
export const MAX_WORDS = 15
// A Wrapped only celebrates: these words rank someone below first.
const LOW_RANK = /\b(?:runners?[- ]up|second place|close second|honou?rable mentions?|last place|lowest|fewest)\b/i
// An award number below this is too thin to justify the award.
const THIN = 10
// A folder on the machine that built the page: it names the person who built it.
const HOME_PATH = /(?:\/home\/|\/Users\/|[A-Za-z]:\\Users\\)[^\s/\\"'<>]+/

export function leaks(values, terms = []) {
  const texts = values.map((text) => text.replace(/data:[^"')\s]+/g, " ").normalize().replace(/\s+/g, " "))
  const out = []
  const around = (text, match) => text.slice(Math.max(0, match.index - 30), match.index + match[0].length + 30)
  for (const term of terms) {
    const escaped = term.trim().normalize().replace(/\s+/g, " ").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "iu")
    const text = texts.find((value) => pattern.test(value))
    if (text) out.push(`"${term}" from brand.private is in the page ("…${around(text, text.match(pattern))}…"); credit the work to a team or an area, such as "the frontend team", and take the name out of the deck and the ledger's labels`)
  }
  const path = texts.find((text) => HOME_PATH.test(text))
  if (path) {
    const home = path.match(HOME_PATH)
    out.push(`the page holds the home folder "${home[0]}" ("…${around(path, home)}…"); take the path out of the deck, the ledger's labels and the logo files`)
  }
  return out
}

function svgValues(svg) {
  const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
  const decode = (text) => text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (whole, entity) => {
    if (!entity.startsWith("#")) return entities[entity] ?? whole
    const point = entity[1].toLowerCase() === "x" ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1))
    return point <= 0x10ffff ? String.fromCodePoint(point) : whole
  })
  const attributes = []
  const text = svg.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\/?[\w:.-]+(?:"[^"]*"|'[^']*'|[^'"<>])*>/g, (tag, cdata) => {
    if (cdata !== undefined) return cdata
    for (const attr of tag.matchAll(/=\s*(?:"([^"]*)"|'([^']*)')/g)) attributes.push(decode(attr[1] ?? attr[2]))
    return /^<\/?(?:tspan|a)\b/i.test(tag) || tag.startsWith("<!--") ? "" : " "
  })
  return [decode(text), ...attributes]
}

export function publicationValues({ ledger, deck, brand, logos }) {
  const values = [...strings([ledger, deck, brand])].map(([, value]) => value)
  const stat = (id) => {
    const entry = ledger?.[id]
    if (!entry) return id
    if (entry.display != null && entry.display !== "") return String(entry.display)
    if (Array.isArray(entry.value)) return entry.value.map((item) => item && typeof item === "object" ? (item.label ?? item.month ?? "") : item).join(" · ")
    return typeof entry.value === "number" ? entry.value.toLocaleString("en-US", { maximumFractionDigits: 2 }) : String(entry.value)
  }
  for (const [, value] of strings(deck)) {
    const rendered = value.replace(/\{\{\s*([^}\s]+)\s*\}\}/g, (_, id) => stat(id)).replace(/\*/g, "")
    if (rendered !== value) values.push(rendered)
  }
  for (const [, svg] of strings(logos)) values.push(...svgValues(svg))
  return values
}

const words = (str) => str.replace(/\{\{[^}]*\}\}/g, " x ").replace(/\*/g, " ").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length

// Digit runs in copy that no placeholder covers. The brand's year is allowed, and so are digits inside the brand's
// name or one of its `terms` ("Nuxt 4"), written out whole, and dates in a source line.
export function strayDigits(text, { year, phrases }, { dates = false } = {}) {
  let t = text
  for (const p of phrases) t = t.split(p).join(" ")
  if (dates) for (const s of DATE_SOURCES) t = t.replace(new RegExp(s, "g"), " ")
  return (t.match(/\d+/g) || []).filter((d) => d !== year)
}

// A display holds one number, its value rounded the way the display shows it: "88 million" for 87,950,552 passes;
// "99,000", "-4,212", "4,212, up 40%" or "zero" for 4,212 don't.
const SCALE = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9 }
export function displayDisagrees(entry) {
  if (typeof entry?.value !== "number" || typeof entry.display !== "string") return false
  const m = entry.display.match(/(?:([+\-−])\s*)?((?:\d[\d,]*(?:\.\d+)?|\.\d+))\s*(%|thousand|million|billion|bn|[kmb](?![a-z]))?/i)
  if (!m) return entry.display.trim() !== ""
  const rest = entry.display.slice(0, m.index) + entry.display.slice(m.index + m[0].length)
  if (/\d/.test(rest)) return true
  const [, sign, magnitude, suffix] = m
  const negative = sign === "-" || sign === "−"
  if ((negative && entry.value > 0) || (sign === "+" && entry.value < 0)) return true
  const n = (negative ? -1 : 1) * Number(magnitude.replace(/,/g, ""))
  const unit = (suffix || "").toLowerCase()
  const scale = SCALE[unit] ?? 1
  const half = 0.5 * 10 ** -(magnitude.split(".")[1]?.length ?? 0) * scale
  // "100+" rounds down to its last significant place: 137 reads as "100+", 3,612 as "3.6K+"
  if (/^\s*\+/.test(entry.display.slice(m.index + m[0].length)) && !sign) {
    const digits = magnitude.replace(/,/g, "")
    const step = (digits.includes(".") ? 10 ** -digits.split(".")[1].length : 10 ** (digits.match(/0*$/)[0].length)) * scale
    const within = (value) => n * scale <= value + 1e-9 && value < n * scale + step
    return !(within(entry.value) || (unit === "%" && within(entry.value * 100)))
  }
  const near = (v) => Math.abs(n * scale - v) <= half + 1e-9
  return !(near(entry.value) || (unit === "%" && near(entry.value * 100)))
}

// What a rendered stat may read: the ledger's display, or its value formatted.
export function allowedTexts(entry) {
  if (!entry) return []
  const out = []
  if (entry.display != null && entry.display !== "") out.push(String(entry.display))
  if (typeof entry.value === "number")
    out.push(entry.value.toLocaleString("en-US", { maximumFractionDigits: Number.isInteger(entry.value) ? 0 : 2 }))
  if (typeof entry.value === "string") out.push(entry.value)
  return out
}

const hex = (c) => /^#[0-9a-f]{6}$/i.test(c)
const luminance = (c) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}
const inkOn = (bg, ...preferences) => {
  const preferred = preferences.find((color) => color && contrast(bg, color) >= 4.5)
  if (preferred) return preferred
  const white = contrast(bg, "#FFFFFF")
  const dark = contrast(bg, "#111111")
  return Math.max(white, dark) < 4.5 ? "#000000" : white >= dark ? "#FFFFFF" : "#111111"
}

const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
const toHex = (v) => `#${v.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("").toUpperCase()}`
const distance = (a, b) => Math.hypot(...rgb(a).map((x, i) => x - rgb(b)[i]))
const mixToward = (c, target, t) => toHex(rgb(c).map((x, i) => x + (rgb(target)[i] - x) * t))

// Arcs and marks sit behind text, so each theme's two decoration colours keep 4.5:1 against its ink and stay
// visibly apart from its background: the designed colour when it does, another brand colour when one does, else
// the designed colour darkened or lightened until it does.
export function decoColors(colors) {
  const { primary: P, deep: D, soft: S } = colors
  const themes = {
    primary: [P, colors.onPrimary, D, S],
    deep: [D, colors.onDeep, P, S],
    soft: [S, colors.onSoft, P, D],
    ink: [colors.ink, "#FFFFFF", P, S],
    white: ["#FFFFFF", colors.text, P, S],
    paper: ["#F6F6F3", colors.text, P, S],
  }
  const out = {}
  for (const [name, [bg, fg, arc, arc2]] of Object.entries(themes)) {
    const ok = (c, not) => contrast(c, fg) >= 4.5 && distance(c, bg) >= 90 && !not.includes(c)
    const pick = (designed, not) => {
      const found = [designed, P, D, S, "#FFFFFF", colors.ink].find((c) => ok(c, not))
      if (found) return found
      const away = contrast(fg, "#FFFFFF") > contrast(fg, "#111111") ? "#FFFFFF" : "#111111"
      for (let t = 0.05; t < 1; t += 0.05) {
        const c = mixToward(designed, away, t)
        if (contrast(c, fg) >= 4.5) return c
      }
      return away
    }
    const a = pick(arc, [])
    out[name] = { arc: a, arc2: pick(arc2, [a]) }
  }
  return out
}

function* strings(node, key = "") {
  if (typeof node === "string") yield [key, node]
  else if (Array.isArray(node)) for (const n of node) yield* strings(n, key)
  else if (node && typeof node === "object") for (const [k, v] of Object.entries(node)) yield* strings(v, k)
}

function phoneLike(s) {
  const t = s.replace(/\d{4}-\d{2}-\d{2}/g, " ").replace(/\{\{[^}]*\}\}/g, " ")
  const m = t.match(/\+\d[\d\s().-]{6,}\d|(?<![\d.,])\d(?:[\s.-]?\d){7,}(?![\d.,])/)
  return m ? m[0] : null
}

function readJson(path, name, err) {
  if (!existsSync(path)) {
    err(`${name} is missing: write ${path}`)
    return null
  }
  const raw = readFileSync(path, "utf8")
  const email = raw.match(EMAIL)
  if (email) err(`${name} holds an email address (${email[0]}): leave contact details out of a Wrapped`)
  try {
    return JSON.parse(raw)
  } catch (e) {
    err(`${name} isn't valid JSON: ${e.message}`)
    return null
  }
}

export function resolveBrand(raw, err, warn) {
  const b = raw && typeof raw === "object" ? raw : {}
  if (!raw) err("wrapped.json: `brand` is missing; give at least `name` and `year`")
  if (!b.name) err("brand.name is missing: the team, product or person this Wrapped is for")
  if (!/^\d{4}$/.test(String(b.year ?? ""))) err("brand.year must be a four-digit year, such as 2026")
  const colors = { ...DEFAULT_COLORS, ...(b.colors || {}) }
  for (const k of ["primary", "deep", "soft", "ink"])
    if (!hex(colors[k])) {
      err(`brand.colors.${k} "${colors[k]}" must be a six-digit hex colour, such as #FF5A1F`)
      colors[k] = DEFAULT_COLORS[k]
    }
  if (contrast(colors.deep, "#FFFFFF") < 7)
    warn(`brand.colors.deep ${colors.deep} is light for the dark theme (${contrast(colors.deep, "#FFFFFF").toFixed(1)}:1 against white); pick a darker shade of the brand`)
  if (contrast(colors.soft, "#111111") < 7)
    warn(`brand.colors.soft ${colors.soft} is dark for the light theme (${contrast(colors.soft, "#111111").toFixed(1)}:1 against black); pick a paler tint of the brand`)
  if (contrast(colors.primary, colors.deep) < 1.6)
    warn(`brand.colors.primary and deep are too close (${contrast(colors.primary, colors.deep).toFixed(1)}:1): blocks of one on the other won't show`)
  // A brand ink is also the dark text on light slides; without one, text is near-black.
  const ink = b.colors?.ink && hex(b.colors.ink) ? colors.ink : null
  colors.text = ink && ["#FFFFFF", "#F6F6F3"].every((bg) => contrast(bg, ink) >= 4.5) ? ink : "#111111"
  colors.onPrimary = inkOn(colors.primary, ink)
  colors.onDeep = inkOn(colors.deep, ink)
  colors.onSoft = inkOn(colors.soft, colors.deep, ink)
  colors.themes = decoColors(colors)
  const year = String(b.year ?? "")
  const terms = Array.isArray(b.terms) ? b.terms.map(String) : []
  if (b.terms != null && !Array.isArray(b.terms)) err('brand.terms must be a list of names with digits in them, such as ["Nuxt 4", "Vue 3"]')
  if (b.private != null && !(Array.isArray(b.private) && b.private.every((x) => typeof x === "string" && x.trim())))
    err('brand.private must be a list of names and handles the page may not show, such as ["Ana", "ana-dev"]')
  if (!b.design)
    warn("brand.design is missing: point it at the brand's design file (a design.md, a brand guide, the design kit) and take colours, type, case and logos from it")
  if (b.case != null && !["upper", "written"].includes(b.case))
    err(`brand.case is "${b.case}"; use "upper" (headlines in capitals) or "written" (as the brand writes them)`)
  if (b.motifs != null && typeof b.motifs !== "boolean") err("brand.motifs must be true or false")
  const fonts = b.fonts && typeof b.fonts === "object" ? b.fonts : null
  if (b.fonts != null && !fonts) err('brand.fonts must be an object: { "display": "fonts/x.woff2", "text": "fonts/y.woff2", "weight": 600, "license": "OFL-1.1" }')
  if (fonts) {
    if (!fonts.display && !fonts.text) err("brand.fonts names no file; give `display`, `text` or both, as paths to .woff2 files")
    for (const k of ["display", "text"])
      if (fonts[k] != null && !/\.woff2$/i.test(String(fonts[k]))) err(`brand.fonts.${k} "${fonts[k]}" must be a .woff2 file`)
    if (!fonts.license) err("brand.fonts.license is missing: the page embeds the font, so name the licence that allows it, such as OFL-1.1")
    if (fonts.weight != null && !(Number.isInteger(fonts.weight) && fonts.weight >= 100 && fonts.weight <= 900))
      err(`brand.fonts.weight ${fonts.weight} must be a font weight from 100 to 900, the brand's headline weight`)
  }
  return {
    name: String(b.name ?? ""),
    year,
    design: b.design ? String(b.design) : "",
    case: b.case === "written" ? "written" : "upper",
    motifs: b.motifs !== false,
    fonts: fonts ? { display: fonts.display ?? "", text: fonts.text ?? "", weight: fonts.weight ?? 900, license: String(fonts.license ?? "") } : null,
    title: String(b.title ?? `${b.name ?? ""} Wrapped ${year}`.trim()),
    tagline: b.tagline ? String(b.tagline) : "",
    terms,
    colors,
    logo: b.logo ?? "",
    mark: b.mark ?? "",
  }
}

// Significant digits in a display's number: "182,000" has 3, "4,212" has 4, "3.5K" has 2.
function significant(display) {
  const m = String(display).match(/\d[\d,]*(?:\.\d+)?/)
  if (!m) return 0
  const d = m[0].replace(/,/g, "")
  return (d.includes(".") ? d.replace(".", "").replace(/^0+/, "") : d.replace(/^0+/, "").replace(/0+$/, "")).length
}

export function lint(dir) {
  const errors = []
  const warnings = []
  const err = (m) => errors.push(m)
  const warn = (m) => warnings.push(m)

  const ledger = readJson(join(dir, "ledger.json"), "ledger.json", err)
  const wrapped = readJson(join(dir, "wrapped.json"), "wrapped.json", err)
  const brand = resolveBrand(wrapped?.brand, err, warn)
  const allowed = { year: brand.year, phrases: [brand.name, ...brand.terms].sort((a, b) => b.length - a.length) }
  const used = new Set()

  if (ledger && (typeof ledger !== "object" || Array.isArray(ledger)))
    err('ledger.json must be an object of stats keyed by id: { "code.commits": { value, label, … } }')
  else if (ledger)
    for (const [id, s] of Object.entries(ledger)) {
      const at = `ledger "${id}"`
      if (!s || typeof s !== "object") {
        err(`${at}: must be an object with ${LEDGER_FIELDS.join(", ")}`)
        continue
      }
      for (const f of LEDGER_FIELDS)
        if (s[f] === undefined || s[f] === null || s[f] === "")
          err(`${at}: \`${f}\` is missing; every number says what it is, where and how it was read, and for which window`)
      if (s.id !== undefined && s.id !== id) err(`${at}: \`id\` "${s.id}" differs from its key`)
      if (s.confidence && !["exact", "rough"].includes(s.confidence))
        err(`${at}: \`confidence\` is "${s.confidence}"; use "exact" (counted) or "rough" (estimated, a lower bound, or sampled)`)
      if (s.readAt && !/^\d{4}-\d{2}-\d{2}$/.test(s.readAt)) err(`${at}: \`readAt\` "${s.readAt}" must be YYYY-MM-DD`)
      if (Array.isArray(s.value)) {
        if (!s.value.length) err(`${at}: the list is empty; leave the stat out instead`)
        const bad = s.value.findIndex((x) => x && typeof x === "object" && !("label" in x || "month" in x || "name" in x))
        if (bad >= 0) err(`${at}: item ${bad} needs a \`label\` (or \`month\` and \`headline\` for a timeline)`)
      } else if (s.value !== undefined && !["number", "string"].includes(typeof s.value))
        err(`${at}: \`value\` must be a number, a string, or a list of { label, value }`)
      // Only what the page shows: a long id or timestamp in `method` isn't a phone number.
      for (const [, str] of strings([s.value, s.display, s.label])) {
        const phone = phoneLike(str)
        if (phone) err(`${at}: "${phone}" looks like a phone number; leave contact details out`)
      }
      if (displayDisagrees(s))
        err(`${at}: \`display\` "${s.display}" doesn't read as its value ${s.value}; write the display from the value, rounded`)
      if (s.confidence === "rough" && typeof s.value === "number" && significant(s.display ?? String(s.value)) > 3)
        warn(`${at}: is rough, but "${s.display ?? s.value}" reads as an exact count; round the display, such as "3.5K" or "100+", and say how it was counted in \`source\``)
    }

  const slides = wrapped?.slides
  if (wrapped && !Array.isArray(slides)) err("wrapped.json: `slides` must be an array of slides")
  if (Array.isArray(slides)) {
    if (slides.length < 6) warn(`wrapped.json has ${slides.length} slides; a Wrapped reads as a story from about 10`)
    if (slides.length > 16) warn(`wrapped.json has ${slides.length} slides; past about 14 people stop tapping, so cut the weakest`)
    if (slides[0]?.layout !== "cover") warn("slides[0] isn't a `cover`: open with the year")
    if (!slides.some((s) => s?.layout === "summary"))
      warn("no `summary` slide: the share card then picks its five numbers itself; end on a summary")
    // Eyebrows on every slide make every slide look the same: keep each on about a third of them.
    const third = Math.ceil(slides.length / 3)
    for (const f of ["kicker", "moment"]) {
      const n = slides.filter((s) => s?.[f]).length
      if (n > third)
        warn(`${n} of ${slides.length} slides have a \`${f}\`; keep it on at most ${third}, about a third: one title, one number and one short line per slide`)
    }
    // Two slides on one hero tell the same thing twice. The summary recaps on purpose.
    const heroAt = new Map()
    slides.forEach((s, i) => {
      if (!s || s.layout === "summary") return
      const stats = Array.isArray(s.stats) ? s.stats.map((x) => (typeof x === "string" ? x : x?.id)) : []
      for (const id of new Set([s.stat, s.list, ...stats].filter(Boolean))) {
        if (heroAt.has(id))
          warn(`slides[${i}]${s.id ? ` (${s.id})` : ""}: "${id}" is already the hero of slides[${heroAt.get(id)}]; no two slides tell the same thing, so cut one or give it another number`)
        else heroAt.set(id, i)
      }
    })
    const seen = new Set()
    const layouts = {}
    const moments = slides.filter((s) => s?.moment).length
    if (moments > slides.length / 2)
      warn(`${moments} of ${slides.length} slides carry a \`moment\`; keep it for the few slides that have a story behind the number`)
    const leadsWith = (s) => s?.lead ?? (s?.layout === "bignum" && s.moment ? "moment" : null)
    slides.forEach((s, i) => {
      const at = `slides[${i}]${s?.id ? ` (${s.id})` : ""}`
      if (!s || typeof s !== "object") return err(`${at}: must be an object`)
      if (!s.id) err(`${at}: \`id\` is missing; give each slide a short unique name`)
      else if (seen.has(s.id)) err(`${at}: \`id\` repeats an earlier slide's`)
      seen.add(s.id)
      const needs = LAYOUTS[s.layout]
      if (!needs) err(`${at}: \`layout\` "${s.layout}" isn't one of ${Object.keys(LAYOUTS).join(", ")}`)
      else
        for (const f of needs)
          if (s[f] == null || (Array.isArray(s[f]) && !s[f].length)) err(`${at}: a ${s.layout} slide needs \`${f}\``)
      for (const f of ["stats", "items"])
        if (s[f] != null && !Array.isArray(s[f])) err(`${at}: \`${f}\` must be a list, such as [{ "id": "code.commits", "label": "Commits" }]`)
      if (!THEMES.includes(s.theme)) err(`${at}: \`theme\` "${s.theme}" isn't one of ${THEMES.join(", ")}`)
      if (i > 0 && slides[i - 1]?.theme === s.theme)
        err(`${at}: \`theme\` "${s.theme}" repeats the slide before it; neighbours need different colours to read as a cut`)
      if (i > 0 && slides[i - 1]?.layout === s.layout && needs)
        err(`${at}: \`layout\` "${s.layout}" repeats the slide before it; merge the two or put another layout between them`)
      layouts[s.layout] = (layouts[s.layout] ?? 0) + 1
      if (needs && layouts[s.layout] === 3)
        warn(`${at}: this is the third ${s.layout}; a deck uses a layout at most twice, so the reader doesn't see it again and again`)
      if (s.layout === "cover") {
        const extra = ["kicker", "moment", "source"].filter((f) => s[f])
        if (Array.isArray(s.body) && s.body.length > 1) extra.push("a second body line")
        if (extra.length) warn(`${at}: the cover carries ${extra.join(", ")}; a cover is the name, the year and one line at most`)
      }
      if (s.lead != null) {
        if (!LEADS.includes(s.lead)) err(`${at}: \`lead\` "${s.lead}" isn't one of ${LEADS.join(", ")}`)
        else if (s.lead === "moment" && !s.moment) err(`${at}: \`lead\` is "moment" but the slide has no \`moment\``)
        else if (s.lead === "moment" && !MOMENT_BLOCK_LAYOUTS.has(s.layout))
          err(`${at}: \`lead\` is "moment" but ${s.layout} does not render a moment block; use "title" or "floor" instead`)
        else if (s.lead === "title" && !titleHasLead(s))
          err(`${at}: \`lead\` is "title" but the title has no *highlight*; mark the words the block carries`)
      }
      if (i > 0 && leadsWith(s) === "moment" && leadsWith(slides[i - 1]) === "moment")
        warn(`${at}: this slide and the one before both lead with their moment, so the block lands where it left; give one a \`lead\` of "title" or drop a moment`)
      if (s.layout === "timeline" && Array.isArray(ledger?.[s.list]?.value)) {
        const rows = ledger[s.list].value.map((x) => String(x?.headline ?? x?.value ?? x?.label ?? x).replace(/[\d.,]+/g, "").replace(/\s+/g, " ").trim().toLowerCase())
        const twin = rows.findIndex((r, k) => r && rows.indexOf(r) !== k)
        if (twin >= 0) warn(`${at}: timeline rows read alike once the numbers go ("${rows[twin]}"); give each row its own headline`)
      }

      const ids = (v) => (Array.isArray(v) ? v : []).map((x) => (typeof x === "string" ? x : x?.id))
      if (s.layout === "stack" && ids(s.stats).length > 3) warn(`${at}: a stack shows 3 numbers; the rest are dropped`)
      if (s.layout === "summary" && ids(s.stats).length > 5) warn(`${at}: a summary shows 5 numbers; the rest are dropped`)
      if (s.layout === "toplist" && ledger?.[s.list]?.value?.length > 5) warn(`${at}: a toplist shows the first 5 items`)
      const vals = s.layout === "toplist" && Array.isArray(ledger?.[s.list]?.value) ? ledger[s.list].value.map((x) => x?.value) : []
      if (vals.every((v) => typeof v === "number") && vals.some((v, k) => k && v > vals[k - 1]))
        err(`${at}: \`list\` "${s.list}" isn't sorted largest first; a toplist ranks its items in order`)
      if (s.layout === "awards" && s.items?.length > 6) warn(`${at}: awards shows 6 rows; the rest are dropped`)
      if (s.layout === "awards" && Array.isArray(s.items))
        s.items.forEach((x, k) => {
          if (!x?.name || !x?.award) err(`${at}: items[${k}] needs \`name\` and \`award\``)
          const v = ledger?.[x?.statId]?.value
          if (Number.isInteger(v) && v < THIN)
            warn(`${at}: items[${k}] (${x.name}) stands on "${x.statId}", ${v}; a thin number undersells the award, so drop \`statId\` and let the award stand alone`)
        })

      // The hero is the punchline: the copy sets it up and never says it again. Each {{id}} shows once per slide.
      const shown = new Map()
      const show = (id, where) => shown.set(id, [...(shown.get(id) ?? []), where])
      if (s.layout === "bignum" && s.stat) show(s.stat, "the hero")
      if (s.layout === "stack" || s.layout === "summary") {
        const stack = s.layout === "stack"
        for (const id of ids(s.stats).slice(0, stack ? 3 : 5)) if (id) show(id, stack ? "a band" : "a summary cell")
      }
      if (s.layout === "awards" && Array.isArray(s.items)) {
        for (const item of s.items.slice(0, 6)) if (item?.statId) show(item.statId, "an award row")
      }
      let count = 0
      for (const f of COPY)
        for (const [, str] of strings(s[f])) {
          count += words(str)
          for (const m of str.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)) show(m[1], `\`${f}\``)
        }
      for (const [id, where] of shown)
        if (where.length > 1)
          err(`${at}: {{${id}}} shows ${where.length} times (${where.join(", ")}); the copy sets the number up and never repeats it, so take it out of ${where.filter((w) => w.startsWith("`")).at(-1) ?? "one of them"}`)
      if (count > MAX_WORDS)
        warn(`${at}: ${count} words of copy; keep a slide to about ${MAX_WORDS}: a short title, the number and one short line`)

      const need = (id, what) => {
        if (!id) return
        used.add(id)
        if (ledger && !(id in ledger)) err(`${at}: ${what} "${id}" isn't in ledger.json; add it there or fix the id`)
      }
      need(s.stat, "`stat`")
      for (const id of ids(s.stats)) need(id, "`stats` entry")
      if (s.list) {
        need(s.list, "`list`")
        if (ledger?.[s.list] && !Array.isArray(ledger[s.list].value))
          err(`${at}: \`list\` "${s.list}" has no list in the ledger; its value must be [{ label, value }]`)
      }
      for (const x of Array.isArray(s.items) ? s.items : []) need(x?.statId, "`items` statId")
      if (s.stat && ledger?.[s.stat] && Array.isArray(ledger[s.stat].value))
        err(`${at}: \`stat\` "${s.stat}" is a list; a ${s.layout} slide needs one number`)

      for (const [k, str] of strings(s)) {
        if (REF_KEYS.has(k)) continue
        const phone = phoneLike(str)
        if (phone) err(`${at}: "${phone}" looks like a phone number`)
        const low = str.match(LOW_RANK)
        if (low) err(`${at}: \`${k}\` says "${low[0]}"; a Wrapped only celebrates, so name the winner alone or leave the line out`)
        const runs = strayDigits(str.replace(/\{\{[^}]*\}\}/g, " "), allowed, { dates: k === "source" })
        if (runs.length)
          err(`${at}: \`${k}\` has the digits ${runs.join(", ")} in "${str.slice(0, 50)}"; every number comes from the ledger through {{id}}`)
        for (const m of str.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)) need(m[1], "placeholder")
        const hedge = k !== "source" && str.match(HEDGE)
        if (hedge)
          warn(`${at}: \`${k}\` hedges a number with "${hedge[0]}" in "${str.slice(0, 50)}"; round the display instead (\`100+\`, \`3.5K\`) and say how it was counted in \`source\``)
        const music = str.match(MUSIC)
        if (music)
          warn(`${at}: \`${k}\` says "${music[0]}"; a Wrapped borrows the music recap's form, not its words: name what the subject does`)
      }

    })
  }
  const privateTerms = Array.isArray(wrapped?.brand?.private) ? wrapped.brand.private.filter((x) => typeof x === "string" && x.trim()) : []
  return { errors, warnings, ledger: ledger ?? {}, wrapped: wrapped ?? { slides: [] }, brand, used, privateTerms }
}
