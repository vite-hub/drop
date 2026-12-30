import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { test } from "vite-plus/test"
import { documentFontFaces } from "../../shared/document-fonts.ts"
import { planDocument } from "../../shared/documents.ts"
import { embedDocument, injectRuntime, themeCss } from "../../shared/plan-runtime.ts"
import { TYPESET_CSS } from "../../shared/typeset.ts"

const config = readFileSync(new URL("../../nuxt.config.ts", import.meta.url), "utf8")
const sources = { geist: "@fontsource-variable/geist", "geist-mono": "@fontsource-variable/geist-mono" }
const fontFaces = documentFontFaces()
const faces = fontFaces.split("\n")
const APP = "https://app.example.test"
const THEMED = `<!doctype html><html><head><title>t</title></head><body style="color: var(--foreground)">hi</body></html>`

test("a themed document does not wait for a font stylesheet from another site", () => {
  assert.doesNotMatch(themeCss(), /@import/)
  assert.doesNotMatch(fontFaces, /https?:\/\//)
  assert.ok(themeCss().startsWith(fontFaces))
  assert.equal(faces.length, 11)
  for (const face of faces) assert.match(face, /font-display: swap/)
})

test("every font face points at a file the app serves with the same character range", () => {
  for (const face of faces) {
    const [, directory, file] = /url\("(?:https:\/\/[\w.-]+)?\/vendor\/fonts\/([\w-]+)\/([\w-]+\.woff2)"\)/.exec(face)
    const source = sources[directory]
    assert.ok(source, directory)
    assert.ok(existsSync(new URL(`../../node_modules/${source}/files/${file}`, import.meta.url)), file)
    assert.match(config, new RegExp(`baseURL: "/vendor/fonts/${directory}"`))
    assert.match(config, new RegExp(`"/vendor/fonts/${directory}/\\*\\*": VENDOR_CROSS_ORIGIN`))
    const css = readFileSync(new URL(`../../node_modules/${source}/index.css`, import.meta.url), "utf8")
    const range = /unicode-range: ([^;]+);/.exec(face)[1]
    assert.ok(css.includes(`${file}) format('woff2-variations');\n  unicode-range: ${range};`), file)
  }
})

test("long documents keep their links and apply the theme after the fallback styles", () => {
  const links = Array.from(
    { length: 1000 },
    (_, i) => `<h2 id="s${i}">Title</h2><a href="#s${i}">Here</a><a href="https://example.test/">Site</a>`,
  ).join("")
  const document = planDocument("markdown", "", true, links)
  assert.ok(document.includes(`<article class="typeset">${links}</article>`))
  assert.ok(document.includes(`<head><style>${TYPESET_CSS}</style>`))
  assert.ok(document.indexOf(themeCss()) > document.indexOf(TYPESET_CSS))
})

test("a document that runs on another origin asks the app origin for its fonts", () => {
  const before = globalThis.location
  globalThis.location = { origin: APP }
  try {
    const documents = {
      html: planDocument("html", THEMED),
      markdown: planDocument("markdown", "", false, "<p>hi</p>"),
      sheet: planDocument("file", "", false, "<table></table>"),
      image: planDocument("image", ""),
      app: injectRuntime(THEMED, false),
      embed: embedDocument(THEMED, false),
    }
    for (const [name, document] of Object.entries(documents)) {
      const urls = [...document.matchAll(/src: url\("([^"]+\.woff2)"\)/g)].map((match) => match[1])
      assert.equal(urls.length, faces.length, name)
      for (const url of urls) assert.ok(url.startsWith(`${APP}/vendor/fonts/`), `${name} ${url}`)
    }
  } finally {
    globalThis.location = before
  }
})
