import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { test } from "vite-plus/test"

const folder = new URL("../../app/assets/css/", import.meta.url)
const read = (name) => readFileSync(new URL(name, folder), "utf8").replaceAll(/\/\*[\s\S]*?\*\//g, "")
const firstLayer = (css) => /@layer[^;{]*[;{]/.exec(css)?.[0]

test("a stylesheet that opens a layer declares main.css's layer order first, whichever loads first", () => {
  const order = firstLayer(read("main.css"))
  assert.match(order, /^@layer theme, .*utilities;$/)
  const opening = readdirSync(folder).filter((name) => name.endsWith(".css") && /@layer[^;{]*\{/.test(read(name)))
  assert.ok(opening.includes("review-dock.css"))
  for (const name of opening) assert.equal(firstLayer(read(name)), order, name)
})
