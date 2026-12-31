import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"
import * as vue from "vue"
import { compileScript, parse } from "vue/compiler-sfc"
import { renderToString } from "vue/server-renderer"

const source = readFileSync(new URL("../../app/components/TeamTree.vue", import.meta.url), "utf8")
const script = compileScript(parse(source).descriptor, { id: "team-tree", inlineTemplate: true })
const { outputText } = transpileModule(script.content, { compilerOptions: { module: ModuleKind.CommonJS } })
const component = {}
new Function("require", "exports", "computed", "useSharedWithMe", outputText)(
  () => vue,
  component,
  vue.computed,
  () => assert.fail("Each tree must reuse the dashboard's shared list"),
)

async function render(shared, pending, team) {
  const app = vue.createSSRApp(component.default, { shared, pending, team })
  app.component("UiSkeleton", () => vue.h("i", "Loading"))
  app.component("DropTreeItem", ({ drop }) => vue.h("li", drop.id))
  return (await renderToString(app)).replace(/<[^>]*>/g, "")
}

test("team trees reuse the dashboard list and keep visible folders in order during refresh", async () => {
  const shared = [
    { id: "first", teamFolder: true, team: "a" },
    { id: "other", teamFolder: true, team: "b" },
    { id: "personal", team: "a" },
    { id: "last", teamFolder: true, team: "a" },
  ]
  assert.equal(await render(shared, true, "a"), "firstlast")
  assert.equal(await render(shared, false), "firstotherlast")
  assert.equal(await render(shared, true, "c"), "LoadingLoading")
  assert.equal(await render(shared, false, "c"), "No team folders yet")
})
