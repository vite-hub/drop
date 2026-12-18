import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"
import * as vue from "vue"
import { compileScript, parse } from "vue/compiler-sfc"

const path = "components/AgentsComputers.vue"
const source = readFileSync(new URL(`../../app/${path}`, import.meta.url), "utf8")
const { content } = compileScript(parse(source).descriptor, { id: path })

function setup() {
  const visibility = vue.ref("visible")
  const ticks = []
  let refreshes = 0
  const globals = {
    useAgentMachines: () => ({ machines: vue.ref([]), status: vue.ref("success"), refresh: () => refreshes++ }),
    useRuntimeConfig: () => ({ public: { everyplaceOrigin: "https://everyplace.example" } }),
    useRequestURL: () => new URL("https://drop.example/agents"),
    useEventListener: () => {},
    useDocumentVisibility: () => visibility,
    useIntervalFn: (callback, ms) => ticks.push({ callback, ms }),
  }
  const { outputText } = transpileModule(content, { compilerOptions: { module: ModuleKind.CommonJS } })
  const exports = {}
  new Function("require", "exports", ...Object.keys(globals), outputText)(
    (id) => ({ vue, "vite-hub/ui": {} })[id],
    exports,
    ...Object.values(globals),
  )
  exports.default.setup({}, { expose() {} })
  return { visibility, ticks, refreshes: () => refreshes }
}

test("the computers list refreshes every 5 s while the tab is visible, and not while it is hidden", () => {
  const { visibility, ticks, refreshes } = setup()
  assert.deepEqual(
    ticks.map(({ ms }) => ms),
    [5000],
  )
  ticks[0].callback()
  assert.equal(refreshes(), 1)
  visibility.value = "hidden"
  ticks[0].callback()
  assert.equal(refreshes(), 1)
})
