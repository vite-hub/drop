import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { test } from "vite-plus/test"
import { DOCUMENT_FONT_FACES } from "../../shared/document-fonts.ts"
import { THEME_CSS } from "../../shared/plan-runtime.ts"

const config = readFileSync(new URL("../../nuxt.config.ts", import.meta.url), "utf8")
const sources = { geist: "@fontsource-variable/geist", "geist-mono": "@fontsource-variable/geist-mono" }
const faces = DOCUMENT_FONT_FACES.split("\n")

test("a themed document does not wait for a font stylesheet from another site", () => {
  assert.doesNotMatch(THEME_CSS, /@import|https?:\/\//)
  assert.ok(THEME_CSS.startsWith(DOCUMENT_FONT_FACES))
  assert.equal(faces.length, 11)
  for (const face of faces) assert.match(face, /font-display: swap/)
})

test("every font face points at a file the app serves with the same character range", () => {
  for (const face of faces) {
    const [, directory, file] = /url\("\/vendor\/fonts\/([\w-]+)\/([\w-]+\.woff2)"\)/.exec(face)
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
