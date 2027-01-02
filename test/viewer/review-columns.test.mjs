import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"
import * as ui from "vite-hub/ui"
import * as vue from "vue"
import { compileScript, parse } from "vue/compiler-sfc"
import { renderToString } from "vue/server-renderer"

const path = new URL("../../app/components/viewer/ViewerReviewLayout.vue", import.meta.url)
const { outputText } = transpileModule(
  compileScript(parse(readFileSync(path, "utf8")).descriptor, {
    id: "layout",
    inlineTemplate: true,
    templateOptions: { ssr: false },
  }).content,
  { compilerOptions: { module: ModuleKind.CommonJS } },
)
const modules = { vue, "vite-hub/ui": ui }
const layout = (useTemplateRef = vue.useTemplateRef) => {
  const exports = {}
  new Function(
    "require",
    "exports",
    "resolveComponent",
    "h",
    "computed",
    "watch",
    "useTemplateRef",
    "useMounted",
    "usePhoneSheet",
    "useKeyboardOpen",
    outputText,
  )(
    (id) => modules[id],
    exports,
    () => "span",
    vue.h,
    vue.computed,
    vue.watch,
    useTemplateRef,
    () => vue.ref(false),
    () => ({ held: vue.ref(false), handle: {} }),
    () => vue.ref(false),
  )
  return exports.default
}

const render = (props) => {
  modules["vite-hub/ui"] = ui
  return renderToString(
    vue.createSSRApp(() =>
      vue.h(
        layout(),
        { tab: null, review: true, hasComments: true, ticket: false, chat: false, threads: [], ...props },
        () => vue.h("p", "The Drop"),
      ),
    ),
  )
}

test("a Drop linked to a pull request opens in columns, with the preview as the home column", async () => {
  const html = await render({ home: "site" })
  assert.match(html, /The Drop/)
  assert.match(html, /data-slot="workbench-columns"/)
  assert.doesNotMatch(html, /data-tab="home"/, "the home column is not a panel tab")
  assert.doesNotMatch(html, /data-tab="review"/)
})

test("a doc with a tour link gets the preview next to it, and only then", async () => {
  const html = await render({ home: "markdown", preview: true, tab: "preview" })
  assert.match(html, /data-tab="preview"/)
  assert.match(html, /data-slot="workbench-tab-icon"/, "the close button takes the place of this icon")
  assert.doesNotMatch(await render({ home: "markdown" }), /data-tab="preview"/)
})

test("the sidebar offers Ticket and Chat without opening tabs until a reader chooses one", async () => {
  const both = await render({ tab: "launcher", ticket: true, chat: true })
  assert.match(both, /Ticket/)
  assert.match(both, /Chat/)
  assert.doesNotMatch(both, /data-tab=/)
  assert.match(await render({ tab: "launcher", review: false, ticket: true, chat: false }), /Ticket/)
  assert.doesNotMatch(await render({ tab: "launcher", ticket: false, chat: true }), /Ticket/)
  assert.match(await render({ tab: "ticket", ticket: true, chat: false }), /data-tab="ticket"/)
})

test("columns are stored per Drop kind, apart from the old panel layout", async () => {
  const seen = (props) => {
    const keys = []
    const Stub = vue.defineComponent({
      props: ["storageKey", "surfaces", "home"],
      setup: (p) => (keys.push(p), () => null),
    })
    modules["vite-hub/ui"] = { Workbench: Stub }
    return renderToString(
      vue.createSSRApp(() =>
        vue.h(layout(), {
          tab: null,
          review: true,
          hasComments: false,
          ticket: false,
          chat: false,
          threads: [],
          ...props,
        }),
      ),
    ).then(() => keys[0])
  }
  assert.equal((await seen({ home: "site" })).storageKey, "drop-review-columns-site")
  assert.equal((await seen({ home: "doc" })).storageKey, "drop-review-columns-doc")
  assert.equal((await seen({})).storageKey, "drop-review-tabs")
  const { surfaces, home } = await seen({ home: "site" })
  assert.equal(home, "home")
  assert.equal(surfaces.find((surface) => surface.id === "home").mainOnly, true, "the preview refuses the panel")
  assert.equal((await seen({ home: "doc" })).surfaces.find((surface) => surface.id === "home").mainOnly, false)
})

test("a Drop with no pull request, or a reader who is sent no link, keeps the panel layout", async () => {
  assert.doesNotMatch(await render({}), /workbench-columns/)
})

test("a saved comments tab waits for the reader, but visible columns and windows render immediately", async () => {
  const comments = (tab, kind) => {
    let placement = "panel"
    const Workbench = (_, { slots }) => {
      // Workbench can move a tab to a column without changing the selected panel tab.
      placement = kind
      return slots["surface-comments"]?.()
    }
    modules["vite-hub/ui"] = { Workbench }
    return renderToString(
      vue.h(
        layout(() => vue.ref({ locateSurface: () => ({ kind: placement }) })),
        { tab, review: false, hasComments: true, ticket: false, chat: true },
        { comments: ({ shown }) => vue.h("p", shown ? "Comment rows" : "Hidden rows") },
      ),
    )
  }
  assert.doesNotMatch(await comments(null, "panel"), /rows/)
  assert.doesNotMatch(await comments("meta", "panel"), /rows/)
  assert.match(await comments("comments", "panel"), /Comment rows/)
  assert.match(await comments(null, "column"), /Comment rows/)
  assert.match(await comments(null, "window"), /Comment rows/)
  assert.match(await comments("chat", "column"), /Comment rows/)
  assert.match(await comments("meta", "window"), /Comment rows/)
})

test("a restored timeline tab waits until opened to render its events", async () => {
  const Workbench = (_, { slots }) => slots["surface-timeline"]?.()
  modules["vite-hub/ui"] = { Workbench }
  const timeline = (tab) =>
    renderToString(
      vue.h(
        layout(),
        { tab, review: true, hasComments: false, ticket: false, chat: false },
        {
          timeline: () => vue.h("p", "Timeline events"),
        },
      ),
    )
  assert.doesNotMatch(await timeline("review"), /Timeline events/)
  assert.match(await timeline("timeline"), /Timeline events/)
})

test("a column or window restored from the saved layout shows its content before any tab is opened", async () => {
  const Workbench = (_, { slots }) =>
    ["review", "diff", "timeline", "activity", "details"].map((id) => slots[`surface-${id}`]?.())
  modules["vite-hub/ui"] = { Workbench }
  const located = {
    activity: { kind: "column" },
    details: { kind: "window" },
    review: { kind: "column", column: 1 },
    diff: { kind: "window" },
    timeline: { kind: "panel" },
  }
  const restored = layout(() => vue.ref({ locateSurface: (id) => located[id] ?? null }))
  const surface = (name) => (slot) => vue.h("p", `${name} ${slot.placed ? "on screen" : "waits"}`)
  const html = await renderToString(
    vue.h(
      restored,
      { tab: null, review: true, hasComments: false, ticket: false, chat: false, threads: [], details: true },
      {
        activity: surface("activity"),
        details: surface("details"),
        review: surface("review"),
        diff: surface("diff"),
        timeline: surface("timeline"),
      },
    ),
  )
  assert.match(html, /review on screen/)
  assert.match(html, /diff on screen/)
  assert.match(html, /activity on screen/)
  assert.match(html, /details on screen/)
  assert.doesNotMatch(html, /timeline/, "a tab in the closed panel still waits")
})
