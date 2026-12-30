import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"
import * as vue from "vue"
import { compileScript, parse } from "vue/compiler-sfc"
import { renderToString } from "vue/server-renderer"

const source = readFileSync(new URL("../../app/components/viewer/ViewerAgentMentions.vue", import.meta.url), "utf8")
const { descriptor } = parse(source)
const { outputText } = transpileModule(
  compileScript(descriptor, { id: "agent-mentions", inlineTemplate: true }).content,
  {
    compilerOptions: { module: ModuleKind.CommonJS },
  },
)

async function render(pending, current) {
  const calls = []
  const menus = []
  const agents = ["old", "new"].map((id) => ({ id, name: "Codex", username: `agent.${id}` }))
  const bindings = {
    computed: vue.computed,
    ref: vue.ref,
    watch: vue.watch,
    useNotify: () => ({ fail: () => assert.fail() }),
    onMounted: () => {},
    useTimeoutFn: () => ({ start: () => {}, stop: () => {} }),
    useDocumentVisibility: () => vue.ref("visible"),
    useVersionTo:
      () =>
      ({ version }) =>
        `/drops/doc?v=${version}`,
    useApi: (url, options) => {
      assert.equal(url(), "/api/drops/doc/agent-mentions")
      assert.equal(options.key(), "agent-mentions:ada:doc")
      return { data: vue.ref({ agents, pending, current }), refresh: () => calls.push("refresh") }
    },
    $fetch: (url, options) => calls.push({ url, ...options }),
  }
  const component = {}
  new Function("require", "exports", ...Object.keys(bindings), outputText)(
    () => vue,
    component,
    ...Object.values(bindings),
  )
  const app = vue.createSSRApp(component.default, { dropId: "doc", userId: "ada", version: 4, activity: [] })
  app.component("NuxtLink", ({ to }, { slots }) => vue.h("a", { href: to }, slots.default()))
  app.component("UiDropdownMenu", ({ items }, { slots }) => {
    menus.push(items)
    return slots.default()
  })
  app.component("AgentIcon", () => null)
  app.component("AgentState", ({ state }, { slots }) => vue.h("i", { "data-state": state }, slots.default()))
  app.component("AgentWorking", ({ name }) => `${name} is working`)
  app.component("UiButton", ({ label }) => vue.h("button", label))
  return { html: await renderToString(app), calls, menus }
}

test("chat links to each pending message and only offers other sessions for an unclaimed mention", async () => {
  const { html, calls, menus } = await render([
    { id: "d1", agentId: "old", comment: 2, messageId: "m1", version: 3, claimed: false },
    { id: "d2", agentId: "new", question: "layout", messageId: "m2", version: 4, claimed: true },
  ])
  assert.match(html, /Waiting for Codex @agent.old/)
  assert.match(html, /doc\?v=3&amp;comment=2&amp;reply=m1/)
  assert.doesNotMatch(html, /question=layout/)
  assert.deepEqual(
    menus.map((menu) => menu.map(({ label }) => label)),
    [["Codex @agent.new"]],
  )
  await menus[0][0].onSelect()
  assert.deepEqual(calls, [
    { url: "/api/drops/doc/agent-mentions", method: "PUT", body: { id: "d1", agentId: "old", to: "new" } },
    "refresh",
  ])
  assert.doesNotMatch((await render([])).html, /Pending agent mentions|role="status"/)
})

test("chat says in words whether the agent listens, works or is closed", async () => {
  const line = async (state) => {
    const { html } = await render([], { name: "Codex", state })
    assert.match(html, new RegExp(`data-state="${state}"`))
    return html
      .replace(/<[^>]*>/g, "")
      .replace(/\s+/g, " ")
      .trim()
  }
  assert.equal(await line("listening"), "Codex is listening")
  assert.equal(await line("working"), "Codex is working")
  assert.equal(await line("closed"), "Codex is closed. It reads messages when it opens.")
})
