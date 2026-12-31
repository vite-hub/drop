import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createReusableTemplate } from "@vueuse/core"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"
import * as vue from "vue"
import { compileScript, parse } from "vue/compiler-sfc"
import { renderToString } from "vue/server-renderer"

const source = readFileSync(new URL("../../app/components/WorkspaceSidebar.vue", import.meta.url), "utf8")
const script = compileScript(parse(source).descriptor, { id: "sidebar", inlineTemplate: true })
const { outputText } = transpileModule(script.content, { compilerOptions: { module: ModuleKind.CommonJS } })

async function render({ wide = false, mounted = true, open = false, hidden = false }) {
  const component = {}
  const slots = (_, { slots }) => slots.default?.()
  const imports = {
    computed: vue.computed,
    watch: vue.watch,
    createReusableTemplate,
    useMobileSidebar: () => vue.ref(open),
    useSidebarCollapsed: () => vue.ref(hidden),
    useInboxSidebarOpen: () => vue.ref(false),
    useSidebarHidden: () => ({ hidden: vue.ref(hidden) }),
    useCookie: () => vue.ref({ size: 15 }),
    useMediaQuery: () => vue.ref(wide),
    useMounted: () => vue.ref(mounted),
  }
  const dialog = {
    DialogRoot: open ? slots : () => null,
    DialogPortal: slots,
    DialogContent: slots,
    DialogTitle: slots,
    DialogOverlay: () => null,
  }
  new Function("require", "exports", ...Object.keys(imports), outputText)(
    (id) => (id === "vue" ? vue : dialog),
    component,
    ...Object.values(imports),
  )
  const app = vue.createSSRApp({ render: () => vue.h(component.default, {}, () => "folders") })
  app.component("WorkspaceResize", () => null)
  return (await renderToString(app)).match(/folders/g)?.length ?? 0
}

test("the sidebar keeps server markup for hydration and mounts only the visible navigation afterwards", async () => {
  assert.equal(await render({ mounted: false }), 1)
  assert.equal(await render({ wide: true }), 1)
  assert.equal(await render({ wide: true, hidden: true }), 0)
  assert.equal(await render({ open: true }), 1)
  assert.equal(await render({}), 0)
})
