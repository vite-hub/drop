import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"
import * as ui from "vite-hub/ui"
import * as vue from "vue"
import { compileScript, parse } from "vue/compiler-sfc"
import { renderToString } from "vue/server-renderer"
import * as everyplace from "../../shared/everyplace.ts"

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8")
const modules = { vue, "vite-hub/ui": ui, "#shared/everyplace": everyplace }

async function render(machines) {
  const path = "../../app/components/AgentsComputers.vue"
  const { content } = compileScript(parse(read(path)).descriptor, {
    id: path,
    inlineTemplate: true,
    templateOptions: { ssr: false },
  })
  const { outputText } = transpileModule(content, { compilerOptions: { module: ModuleKind.CommonJS } })
  const bindings = {
    ref: vue.ref,
    useAgentMachines: () => ({ machines: vue.ref(machines), status: vue.ref("success") }),
    useRuntimeConfig: () => ({ public: { everyplaceOrigin: "https://everyplace.test" } }),
    useRequestURL: () => new URL("https://drop.example/agents"),
    useEventListener: () => {},
  }
  const exports = {}
  new Function("require", "exports", ...Object.keys(bindings), outputText)(
    (id) => modules[id],
    exports,
    ...Object.values(bindings),
  )
  const app = vue.createSSRApp(exports.default)
  app.component("UiModal", (props, { slots }) => vue.h("dialog", { open: true }, slots.body?.()))
  app.component("UiButton", (props) => vue.h(props.href ? "a" : "button", { href: props.href }, props.label))
  for (const name of ["UiSwitch", "UiSkeleton", "Icon"]) app.component(name, () => null)
  return renderToString(app)
}

const links = (html) =>
  Object.fromEntries([...html.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map((m) => [m[2], m[1]]))

for (const [name, machines] of Object.entries({
  "no computer yet": [],
  "a connected computer": [{ machine: "m", enabled: true, online: true, starts: true, allowStart: false }],
})) {
  test(`with ${name}, Connect with Everyplace offers this computer through the loopback page and another one through Everyplace`, async () => {
    const html = await render(machines)
    assert.match(html, /<button>Connect with Everyplace<\/button>/)
    const offered = links(html.replaceAll("&amp;", "&"))
    assert.equal(
      offered["This computer"],
      `http://127.0.0.1:${everyplace.EVERYPLACE_CONNECT_PORT}/drop/connect?origin=https%3A%2F%2Fdrop.example`,
    )
    assert.equal(offered["Another computer"], "https://everyplace.test/link/drop?origin=https%3A%2F%2Fdrop.example")
    assert.match(html, /If the page doesn(&#39;|')t load, Everyplace isn(&#39;|')t running here or is out of date\./)
  })
}

test("the docs name the loopback page the dialog opens", () => {
  const page = new URL(everyplace.thisComputerConnectUrl("https://drop.example"))
  assert.ok(read("../../content/docs/agents.md").includes(`http://${page.host}${page.pathname}`))
})
