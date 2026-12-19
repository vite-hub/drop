import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { chromium, firefox, webkit } from "playwright"
import { compile } from "tailwindcss"
import { ModuleKind, transpileModule } from "typescript"
import { build } from "vite-plus"
import { expect, test } from "vite-plus/test"
import { compileScript, compileStyle, parse } from "vue/compiler-sfc"
import { PREVIEW_SANDBOX } from "../../app/utils/feedback.ts"
import { injectRuntime, loadPicker } from "../../shared/plan-runtime.ts"
import { assertCommentIcon } from "./comment-icon.mjs"

await loadPicker()

const frameHtml = injectRuntime(
  `<!doctype html><button id="trigger">Open tooltip</button>
  <div role="tooltip" hidden>Demand tooltip</div><script>
    const trigger = document.querySelector('#trigger');
    const tip = document.querySelector('[role=tooltip]');
    trigger.addEventListener('click', () => { tip.hidden = false; });
    trigger.addEventListener('blur', () => { tip.hidden = true; });
  </script>`,
  false,
  0,
  true,
)

// Mount the real dock, ⋯ menu, whole-page tab and nested preview toolbar with their production CSS.
const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL("../../", import.meta.url)).replaceAll("\\", "/")
const components = new Map()
const candidates = [
  "grid-cols-[1fr]",
  "grid-cols-[0fr]",
  "max-sm:hidden",
  "invisible",
  "min-h-24",
  "flex-wrap",
  "flex-nowrap",
  "[&_[role=group]]:flex-nowrap",
  "order-first",
  "basis-full",
  "rounded-[18px]",
  "surface-comment",
]
let styles = readFileSync(require.resolve("tailwindcss/preflight.css"), "utf8")
styles += readFileSync(root + "node_modules/@vite-hub/ui/dist/styles.css", "utf8")
for (const name of [
  "ViewerPresence",
  "ViewerTyping",
  "ViewerReviewDock",
  "ViewerDecision",
  "ViewerGitHubReview",
  "ViewerReviewLayout",
  "ViewerMoreMenu",
  "ViewerPageComposer",
  "ViewerPhoneBar",
  "ViewerPageTab",
  "ViewerToolbar",
  "ViewerVariants",
  "ViewerItemsTab",
  "ViewerCommentsSegment",
  "ViewerFolderNav",
]) {
  const { descriptor } = parse(readFileSync(`${root}app/components/viewer/${name}.vue`, "utf8"))
  const id = `data-v-${name}`
  let code = transpileModule(compileScript(descriptor, { id, inlineTemplate: true }).content, {
    compilerOptions: { module: ModuleKind.ESNext },
  }).outputText
  if (descriptor.styles.length) {
    styles += compileStyle({ source: descriptor.styles[0].content, id, scoped: true }).code
    code =
      code.replace("export default", "const component =") + `\ncomponent.__scopeId = "${id}"; export default component`
  }
  components.set(name, code)
  for (const match of descriptor.scriptSetup.content.matchAll(/"([^"]*)"/g)) candidates.push(...match[1].split(/\s+/))
  for (const match of descriptor.template.content.matchAll(/class="([^"]*)"/g))
    candidates.push(...match[1].split(/\s+/))
}
// The app's fonts and neutral tokens, so type metrics and the circles' fills are the ones people see.
const font = (family, file) =>
  `@font-face{font-family:"${family}";font-weight:100 900;src:url(data:font/woff2;base64,${readFileSync(root + file).toString("base64")}) format("woff2")}`
styles +=
  font("Geist Variable", "node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2") +
  font("Geist Mono Variable", "node_modules/@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2") +
  `:root{--font-sans:"Geist Variable",ui-sans-serif,system-ui,sans-serif;--font-mono:"Geist Mono Variable",ui-monospace,monospace;
  --ui-bg:#fff;--ui-bg-elevated:#f5f5f5;--ui-bg-inverted:#171717;--ui-text-inverted:#fff;--ui-text-highlighted:#171717;
  --ui-text-toned:#525252;--ui-text-muted:#737373;--ui-text-dimmed:#a3a3a3;--ui-border:#e5e5e5;--ui-border-accented:#d4d4d4;--ui-border-inverted:#171717}
  body{font-family:var(--font-sans)}`
const surfaces = readFileSync(root + "app/assets/css/main.css", "utf8").match(
  /^@utility surface-(?:comment|review) \{[\s\S]*?^\}/gm,
)
const utilities = await compile(
  `@theme { --spacing: .25rem; --breakpoint-sm: 40rem; --container-3xl: 48rem; } ${surfaces.join("\n")} @tailwind utilities;`,
)
styles += readFileSync(root + "shared/comment-activity.css", "utf8")
styles += ".review-toolbar .avatar { width:20px; height:20px }"
styles += utilities.build([...candidates, "absolute", "z-30", "fixed", "z-[60]"])

const entry = `
  import * as Vue from "vue"
  import * as VueUse from "@vueuse/core"
  import { PopoverRoot, PopoverTrigger, PopoverPortal, PopoverContent } from "reka-ui"
  import Presence from "ViewerPresence"
  import Typing from "ViewerTyping"
  import Dock from "ViewerReviewDock"
  import Decision from "ViewerDecision"
  import { DialogRoot, DialogPortal, DialogContent, DialogTitle, DialogDescription } from "reka-ui"
  import Comments from "ViewerCommentsSegment"
  import Layout from "ViewerReviewLayout"
  import Review from "ViewerGitHubReview"
  import More from "ViewerMoreMenu"
  import Composer from "ViewerPageComposer"
  import PageTab from "ViewerPageTab"
  import PhoneBar from "ViewerPhoneBar"
  import Toolbar from "ViewerToolbar"
  import Variants from "ViewerVariants"
  import ItemsTab from "ViewerItemsTab"
  import FolderNav from "ViewerFolderNav"
  import { useViewerPopoverReturn } from "${root}app/composables/useViewerPopoverReturn.ts"
  import { usePasteSend } from "${root}app/composables/usePasteSend.ts"
  import { useKeyboardOpen } from "${root}app/composables/useKeyboardOpen.ts"
  import { toggleOption, writeAnswer } from "${root}app/utils/decision-answer.ts"
  import { waitsOnReader } from "${root}app/utils/comment-threads.ts"
  import { messageTime, messageTimeTitle } from "${root}app/utils/format.ts"
  Object.assign(window, Vue, VueUse, { usePasteSend, useKeyboardOpen })
  window.waitsOnReader = waitsOnReader
  // The thread's clock: 3 Dec 2026, 14:30 in the reader's time zone.
  window.useRelativeNow = () => Vue.ref(new Date(2026, 11, 3, 14, 30).getTime())
  window.toggleOption = toggleOption
  window.writeAnswer = writeAnswer
  window.useViewerPopoverReturn = useViewerPopoverReturn
  window.useHead = () => {}
  window.usePageCardAtTop = () => Vue.ref(false)
  window.useInboxDelivery = () => ({ account: () => undefined })
  window.useMe = () => ({ data: Vue.ref({ name: "Maxi", image: null }) })
  window.canvasViewOn = () => null
  window.sent = []
  window.toasts = []
  window.picked = []
  const appPage = Vue.ref(undefined)
  window.useImagePicks = () => {
    const picks = Vue.shallowRef([])
    return {
      picks,
      problem: Vue.ref(),
      files: Vue.computed({
        get: () => picks.value.map(pick => pick.file),
        set: files => { picks.value = files.map(file => ({ file, url: "" })) },
      }),
      add: files => { picks.value = [...picks.value, ...files.map(file => ({ file, url: "" }))] },
      remove: pick => { picks.value = picks.value.filter(item => item !== pick) },
      clear: () => { picks.value = [] },
      open: () => {},
      paste: () => {},
      drop: event => { picks.value = [...event.dataTransfer.files].map(file => ({ file, url: "" })) },
    }
  }
  window.useNotify = () => ({ done: title => window.toasts.push(title) })
  window.injectSiteCommentFields = () => undefined
  window.injectDropComments = () => ({
    user: { id: "me", name: "Me" },
    people: Vue.ref([]),
    users: async () => [],
    addPageComment: async (body, files) => {
      if (window.failSend) return { error: "Offline. Try again." }
      window.sent.push({ kind: "page", body, files: files.length, ...(appPage.value ? { page: appPage.value } : {}) })
      return { value: window.queueSend ? { delivery: { state: "queued" } } : {} }
    },
  })
  const pick = id => () => window.picked.push(id)
  const menu = [
    [
      { label: "Share…", usageControl: "share", onSelect: pick("share") },
      { label: "Activity", kbds: ["H"], onSelect: pick("details") },
      { label: "Download original", kbds: ["D"], to: "#download" },
      { label: "Lifetime", slot: "value", value: "Forever", disabled: true },
    ],
    [
      {
        label: "Width", slot: "value", value: "Wide", kbds: ["W"],
        children: [["Readable", "Wide", "Widest"].map(label => ({ label, type: "checkbox", checked: label === "Wide", onSelect: pick(label) }))],
      },
      { label: "Rulers and guides", kbds: ["U"], type: "checkbox", checked: false, onSelect: pick("rulers") },
    ],
    [{ label: "Move to Trash", color: "error", onSelect: pick("trash") }],
  ]
  const app = Vue.createApp({
    setup() {
      const open = Vue.ref(false)
      const params = new URL(location.href).searchParams
      if (params.has("github")) {
        window.useNotify = () => ({ say() {} })
        window.keys = { pullDrops: id => "pull-drops:" + id }
        window.useApi = () => ({ data: Vue.ref([]), refresh: async () => {} })
        const tab = Vue.ref(null)
        return () => Vue.h("div", { style: "display:flex;height:100dvh" }, [
          Vue.h(Layout, {
            tab: tab.value, review: true, agent: false, hasComments: !params.has("folder"), onReview: () => tab.value = "review", onDiff: () => tab.value = "diff",
            onComments: () => tab.value = "comments", onClose: () => tab.value = null,
          }, {
            default: () => Vue.h("main", { style: "flex:1" }, Vue.h("button", { onClick: () => tab.value = "review" }, "Review")),
            review: () => Vue.h(Review, { dropId: "doc", review: { connected: true, repo: "owner/repo", number: 12 }, open: true, refreshTarget: async () => {} }),
            diff: () => Vue.h("p", "Diff"),
            comments: () => Vue.h("textarea", { "aria-label": "Comment draft" }),
          }),
        ])
      }
      const withPrompt = params.has("prompt")
      const commenting = Vue.ref(!withPrompt && !params.has("idle"))
      const zen = params.has("zen")
      const button = label => Vue.h("button", null, label)
      if (params.has("decision")) {
        const decision = {
          id: "approach",
          question: "Which approach should we take?",
          options: Array.from({ length: 9 }, (_, index) => ({
            title: "Option " + (index + 1),
            detail: "This explanation wraps across lines on a phone. ".repeat(4),
          })),
        }
        if (params.has("multiple")) decision.multiple = true
        if (params.has("rich")) decision.options = [
          { title: "Short title", recommended: "Recommended" },
          { title: "A title that is long enough to wrap onto a second line in a narrow panel", detail: "And a detail that wraps too, across a few more lines of text." },
          { title: "Title", detail: "Detail after a short title, long enough that it wraps under the circle onto another line." },
          { title: "Plain" },
        ]
        if (params.has("replies")) {
          const start = "One queue handles our local builds and tests. The shortest jobs run first"
          decision.question = "Which reply should we send?"
          decision.options = [
            { title: start + "…", detail: start + ", so a quick check can finish while the next build waits." },
            { title: "Use a second machine", detail: "Send longer builds to another machine when the queue fills up." },
            { title: "Wait…", detail: "Waiting gives us time." },
          ]
        }
        // With ?cards, the question is a poll with columns: each option a picture card.
        if (params.has("cards")) {
          decision.columns = 3
          decision.options = decision.options.map((option, index) => ({
            title: option.title,
            image: { src: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="hsl(' + index * 40 + ' 40% 60%)"/></svg>'), alt: "Photo " + (index + 1) },
          }))
        }
        const next = params.has("longQuestion") ? "What comes next, once the first version is live and people have read it? ".repeat(2).trim() : "What comes next?"
        const questions = params.has("multipleQuestions") ? [decision, { ...decision, id: "next", question: next }] : [decision]
        // With ?saves, an answer comes back as the question's pick, as the server would return it.
        const picks = Vue.ref(questions.map(() => null))
        const busy = Vue.ref(false)
        const save = (index, answer) => {
          const choices = answer.options.map((option) => ({ option, title: questions[index].options[option].title }))
          picks.value = picks.value.map((pick, at) => at === index ? { id: questions[index].id, choices, text: answer.text, question: questions[index].question, version: 1, at: 1, by: null } : pick)
        }
        if (params.has("retry")) {
          picks.value[0] = {
            id: decision.id, choices: [], text: "Original", question: decision.question, version: 1, at: 1, by: null,
            images: [{ id: "old", filename: "old.png", url: "data:image/png;base64," }],
          }
        }
        // With ?answered, the first question already has an answer.
        if (params.has("answered")) save(0, { options: [1], text: "" })
        const at = (hour, minute) => new Date(2026, 11, 3, hour, minute).getTime()
        const threads = params.has("thread")
          ? [[
              { id: "a", body: "Which one is faster?", by: "Sam", agent: null, version: 1, at: at(12, 6), editedAt: null, mine: false },
              { id: "b", body: "The second", by: "Max", agent: null, version: 1, at: at(14, 25), editedAt: at(14, 26), mine: true },
            ]]
          : undefined
        // With ?votes, the first question shows its results once answered: the reader's pick, and with ?votes=team five others'.
        const face = (hue) => "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4" fill="hsl(' + hue + ' 55% 45%)"/></svg>')
        const others = [["Ana", 1, face(190)], ["Leo", 1], ["Mia", 1, face(30)], ["Noor", 1, face(270)], ["Sam", 2]].map(([by, option, image]) => ({
          id: decision.id, choices: [{ option, title: decision.options[option].title }], question: decision.question, version: 1, at: 1, by, ...(image ? { image } : {}),
        }))
        const votes = () => params.has("votes") && picks.value[0]
          ? [[{ ...picks.value[0], by: "Max", image: face(140), mine: true }, ...(params.get("votes") === "team" ? others : [])]]
          : undefined
        const answerQuestion = (index, answer, onSaved) => {
          window.answer = answer
          if (params.has("saves")) save(index, answer)
          if (params.has("retry")) {
            busy.value = true
            window.finishDecisionSave = success => {
              if (success) {
                save(index, answer)
                picks.value[index].images = [{ id: "new", filename: "saved.png", url: "data:image/png;base64," }]
              }
              busy.value = false
              onSaved?.(success)
            }
          }
        }
        // With ?general, the Page tab stands beside the questions; with ?variants, a prototype's items step from the same row.
        const shownVariant = Vue.ref(2)
        const canvas = Vue.ref(false)
        const items = ["Lista", "Tarjetas", "Tabla", "Mapa"].map((label) => ({ id: label.toLowerCase(), label }))
        const step = (command, index) => {
          (window.commands ??= []).push(command)
          if (command === "next") shownVariant.value = (shownVariant.value + 1) % items.length
          if (command === "prev") shownVariant.value = (shownVariant.value + items.length - 1) % items.length
          if (command === "show") shownVariant.value = index
          if (command === "canvas") canvas.value = true
        }
        if (params.has("variants")) VueUse.onKeyStroke(true, event => {
          if (event.defaultPrevented || event.repeat || !/^[1-9]$/.test(event.key)) return
          answerQuestion(0, toggleOption(decision, picks.value[0], Number(event.key) - 1))
        })
        const mobileModal = params.has("mobileModal")
        const collapsed = Vue.ref(mobileModal)
        return () => Vue.h(Dock, { open: params.has("comments"), heading: "none", label: "Comments", overlay: true }, {
          panel: () => Vue.h("p", "An open comment"),
          decision: () => [
            Vue.h(Decision, {
              hidden: withPrompt && commenting.value,
              ref: (it) => (window.pill = it), decisions: questions, picks: picks.value, votes: votes(), version: 1, threads, busy: busy.value, onAnswer: answerQuestion,
              ...(mobileModal ? { fullScreenOnPhone: true, collapsed: collapsed.value, "onUpdate:collapsed": value => (collapsed.value = value) } : {}),
            }),
            params.has("general") ? Vue.h(PageTab, { comments: [], canComment: !withPrompt || commenting.value, mode: withPrompt && commenting.value, visible: true }) : null,
            params.has("variants") && !canvas.value ? Vue.h(ItemsTab, { state: { canvas: false, zoom: 100, current: shownVariant.value, variants: items }, onCommand: step }) : null,
          ],
          toolbar: () => withPrompt ? Vue.h("button", { onClick: () => { commenting.value = !commenting.value } }, "Comments") : params.has("variants") ? [
            Vue.h(Variants, { state: { canvas: canvas.value, zoom: 100, current: shownVariant.value, variants: items }, version: 1, onCommand: step }),
            button("Comments"),
          ] : mobileModal ? [Vue.h("button", { onClick: event => window.pill.answerFrom(event) }, "Answer"), button("Comments")] : button("Tools"),
        })
      }
      if (zen) return () => Vue.h(Dock, { open: false, heading: "none", label: "Comments", overlay: true, folded: true }, {
        handle: () => "Tools",
        toolbar: () => Vue.h("button", { onClick: () => frames[0].postMessage({ __drop: true, type: "tool", tool: "comment" }, "*") }, "Comment"),
      })
      if (params.has("focusReturn")) {
        const dock = Vue.ref(null)
        const tool = Vue.ref(null)
        const open = Vue.ref(true)
        const focusReturn = useViewerPopoverReturn(() => dock.value.focusTool(tool.value))
        window.closeTool = async outside => {
          if (outside) focusReturn.onInteractOutside()
          open.value = false
          await Vue.nextTick()
          focusReturn.onCloseAutoFocus(new Event("close-auto-focus", { cancelable: true }))
        }
        return () => Vue.h(Dock, { ref: dock, open: false, heading: "none", label: "Comments", overlay: true, folded: !open.value }, {
          handle: () => "Tools",
          toolbar: () => Vue.h("button", { ref: tool }, "More"),
        })
      }
      // With ?phone, the dock is a phone's: no pill, and the comment bar on the bottom edge.
      if (params.has("phone")) return () => Vue.h(Dock, { open: false, heading: "none", label: "Comments", overlay: true, docked: true, bare: true }, {
        toolbar: () => button("Tools"),
        bar: () => Vue.h(PhoneBar, { count: 2, open: false, onMore: () => { window.more = (window.more ?? 0) + 1 } }),
      })
      const hasCanvas = params.has("canvas")
      const inFolder = params.has("folder")
      const folderItems = ["Plan", "Pull request", "Notes"].map((title, index) => ({
        id: "d" + index, link: "l" + index, slug: "", title, kind: "markdown", approved: false, pr: index === 1,
      }))
      const folderLink = item => "/drops/" + item.id
      const dock = Vue.ref(null)
      const showList = Vue.ref(false)
      const pageTabRef = Vue.ref(null)
      function showComments() {
        pageTabRef.value?.close("never")
        showList.value = true
      }
      window.showComments = showComments
      if (params.has("app")) appPage.value = "home.html"
      window.changeAppPage = path => { appPage.value = path }
      const hand = Vue.ref(params.has("hand"))
      const spacer = () => Vue.h("span", { "aria-hidden": true, class: "w-1 shrink-0 max-sm:hidden" })
      // Maxi reads. With ?mine, every note is his and nobody answered; otherwise an agent answered his and Ana wrote hers.
      const mine = params.has("mine")
      const wholePage = Array.from({ length: Number(params.get("composer")) }, (_, index) => ({
        id: "c" + index, kind: "page", body: "Earlier note " + (index + 1), resolved: false, resolvedAt: null,
        authorId: index && !mine ? "u2" : "u1", authorName: index && !mine ? "Ana" : "Maxi", authorImage: null,
        mine: !index || mine, agent: null,
        replies: index || mine ? [] : [{ id: "r", body: "Done in v2", mine: true, agent: { name: "Claude", image: null } }],
      }))
      window.opened = []
      const pageTabVisible = Vue.ref(true)
      const drafts = new Set()
      window.setPageTabVisible = visible => { pageTabVisible.value = visible }
      window.draftCount = () => drafts.size
      window.addEventListener("keydown", event => {
        if (event.key === "Escape" && event.target.closest?.("[data-page-tab]") && !event.defaultPrevented)
          commenting.value = false
      })
      const pageTab = () => params.has("composer")
        ? Vue.h(PageTab, {
            ref: pageTabRef,
            comments: wholePage,
            canComment: !withPrompt || commenting.value,
            mode: withPrompt && commenting.value,
            visible: pageTabVisible.value,
            draftKey: appPage.value,
            onDraftChange: (id, pending) => { if (pending) drafts.add(id); else drafts.delete(id) },
            onExpand: () => { showList.value = false },
            onOpen: comment => window.opened.push(comment.id),
          })
        : null
      return () => [Vue.h(Dock, { ref: dock, open: showList.value, onClose: () => { showList.value = false }, heading: "none", label: "Comments", overlay: true }, {
        panel: () => "Comment list",
        decision: pageTab,
        ...(inFolder ? {
          below: () => Vue.h(FolderNav, {
            folder: "Reviews", list: { to: "/drops/folder", items: folderItems, link: folderLink },
            items: folderItems, at: 1, to: folderLink,
          }),
        } : {}),
        toolbar: () => withPrompt ? [
          ...["Drop", "View", "Mark"].map(label => Vue.h("button", { style: { width: "44px" } }, label)),
          Vue.h("button", { "aria-label": "Copy prompt", "data-pill-icon": "", "data-usage": "copy-prompt" }),
          Vue.h(Comments, { on: commenting.value, count: 1, unseen: Number(params.get("unseen")), listOpen: false, canUseMode: true, pins: true, pinsShown: true, onToggle: () => { commenting.value = !commenting.value } }),
          ...["Share", "Tools", "More"].map(label => Vue.h("button", { style: { width: "44px" } }, label)),
        ] : [
          ...(hasCanvas ? [] : [Vue.h(Comments, { on: false, count: 0, canUseMode: false, listOpen: showList.value, onToggle: showComments })]),
          ...(hasCanvas ? [
            Vue.h(Variants, {
              state: { canvas: true, zoom: 100, tool: hand.value ? "hand" : "move", current: 0, variants: [{ id: "v-first", label: "First" }] },
              onCommand: command => { (window.commands ??= []).push(command); if (command === "move") hand.value = false },
            }),
            spacer(),
            Vue.h(Comments, { on: false, count: params.has("pins") ? 42 : params.has("unseen") ? 1 : 0, unseen: Number(params.get("unseen")), canUseMode: true, listOpen: false, pins: params.has("pins"), pinsShown: false, onToggle: () => { window.toggles = (window.toggles ?? 0) + 1 } }),
          ] : []),
          params.has("presence") ? Vue.h("button", { "aria-label": "Share drop. Here now: Codex" }, Vue.h(Presence, {
            people: [{ id: "agent", name: "Codex", agent: { owner: "Ada" }, typing: { thread: 1 } }],
          })) : null,
          Vue.h(More, {
            open: open.value, "onUpdate:open": value => open.value = value,
            pop: false, details: true, history: true, items: menu,
          }),
        ],
      }), Vue.h("output", { id: "dock-top", hidden: true }, dock.value?.top)]
    },
  })
  // Nuxt auto-imports these into the template too; here they reach it as globals.
  Object.assign(app.config.globalProperties, { messageTime, messageTimeTitle })
  const passthrough = { setup: (_, { slots }) => () => slots.default?.() }
  app.component("UiTooltip", passthrough)
  app.component("UiPopover", {
    props: { open: Boolean, content: Object, ui: Object },
    emits: ["update:open"],
    setup: (props, { slots, emit }) => () => Vue.h(PopoverRoot, {
      open: props.open, "onUpdate:open": open => emit("update:open", open),
    }, () => [
      Vue.h(PopoverTrigger, { asChild: true }, slots.default),
      Vue.h(PopoverPortal, null, () => Vue.h(PopoverContent, { ...props.content, class: props.ui?.content }, slots.content)),
    ]),
  })
  // Drop's menu, as plain rows in the body: a group of items, a row's trailing slot, and a submenu that opens under its row.
  app.component("UiDropdownMenu", {
    props: { open: Boolean, items: Array, portal: { type: [Boolean, Object], default: true } },
    emits: ["update:open"],
    setup: (props, { slots, emit }) => {
      const sub = Vue.shallowRef()
      const row = item => {
        const checkbox = item.type === "checkbox"
        const press = event => {
          if (item.children) return (sub.value = sub.value === item ? undefined : item)
          item.onSelect?.(event)
          emit("update:open", false)
        }
        return [
          Vue.h(item.to ? "a" : "button", {
            role: checkbox ? "menuitemcheckbox" : "menuitem",
            "aria-checked": checkbox ? String(Boolean(item.checked)) : undefined,
            "aria-haspopup": item.children ? "menu" : undefined,
            disabled: item.disabled,
            href: item.to,
            onClick: press,
          }, [slots[(item.slot ?? "item") + "-label"]?.({ item }) ?? item.label, " ", slots[item.slot + "-trailing"]?.({ item }) ?? (item.kbds ?? []).map(kbd => Vue.h("kbd", null, kbd))]),
          item.children && sub.value === item
            ? Vue.h("div", { role: "menu", "aria-label": item.label }, item.children.flat().map(row))
            : null,
        ]
      }
      return () => [
        Vue.h("span", { style: "display: contents", onClick: () => emit("update:open", !props.open) }, slots.default?.()),
        props.open
          ? Vue.h(Vue.Teleport, { to: props.portal === true ? "body" : props.portal }, Vue.h("div", { role: "menu", "aria-label": "More", style: "position: fixed; right: 8px; bottom: 64px; display: grid" }, props.items.flat().map(row)))
          : null,
      ]
    },
  })
  app.component("UiRadioGroup", { render: () => null })
  app.component("UiTextarea", { setup: () => () => Vue.h("textarea") })
  app.component("UiKbd", { props: { value: String }, setup: props => () => Vue.h("kbd", null, props.value) })
  app.component("UiModal", {
    props: { open: Boolean, title: String, content: Object },
    emits: ["update:open"],
    setup: (props, { slots, emit }) => () => Vue.h(DialogRoot, { open: props.open, "onUpdate:open": value => emit("update:open", value) }, () =>
      Vue.h(DialogPortal, null, () => Vue.h(DialogContent, props.content, () => [
        Vue.h(DialogTitle, { hidden: true }, () => props.title),
        Vue.h(DialogDescription, { hidden: true }),
        slots.content?.(),
      ])),
    ),
  })
  app.component("UiButton", {
    setup: (_, { attrs }) => () => Vue.h("button", { type: "button", ...attrs }, [Vue.h("span", { style: "display:inline-block;width:16px;height:16px", "aria-hidden": "true" })]),
  })
  app.component("ViewerImagePicks", { render: () => null })
  app.component("ViewerPageComposer", Composer)
  app.component("ViewerTyping", Typing)
  // The questions' faces (3xs) draw their picture or initial; the other avatars stay a bare box.
  app.component("UiAvatar", {
    props: ["src", "alt", "size"],
    setup: (props) => () => props.size === "3xs"
      ? Vue.h("span", { class: "avatar", style: "display:inline-grid;place-items:center;overflow:hidden;width:16px;height:16px;border-radius:9999px;background:var(--ui-bg-elevated);font-size:8px;font-weight:500" },
          props.src ? Vue.h("img", { src: props.src, alt: props.alt, style: "width:100%;height:100%" }) : props.alt?.[0])
      : Vue.h("span", { class: "avatar" }),
  })
  app.component("Icon", { render: () => Vue.h("svg", { class: "iconify", width: "1em", height: "1em", "aria-hidden": "true" }) })
  app.component("NuxtLink", { setup: (_, { attrs, slots }) => () => Vue.h("a", { ...attrs, href: "#download" }, slots.default?.()) })
  app.component("ViewerDeviceButton", { render: () => Vue.h("button", { "aria-label": "Device mode" }, "Device") })
  app.mount("#app")
`
const bundle = await build({
  configFile: false,
  logLevel: "silent",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  resolve: { alias: { "#shared": root + "shared", "~": root + "app" } },
  plugins: [
    {
      name: "dock-fixture",
      resolveId(id) {
        return id.endsWith("fixture") ? "\0fixture" : components.has(id) ? "\0" + id : undefined
      },
      load: (id) => (id === "\0fixture" ? entry : components.get(id.slice(1))),
    },
  ],
  build: {
    write: false,
    lib: { entry: "\0fixture", formats: ["es"] },
    // ViewerDecision loads its Markdown renderer with import(); the page runs this one script.
    rolldownOptions: { output: { codeSplitting: false } },
  },
})
const script = (Array.isArray(bundle) ? bundle[0] : bundle).output.find(
  (item) => item.type === "chunk" && item.isEntry,
).code

test("GitHub review on folders only offers the review form", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await openDock(page, "?github&folder")
    await page.getByRole("button", { name: "Review", exact: true }).click()
    const review = page.getByRole("tab", { name: "Pull request" })
    await review.waitFor()
    assert.equal(await review.evaluate((el) => el === document.activeElement), true)
    assert.deepEqual(await page.getByRole("tab").allTextContents(), ["Pull request", "Diff", "Timeline"])
    assert.equal(await page.getByLabel("Comment draft").count(), 0)
  } finally {
    await browser.close()
  }
}, 15000)

test("GitHub review pushes the document aside and keeps both drafts across tabs", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, reducedMotion: "reduce" })
    await openDock(page, "?github")
    const width = () => page.locator("main").evaluate((el) => el.clientWidth)
    assert.equal(await width(), 1200)
    await page.getByRole("button", { name: "Review", exact: true }).click()
    const review = page.getByRole("tab", { name: "Pull request" })
    await review.waitFor()
    const pushed = await width()
    assert.ok(pushed <= 1200 - 384)
    assert.equal(await page.getByRole("complementary", { name: "Review panel" }).evaluate((el) => el.clientWidth), 384)
    assert.equal(await review.evaluate((el) => el === document.activeElement), true)
    await page.getByRole("separator").press("ArrowLeft")
    assert.equal(await width(), pushed - 16)
    await page.getByLabel("Message").fill("Ready")
    await page.getByRole("tab", { name: "All comments" }).click()
    await page.getByLabel("Comment draft").fill("Check this")
    await review.click()
    assert.equal(await page.getByLabel("Message").inputValue(), "Ready")
    await page.keyboard.press("ArrowRight")
    await page.getByRole("tab", { name: "Diff", selected: true }).waitFor()
    await page.keyboard.press("ArrowRight")
    assert.equal(await page.getByRole("textbox", { name: "Comment draft" }).inputValue(), "Check this")
    await page.getByRole("button", { name: "Close review panel" }).click()
    assert.equal(await width(), 1200)
    await page.getByRole("button", { name: "Review", exact: true }).click()
    await review.waitFor()
    await page.keyboard.press("Escape")
    assert.equal(await width(), 1200)
    await page.setViewportSize({ width: 320, height: 640 })
    await page.getByRole("button", { name: "Review", exact: true }).click()
    assert.equal(
      await page
        .getByRole("complementary", { name: "Review panel" })
        .evaluate((el) => el.clientWidth === 320 && el.scrollWidth === 320),
      true,
    )
  } finally {
    await browser.close()
  }
}, 15000)

test("working dots overlap the avatar even when the toolbar enlarges touch targets", async () => {
  const browser = await chromium.launch()
  try {
    for (const hasTouch of [false, true]) {
      const page = await browser.newPage({ viewport: { width: hasTouch ? 390 : 1240, height: 933 }, hasTouch })
      await openDock(page, "?presence")
      const button = page.getByRole("button", { name: /Here now: Codex/ })
      const avatar = await button.locator(".avatar").boundingBox()
      const dots = await button.locator(".drop-dots").boundingBox()
      assert.equal(dots.x + dots.width / 2, avatar.x + avatar.width / 2)
      assert.ok(dots.y < avatar.y + avatar.height && dots.y + dots.height > avatar.y + avatar.height)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}, 15_000)

test("opening another question's row preserves each written draft", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    page.setDefaultTimeout(5000)
    await openDock(page, "?decision&multipleQuestions&general&prompt")
    const input = page.locator(".panel[data-open] textarea")
    const row = (name) => page.getByRole("button", { name, exact: true })
    assert.equal(await page.locator(".panel[data-open]").count(), 1, "one question is open at a time")
    await input.fill("First draft")
    await row("2. What comes next?").click()
    assert.equal(await input.inputValue(), "")
    await input.fill("Second draft")
    await row("Comments").click()
    await page.getByRole("textbox", { name: "Comment on this item" }).waitFor()
    assert.equal(await page.getByRole("region", { name: "Questions" }).isVisible(), false)
    await row("Comments").click()
    assert.equal(await input.inputValue(), "Second draft")
    await row("1. Which approach should we take?").click()
    assert.equal(await input.inputValue(), "First draft")
    await row("2. What comes next?").click()
    assert.equal(await input.inputValue(), "Second draft")
    await row("2. What comes next?").click()
    assert.equal(await page.locator(".panel[data-open]").count(), 0, "a second click closes the row")
  } finally {
    await browser.close()
  }
}, 15_000)

test("with questions, the Page tab waits beside them, and folds into one pair of tabs with Question", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, reducedMotion: "reduce" })
    page.setDefaultTimeout(5000)
    await openDock(page, "?decision&general")
    const general = page.getByRole("button", { name: "Comment on the whole page", exact: true })
    assert.equal((await general.innerText()).trim(), "Page", "beside a question, the tab keeps to one word")
    await page.locator('[data-decision] [aria-label="Fold"]').click()
    const question = await page.locator("[data-decision][data-collapsed]").boundingBox()
    const tab = await page.locator("[data-page-tab] .page-tab").boundingBox()
    assert.ok(Math.abs(question.x + question.width - 1 - tab.x) <= 0.5, "the two tabs share one border")
    assert.equal(Math.round(question.y + question.height), Math.round(tab.y + tab.height), "and sit on the same edge")
  } finally {
    await browser.close()
  }
}, 30_000)

test("a prototype's items step from the row of tabs, beside Question and Page: the name and n / N, then next and previous", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, reducedMotion: "reduce" })
    page.setDefaultTimeout(5000)
    await openDock(page, "?decision&general&variants")
    const count = page.locator("[data-variant-count]")
    const shown = async () => (await count.innerText()).replace(/\s+/g, " ").trim()
    assert.equal(await shown(), "Tabla 3 / 4")
    assert.equal(await count.getAttribute("aria-label"), "Tabla, 3 of 4. Show every item")
    assert.equal(await page.locator(".review-toolbar [data-variant-count]").count(), 0, "the pill keeps to its tools")
    const group = page.getByRole("group", { name: "Prototype" })
    await group.getByRole("button", { name: "Next", exact: true }).click()
    assert.equal(await shown(), "Mapa 4 / 4")
    await group.getByRole("button", { name: "Previous", exact: true }).click()
    await group.getByRole("button", { name: "Previous", exact: true }).click()
    assert.equal(await shown(), "Tarjetas 2 / 4")
    await count.focus()
    await page.keyboard.press("ArrowRight")
    assert.equal(await shown(), "Tabla 3 / 4", "→ steps from the tab too")
    assert.equal(
      await group.getByRole("button", { name: "Canvas" }).count(),
      0,
      "Canvas waits in the list behind the count",
    )
    await page.locator('[data-decision] [aria-label="Fold"]').click()
    const question = await page.locator("[data-decision][data-collapsed]").boundingBox()
    const general = await page.locator("[data-page-tab] .page-tab").boundingBox()
    const tab = await page.locator("[data-items-tab]").boundingBox()
    assert.ok(Math.abs(question.x + question.width - 1 - general.x) <= 0.5, "Question and Page share a border")
    assert.ok(Math.abs(general.x + general.width - 1 - tab.x) <= 0.5, "and so do Page and the items")
    assert.equal(Math.round(general.y + general.height), Math.round(tab.y + tab.height), "on the same edge")
    const pill = await page.locator(".review-toolbar").boundingBox()
    assert.ok(question.x < pill.x && tab.x + tab.width > pill.x + pill.width, "the row is wider than this pill")
    assert.equal(Math.round(tab.y + tab.height - 1), Math.round(pill.y + 8), "each tab reaches 8px behind the pill")
    assert.equal(Math.round(general.y + general.height - 1), Math.round(pill.y + 8), "and so does Page")
    const corners = await page.evaluate(() => {
      const radius = (selector, corner) => getComputedStyle(document.querySelector(selector))[corner]
      return [
        radius("[data-decision][data-collapsed]", "borderBottomLeftRadius"),
        radius("[data-decision][data-collapsed]", "borderBottomRightRadius"),
        radius("[data-page-tab] .page-tab", "borderBottomLeftRadius"),
        radius("[data-items-tab]", "borderBottomRightRadius"),
      ]
    })
    assert.deepEqual(corners, ["8px", "0px", "0px", "8px"], "only the row's outer corners round")
    const onPill = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest(".review-toolbar") !== null,
      { x: pill.x + pill.width / 2, y: pill.y + 0.5 },
    )
    assert.ok(onPill, "the pill covers the tabs' bottom border")
  } finally {
    await browser.close()
  }
}, 30_000)

test("an open card sits on the pill, and the other tabs stay in view above it, tucked behind its top edge", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, reducedMotion: "reduce" })
    page.setDefaultTimeout(5000)
    await openDock(page, "?decision&general&variants")
    const checkStack = async (cardSelector, otherTab) => {
      const tabs = [otherTab, "[data-items-tab]"]
      await expect
        .poll(() =>
          page.evaluate(
            ({ cardSelector, tabs }) => {
              const card = document.querySelector(cardSelector)
              if (!card || tabs.some((selector) => !document.querySelector(selector))) return null
              const cardBox = card.getBoundingClientRect()
              const pillBox = document.querySelector(".review-toolbar").getBoundingClientRect()
              return {
                pillGap: Math.round(pillBox.top - cardBox.bottom),
                tabs: tabs.map((selector) => {
                  const tab = document.querySelector(selector).getBoundingClientRect()
                  const hit = document.elementFromPoint(tab.left + tab.width / 2, tab.bottom - 2)
                  return { selector, tuck: Math.round(tab.bottom - 1 - cardBox.top), covered: card.contains(hit) }
                }),
              }
            },
            { cardSelector, tabs },
          ),
        )
        .toEqual({ pillGap: 8, tabs: tabs.map((selector) => ({ selector, tuck: 8, covered: true })) })
    }
    await checkStack("[data-decision]:not([data-collapsed])", "[data-page-tab] .page-tab")
    await page.locator('[data-decision] [aria-label="Fold"]').click()
    await page.locator("[data-page-tab-trigger]").click()
    await checkStack("[data-page-tab] .page-card", "[data-decision][data-collapsed]")
  } finally {
    await browser.close()
  }
}, 30_000)

test("the tallest Questions card keeps the tabs and last question reachable in a short desktop window", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, reducedMotion: "reduce" })
    page.setDefaultTimeout(5000)
    await openDock(page, "?decision&multipleQuestions&general&variants")
    await page.getByRole("button", { name: "Taller", exact: true }).click()
    await page.getByRole("button", { name: "Tallest", exact: true }).click()
    await page.setViewportSize({ width: 1000, height: 280 })
    await page.waitForFunction(() => {
      const scroller = document.querySelector("[data-decision] .scroller")
      const pill = document.querySelector(".review-toolbar")
      return scroller.getBoundingClientRect().bottom <= pill.getBoundingClientRect().top
    })
    const last = page.getByRole("button", { name: /What comes next\?/ })
    await page.locator("[data-decision] .scroller").evaluate((scroller) => (scroller.scrollTop = scroller.scrollHeight))
    const row = await last.boundingBox()
    const scroller = await page.locator("[data-decision] .scroller").boundingBox()
    const tab = await page.locator("[data-page-tab-trigger]").boundingBox()
    assert.ok(tab.y >= 0, "the Page tab stays in view")
    assert.ok(row.y >= scroller.y && row.y + row.height <= scroller.y + scroller.height, "the full row is visible")
    await last.click()
    assert.equal(await last.getAttribute("aria-expanded"), "true")
  } finally {
    await browser.close()
  }
}, 30_000)

test("wrapped dock tabs round each row's exposed corners and rejoin when widened", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 320, height: 600 },
      hasTouch: true,
      reducedMotion: "reduce",
    })
    await openDock(page, "?decision&general&variants")
    await page.locator('[data-decision] [aria-label="Fold"]').tap()
    const tabs = ["[data-decision][data-collapsed]", "[data-page-tab] .page-tab", "[data-items-tab]"]
    const layout = () =>
      page.evaluate(
        (selectors) =>
          selectors.map((selector) => {
            const tab = document.querySelector(selector)
            const { top, bottom } = tab.getBoundingClientRect()
            const { borderBottomLeftRadius, borderBottomRightRadius } = getComputedStyle(tab)
            return { top, bottom, corners: [borderBottomLeftRadius, borderBottomRightRadius] }
          }),
        tabs,
      )
    const corners = async () => (await layout()).map((tab) => tab.corners)
    const wrapped = [
      ["8px", "0px"],
      ["0px", "8px"],
      ["8px", "8px"],
    ]
    const joined = [
      ["8px", "0px"],
      ["0px", "0px"],
      ["0px", "8px"],
    ]
    const assertWrapped = async () => {
      await expect.poll(corners).toEqual(wrapped)
      const [question, wholePage, items] = await layout()
      const pill = await page.locator(".review-toolbar").boundingBox()
      assert.equal(Math.round(question.bottom - pill.y), 9, "Question still tucks 8px plus its border")
      assert.equal(Math.round(wholePage.bottom - pill.y), 9, "Page still tucks 8px plus its border")
      assert.ok(items.bottom < Math.min(question.top, wholePage.top), "Items does not overlap the lower row")
      for (const selector of tabs.slice(0, 2)) {
        const hit = await page
          .locator(selector)
          .locator(":scope > button")
          .evaluate((button) => {
            const { left, top, width } = button.getBoundingClientRect()
            return button.contains(document.elementFromPoint(left + width / 2, top + 4))
          })
        assert.ok(hit, `the upper edge of ${selector} receives taps`)
      }
    }
    await assertWrapped()
    await page.setViewportSize({ width: 1000, height: 600 })
    await expect.poll(corners).toEqual(joined)
    await page.setViewportSize({ width: 320, height: 600 })
    await assertWrapped()
  } finally {
    await browser.close()
  }
}, 30_000)

test("the items tab keeps touch taps within each control's horizontal edges", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      reducedMotion: "reduce",
    })
    page.setDefaultTimeout(5000)
    await openDock(page, "?decision&general&variants")
    const group = page.getByRole("group", { name: "Prototype" })
    const count = group.locator("[data-variant-count]")
    const next = group.getByRole("button", { name: "Next", exact: true })
    const previous = group.getByRole("button", { name: "Previous", exact: true })
    await count.waitFor()

    const nextBox = await next.boundingBox()
    assert.ok(nextBox.width >= 44 && nextBox.height >= 44, "Next has a full-size touch target")
    await page.touchscreen.tap(nextBox.x + nextBox.width - 1, nextBox.y + nextBox.height / 2)
    assert.match(await count.innerText(), /^Mapa\b/, "the right edge of Next steps forward")

    const previousBox = await previous.boundingBox()
    assert.ok(previousBox.width >= 44 && previousBox.height >= 44, "Previous has a full-size touch target")
    await page.touchscreen.tap(previousBox.x + 1, previousBox.y + 6)
    assert.match(await count.innerText(), /^Tabla\b/, "the upper left edge of Previous steps back")

    const countBox = await count.boundingBox()
    await page.touchscreen.tap(countBox.x + countBox.width - 1, countBox.y + countBox.height / 2)
    await page.getByRole("navigation", { name: "Items" }).waitFor()
    assert.deepEqual(await page.evaluate(() => window.commands), ["next", "prev"])
  } finally {
    await browser.close()
  }
}, 30_000)

test("the portalled item list owns number and Escape shortcuts while focused", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, reducedMotion: "reduce" })
    page.setDefaultTimeout(5000)
    await openDock(page, "?decision&variants&saves")
    const count = page.locator("[data-variant-count]")
    const list = page.getByRole("navigation", { name: "Items" })
    await count.focus()
    await page.keyboard.press("Enter")
    await list.locator("[aria-current=page]:focus").waitFor()

    await page.keyboard.press("9")
    assert.equal(await page.evaluate(() => window.answer), undefined, "unused digits must not answer the question")
    await page.keyboard.press("1")
    assert.equal(await page.evaluate(() => window.answer), undefined, "item shortcuts must not answer the question")
    await list.waitFor({ state: "hidden" })
    assert.match(await count.innerText(), /^Lista\b/)

    await count.click()
    await list.locator("[aria-current=page]:focus").waitFor()
    await page.keyboard.press("Escape")
    await list.waitFor({ state: "hidden" })
    assert.deepEqual(await page.evaluate(() => window.commands), ["show", "canvas"])
  } finally {
    await browser.close()
  }
}, 30_000)

test("a lone question heads the pill itself, with no count and no row, and its options always open", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await openDock(page, "?decision")
    const head = page.locator("[data-decision] h2")
    assert.equal((await head.textContent()).trim(), "Which approach should we take?")
    assert.equal(await page.locator("[data-decision] .row").count(), 0)
    assert.equal(await page.locator(".panel[data-open]").count(), 1)
    assert.equal(await page.locator("[data-decision]").getByText("answered").count(), 0)
    await page.locator('[data-decision] [aria-label="Fold"]').click()
    assert.equal(await page.locator("[data-decision][data-collapsed] button").getAttribute("aria-label"), "Question")
  } finally {
    await browser.close()
  }
})

test("the poll checkmark stroke stays off the attach and send icons", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    await openDock(page, "?decision&answered")
    const panel = page.locator(".panel[data-open]")
    const strokes = await panel
      .locator(".line svg")
      .evaluateAll((icons) => icons.map((icon) => getComputedStyle(icon).stroke))
    assert.deepEqual(strokes, ["none", "none"])
    assert.notEqual(await panel.locator(".mark svg").evaluate((icon) => getComputedStyle(icon).stroke), "none")
  } finally {
    await browser.close()
  }
}, 30_000)

test("a question thread says who wrote each message and when: minutes ago within 50 minutes, then the clock time", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await openDock(page, "?decision&thread")
    const who = page.locator("[data-decision] .msg .who")
    assert.deepEqual(
      (await who.allTextContents()).map((text) => text.replace(/\s+/g, " ").trim()),
      ["Sam · 12:06", "You · 5 min. ago · edited"],
    )
    assert.equal(await who.first().locator("time").getAttribute("datetime"), new Date(2026, 11, 3, 12, 6).toISOString())
  } finally {
    await browser.close()
  }
})

test("Resolve thread is as tall as the answer box beside it, with a mouse and on touch", async () => {
  const browser = await chromium.launch()
  try {
    for (const hasTouch of [false, true]) {
      const page = await browser.newPage({ hasTouch })
      await openDock(page, "?decision&thread")
      const [resolve, composer] = await Promise.all(
        [".panel[data-open] .resolve", ".panel[data-open] .composer"].map((selector) =>
          page.locator(selector).boundingBox(),
        ),
      )
      assert.equal(resolve.height, composer.height, `same height${hasTouch ? " on touch" : ""}`)
      assert.equal(resolve.y, composer.y, `same top${hasTouch ? " on touch" : ""}`)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}, 30_000)

test("each question row starts with its number and keeps its circle on the first line", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 700 }, reducedMotion: "reduce" })
    await openDock(page, "?decision&multipleQuestions&longQuestion")
    const rows = page.locator("[data-decision] .row")
    assert.deepEqual(
      await rows.locator(".rq").evaluateAll((items) => items.map((item) => item.textContent.trim().slice(0, 3))),
      ["1. ", "2. "],
    )
    const box = await rows.nth(1).evaluate((row) => {
      const state = row.querySelector(".state").getBoundingClientRect()
      const text = row.querySelector(".rq").getBoundingClientRect()
      const line = parseFloat(getComputedStyle(row).lineHeight)
      return { lines: Math.round(text.height / line), offset: state.top + state.height / 2 - (text.top + line / 2) }
    })
    assert.ok(box.lines > 1, "the long question wraps")
    assert.ok(Math.abs(box.offset) <= 1, `the circle is centered on the first line, off by ${box.offset}px`)
  } finally {
    await browser.close()
  }
}, 30_000)

test("long replies appear once and distinct descriptions sit below their titles", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 460, height: 720 }, reducedMotion: "reduce" })
    await openDock(page, "?decision&replies&saves&multipleQuestions")
    const panel = page.locator("[data-decision]")
    const options = panel.locator(".panel[data-open] .option")
    await options.first().waitFor()
    await page.evaluate(() => document.fonts.ready)
    const reply =
      "One queue handles our local builds and tests. The shortest jobs run first, so a quick check can finish while the next build waits."
    assert.equal(await options.first().locator(".body").textContent(), reply)
    const details = await options.locator(".d").evaluateAll((items) =>
      items.map((item) => {
        const title = item.closest("button").querySelector(".t")
        const box = title.getBoundingClientRect()
        const detail = item.getBoundingClientRect()
        const style = getComputedStyle(title)
        return {
          below: detail.top >= box.bottom,
          aligned: detail.left === box.left,
          title: [style.fontSize, style.fontWeight],
          description: getComputedStyle(item).fontSize,
        }
      }),
    )
    assert.equal(details.length, 2)
    for (const detail of details)
      assert.deepEqual(detail, { below: true, aligned: true, title: ["15px", "600"], description: "13px" })
    await options.first().click()
    assert.deepEqual(await page.evaluate(() => window.answer.options), [0])
    assert.equal(await panel.locator(".ra-choice").textContent(), reply)
    await options.nth(1).locator(".d").click()
    assert.deepEqual(await page.evaluate(() => window.answer.options), [1])
  } finally {
    await browser.close()
  }
}, 30_000)

test("an answered question shows each option's share and the faces of the people who picked it", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 560, height: 700 },
      reducedMotion: "reduce",
      deviceScaleFactor: 2,
    })
    const rows = () =>
      page.locator("[data-decision] .panel[data-open] .opt").evaluateAll((options) =>
        options.map((option) => ({
          share: option.querySelector(".count")?.textContent.trim(),
          fill: getComputedStyle(option, "::before").width,
          who: option.querySelector(".faces")?.getAttribute("aria-label"),
          faces: [...option.querySelectorAll(".face")].map((face) =>
            face.querySelector("img") ? "picture" : face.textContent.trim(),
          ),
        })),
      )
    // The first to answer: the whole bar and their own face on their pick, and no percent, since one answer is all of them.
    await openDock(page, "?decision&rich&saves&votes")
    await page.locator("[data-decision] .panel[data-open] .opt").nth(1).click()
    const width = (await page.locator("[data-decision] .panel[data-open] .opt").nth(1).boundingBox()).width
    const first = await rows()
    assert.deepEqual(
      first.map((row) => row.share),
      [undefined, undefined, undefined, undefined],
    )
    assert.deepEqual(
      first.map((row) => parseFloat(row.fill)),
      [0, width, 0, 0],
    )
    assert.deepEqual(
      first.map((row) => row.who),
      [undefined, "You", undefined, undefined],
    )
    assert.deepEqual(first[1].faces, ["picture"])
    await page.mouse.move(0, 0)
    if (process.env.SHOT) await page.locator("[data-decision]").screenshot({ path: `${process.env.SHOT}-first.png` })

    // With more answers, a row shows three faces, then counts the rest.
    await openDock(page, "?decision&rich&saves&votes=team")
    await page.locator("[data-decision] .panel[data-open] .opt").nth(1).click()
    const team = await rows()
    assert.deepEqual(
      team.map((row) => row.share),
      ["0%", "83%", "17%", "0%"],
    )
    assert.equal(team[1].who, "You, Ana, Leo, Mia, Noor")
    assert.deepEqual(team[1].faces, ["picture", "picture", "L", "+2"])
    assert.deepEqual(team[2].faces, ["S"])
    await page.mouse.move(0, 0)
    if (process.env.SHOT) await page.locator("[data-decision]").screenshot({ path: `${process.env.SHOT}-team.png` })
  } finally {
    await browser.close()
  }
}, 30_000)

test("an answered question's circle sits on its first line, level with an unanswered one's", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    await openDock(page, "?decision&multipleQuestions&answered")
    const offsets = await page.locator("[data-decision] .row").evaluateAll((rows) =>
      rows.map((row) => {
        const state = row.querySelector(".state").getBoundingClientRect()
        const text = row.querySelector(".rq").getBoundingClientRect()
        const line = parseFloat(getComputedStyle(row).lineHeight)
        return {
          done: row.querySelector(".state").classList.contains("done"),
          offset: state.top - (text.top + (line - state.height) / 2),
        }
      }),
    )
    assert.deepEqual(
      offsets.map((row) => row.done),
      [true, false],
    )
    const [answered, open] = offsets.map((row) => row.offset)
    assert.ok(Math.abs(answered - open) <= 1, `the answered circle is ${answered - open}px off the unanswered one`)
  } finally {
    await browser.close()
  }
}, 30_000)

for (const [name, engine, device] of [
  ["Chromium", chromium],
  ["Firefox", firefox],
  ["WebKit", webkit],
  ["Chromium on a phone", chromium, { hasTouch: true }],
])
  test(`each option's circle sits on the first line of its text in ${name}`, async () => {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 360, height: 700 }, reducedMotion: "reduce", ...device })
      for (const path of ["?decision&rich", "?decision&rich&multiple", "?decision&rich&multipleQuestions"]) {
        await openDock(page, path)
        if (device?.hasTouch) assert.equal(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), true)
        const offsets = await page.locator(".panel[data-open] .option").evaluateAll((options) =>
          options.map((option) => {
            const mark = option.querySelector(".mark").getBoundingClientRect()
            const body = option.querySelector(".body")
            const title = document.createRange()
            title.selectNodeContents(option.querySelector(".t"))
            const glyphs = title.getClientRects()[0]
            const line = parseFloat(getComputedStyle(body).lineHeight)
            return {
              height: body.getBoundingClientRect().height,
              line,
              toLine: mark.top + mark.height / 2 - (body.getBoundingClientRect().top + line / 2),
              toText: mark.top + mark.height / 2 - (glyphs.top + glyphs.height / 2),
            }
          }),
        )
        const columns = await page.evaluate(() => {
          const open = document.querySelector(".panel[data-open]")
          const rect = (element) => element.getBoundingClientRect()
          const middle = (box) => box.left + box.width / 2
          const row = document.querySelector(".row")
          return {
            marks: [...open.querySelectorAll(".mark")].map((mark) => middle(rect(mark))),
            optionText: rect(open.querySelector(".body")).left,
            rowCircle: row ? middle(rect(row.querySelector(".state"))) : null,
            rowText: row ? rect(row.querySelector(".rtext")).left : null,
            attach: middle(rect(open.querySelector(".attach"))),
            typed:
              rect(open.querySelector("textarea")).left +
              parseFloat(getComputedStyle(open.querySelector("textarea")).paddingLeft),
          }
        })
        for (const mark of columns.marks)
          assert.ok(Math.abs(mark - columns.marks[0]) <= 0.5, `${path}: the circles share a column`)
        assert.ok(
          Math.abs(columns.attach - columns.marks[0]) <= 0.5,
          `${path}: the picture button sits in the circles' column`,
        )
        assert.ok(
          Math.abs(columns.typed - columns.optionText) <= 0.5,
          `${path}: typed text starts where the options' text does`,
        )
        if (columns.rowCircle !== null) {
          assert.ok(
            Math.abs(columns.rowCircle - columns.marks[0]) <= 0.5,
            `${path}: a question's circle is in the options' column`,
          )
          assert.ok(
            Math.abs(columns.rowText - columns.optionText) <= 0.5,
            `${path}: a question's text starts where the options' text does`,
          )
        }
        assert.ok(
          offsets.some((offset) => offset.height > offset.line * 1.5),
          `${path}: some option wraps`,
        )
        for (const offset of offsets) {
          assert.ok(Math.abs(offset.toLine) <= 1, `${path}: the circle is off the first line box by ${offset.toLine}px`)
          assert.ok(
            Math.abs(offset.toText) <= 1.5,
            `${path}: the circle is off the first line of text by ${offset.toText}px`,
          )
        }
      }
    } finally {
      await browser.close()
    }
  }, 30_000)

for (const [name, engine] of [
  ["Chromium", chromium],
  ["Firefox", firefox],
])
  test(`the list fades only at an edge with more to scroll to, and never over the answer box in ${name}`, async () => {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 360, height: 700 }, reducedMotion: "reduce" })
      for (const [path, openSecond] of [
        ["?decision", false],
        ["?decision&rich", false],
        ["?decision&multipleQuestions", false],
        ["?decision&multipleQuestions", true],
      ]) {
        await openDock(page, path)
        if (openSecond) await page.getByRole("button", { name: "2. What comes next?", exact: true }).click()
        const scenario = openSecond ? `${path} (second question open)` : path
        const read = () =>
          page.locator(".scroller").evaluate(async (box) => {
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            const fade = (name) => parseFloat(getComputedStyle(box).getPropertyValue(name))
            const bounds = box.getBoundingClientRect()
            const field = box.querySelector(".panel[data-open] .composer").getBoundingClientRect()
            const reach = (from, to) => field.bottom > from && field.top < to
            return {
              top: fade("--fade-top"),
              bottom: fade("--fade-bottom"),
              scrolled: box.scrollTop > 1,
              more: box.scrollTop + box.clientHeight < box.scrollHeight - 1,
              fieldAtTop: reach(bounds.top, bounds.top + 28),
              fieldAtBottom: reach(bounds.bottom - 28, bounds.bottom),
            }
          })
        const room = await page.locator(".scroller").evaluate((box) => box.scrollHeight - box.clientHeight)
        const seen = new Set()
        for (let at = 0; at <= room + 20; at += 10) {
          await page.locator(".scroller").evaluate((box, top) => (box.scrollTop = top), at)
          const edge = await read()
          assert.equal(edge.top > 0, edge.scrolled && !edge.fieldAtTop, `${scenario} at ${at}: top fade ${edge.top}px`)
          assert.equal(
            edge.bottom > 0,
            edge.more && !edge.fieldAtBottom,
            `${scenario} at ${at}: bottom fade ${edge.bottom}px`,
          )
          seen.add(`${edge.top > 0}/${edge.bottom > 0}`)
        }
        if (path === "?decision")
          assert.ok(seen.has("false/true") && seen.has("true/true"), `${path}: fades show where it scrolls`)
      }
      // The answer box growing under someone typing moves no scroll, but its edge must still clear the fade.
      await openDock(page, "?decision")
      await page.locator(".scroller").evaluate((box) => (box.scrollTop = box.scrollHeight))
      const input = page.locator(".panel[data-open] textarea")
      await input.focus()
      await input.fill(Array.from({ length: 8 }, (_, line) => `line ${line}`).join("\n"))
      const typing = await page.locator(".scroller").evaluate(async (box) => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const field = box.querySelector(".panel[data-open] .composer").getBoundingClientRect()
        const bounds = box.getBoundingClientRect()
        return {
          bottom: parseFloat(getComputedStyle(box).getPropertyValue("--fade-bottom")),
          inZone: field.bottom > bounds.bottom - 28 && field.top < bounds.bottom,
        }
      })
      assert.equal(typing.inZone, true)
      assert.equal(typing.bottom, 0, "no fade over the box someone is typing into")
    } finally {
      await browser.close()
    }
  }, 60_000)

test("the bottom fade clears on the first frame an answer box scrolls into view with motion enabled", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 700 }, reducedMotion: "no-preference" })
    await openDock(page, "?decision")
    const scroller = page.locator(".scroller")
    await scroller.evaluate((box) => {
      const field = box.querySelector(".composer").getBoundingClientRect()
      box.scrollTop += field.top - box.getBoundingClientRect().bottom - 40
    })
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector(".scroller")).getPropertyValue("--fade-bottom").trim() === "28px",
    )
    const firstFrame = await scroller.evaluate(async (box) => {
      const field = box.querySelector(".composer")
      box.scrollTop += field.getBoundingClientRect().top - box.getBoundingClientRect().bottom + 15
      await new Promise((resolve) => requestAnimationFrame(resolve))
      return {
        visible: field.getBoundingClientRect().top < box.getBoundingClientRect().bottom,
        more: box.scrollTop + box.clientHeight < box.scrollHeight - 1,
        fade: parseFloat(getComputedStyle(box).getPropertyValue("--fade-bottom")),
      }
    })
    assert.deepEqual(firstFrame, { visible: true, more: true, fade: 0 })
  } finally {
    await browser.close()
  }
}, 30_000)

test("a doc's Question button unfolds the pill on that question and focuses its row", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await openDock(page, "?decision&multipleQuestions")
    await page.locator('[data-decision] [aria-label="Fold"]').click({ timeout: 5000 })
    await page.locator("[data-decision][data-collapsed]").waitFor({ timeout: 5000 })
    await page.evaluate(() => window.pill.open(1))
    const row = page.getByRole("button", { name: "2. What comes next?", exact: true })
    await page.waitForFunction(() => document.activeElement?.textContent?.includes("What comes next?"), null, {
      timeout: 5000,
    })
    assert.equal(await row.getAttribute("aria-expanded"), "true")
    assert.equal(await page.locator("[data-decision][data-collapsed]").count(), 0)
    assert.equal(await page.locator(".panel[data-open]").count(), 1)
    await page.evaluate(() => window.pill.open(1))
    assert.equal(await row.getAttribute("aria-expanded"), "true", "opening the open question keeps it open")
  } finally {
    await browser.close()
  }
}, 30_000)

test("Tab skips the closing Questions card, and focus returns to its tab only if it stayed in the dock", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "no-preference" })
    await openDock(page, "?decision&multipleQuestions")
    const decision = page.locator("[data-decision]")
    const fold = decision.getByRole("button", { name: "Fold" })
    const tab = decision.getByRole("button", { name: "Questions: 0 of 2 answered" })
    for (const moveFocus of [false, true]) {
      await fold.press("Enter")
      await decision.evaluate((box) => {
        for (const animation of box.getAnimations({ subtree: true })) {
          animation.pause()
          animation.currentTime = 110
        }
      })
      if (moveFocus) {
        await page.keyboard.press("Tab")
        assert.equal(await page.locator(":focus").textContent(), "Tools")
      }
      await decision.evaluate((box) => {
        for (const animation of box.getAnimations({ subtree: true })) animation.finish()
      })
      await tab.waitFor()
      assert.equal(await page.locator(":focus").textContent(), moveFocus ? "Tools" : await tab.textContent())
      if (!moveFocus) {
        await tab.press("Enter")
        await decision.evaluate((box) =>
          Promise.all(box.getAnimations({ subtree: true }).map((animation) => animation.finished)),
        )
      }
    }
  } finally {
    await browser.close()
  }
}, 30_000)

test.each([360, 1000])(
  "Comments follows Questions through fold, unfold and reversal (%ipx)",
  async (width) => {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({
        viewport: { width, height: width === 360 ? 480 : 420 },
        reducedMotion: "no-preference",
      })
      await openDock(page, "?decision&multipleQuestions&comments")
      const decision = page.locator("[data-decision]")
      const fold = decision.getByRole("button", { name: "Fold" })
      const tab = decision.getByRole("button", { name: "Questions: 0 of 2 answered" })
      const bottom = () => page.locator("#drop-comments").evaluate((box) => box.getBoundingClientRect().bottom)
      const at = (progress) =>
        decision.evaluate((box, fraction) => {
          for (const animation of box.getAnimations({ subtree: true })) {
            if (!(animation instanceof CSSAnimation || animation instanceof CSSTransition)) {
              animation.pause()
              animation.currentTime = fraction * animation.effect.getComputedTiming().endTime
            }
          }
          return document.querySelector("#drop-comments").getBoundingClientRect().bottom
        }, progress)
      const near = (first, second) => assert.ok(Math.abs(first - second) <= 1, `${first} ≈ ${second}`)

      const expanded = await bottom()
      await fold.press("Enter")
      near(await at(0), expanded)
      const halfway = await at(0.5)
      const foldEnd = await at(1)
      assert.ok(expanded < halfway && halfway < foldEnd, "Comments moves before the tab is rendered")
      await decision.evaluate((box) => {
        for (const animation of box.getAnimations({ subtree: true })) animation.finish()
      })
      await tab.waitFor()
      await expect.poll(async () => Math.abs((await bottom()) - foldEnd)).toBeLessThanOrEqual(1)
      const folded = await bottom()

      await tab.press("Enter")
      near(await at(0), folded)
      const unfolding = await at(0.25)
      assert.ok(expanded < unfolding && unfolding < folded)
      near(await at(1), expanded)
      await decision.evaluate((box) => {
        for (const animation of box.getAnimations({ subtree: true })) animation.finish()
      })
      await fold.press("Enter")
      await at(0.25)
      await page.evaluate(() => window.pill.open(1))
      const row = decision.getByRole("button", { name: "2. What comes next?", exact: true })
      await row.waitFor()
      assert.equal(await row.getAttribute("aria-expanded"), "true")
      await page.waitForFunction(
        () => document.activeElement?.matches('[data-decision] .row[aria-expanded="true"]'),
        null,
        {
          timeout: 5000,
        },
      )
      near(await bottom(), expanded)
    } finally {
      await browser.close()
    }
  },
  30_000,
)

test("the folding Questions card does not intercept clicks on Comments", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 480 }, reducedMotion: "no-preference" })
    await openDock(page, "?decision&multipleQuestions&comments")
    const decision = page.locator("[data-decision]")
    const point = await decision.evaluate(async (box) => {
      box.querySelector('button[aria-label="Fold"]').click()
      await new Promise((resolve) => requestAnimationFrame(resolve))
      for (const animation of box.getAnimations({ subtree: true })) {
        animation.pause()
        animation.currentTime = animation.effect.getComputedTiming().endTime / 2
      }
      const comments = document.querySelector("#drop-comments")
      const panel = comments.getBoundingClientRect()
      const { top } = box.getBoundingClientRect()
      comments.addEventListener("click", () => (window.commentsClicked = true), { once: true })
      return { x: panel.left + panel.width / 2, y: panel.bottom - 8, top }
    })
    assert.ok(point.y > point.top, "the click overlaps the layout box of the morphing card")
    await page.mouse.click(point.x, point.y)
    assert.equal(await page.evaluate(() => window.commentsClicked), true)
  } finally {
    await browser.close()
  }
}, 30_000)

test("the requested answer receives focus after unfolding or reversing the Questions card", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "no-preference" })
    for (const reverse of [false, true]) {
      await openDock(page, "?decision&multipleQuestions")
      const decision = page.locator("[data-decision]")
      const fold = decision.getByRole("button", { name: "Fold" })
      if (reverse) {
        await fold.evaluate(async (button) => {
          button.click()
          await new Promise((resolve) => requestAnimationFrame(resolve))
          window.pill.open(1, 1)
        })
      } else {
        await fold.press("Enter")
        await decision.locator('button[aria-label="Questions: 0 of 2 answered"]').waitFor()
        await page.evaluate(() => window.pill.open(1, 1))
      }
      await page.waitForFunction(
        () => document.activeElement?.matches('[data-decision] [data-item="1"] .option[aria-keyshortcuts="2"]'),
        null,
        { timeout: 5000 },
      )
    }
  } finally {
    await browser.close()
  }
}, 30_000)

test("the phone question keeps focus inside and scrolls to Save in a reduced visual viewport", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 667 }, reducedMotion: "reduce" })
    await page.addInitScript(() => {
      const viewport = Object.assign(new EventTarget(), {
        offsetTop: 0,
        offsetLeft: 0,
        width: 375,
        height: 667,
        scale: 1,
      })
      Object.defineProperty(window, "visualViewport", { value: viewport })
    })
    await openDock(page, "?decision&mobileModal")
    const answer = page.getByRole("button", { name: "Answer", exact: true })
    await answer.focus()
    await page.keyboard.press("Enter")
    const modal = page.getByRole("dialog", { name: "Question" })
    const close = modal.getByRole("button", { name: "Close" })
    await expect.poll(() => close.evaluate((element) => element === document.activeElement)).toBe(true)
    await page.keyboard.press("Shift+Tab")
    assert.ok(await modal.evaluate((element) => element.contains(document.activeElement)))
    const input = modal.locator("textarea")
    await input.fill("A different option")
    await page.evaluate(() => {
      Object.assign(window.visualViewport, { height: 245 })
      window.visualViewport.dispatchEvent(new Event("resize"))
      Object.assign(window.visualViewport, { offsetTop: 30 })
      window.visualViewport.dispatchEvent(new Event("scroll"))
    })
    const save = modal.getByRole("button", { name: "Save answer" })
    await save.scrollIntoViewIfNeeded()
    const bounds = await save.boundingBox()
    assert.ok(bounds && bounds.y >= 30 && bounds.y + bounds.height <= 275)
    await save.click()
    assert.equal(await page.evaluate(() => window.answer?.text), "A different option")
    await close.click()
    await page.waitForFunction(() => document.activeElement?.textContent === "Answer")
    await page.keyboard.press("Enter")
    await close.waitFor()
    await page.keyboard.press("Escape")
    await modal.waitFor({ state: "hidden" })
    await page.waitForFunction(() => document.activeElement?.textContent === "Answer")
  } finally {
    await browser.close()
  }
}, 30_000)

test("a phone can scroll to and submit a written decision with nine choices", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 375, height: 667 },
      hasTouch: true,
      reducedMotion: "reduce",
    })
    for (const comments of [false, true]) {
      await openDock(page, `?decision${comments ? "&comments" : ""}`)
      const scroller = page.locator(".scroller")
      const scrollable = await scroller.evaluate((element) => {
        const overflow = getComputedStyle(element).overflowY
        return element.clientHeight > 0 && element.scrollHeight > element.clientHeight && overflow === "auto"
      })
      assert.equal(scrollable, true)
      const input = page.locator(".panel[data-open] textarea")
      await input.tap()
      await input.fill("A different option")
      await page.locator(".panel[data-open]").getByRole("button", { name: "Save answer" }).tap()
      assert.deepEqual(await page.evaluate(() => window.answer), {
        options: [],
        text: "A different option",
        message: true,
      })
    }
  } finally {
    await browser.close()
  }
})

test("a failed answer save retains staged additions and removals for retry", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    await openDock(page, "?decision&retry")
    const panel = page.locator(".panel[data-open]")
    const oldImage = panel.getByRole("button", { name: "Remove old.png" })
    const stagedImage = panel.getByRole("button", { name: "Remove staged.png" })
    const input = panel.getByRole("textbox")
    const save = panel.getByRole("button", { name: "Save answer" })
    await oldImage.click()
    await panel.locator("form").evaluate((form) => {
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File(["image"], "staged.png", { type: "image/png" }))
      form.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }))
    })
    await input.fill("Updated")
    await save.click()
    await page.evaluate(() => window.finishDecisionSave(false))
    assert.equal(await stagedImage.count(), 1)
    assert.equal(await oldImage.count(), 0)
    assert.equal(await input.inputValue(), "Updated")

    await save.click()
    assert.deepEqual(await page.evaluate(() => window.answer.files.map((file) => file.name)), ["staged.png"])
    assert.equal(await page.evaluate(() => window.answer.images), undefined)
    await page.evaluate(() => window.finishDecisionSave(true))
    await panel.getByRole("button", { name: "Remove saved.png" }).waitFor()
    assert.equal(await stagedImage.count(), 0)
    assert.equal(await oldImage.count(), 0)
    assert.equal(await save.isDisabled(), true)
  } finally {
    await browser.close()
  }
})

test("a first pick near the end of a long multiple-choice question keeps it in view and shows Done", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 375, height: 667 },
      hasTouch: true,
      reducedMotion: "reduce",
    })
    // A second question below gives the list room to scroll past the first.
    await openDock(page, "?decision&multiple&multipleQuestions&saves")
    const scroller = page.locator(".scroller")
    const last = page.locator(".panel[data-open] .option").nth(8)
    await last.scrollIntoViewIfNeeded()
    const before = await scroller.evaluate((element) => element.scrollTop)
    assert.ok(before > 0, "the ninth option sits below the fold")
    await last.tap()
    // The fixture's UiButton renders no label, so Done is found by its class.
    const done = page.locator(".panel[data-open] .done")
    await done.waitFor()
    await page.waitForTimeout(400)
    const inView = (locator) =>
      locator.evaluate((element) => {
        const box = element.closest(".scroller").getBoundingClientRect()
        const rect = element.getBoundingClientRect()
        return rect.top >= box.top && rect.bottom <= box.bottom
      })
    assert.ok((await scroller.evaluate((element) => element.scrollTop)) >= before, "the pick doesn't scroll back up")
    assert.equal(await last.getAttribute("aria-pressed"), "true")
    assert.equal(await inView(last), true, "the ninth option stays in view")
    assert.equal(await inView(done), true, "Done is in view")
  } finally {
    await browser.close()
  }
}, 30_000)

test("a poll with columns shows its options as picture cards, three across on a desktop and two on a phone, picked by click or keyboard", async () => {
  const browser = await chromium.launch()
  try {
    for (const [viewport, across] of [
      [{ width: 1000, height: 800 }, 3],
      [{ width: 375, height: 667 }, 2],
    ]) {
      const page = await browser.newPage({ viewport, reducedMotion: "reduce" })
      await openDock(page, "?decision&cards&multiple&saves")
      const cards = page.locator(".panel[data-open] .option")
      assert.equal(await cards.count(), 9)
      const boxes = await cards.evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top))
      assert.equal(boxes.filter((top) => top === boxes[0]).length, across, `${across} cards share the first row`)
      const picture = cards.first().locator("img.pic")
      assert.equal(await picture.getAttribute("alt"), "Photo 1")
      const { width, height } = await picture.boundingBox()
      assert.ok(width > 80 && Math.abs(width / height - 4 / 3) < 0.02, "the picture fills its card at 4:3")
      await cards.first().click()
      await cards.nth(2).focus()
      await page.keyboard.press("Space")
      assert.deepEqual(
        await cards.evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-pressed"))),
        ["true", "false", "true", "false", "false", "false", "false", "false", "false"],
      )
      await page.close()
    }
  } finally {
    await browser.close()
  }
}, 30_000)

test("collapsed prototype tools stay on one row with full phone touch targets", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 320, height: 600 },
      hasTouch: true,
      reducedMotion: "reduce",
    })
    for (const width of [320, 375, 393, 430]) {
      await page.setViewportSize({ width, height: 600 })
      for (const hand of [false, true]) {
        await openDock(page, `?canvas&unseen=2${hand ? "&hand" : ""}`)
        const dock = page.getByRole("group", { name: "Document tools" })
        await dock.getByRole("button", { name: "More", exact: true }).waitFor()
        const commentsName = "Comments, 1 open, 2 new since you last looked"
        const comments = dock.getByRole("button", { name: commentsName, exact: true })
        assert.ok(await comments.getByText("2 new", { exact: true }).isVisible())
        assert.equal(await comments.getByText("1", { exact: true }).isVisible(), false)
        assert.equal(await comments.getByText("Comments", { exact: true }).isVisible(), false)
        const fit = dock.getByRole("button", { name: "Zoom to fit", exact: true })
        assert.ok(await fit.isVisible())
        const bounds = []
        for (const label of ["Zoom to fit", "Zoom, 100%", commentsName, "More", ...(hand ? ["Hand"] : [])]) {
          const control = dock.getByRole("button", { name: label, exact: true })
          const rect = await control.boundingBox()
          assert.ok(rect && rect.width >= 44 && rect.height >= 44, `${width}px: ${label} has a full touch target`)
          assert.ok(rect.x >= 0 && rect.x + rect.width <= width, `${width}px: ${label} is within the viewport`)
          bounds.push(rect)
        }
        assert.ok(
          bounds.every((rect) => rect.y === bounds[0].y),
          `${width}px: all primary controls on the same row`,
        )
        await fit.tap()
        assert.deepEqual(await page.evaluate(() => window.commands), ["fit"])
        if (hand) {
          await dock.getByRole("button", { name: "Hand", exact: true }).tap()
          assert.equal(await dock.getByRole("button", { name: "Hand", exact: true }).count(), 0)
        }
      }
    }
  } finally {
    await browser.close()
  }
}, 30_000)

test("the folder's dots sit in the gap under the pill with fully reachable targets", async () => {
  const browser = await chromium.launch()
  try {
    for (const hasTouch of [false, true]) {
      const page = await browser.newPage({ viewport: { width: 320, height: 600 }, hasTouch, reducedMotion: "reduce" })
      for (const width of [320, 375, 640, 1024, 1440]) {
        await page.setViewportSize({ width, height: 600 })
        await openDock(page, "?folder")
        const dock = page.getByRole("group", { name: "Document tools" })
        const nav = page.locator("[data-folder-nav]")
        await nav.waitFor()
        assert.equal(await nav.getAttribute("aria-label"), "Reviews, 2 of 3")
        assert.equal(await dock.locator("[data-folder-nav]").count(), 0, `${width}px: the pill keeps to its tools`)
        const pill = await dock.boundingBox()
        const dots = await nav.boundingBox()
        const gap = hasTouch ? 24 : 16
        const targets = nav.getByRole("link").or(nav.getByRole("button", { name: "Show folder items" }))
        assert.equal(
          await targets.count(),
          hasTouch ? 3 : 4,
          `${width}px, touch=${hasTouch}: a phone gets no list icon`,
        )
        for (const target of await targets.all()) {
          const hit = await target.evaluate((element) => {
            const rect = element.getBoundingClientRect()
            const x = rect.left + rect.width / 2
            const reaches = (y) => element.contains(document.elementFromPoint(x, y))
            return { height: rect.height, top: reaches(rect.top + 1), bottom: reaches(rect.bottom - 1) }
          })
          assert.deepEqual(hit, { height: gap, top: true, bottom: true }, `${width}px, touch=${hasTouch}: full target`)
        }
        const pillBottom = pill.y + pill.height
        assert.ok(Math.abs(pillBottom - (600 - gap)) < 0.5, `${width}px: the pill leaves a ${gap}px gap`)
        assert.ok(
          Math.abs(dots.y + dots.height / 2 - (600 - gap / 2)) < 0.5,
          `${width}px: the dots sit in the middle of that gap`,
        )
        assert.ok(dots.x >= 0 && dots.x + dots.width <= width, `${width}px: the dots stay on screen`)
        const centre = (rect) => rect.x + rect.width / 2
        assert.ok(Math.abs(centre(dots) - centre(pill)) < 1, `${width}px: the dots are centred under the pill`)
        assert.equal(
          await nav.locator('[aria-current="page"]').getAttribute("aria-label"),
          "Pull request",
          `${width}px: the current item's dot is marked`,
        )
      }
      await page.close()
    }
  } finally {
    await browser.close()
  }
}, 60_000)

test("on the canvas, Space on a clicked Comments button holds the Hand; on one reached with Tab it presses it", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 600 }, reducedMotion: "reduce" })
    await openDock(page, "?canvas")
    const comments = page
      .getByRole("group", { name: "Document tools" })
      .getByRole("button", { name: "Comments", exact: true })
    await comments.click()
    assert.equal(await page.evaluate(() => window.toggles), 1)
    assert.equal(await comments.evaluate((button) => button === document.activeElement), true)
    await page.keyboard.down(" ")
    await page.keyboard.down(" ")
    await page.keyboard.up(" ")
    assert.deepEqual(await page.evaluate(() => window.commands), ["hold", "release"])
    assert.equal(await page.evaluate(() => window.toggles), 1, "Space didn't press Comments")

    // Put back by Drop, as after a comment is sent, it still holds the Hand.
    await comments.evaluate((button) => button.blur())
    await page.keyboard.press("Enter")
    await comments.focus()
    await page.keyboard.press(" ")
    assert.deepEqual(await page.evaluate(() => window.commands), ["hold", "release", "hold", "release"])
    assert.equal(await page.evaluate(() => window.toggles), 1)

    // Reached with Tab, Space presses it.
    await comments.evaluate((button) => button.blur())
    for (let i = 0; i < 20 && !(await comments.evaluate((button) => button === document.activeElement)); i++)
      await page.keyboard.press("Tab")
    await page.keyboard.press(" ")
    assert.equal(await page.evaluate(() => window.toggles), 2)
    assert.deepEqual(await page.evaluate(() => window.commands), ["hold", "release", "hold", "release"])
  } finally {
    await browser.close()
  }
})

test("a Space hold ends even when this window never hears Space let go", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 600 }, reducedMotion: "reduce" })
    await openDock(page, "?canvas")
    const comments = page
      .getByRole("group", { name: "Document tools" })
      .getByRole("button", { name: "Comments", exact: true })
    await comments.click()
    const commands = () => page.evaluate(() => window.commands)

    // Something on the page stops the keyup before it reaches the window.
    await comments.evaluate((button) => button.addEventListener("keyup", (event) => event.stopPropagation()))
    await page.keyboard.down(" ")
    await page.keyboard.up(" ")
    assert.deepEqual(await commands(), ["hold", "release"])

    // On a Mac, Space let go while ⌘ is down sends no keyup: ⌘'s own keyup ends the hold.
    await page.keyboard.down(" ")
    await page.keyboard.down("Meta")
    await page.keyboard.up("Meta")
    assert.deepEqual(await commands(), ["hold", "release", "hold", "release"])
    await page.keyboard.up(" ")

    // The tab is hidden with Space down.
    await page.keyboard.down(" ")
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true })
      document.dispatchEvent(new Event("visibilitychange"))
    })
    assert.deepEqual(await commands(), ["hold", "release", "hold", "release", "hold", "release"])
  } finally {
    await browser.close()
  }
})

test("the phone canvas dock reports its top as a bottom ViteHub mark appears, moves, or disappears", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 393, height: 852 }, hasTouch: true })
    await openDock(page, "?canvas&noMark")
    const toolbar = page.getByRole("group", { name: "Document tools" })
    await toolbar.getByRole("button", { name: "Zoom, 100%", exact: true }).waitFor()
    const initial = await toolbar.boundingBox()
    assert.ok(initial)
    async function expectTop(offset) {
      const bounds = await toolbar.boundingBox()
      assert.ok(bounds)
      assert.equal(bounds.y, initial.y + offset)
      assert.equal(bounds.width, initial.width)
      assert.equal(bounds.height, initial.height)
      await page.waitForFunction((top) => Number(document.querySelector("#dock-top").textContent) === top, bounds.y, {
        timeout: 3000,
      })
    }
    await expectTop(0)
    for (const tag of ["vitehub-tools-off", "vitehub-pill"]) {
      await page.evaluate((tag) => {
        const mark = document.createElement(tag)
        mark.setAttribute("edge", "bottom")
        document.documentElement.appendChild(mark)
      }, tag)
      await expectTop(-48)
      for (const edge of ["right", "bottom"]) {
        await page.locator(tag).evaluate((mark, edge) => mark.setAttribute("edge", edge), edge)
        await expectTop(edge === "right" ? 0 : -48)
      }
      await page.locator(tag).evaluate((mark) => mark.remove())
      await expectTop(0)
    }
  } finally {
    await browser.close()
  }
})

test("deep subtree mutations do not trigger dock pill layout reads, while direct html pill changes do", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 393, height: 852 }, hasTouch: true })
    await openDock(page, "?canvas&noMark")
    const toolbar = page.getByRole("group", { name: "Document tools" })
    await toolbar.getByRole("button", { name: "Zoom, 100%", exact: true }).waitFor()
    await page.waitForTimeout(100)

    await page.evaluate(() => {
      const bar = document.querySelector(".review-toolbar")
      const original = bar.getBoundingClientRect.bind(bar)
      window.__toolbarRectReads = 0
      bar.getBoundingClientRect = () => {
        window.__toolbarRectReads++
        return original()
      }
    })

    // Unrelated deep subtree churn (including a nested pill-like element inside body) must not call update().
    await page.evaluate(() => {
      const host = document.createElement("div")
      host.id = "noise"
      document.body.appendChild(host)
      const nestedPill = document.createElement("vitehub-pill")
      nestedPill.setAttribute("edge", "bottom")
      host.appendChild(nestedPill)
      nestedPill.setAttribute("edge", "right")
      for (let i = 0; i < 20; i++) {
        const item = document.createElement("span")
        item.textContent = String(i)
        host.appendChild(item)
      }
      host.remove()
    })
    await page.waitForTimeout(100)
    assert.equal(await page.evaluate(() => window.__toolbarRectReads), 0)

    // A direct <html> pill addition, edge update, and removal still trigger toolbar measurement.
    await page.evaluate(() => {
      const mark = document.createElement("vitehub-pill")
      mark.setAttribute("edge", "bottom")
      window.__detachedPill = mark
      document.documentElement.appendChild(mark)
    })
    await page.waitForFunction(() => window.__toolbarRectReads > 0, null, { timeout: 3000 })

    await page.evaluate(() => {
      window.__toolbarRectReads = 0
      window.__detachedPill.setAttribute("edge", "right")
    })
    await page.waitForFunction(() => window.__toolbarRectReads > 0, null, { timeout: 3000 })

    // Once removed, mutating the detached pill must not trigger updates (child observer disconnected).
    await page.evaluate(() => {
      window.__detachedPill.remove()
    })
    await page.waitForTimeout(100)
    await page.evaluate(() => {
      window.__toolbarRectReads = 0
      window.__detachedPill.setAttribute("edge", "bottom")
    })
    await page.waitForTimeout(100)
    assert.equal(await page.evaluate(() => window.__toolbarRectReads), 0)
  } finally {
    await browser.close()
  }
})

test("with a phone's keyboard up, the canvas dock rests on the keyboard, not above a bottom ViteHub mark's room", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 393, height: 852 }, hasTouch: true })
    await openDock(page, "?canvas&noMark")
    await page.getByRole("group", { name: "Document tools" }).getByRole("button", { name: "Zoom, 100%" }).waitFor()
    await page.evaluate(() => {
      const mark = document.createElement("vitehub-pill")
      mark.setAttribute("edge", "bottom")
      document.documentElement.appendChild(mark)
    })
    await page.setViewportSize({ width: 393, height: 420 })
    await expect.poll(() => page.locator(".review-place").isVisible()).toBe(false)
    const dock = page.locator(".review-dock")
    await expect.poll(async () => 420 - (await dock.evaluate((node) => node.getBoundingClientRect().bottom))).toBe(8)
  } finally {
    await browser.close()
  }
}, 30_000)

test.each([
  [780, 280, false],
  [780, 280, true],
  [640, 280, false],
  [640, 280, true],
  [360, 320, false],
  [360, 320, true],
  [320, 360, false],
  [320, 360, true],
])(
  "All comments stays usable and minimizable at %ix%i (touch: %s)",
  async (width, height, hasTouch) => {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce", hasTouch })
      const press = (button) => (hasTouch ? button.tap() : button.click())
      await openDock(page, "?noMark&vitehub")
      await press(page.getByRole("button", { name: "Show ViteHub tools" }))
      await press(page.locator("vitehub-pill").getByRole("button", { name: "Comments", exact: true }))
      await press(page.getByRole("button", { name: "All comments", exact: true }))
      const dock = await page.getByRole("group", { name: "Document tools" }).boundingBox()
      // With no room beside or above the open pill, the pill folds to its mark while the window shows.
      const folded = await page.locator("vitehub-pill").evaluate((pill) => pill.hasAttribute("collapsed"))
      const pill = await (
        folded
          ? page.locator("vitehub-pill").getByRole("button", { name: "Show ViteHub tools" })
          : page.locator('vitehub-pill [role="toolbar"]')
      ).boundingBox()
      const panel = await page.locator("vitehub-window .window").boundingBox()
      const body = page.locator("vitehub-window .body")
      assert.ok(dock && pill && panel)
      const where = `window ${JSON.stringify(panel)}, pill ${JSON.stringify(pill)} (folded: ${folded}), toolbar ${JSON.stringify(dock)}`
      assert.ok(panel.y + panel.height <= dock.y, `the window stays above Drop's toolbar: ${where}`)
      const meets = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
      assert.ok(!meets(panel, pill), `the window leaves the pill accessible: ${where}`)
      assert.ok((await body.boundingBox()).height >= 40, `the window keeps room for its list: ${where}`)
      // A comment thread's header with Resolve and Copy needs about 274px, so the window keeps 300px or the screen width.
      assert.ok(panel.width >= Math.min(300, width - 32) - 1, `the window is wide enough for thread actions: ${where}`)
      const overflow = await body.evaluate((element) => element.scrollWidth - element.clientWidth)
      assert.ok(overflow <= 0, `the window needs no horizontal scroll (${overflow}px): ${where}`)
      if (width > 640) assert.ok(panel.y >= 52, `the window keeps its margin from the top: ${where}`)
      await press(body.getByRole("button", { name: "Resolved", exact: true }))
      await body.getByText("Showing resolved comments").waitFor()
      await body.getByText("A comment at the end of the list").waitFor()
      const scroll = await body.evaluate((element) => {
        element.scrollTop = element.scrollHeight
        return { view: element.clientHeight, offset: element.scrollTop }
      })
      assert.ok(scroll.view > 0 && scroll.offset > 0, "the nonempty comment list can scroll")
      await press(page.getByRole("button", { name: "Minimize window", exact: true }))
      await body.waitFor({ state: "hidden" })
    } finally {
      await browser.close()
    }
  },
  30_000,
)

const commentsTool = `
  export default ({ bar, createWindow }) => {
    const controls = bar.attachShadow({ mode: "open" })
    const style = document.createElement("style")
    style.textContent = ':host { display: flex; flex-direction: column; } button { height: 28px; white-space: nowrap; } @media (any-pointer: coarse) { button { height: 44px; min-width: 173px; } }'
    controls.append(style)
    const addButton = (label) => {
      const button = document.createElement("button")
      button.textContent = label
      controls.append(button)
      return button
    }
    addButton("New comment")
    addButton("Hide pins")
    const all = addButton("All comments")
    addButton("Copy prompt")
    all.onclick = () => {
      const panel = createWindow({ id: "comments", title: "Comments", trigger: all, expand: false })
      panel.body.innerHTML = '<button>Resolved</button><output></output><p style="margin-top: 220px">A comment at the end of the list</p>'
      const resolved = panel.body.querySelector("button")
      resolved.onclick = () => { panel.body.querySelector("output").textContent = "Showing resolved comments" }
      panel.show()
    }
  }
`

async function openDock(page, path = "") {
  const withViteHub = new URLSearchParams(path).has("vitehub")
  await page.unroute("**/*")
  if (withViteHub) {
    await page.route("**/_vitehub/**", (route) => {
      const { pathname } = new URL(route.request().url())
      switch (pathname) {
        case "/_vitehub/page/assets/loader.js":
        case "/_vitehub/page/assets/runtime-v1.js":
          return route.fulfill({
            contentType: "text/javascript",
            body: readFileSync(`${root}node_modules/@vite-hub/comments/dist/page/${pathname.split("/").pop()}`, "utf8"),
          })
        case "/_vitehub/page/tools":
          return route.fulfill({
            json: { tools: [{ id: "comments", label: "Comments", script: "/_vitehub/comments.js", lazy: true }] },
          })
        case "/_vitehub/comments.js":
          return route.fulfill({ contentType: "text/javascript", body: commentsTool })
        default:
          return route.abort()
      }
    })
  }
  await page.route("**/*", (route) =>
    new URL(route.request().url()).pathname.startsWith("/_vitehub/")
      ? route.fallback()
      : route.fulfill(
          new URL(route.request().url()).pathname === "/fixture.js"
            ? { contentType: "text/javascript", body: script }
            : new URL(route.request().url()).pathname === "/frame"
              ? { contentType: "text/html; charset=utf-8", body: frameHtml }
              : {
                  contentType: "text/html",
                  body: `${withViteHub ? '<!doctype html><html data-vitehub-pill="mark">' : ""}<style>${styles}</style><div id="app"></div>
          ${path === "?zen" ? `<button id="outside">Outside</button><iframe title="Preview" sandbox="${PREVIEW_SANDBOX}" src="/frame"></iframe>` : ""}
          <script>window.posts = []; addEventListener("message", (event) => {
            if (event.source === frames[0] && event.data?.__drop) window.posts.push(event.data);
          });</script>
          ${new URLSearchParams(path).has("noMark") ? "" : "<script>document.documentElement.appendChild(document.createElement('vitehub-pill')).setAttribute('edge','bottom')</script>"}
          <script type="module" src="/fixture.js"></script>
          ${withViteHub ? '<script type="module" src="/_vitehub/page/assets/loader.js"></script>' : ""}`,
                },
        ),
  )
  await page.goto(`https://drop.test/${path}`)
}

test("on a phone, ViteHub's mark and the comment bar each keep their own corner, and a paste sends as in every comment box", async () => {
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      reducedMotion: "reduce",
    })
    await context.grantPermissions(["clipboard-read", "clipboard-write"])
    const page = await context.newPage()
    page.setDefaultTimeout(5000)
    await openDock(page, "?phone&noMark&vitehub")
    const mark = page.locator("vitehub-pill").getByRole("button", { name: "Show ViteHub tools" })
    const more = page.locator("[data-phone-bar] [data-usage=more]")
    const send = page.locator("[data-phone-bar]").getByRole("button", { name: "Send comment" })
    await mark.waitFor()
    const meets = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
    const centre = (box) => [box.x + box.width / 2, box.y + box.height / 2]
    const on = ([x, y]) =>
      page.evaluate(
        ([x, y]) => document.elementFromPoint(x, y)?.closest("vitehub-pill, [data-usage]")?.localName,
        [x, y],
      )
    // The dock reads the mark's corner after the mark appears.
    await expect
      .poll(async () => meets(await mark.boundingBox(), await more.boundingBox()), { timeout: 3000 })
      .toBe(false)
    const boxes = { mark: await mark.boundingBox(), more: await more.boundingBox(), send: await send.boundingBox() }
    const where = JSON.stringify(boxes)
    assert.ok(boxes.mark.x >= 0 && boxes.mark.x + boxes.mark.width <= 390, `the mark is on screen: ${where}`)
    assert.ok(boxes.mark.y + boxes.mark.height <= 844, `the mark is above the bottom edge: ${where}`)
    assert.ok(!meets(boxes.mark, boxes.send), `the mark leaves Send alone: ${where}`)
    assert.ok(boxes.more.width >= 44 && boxes.more.height >= 44, `More keeps a full touch target: ${where}`)
    assert.equal(await on(centre(boxes.mark)), "vitehub-pill", "nothing covers the mark")
    assert.equal(await on(centre(boxes.more)), "button", "the mark doesn't cover More")
    await more.tap()
    assert.equal(await page.evaluate(() => window.more), 1, "a tap on More opens Drop's sheet, not ViteHub's tools")

    const field = page.locator("[data-phone-bar]").getByRole("textbox", { name: "Comment on this item" })
    assert.equal(await field.evaluate((node) => node.closest("[data-slot=comment-composer]") !== null), true)
    await field.focus()
    await page.evaluate(() => navigator.clipboard.writeText("The price wraps\non a phone."))
    await page.keyboard.press("Control+V")
    await page.waitForFunction(() => window.sent.length === 1)
    assert.deepEqual(await page.evaluate(() => window.sent), [
      { kind: "page", body: "The price wraps\non a phone.", files: 0 },
    ])
    assert.equal(await field.inputValue(), "")

    await page.evaluate(() => navigator.clipboard.writeText("https://example.org/help"))
    await page.keyboard.press("Control+V")
    await page.waitForTimeout(150)
    assert.equal(await field.inputValue(), "https://example.org/help", "a pasted link waits in the box")
    await field.evaluate((node) => {
      const clipboardData = new DataTransfer()
      clipboardData.items.add(new File(["png"], "shot.png", { type: "image/png" }))
      node.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }))
    })
    await page.waitForTimeout(150)
    assert.equal(await page.evaluate(() => window.sent.length), 1, "a pasted link or image sends nothing")
  } finally {
    await browser.close()
  }
}, 30_000)

test("revealing Zen tools preserves a tooltip while starting a comment", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    await openDock(page, "?zen")
    const frame = page.frameLocator("iframe")
    const tip = frame.getByRole("tooltip")
    const trigger = frame.getByRole("button", { name: "Open tooltip" })
    await page.waitForFunction(() => window.posts.some((message) => message.type === "ready"))
    await trigger.click()
    await tip.waitFor({ state: "visible" })
    await page.getByRole("button", { name: "Show tools" }).click()
    assert.equal(await trigger.evaluate((button) => button === document.activeElement), true)
    assert.equal(await tip.isVisible(), true)
    await page.getByRole("button", { name: "Comment" }).click()
    await page.waitForFunction(() =>
      window.posts.some((message) => message.type === "tool" && message.tool === "comment"),
    )
    await page.getByRole("button", { name: "Outside" }).focus()
    assert.equal(await tip.isVisible(), true)
  } finally {
    await browser.close()
  }
}, 30_000)

test("the pill hides while a phone's keyboard is up, its tabs stay, and it returns when the keyboard closes", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 375, height: 700 },
      hasTouch: true,
      reducedMotion: "reduce",
    })
    await openDock(page, "?decision&general")
    const pill = page.locator(".review-place")
    const tabs = page.locator(".review-tabs")
    await expect.poll(() => pill.isVisible()).toBe(true)
    // The keyboard takes the lower part of the visual viewport; a smaller window stands in for it.
    await page.setViewportSize({ width: 375, height: 380 })
    await expect.poll(() => pill.isVisible()).toBe(false)
    assert.equal(await tabs.isVisible(), true)
    assert.equal(await pill.evaluate((element) => element.inert), true)
    await page.setViewportSize({ width: 375, height: 700 })
    await expect.poll(() => pill.isVisible()).toBe(true)
  } finally {
    await browser.close()
  }
}, 30_000)

test("with a phone's keyboard up, the whole-page card rests on it and takes the room the pill leaves", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 384, height: 780 },
      hasTouch: true,
      reducedMotion: "reduce",
    })
    await openDock(page, "?composer=6")
    await page.getByRole("button", { name: /^Comment on the whole page/ }).tap()
    const card = page.locator(".page-card")
    const field = page.getByRole("textbox", { name: "Comment on this item", exact: true })
    await field.waitFor()
    // Chrome on Android resizes the layout viewport for the keyboard (interactive-widget=resizes-content).
    await page.setViewportSize({ width: 384, height: 381 })
    await expect.poll(() => page.locator(".review-place").isVisible()).toBe(false)
    await expect
      .poll(async () => {
        const { y, height } = await card.boundingBox()
        return 381 - y - height
      })
      .toBeLessThanOrEqual(8)
    const box = await card.boundingBox()
    assert.ok(box.height > 381 * 0.75, `the card takes the screen above the keyboard: ${box.height}px`)
    const send = await page.getByRole("button", { name: "Send comment" }).boundingBox()
    assert.ok(send.y + send.height <= 381 && send.y + send.height > 381 - 24, "Send sits just above the keyboard")
    assert.equal(await field.getAttribute("placeholder"), "Add a comment")

    await page.setViewportSize({ width: 384, height: 780 })
    await expect.poll(() => page.locator(".review-place").isVisible()).toBe(true)
    const pill = await page.getByRole("group", { name: "Document tools" }).boundingBox()
    const rested = await card.boundingBox()
    assert.ok(rested.y + rested.height <= pill.y, "with the keyboard down the card sits on the pill again")
  } finally {
    await browser.close()
  }
}, 30_000)

test("with Safari's keyboard up, which shrinks and pans only the visual viewport, the card stays in what's visible", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 384, height: 780 },
      hasTouch: true,
      reducedMotion: "reduce",
    })
    await page.addInitScript(() => {
      const real = window.visualViewport
      const visual = new EventTarget()
      let height
      let offsetTop = 0
      for (const key of ["width", "scale", "offsetLeft"]) Object.defineProperty(visual, key, { get: () => real[key] })
      Object.defineProperty(visual, "height", { get: () => height ?? real.height })
      Object.defineProperty(visual, "offsetTop", { get: () => offsetTop })
      Object.defineProperty(window, "visualViewport", { value: visual })
      window.safariKeyboard = (nextHeight, nextTop = 0) => {
        ;[height, offsetTop] = [nextHeight, nextTop]
        visual.dispatchEvent(new Event("resize"))
        visual.dispatchEvent(new Event("scroll"))
      }
    })
    await openDock(page, "?composer=6")
    await page.getByRole("button", { name: /^Comment on the whole page/ }).tap()
    const card = page.locator(".page-card")
    await page.getByRole("textbox", { name: "Comment on this item", exact: true }).waitFor()
    const send = page.getByRole("button", { name: "Send comment" })

    for (const top of [0, 200]) {
      await page.evaluate((offsetTop) => window.safariKeyboard(381, offsetTop), top)
      await expect
        .poll(async () => {
          const { y, height } = await card.boundingBox()
          return Math.abs(top + 381 - y - height)
        })
        .toBeLessThanOrEqual(8)
      const box = await card.boundingBox()
      assert.ok(box.y >= top, `the card starts below the visible top ${top}: ${box.y}`)
      const { y, height } = await send.boundingBox()
      assert.ok(y + height <= top + 381, `Send sits above the keyboard at ${top + 381}: ${y + height}`)
    }

    await page.evaluate(() => window.safariKeyboard(undefined))
    await expect.poll(() => page.locator(".review-place").isVisible()).toBe(true)
    const pill = await page.getByRole("group", { name: "Document tools" }).boundingBox()
    const rested = await card.boundingBox()
    assert.ok(rested.y + rested.height <= pill.y, "with the keyboard down the card sits on the pill again")
  } finally {
    await browser.close()
  }
}, 30_000)

test("pinching alone leaves the pill alone, and keyboard transitions work while zoomed", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 375, height: 700 },
      hasTouch: true,
      reducedMotion: "reduce",
    })
    await openDock(page, "?decision&general")
    const pill = page.locator(".review-place")
    await expect.poll(() => pill.isVisible()).toBe(true)
    const resize = (scale, height) =>
      page.evaluate(
        ({ scale, height }) => {
          const viewport = window.visualViewport
          Object.defineProperties(viewport, {
            scale: { configurable: true, value: scale },
            width: { configurable: true, value: 375 / scale },
            height: { configurable: true, value: height / scale },
          })
          viewport.dispatchEvent(new Event("resize"))
        },
        { scale, height },
      )
    await resize(2, 700)
    assert.equal(await pill.isVisible(), true)
    await resize(2, 380)
    await expect.poll(() => pill.isVisible()).toBe(false)
    await resize(2, 700)
    await expect.poll(() => pill.isVisible()).toBe(true)

    await resize(1, 380)
    await expect.poll(() => pill.isVisible()).toBe(false)
    await resize(2, 380)
    assert.equal(await pill.isVisible(), false)
    await resize(2, 700)
    await expect.poll(() => pill.isVisible()).toBe(true)
    assert.equal(await pill.evaluate((element) => element.inert), false)
  } finally {
    await browser.close()
  }
}, 30_000)

test("a keyboard peek keeps toolbar focus until focus leaves", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    await openDock(page, "?zen")
    const handle = page.getByRole("button", { name: "Show tools" })
    await handle.press("Enter")
    const comment = page.getByRole("button", { name: "Comment" })
    await comment.hover()
    const outside = page.getByRole("button", { name: "Outside" })
    await outside.hover()
    assert.equal(await comment.evaluate((button) => button === document.activeElement), true)
    await outside.focus()
    await handle.waitFor({ state: "visible" })
    assert.equal(await comment.count(), 0)
  } finally {
    await browser.close()
  }
}, 30_000)

test("comment tools wrap independently on phones and share a track on wider docks", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 600 }, hasTouch: true })
    await openDock(page, "?prompt")
    const toolbar = page.getByRole("group", { name: "Document tools" })
    const copy = toolbar.getByRole("button", { name: "Copy prompt" })
    await copy.waitFor()
    const rows = await toolbar
      .getByRole("button")
      .evaluateAll((buttons) => new Set(buttons.map((button) => button.getBoundingClientRect().top)).size)
    assert.equal(rows, 2)
    const comments = toolbar.getByRole("button", { name: /^Comments/ })
    assert.ok((await copy.boundingBox()).x < (await comments.boundingBox()).x)
    const track = toolbar.locator(".comment-track")
    assert.equal(await track.evaluate((el) => getComputedStyle(el).display), "contents")
    await page.setViewportSize({ width: 1280, height: 600 })
    assert.equal(await track.evaluate((el) => getComputedStyle(el).display), "flex")
  } finally {
    await browser.close()
  }
}, 30_000)

test("⋯ opens one menu with every action, its shortcut and its value, and closes on a pick", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, reducedMotion: "reduce" })
    page.setDefaultTimeout(5000)
    await openDock(page)
    const dock = page.getByRole("group", { name: "Document tools" })
    const more = dock.getByRole("button", { name: "More", exact: true })
    assert.equal(await more.getAttribute("aria-keyshortcuts"), "I")
    assert.equal(await more.getAttribute("data-usage"), "more")
    assert.equal(await dock.getByRole("link", { name: "Drop" }).count(), 0, "the home button is gone from the pill")
    await more.click()
    const menu = page.getByRole("menu", { name: "More", exact: true })
    assert.equal(await menu.locator('[data-usage="share"]').textContent(), "Share…")
    assert.equal(await dock.locator('[data-usage="share"]').count(), 0)
    assert.deepEqual(
      await menu.locator("> [role^=menuitem]").evaluateAll((rows) => rows.map((row) => row.textContent.trim())),
      [
        "Share…",
        "Activity H",
        "Download original D",
        "Lifetime Forever",
        "Width WideW",
        "Rulers and guides U",
        "Move to Trash",
      ],
    )
    assert.equal(await menu.getByRole("menuitem", { name: /^Lifetime/ }).isDisabled(), true)
    await menu.getByRole("menuitem", { name: /^Width/ }).click()
    const widths = menu.getByRole("menu", { name: "Width" }).getByRole("menuitemcheckbox")
    assert.deepEqual(
      await widths.evaluateAll((rows) => rows.map((row) => `${row.textContent.trim()}: ${row.ariaChecked}`)),
      ["Readable: false", "Wide: true", "Widest: false"],
    )
    await widths.nth(2).click()
    await menu.waitFor({ state: "detached" })
    await more.click()
    await menu.getByRole("menuitem", { name: "Share…" }).click()
    assert.deepEqual(await page.evaluate(() => window.picked), ["Widest", "share"])
    assert.equal(await menu.count(), 0)
  } finally {
    await browser.close()
  }
}, 30_000)

test("in comment mode the tab behind the pill opens a box: Enter sends a page comment, Shift+Enter starts a new line", async () => {
  const browser = await chromium.launch()
  try {
    for (const width of [320, 1000]) {
      const page = await browser.newPage({ viewport: { width, height: 700 }, reducedMotion: "reduce" })
      page.setDefaultTimeout(5000)
      await openDock(page, "?composer=0")
      const trigger = page.getByRole("button", { name: "Comment on the whole page", exact: true })
      assert.equal(await trigger.getAttribute("aria-expanded"), "false")
      const tab = await trigger.boundingBox()
      const tools = await page.getByRole("group", { name: "Document tools" }).boundingBox()
      assert.ok(Math.abs(tab.y + tab.height - tools.y) <= 1, `${width}px: the tab sits on the pill`)
      await trigger.click()
      const field = page.getByRole("textbox", { name: "Comment on this item", exact: true })
      await field.waitFor()
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Comment on this item")
      assert.equal(await field.getAttribute("placeholder"), "Add a comment")
      assert.equal(await page.getByRole("button", { name: "Send comment" }).isDisabled(), true)
      const box = await page.locator("[data-page-composer]").boundingBox()
      const pill = await page.getByRole("group", { name: "Document tools" }).boundingBox()
      assert.ok(box && pill && box.y + box.height <= pill.y, `${width}px: the box stays clear of the pill`)
      assert.ok(box.x >= 0 && box.x + box.width <= width, `${width}px: the box stays on screen`)
      const line = (await field.boundingBox()).height

      await field.fill("First line")
      await field.press("Shift+Enter")
      assert.deepEqual(await page.evaluate(() => window.sent), [])
      await field.pressSequentially("second line")
      assert.equal(await field.inputValue(), "First line\nsecond line")
      assert.ok((await field.boundingBox()).height > line, "the box grows with a second line")
      await field.press("Enter")
      await page.waitForFunction(() => window.sent.length === 1)
      assert.deepEqual(await page.evaluate(() => window.sent), [
        { kind: "page", body: "First line\nsecond line", files: 0 },
      ])
      assert.equal(await field.inputValue(), "")
      assert.deepEqual(
        await page.evaluate(() => window.toasts),
        [],
        "the box stays open, so a sent comment needs no toast",
      )

      await field.fill(Array.from({ length: 40 }, (_, index) => "line " + index).join("\n"))
      const tall = await field.boundingBox()
      assert.ok(tall.height > 150 && tall.height <= 200, `the box stops growing at 200px: ${tall.height}`)
      const grown = await page.locator("[data-page-composer]").boundingBox()
      assert.ok(grown.y >= 0 && grown.y + grown.height <= pill.y, "a tall box still stays clear of the pill")

      await page.evaluate(() => (window.failSend = true))
      await field.fill("Kept on a failure")
      await field.press("Enter")
      await page.getByRole("alert").getByText("Offline. Try again.").waitFor()
      assert.equal(await field.inputValue(), "Kept on a failure")
      assert.equal(await page.evaluate(() => window.sent.length), 1)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}, 30_000)

test("Comments focuses the page field without the Page tab and keeps unsent text across toggles", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    page.setDefaultTimeout(5000)
    await openDock(page, "?prompt&composer=1")
    const comments = page.getByRole("button", { name: /^Comments/ })
    const field = page.getByRole("textbox", { name: "Comment on this item" })
    await assertCommentIcon(comments)
    await assertCommentIcon(page.locator("[data-page-tab-trigger]"))
    await comments.click()
    await assertCommentIcon(comments, "fill")
    await field.waitFor()
    const active = await comments.evaluate((button) => {
      const { backgroundColor, outlineStyle } = getComputedStyle(button)
      return { backgroundColor, outlineStyle }
    })
    assert.deepEqual(active, { backgroundColor: "rgba(255, 255, 255, 0.14)", outlineStyle: "none" })
    const card = page.getByRole("region", { name: "Comments on the whole page" })
    assert.equal(await card.evaluate((node) => getComputedStyle(node).borderRadius), "18px")
    for (const [scheme, edge] of [
      ["dark", "rgba(255, 255, 255, 0.16)"],
      ["light", "rgba(0, 0, 0, 0.12)"],
    ]) {
      const shadow = await card.evaluate((node, value) => {
        document.documentElement.style.colorScheme = value
        return getComputedStyle(node).boxShadow
      }, scheme)
      assert.ok(shadow.includes(edge), shadow)
    }
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Comment on this item")
    assert.equal(await page.locator("[data-page-tab-trigger]").isVisible(), false)
    assert.equal(await page.getByRole("list", { name: "Comments on the whole page" }).isVisible(), false)
    await field.fill("Keep this")
    await page.mouse.click(10, 10)
    assert.equal(await field.isVisible(), true)
    await comments.click()
    await field.waitFor({ state: "hidden" })
    await comments.click()
    await field.waitFor()
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Comment on this item")
    assert.equal(await field.inputValue(), "Keep this")
    await field.press("Enter")
    assert.deepEqual(await page.evaluate(() => window.sent), [{ kind: "page", body: "Keep this", files: 0 }])
    assert.equal(await field.isVisible(), true)
    await field.press("Escape")
    await page.getByRole("button", { name: /^1 comment on the whole page/ }).waitFor()
    await comments.focus()
    assert.equal(await comments.evaluate((button) => getComputedStyle(button).outlineWidth), "1px")
  } finally {
    await browser.close()
  }
}, 30_000)

test("the comment mode toggle replaces separate Whole page and Stop commenting buttons", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 600 }, reducedMotion: "reduce" })
    page.setDefaultTimeout(5000)
    await openDock(page, "?prompt&unseen=2")
    const dock = page.getByRole("group", { name: "Document tools" })
    const inactive = dock.getByRole("button", {
      name: "Comments, 1 open, 2 new since you last looked",
      exact: true,
      pressed: false,
    })
    await inactive.getByText("2 new", { exact: true }).waitFor()
    await inactive.click()
    const active = dock.getByRole("button", { name: "Comments, 1 open", exact: true, pressed: true })
    await active.waitFor()
    assert.equal(
      (await active.innerText()).replace(/\s+/g, " ").trim(),
      "Comments 1",
      "pressed, it keeps its name and count",
    )
    assert.equal(await dock.getByRole("button", { name: "Whole page" }).count(), 0)
    assert.equal(await dock.getByRole("button", { name: "Stop commenting" }).count(), 0)
    assert.equal(await dock.getByRole("button", { name: "Hide comments" }).count(), 1)
    await active.click()
    await inactive.getByText("2 new", { exact: true }).waitFor()
  } finally {
    await browser.close()
  }
}, 30_000)

test("switching between All comments and Whole page leaves one card open and keeps focus and the draft", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({
      viewport: { width: 360, height: 360 },
      hasTouch: true,
      reducedMotion: "reduce",
    })
    page.setDefaultTimeout(5000)
    await openDock(page, "?composer=1")
    const allComments = page.getByRole("button", { name: "Comments", exact: true })
    const list = page.getByRole("region", { name: "Comments", exact: true })
    const trigger = page.locator("[data-page-tab-trigger]")
    const field = page.getByRole("textbox", { name: "Comment on this item", exact: true })

    await allComments.tap()
    await list.waitFor()
    assert.equal(await allComments.getAttribute("aria-expanded"), "true")
    assert.equal(await allComments.getAttribute("aria-pressed"), null)
    await assertCommentIcon(allComments, "fill")
    assert.equal(
      await allComments.evaluate((button) => getComputedStyle(button).backgroundColor),
      "rgba(255, 255, 255, 0.14)",
    )
    await trigger.tap()
    await list.waitFor({ state: "hidden" })
    await field.fill("Unsent\npage draft")

    await page.evaluate(() => window.showComments())
    await field.waitFor({ state: "hidden" })
    await page.waitForFunction(() => document.activeElement?.id === "drop-comments")

    await trigger.press("Enter")
    await list.waitFor({ state: "hidden" })
    await field.waitFor()
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Comment on this item")
    assert.equal(await field.inputValue(), "Unsent\npage draft")
  } finally {
    await browser.close()
  }
}, 30_000)

test("switching to the list preserves the page draft, and an offline send shows no toast", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, reducedMotion: "reduce" })
    page.setDefaultTimeout(5000)
    await openDock(page, "?composer=0")
    const trigger = page.getByRole("button", { name: "Comment on the whole page", exact: true })
    await trigger.click()
    const field = page.getByRole("textbox", { name: "Comment on this item", exact: true })
    await field.fill("Unsent\npage draft")
    const dataTransfer = await page.evaluateHandle(() => {
      const transfer = new DataTransfer()
      transfer.items.add(new File(["image"], "draft.png", { type: "image/png" }))
      return transfer
    })
    await page.locator('[data-page-composer] [data-slot="comment-composer"]').dispatchEvent("drop", { dataTransfer })
    await page.getByRole("button", { name: "Comments", exact: true }).click()
    const list = page.getByRole("region", { name: "Comments", exact: true })
    await list.waitFor()
    await field.waitFor({ state: "hidden" })
    await list.press("Escape")
    await trigger.click()
    await field.waitFor()
    assert.equal(await field.inputValue(), "Unsent\npage draft")
    await page.evaluate(() => (window.queueSend = true))
    await field.press("Enter")
    await page.waitForFunction(() => window.sent.length === 1)
    assert.deepEqual(await page.evaluate(() => window.sent), [{ kind: "page", body: "Unsent\npage draft", files: 1 }])
    await field.waitFor()
    assert.equal(await field.inputValue(), "")
    assert.deepEqual(await page.evaluate(() => window.toasts), [])
  } finally {
    await browser.close()
  }
}, 30_000)

test("switching app pages keeps each comment draft and its attachments on the original page", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, reducedMotion: "reduce" })
    page.setDefaultTimeout(5000)
    await openDock(page, "?composer=0&app")
    const trigger = page.getByRole("button", { name: "Comment on the whole page", exact: true })
    await trigger.click()
    const field = page.getByRole("textbox", { name: "Comment on this item", exact: true })
    const list = page.getByRole("region", { name: "Comments", exact: true })
    await field.fill("Draft for Home")
    const dataTransfer = await page.evaluateHandle(() => {
      const transfer = new DataTransfer()
      transfer.items.add(new File(["image"], "home.png", { type: "image/png" }))
      return transfer
    })
    await page.locator('[data-page-composer] [data-slot="comment-composer"]').dispatchEvent("drop", { dataTransfer })
    await page.getByRole("button", { name: "Comments", exact: true }).click()
    await list.waitFor()
    await page.evaluate(() => window.changeAppPage("about.html"))
    await list.press("Escape")
    await trigger.click()
    await field.waitFor()
    assert.equal(await field.inputValue(), "")
    assert.equal(await page.getByRole("button", { name: "Send comment", exact: true }).isDisabled(), true)
    await field.fill("Note for About")
    assert.equal(await page.evaluate(() => window.draftCount()), 2)
    await page.evaluate(() => window.setPageTabVisible(false))
    await trigger.waitFor({ state: "hidden" })
    assert.equal(await page.evaluate(() => window.draftCount()), 2)
    await page.evaluate(() => window.setPageTabVisible(true))
    assert.equal(await trigger.getAttribute("aria-expanded"), "false")
    await trigger.click()
    assert.equal(await field.inputValue(), "Note for About")
    await field.press("Enter")
    await page.evaluate(() => window.changeAppPage("home.html"))
    assert.equal(await field.inputValue(), "Draft for Home")
    await field.press("Enter")
    assert.deepEqual(await page.evaluate(() => window.sent), [
      { kind: "page", body: "Note for About", files: 0, page: "about.html" },
      { kind: "page", body: "Draft for Home", files: 1, page: "home.html" },
    ])
    assert.equal(await page.evaluate(() => window.draftCount()), 0)
    await field.press("Escape")
    assert.equal(await trigger.getAttribute("aria-expanded"), "false")
    await trigger.press("Escape")
    assert.equal(await trigger.isVisible(), true, "out of comment mode, the page is still one click away")
  } finally {
    await browser.close()
  }
}, 30_000)

test("a popover closing as Zen folds focuses the handle unless dismissed from outside", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" })
    page.setDefaultTimeout(5000)
    for (const outside of [false, true]) {
      await openDock(page, "?focusReturn")
      await page.getByRole("button", { name: "More", exact: true }).waitFor()
      await page.evaluate((outside) => window.closeTool(outside), outside)
      assert.equal(
        await page.evaluate(() => document.activeElement.getAttribute("aria-label")),
        outside ? null : "Show tools",
      )
      await page.unroute("**/*")
    }
  } finally {
    await browser.close()
  }
}, 30_000)

test("the tab counts your own unanswered page comments without marking them, as nothing waits on you", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, reducedMotion: "reduce" })
    page.setDefaultTimeout(5000)
    await openDock(page, "?composer=3&idle&mine")
    const trigger = page.getByRole("button", { name: "Comment on the whole page, 3 open", exact: true })
    assert.equal((await trigger.innerText()).replace(/\s+/g, ""), "Page3")
    assert.equal(await trigger.getAttribute("data-waiting"), null)
    await trigger.click()
    const rows = page.getByRole("list", { name: "Comments on the whole page" }).getByRole("listitem")
    assert.equal(await rows.count(), 3, "the comments stay one click away")
  } finally {
    await browser.close()
  }
}, 30_000)

test("the tab counts the open whole-page comments, lists them above the box, and a row opens its thread", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, reducedMotion: "reduce" })
    page.setDefaultTimeout(5000)
    await openDock(page, "?composer=2&idle")
    const trigger = page.getByRole("button", {
      name: "Comment on the whole page, 2 open, 2 waiting on you",
      exact: true,
    })
    assert.equal((await trigger.innerText()).replace(/\s+/g, ""), "Page2")
    assert.equal(await page.getByRole("textbox", { name: "Comment on this item", exact: true }).isVisible(), false)
    await trigger.click()
    const opened = page.getByRole("button", {
      name: "Comment on the whole page, 2 open, 2 waiting on you",
      exact: true,
    })
    assert.equal(await opened.getAttribute("aria-expanded"), "true")
    assert.equal(await opened.getAttribute("aria-pressed"), null)
    await assertCommentIcon(opened, "fill")
    const rows = page.getByRole("list", { name: "Comments on the whole page" }).getByRole("listitem")
    assert.deepEqual(
      (await rows.allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim()),
      ["Maxi Earlier note 1 1 reply", "Ana Earlier note 2"],
    )
    const list = await page.getByRole("list", { name: "Comments on the whole page" }).boundingBox()
    const input = await page.getByRole("textbox", { name: "Comment on this item", exact: true }).boundingBox()
    assert.ok(list.y + list.height <= input.y, "the comments sit above the box")
    await page.getByRole("textbox", { name: "Comment on this item", exact: true }).press("Escape")
    assert.equal(await trigger.getAttribute("aria-expanded"), "false")
    assert.equal(await page.evaluate(() => document.activeElement.dataset.pageTabTrigger), "")
    await trigger.click()
    await rows.nth(1).getByRole("button").click()
    assert.deepEqual(await page.evaluate(() => window.opened), ["c1"])
    assert.equal(await trigger.getAttribute("aria-expanded"), "false")
  } finally {
    await browser.close()
  }
}, 30_000)
