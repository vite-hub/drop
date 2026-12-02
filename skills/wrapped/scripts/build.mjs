#!/usr/bin/env node
// Builds a Wrapped page: checks <dir>/ledger.json and <dir>/wrapped.json, then fills assets/page.html with them, the
// fonts, the styles and the engine, into one HTML file that makes no network requests.
// Usage: node build.mjs <dir> [--out <file>]   (writes <dir>/wrapped.html by default)
// Needs only Node. Every error names the field and the fix; the build exits 1 on any error.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { leaks, lint, publicationValues } from "./lint.mjs"

const skill = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const asset = (name) => readFileSync(join(skill, "assets", name), "utf8")

const args = process.argv.slice(2)
const outAt = args.indexOf("--out")
const dir = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--out")
if (!dir) {
  console.log("usage: node build.mjs <dir> [--out <file>]   (<dir> holds ledger.json and wrapped.json)")
  process.exit(1)
}
const root = resolve(dir)
const outFile = outAt >= 0 ? resolve(args[outAt + 1]) : join(root, "wrapped.html")

const result = lint(root)
for (const w of result.warnings) console.log(`warning  ${w}`)
for (const e of result.errors) console.log(`error    ${e}`)
if (result.errors.length) {
  console.log(`build: ${result.errors.length} error(s), ${result.warnings.length} warning(s); nothing written`)
  process.exit(1)
}
const { wrapped, brand, used } = result
// The page carries only what it draws: each used stat's value, display and label. The rest of the working ledger,
// and every source and method note, stay in the folder.
const ledger = Object.fromEntries(
  Object.entries(result.ledger)
    .filter(([id]) => used.has(id))
    .map(([id, { value, display, label }]) => [id, { value, display, label }]),
)

// SVGs come in as one line with no size, painted with currentColor so the theme colours them.
function svg(file, what) {
  if (!file) return ""
  const path = resolve(root, file)
  if (!existsSync(path)) {
    console.log(`error    brand.${what}: ${file} doesn't exist; give a path relative to ${root}, or drop the field`)
    process.exit(1)
  }
  return readFileSync(path, "utf8")
    .replace(/<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[\s\S]*?>/g, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<svg\b[^>]*>/, (tag) => {
      const bare = tag.replace(/\s(width|height)="[^"]*"/g, "")
      return bare.includes("xmlns=") ? bare : bare.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"')
    })
    .replace(/(fill|stroke)="(?!none)[^"]*"/g, '$1="currentColor"')
    .replace(/\s*\n\s*/g, " ")
    .trim()
}
const logos = { logo: svg(brand.logo, "logo"), mark: svg(brand.mark, "mark") }

// The brand's own fonts replace the bundled faces under the same family names, so every rule picks them up. A
// variable woff2 serves every weight. Headlines sit in tight line boxes, so the display face gets the bundled one's
// metrics: room above for capitals and, in written case, below for descenders.
function woff2(file, what) {
  const path = resolve(root, file)
  if (!existsSync(path)) {
    console.log(`error    brand.fonts.${what}: ${file} doesn't exist; give a path relative to ${root}`)
    process.exit(1)
  }
  return readFileSync(path).toString("base64")
}
const metrics = `ascent-override:80%;descent-override:${brand.case === "written" ? 22 : 4}%;line-gap-override:0%;`
const face = (family, file, what) =>
  `@font-face{font-family:'${family}';font-style:normal;font-weight:100 900;font-display:block;${family === "Wrapped Display" ? metrics : ""}src:url(data:font/woff2;base64,${woff2(file, what)}) format('woff2')}\n`
let fonts = asset("fonts.css")
for (const [family, file, what] of [["Wrapped Display", brand.fonts?.display, "display"], ["Wrapped Text", brand.fonts?.text, "text"]])
  if (file) fonts = fonts.replace(new RegExp(`@font-face\\{font-family:'${family}';[^\\n]*\\n`, "g"), "") + face(family, file, what)

const vars = `:root{${Object.entries({
  "--c-primary": brand.colors.primary,
  "--c-deep": brand.colors.deep,
  "--c-soft": brand.colors.soft,
  "--on-primary": brand.colors.onPrimary,
  "--on-deep": brand.colors.onDeep,
  "--on-soft": brand.colors.onSoft,
  "--c-ink": brand.colors.ink,
  "--c-black": brand.colors.text,
  "--w-display": brand.fonts?.weight ?? 900,
  ...(brand.case === "written" ? { "--case": "none" } : {}),
})
  .map(([k, v]) => `${k}:${v}`)
  .join(";")}}${Object.entries(brand.colors.themes)
  .map(([name, t]) => `[data-theme=${name}]{--arc:${t.arc};--arc2:${t.arc2}}`)
  .join("")}`

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
// File paths stay in the folder; the page needs only how to draw.
const page = { ...brand, fonts: { weight: brand.fonts?.weight ?? 900 }, design: undefined, logo: undefined, mark: undefined }
const payload = { ledger, deck: wrapped.slides, brand: page, logos }
const data = JSON.stringify(payload).replace(/</g, "\\u003c")
// The page's only text before the script runs, so a link preview built from the body reads it too.
const about = [brand.title, brand.tagline].filter(Boolean).join(" · ")
const mark = logos.logo || `<b>${esc(brand.name)}</b>`

const html = asset("page.html")
  .replace(/<!-- Paste[^>]*-->\n/g, "")
  .replace(/<p id="wrapped-missing"[^\n]*<\/p>\n/, () => `<noscript><p style="font:16px/1.5 system-ui,sans-serif;padding:24px">${esc(about)}</p></noscript>\n`)
  .replace(/<!-- The shell mounts[^>]*-->\n/, "")
  .replace("<html ", () => `<html data-case="${brand.case}" `)
  .replace('<meta name="theme-color" content="#211C55">', () => `<meta name="theme-color" content="${brand.colors.deep}">`)
  .replace("<title>Wrapped</title>", () =>
    `<title>${esc(brand.title)}</title>\n<meta name="description" content="${esc(about)}">`,
  )
  .replace('aria-label="Wrapped"', () => `aria-label="${esc(brand.title)}"`)
  .replace('<style id="wrapped-style">\n', () => `<style id="wrapped-style">\n${fonts}${asset("style.css")}${vars}\n`)
  .replace('<script type="application/json" id="wrapped-data"></script>', () => `<script type="application/json" id="wrapped-data">${data}</script>`)
  .replace('<script id="wrapped-app">\n', () => `<script id="wrapped-app">\n${asset("wrapped.js")}`)
  .replaceAll("<!--@LOGO-->", () => mark)
  .replaceAll("<!--@YEAR-->", () => esc(brand.year))

// Nobody is named who didn't ask to be: brand.private and the builder's home folder stay out of the page.
const leaked = leaks([about, ...publicationValues(payload)], result.privateTerms)
if (leaked.length) {
  for (const l of leaked) console.log(`error    ${l}`)
  console.log(`build: ${leaked.length} error(s); nothing written`)
  process.exit(1)
}

mkdirSync(dirname(outFile), { recursive: true })
writeFileSync(outFile, html)
console.log(
  `build: ${outFile} (${(html.length / 1024).toFixed(0)} KB, ${wrapped.slides.length} slides, ${Object.keys(ledger).length} stats, ${result.warnings.length} warning(s))`,
)
