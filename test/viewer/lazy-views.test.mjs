import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "vite-plus/test"
import { parse } from "vue/compiler-sfc"

// Nuxt imports a component the template names as is into the page's chunk, and only `Lazy<Name>` loads on first render.
// A typical doc reader doesn't need these views, so naming one without `Lazy` puts it back on every doc page (~22 KB gzip).
const VIEWS = [
  "NewMenu",
  "ShortcutList",
  "UiAlert",
  "ViewerBoard",
  "ViewerComments",
  "ViewerConnections",
  "ViewerContextMenu",
  "ViewerDecision",
  "ViewerDetails",
  "ViewerDiff",
  "ViewerEditActions",
  "ViewerEditNote",
  "ViewerEditor",
  "ViewerFolder",
  "ViewerGallery",
  "ViewerActivity",
  "ViewerLightbox",
  "ViewerMarkTools",
  "ViewerPhoneActions",
  "ViewerPinComposer",
  "ViewerPullDiff",
  "ViewerShare",
  "ViewerSite",
  "ViewerTopNav",
  "ViewerVariants",
  "ViewerVideo",
]

test("the drop viewer loads conditional views only when it shows them", () => {
  const source = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
  const { template } = parse(source).descriptor
  assert.ok(template)
  for (const view of VIEWS) {
    assert.match(template.content, new RegExp(`<Lazy${view}\\b`), `${view} is shown lazily`)
    assert.doesNotMatch(template.content, new RegExp(`<${view}\\b`), `${view} isn't imported with the page`)
  }
})

test("layouts and public drop pages lazy-load modals and presentation mode", () => {
  const checks = [
    ["../../app/layouts/dashboard.vue", ["SearchPalette", "ShortcutsModal"]],
    ["../../app/pages/d/[id]/[[slug]].vue", ["ViewerPresent", "ShortcutsModal"]],
    ["../../app/components/viewer/ViewerPageTab.vue", ["ViewerPageComposer"]],
  ]
  for (const [file, names] of checks) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8")
    const { template } = parse(source).descriptor
    assert.ok(template)
    for (const name of names) {
      assert.match(template.content, new RegExp(`<Lazy${name}\\b`), `${name} is shown lazily in ${file}`)
      assert.doesNotMatch(template.content, new RegExp(`<${name}\\b`), `${name} isn't eagerly imported in ${file}`)
    }
  }
})
