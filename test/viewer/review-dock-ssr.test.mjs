import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import * as vueUse from "@vueuse/core"
import { ModuleKind, transpileModule } from "typescript"
import { PagePill } from "@vite-hub/ui-page-pill"
import { test } from "vite-plus/test"
import * as vue from "vue"
import { compileScript, parse } from "vue/compiler-sfc"
import { renderToString } from "vue/server-renderer"

test("the review dock renders on the server without a DOM", async () => {
  const source = readFileSync(new URL("../../app/components/viewer/ViewerReviewDock.vue", import.meta.url), "utf8")
  const { descriptor } = parse(source)
  const { outputText } = transpileModule(
    compileScript(descriptor, { id: "review-dock", inlineTemplate: true }).content.replaceAll(
      "import.meta.server",
      "true",
    ),
    { compilerOptions: { module: ModuleKind.CommonJS } },
  )
  const bindings = {
    computed: vue.computed,
    nextTick: vue.nextTick,
    onBeforeUnmount: vue.onBeforeUnmount,
    onMounted: vue.onMounted,
    ref: vue.ref,
    shallowRef: vue.shallowRef,
    useTemplateRef: vue.useTemplateRef,
    watch: vue.watch,
    watchEffect: vue.watchEffect,
    useHead: () => {},
    useKeyboardOpen: () => vue.ref(false),
    onClickOutside: vueUse.onClickOutside,
    useElementBounding: vueUse.useElementBounding,
    useElementSize: vueUse.useElementSize,
    useMutationObserver: vueUse.useMutationObserver,
    useResizeObserver: vueUse.useResizeObserver,
    useWindowSize: vueUse.useWindowSize,
  }
  const component = {}
  new Function("require", "exports", ...Object.keys(bindings), outputText)(
    (id) => (id === "@vite-hub/ui-page-pill" ? { PagePill } : vue),
    component,
    ...Object.values(bindings),
  )
  const app = vue.createSSRApp(component.default, { open: false, heading: "none", label: "Comments" })
  assert.match(await renderToString(app), /aria-label="Document tools"/)

  const phoneApp = vue.createSSRApp(
    component.default,
    { open: false, heading: "none", label: "Comments", docked: false, phoneBar: true, bare: true },
    { bar: () => vue.h("div", { "data-phone-bar": "" }, "bar") },
  )
  const phoneHtml = await renderToString(phoneApp)
  assert.match(phoneHtml, /data-phone-bar(?:=""|="true")/)
  assert.match(phoneHtml, /data-bare(?:=""|="true")/)
  assert.match(phoneHtml, /review-bar[^"]*sm:hidden/)
  for (const docked of [false, true]) {
    const rendered = await renderToString(
      vue.createSSRApp({
        render: () =>
          vue.h(
            component.default,
            { open: false, heading: "none", label: "Comments", docked },
            {
              float: () => vue.h("div", { "data-test-float": "" }, "Comment"),
              bar: () => vue.h("div", { "data-test-bar": "" }, "Bar"),
            },
          ),
      }),
    )
    const floatAt = rendered.indexOf("data-test-float")
    const toolsAt = rendered.indexOf('aria-label="Document tools"')
    const barAt = rendered.indexOf("data-test-bar")
    assert.ok(floatAt !== -1, `expected #float to render when docked=${docked}`)
    if (docked) assert.ok(toolsAt < floatAt && floatAt < barAt, "docked #float sits between the toolbar and the bar")
    else assert.ok(floatAt < toolsAt, "undocked #float sits above the toolbar")
  }
})
