import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"
import * as vue from "vue"
import { compileScript, parse } from "vue/compiler-sfc"
import { renderToString } from "vue/server-renderer"

const source = readFileSync(new URL("../../app/components/viewer/ViewerFolderStatus.vue", import.meta.url), "utf8")
const { descriptor } = parse(source)
const { outputText } = transpileModule(
  compileScript(descriptor, { id: "folder-status", inlineTemplate: true }).content,
  {
    compilerOptions: { module: ModuleKind.CommonJS },
  },
)
const component = {}
new Function("require", "exports", "computed", outputText)(() => vue, component, vue.computed)

async function render(status) {
  const app = vue.createSSRApp(component.default, { status })
  app.component("UIcon", () => vue.h("i"))
  const html = await renderToString(app)
  return {
    html,
    text: html
      .replace(/<[^>]*>/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  }
}

const pick = { mine: true, choices: [{ title: "Tabs" }], question: "Which layout?", version: 2 }

test("folder rows qualify approvals and answers independently", async () => {
  const olderApproval = await render({ version: 2, approval: { version: 1 }, pick })
  assert.equal(olderApproval.text, "Approved · on v1 · You: Tabs")
  const olderAnswer = await render({ version: 2, approval: { version: 2 }, pick: { ...pick, version: 1 } })
  assert.equal(olderAnswer.text, "Approved · You: Tabs · on v1")
})

test("folder rows mark an answer from before an in-place edit", async () => {
  const stale = await render({ version: 2, pick: { ...pick, beforeEdit: true } })
  assert.equal(stale.text, "You: Tabs · before an edit")
})

test("folder rows summarize image-only answers in the row and tooltip", async () => {
  const imageOnly = await render({ version: 2, pick: { ...pick, choices: [], images: [{ id: "sketch" }] } })
  assert.equal(imageOnly.text, "You: 1 image")
  assert.match(imageOnly.html, /title="Which layout\?\n1 image"/)
})
