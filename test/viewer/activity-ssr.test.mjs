import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"
import * as vue from "vue"
import { compileScript, parse } from "vue/compiler-sfc"
import { renderToString } from "vue/server-renderer"
import { buildActivity } from "../../app/utils/activity.ts"
import { actionLabels } from "../../shared/types.ts"
import { agentLabel } from "../../shared/agent.ts"
import { declaredAgent, sessionLink, writtenBy } from "../../shared/agents.ts"

test("the version button describes the publisher and agent metadata without changing its action label", async () => {
  const source = readFileSync(new URL("../../app/components/viewer/ViewerActivity.vue", import.meta.url), "utf8")
  const { descriptor } = parse(source)
  const { outputText } = transpileModule(compileScript(descriptor, { id: "activity", inlineTemplate: true }).content, {
    compilerOptions: { module: ModuleKind.CommonJS },
  })
  const { computed, nextTick, onMounted, useId, useTemplateRef, watch } = vue
  const bindings = {
    computed,
    nextTick,
    onMounted,
    useId,
    useTemplateRef,
    watch,
    buildActivity,
    useApi: () => ({
      data: vue.ref([{ id: 1, version: 2, kind: "draft", authorName: "Ada", agent: { name: "Codex" }, at: 3 }]),
    }),
    useRequestURL: () => new URL("https://example.com"),
  }
  const modules = {
    vue,
    "vite-hub/ui": { RelativeTime: () => null },
    "#shared/agent": { agentLabel },
    "#shared/types": { actionLabels },
    "#shared/agents": { declaredAgent, writtenBy },
    "#shared/links": { dropPath: () => "/doc" },
  }
  const component = {}
  new Function("require", "exports", ...Object.keys(bindings), outputText)(
    (id) => modules[id],
    component,
    ...Object.values(bindings),
  )
  const versions = [
    { version: 2, createdAt: 2, actorName: "Claude Code", publisher: "Ada", agent: { model: "Sonnet" } },
    { version: 1, createdAt: 1, actorName: "Owner", agent: { model: "Opus" } },
  ]
  const app = vue.createSSRApp(component.default, { drop: { versions }, comments: [] })
  for (const name of ["AgentDetails", "AgentIcon", "AgentThreadLink", "DropCopyButton", "UiBadge", "Icon", "UiTooltip"])
    app.component(name, () => null)
  const html = await renderToString(app)
  assert.match(html, /Codex \(Ada\) updated the draft on v2/)
  const descriptionsOf = (version) =>
    html
      .match(new RegExp(`<button aria-label="What changed in v${version}" aria-describedby="([^"]+)"`))?.[1]
      .split(" ")
  const descriptions = descriptionsOf(2)
  assert.equal(descriptions?.length, 2)
  assert.match(html, new RegExp(`id="${descriptions[0]}"[^>]*>Claude Code \\(Ada\\)<`))
  assert.match(html, new RegExp(`id="${descriptions[1]}"[^>]*>Sonnet<`))
  const ownerDescriptions = descriptionsOf(1)
  assert.equal(ownerDescriptions?.length, 1)
  assert.match(html, new RegExp(`id="${ownerDescriptions[0]}"[^>]*>Opus<`))
})

test("an agent's session shows one Open session link to Everyplace", async () => {
  const source = readFileSync(new URL("../../app/components/AgentThreadLink.vue", import.meta.url), "utf8")
  const { descriptor } = parse(source)
  const { outputText } = transpileModule(
    compileScript(descriptor, { id: "thread-link", inlineTemplate: true }).content,
    {
      compilerOptions: { module: ModuleKind.CommonJS },
    },
  )
  const bindings = {
    computed: vue.computed,
    useRuntimeConfig: () => ({ public: { everyplaceOrigin: "https://everyplace.dev" } }),
  }
  const component = {}
  new Function("require", "exports", ...Object.keys(bindings), outputText)(
    (id) => ({ vue, "#shared/agents": { sessionLink } })[id],
    component,
    ...Object.values(bindings),
  )
  const html = await renderToString(vue.createSSRApp(component.default, { thread: "claude:abc" }))
  assert.match(html, /href="https:\/\/everyplace\.dev\/link\?session=claude%3Aabc"/)
  assert.match(html, />Open session</)
})
