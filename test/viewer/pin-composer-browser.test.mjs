import assert from "node:assert/strict"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { createServer } from "vite-plus"
import { test } from "vite-plus/test"
import { compileScript, parse } from "vue/compiler-sfc"
import { transpileModule, ModuleKind } from "typescript"

// Mount the real compact composer, with ViteHub's CommentComposer inside it, in a browser without the rest of the Nuxt
// viewer. Vite serves it so "vite-hub/ui" and "#shared" resolve as in the app; Nuxt's auto-imports are page globals.
const source = readFileSync(new URL("../../app/components/viewer/ViewerPinComposer.vue", import.meta.url), "utf8")
const { descriptor } = parse(source)
const component = transpileModule(compileScript(descriptor, { id: "pin-composer", inlineTemplate: true }).content, {
  compilerOptions: { module: ModuleKind.ESNext },
}).outputText
const root = fileURLToPath(new URL("../../node_modules/.cache/pin-composer-browser/", import.meta.url))
// A cache from another ViteHub build would serve stale pre-bundled files.
rmSync(root, { force: true, recursive: true })
mkdirSync(root, { recursive: true })
writeFileSync(`${root}composer.js`, component)
writeFileSync(
  `${root}draft.js`,
  transpileModule(readFileSync(new URL("../../app/composables/useReviewDraft.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ModuleKind.ESNext },
  }).outputText,
)
const dockSource = readFileSync(new URL("../../app/components/viewer/ViewerCommentThread.vue", import.meta.url), "utf8")
writeFileSync(
  `${root}dock.js`,
  transpileModule(compileScript(parse(dockSource).descriptor, { id: "dock-composer", inlineTemplate: true }).content, {
    compilerOptions: { module: ModuleKind.ESNext },
  }).outputText,
)
writeFileSync(`${root}composer.css`, descriptor.styles.map((style) => style.content).join("\n"))
const panelSource = readFileSync(new URL("../../app/components/viewer/ViewerComments.vue", import.meta.url), "utf8")
writeFileSync(
  `${root}panel.js`,
  transpileModule(compileScript(parse(panelSource).descriptor, { id: "dock-panel", inlineTemplate: true }).content, {
    compilerOptions: { module: ModuleKind.ESNext },
  }).outputText,
)
// The pictures fan out above the box, as they do over a page, so leave them room.
writeFileSync(
  `${root}index.html`,
  '<div id="app" style="padding-top: 12rem"></div><script type="module" src="/main.js"></script>',
)
writeFileSync(
  `${root}main.js`,
  `import * as Vue from "vue"
  import Composer from "./composer.js"
  import Dock from "./dock.js"
  import Panel from "./panel.js"
  import { createInjectionState, useTimeoutFn } from "@vueuse/core"
  import { usePasteSend } from "${fileURLToPath(new URL("../../app/composables/usePasteSend.ts", import.meta.url))}"
  import "@vite-hub/ui-composer/styles/review.css"
  import "./composer.css"
  Object.assign(window, Vue, { usePasteSend, useTimeoutFn })
  const picks = Vue.shallowRef([])
  const add = files => { picks.value = [...picks.value, ...files.map(file => ({ file, url: URL.createObjectURL(file) }))] }
  const remove = pick => { picks.value = picks.value.filter(item => item !== pick) }
  const images = {
    picks,
    add,
    remove,
    problem: Vue.ref(),
    clear: () => { picks.value = [] },
    files: Vue.computed({
      get: () => picks.value.map(pick => pick.file),
      set: next => {
        for (const pick of picks.value) if (!next.includes(pick.file)) remove(pick)
        const added = next.filter(file => !picks.value.some(pick => pick.file === file))
        if (added.length) add(added)
      },
    }),
  }
  window.createInjectionState = createInjectionState
  window.useImagePicks = () => images
  const { provideReviewDraft, injectReviewDraft } = await import("./draft.js")
  window.injectReviewDraft = injectReviewDraft
  window.useVersionTo = () => () => ""
  window.injectDrop = () => ({})
  window.injectSiteCommentFields = () => undefined
  window.injectGitHubComments = () => undefined
  window.useAgentOwner = () => Vue.ref(false)
  window.useConfirm = () => async () => false
  window.useCommentsRecovery = () => ({ open: Vue.ref(false) })
  window.guest = false
  window.injectDropComments = () => {
    const user = Vue.computed(() => window.guest ? undefined : { id: "me", name: "Me" })
    const people = Vue.ref([])
    const users = async () => window.guest ? [] : [{ id: "ana", name: "Ana Ruiz" }, { id: "reviewer", name: "F.P. Silva" }]
    const comments = {
      user, people, users,
      subject: Vue.ref({ kind: "drop", id: "shared" }),
      client: { transport: { supportsAttachments: false } },
      threads: Vue.ref([]), counts: Vue.ref({ open: 0, resolved: 0 }), status: Vue.ref("ready"),
    }
    return { comments, people, user, users }
  }
  window.submissions = []
  window.cancellations = 0
  window.unhandledEscapes = 0
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") unhandledEscapes++
  })
  const dock = Vue.ref(false)
  const visible = Vue.ref(true)
  window.replaceComposer = async (inDock = true) => { visible.value = false; await Vue.nextTick(); dock.value = inDock; visible.value = true; await Vue.nextTick() }
  const app = Vue.createApp({ setup() { window.draft = provideReviewDraft() }, render: () => visible.value ? Vue.h(dock.value === "panel" ? Panel : dock.value ? Dock : Composer, {
    ...(dock.value === "panel" ? { status: "open", comments: [], canComment: true, outdated: new Set(), unsent: new Map(), recoveryCount: 0, unlistedHere: false } : dock.value ? { pending: { kind: "page", selector: "" } } : {}),
    onSubmit: (body, files, mentions) => {
      submissions.push({ body, files: files.map(file => file.name), ...(mentions.length ? { mentions } : {}) })
      // As DropViewer does: the comment goes to the outbox and the draft starts over.
      draft.clear()
      draft.mentions.value = []
    },
    onCancel: () => {
      cancellations++
      draft.body.value = ""
      picks.value = []
    },
  }) : null })
  app.component("UiButton", {
    inheritAttrs: false,
    props: ["loading", "disabled", "icon", "size", "color", "variant", "square", "label"],
    setup: (props, { attrs, slots }) => () =>
      Vue.h("button", { ...attrs, disabled: props.disabled || props.loading }, slots.default?.() ?? props.label ?? "Send"),
  })
  app.component("Icon", { render: () => Vue.h("span") })
  // Attachment thumbnails use UiModal. Keep this dialog shell local, like UiButton and Icon, so the
  // standalone Vite fixture does not try to load an uncompiled Nuxt SFC after a picture is attached.
  app.component("UiModal", { setup: (_, { slots }) => () => slots.default?.() })
  app.mount("#app")`,
)

async function open(browser) {
  const server = await createServer({
    configFile: false,
    root,
    logLevel: "warn",
    optimizeDeps: { noDiscovery: true },
    resolve: { alias: { "#shared": fileURLToPath(new URL("../../shared", import.meta.url)) }, dedupe: ["vue"] },
    server: { host: "127.0.0.1", port: 0 },
  })
  await server.listen()
  const page = await browser.newPage()
  page.on("close", () => void server.close())
  await page.goto(server.resolvedUrls.local[0])
  await page.locator("textarea").waitFor()
  return page
}

const pastePicture = (page, name) =>
  page.locator("textarea").evaluate((field, name) => {
    const clipboard = new DataTransfer()
    clipboard.items.add(new File([name], name, { type: "image/png" }))
    field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: clipboard, cancelable: true, bubbles: true }))
  }, name)

test("a pasted image waits in the draft for ↵, and the next comment starts empty", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch()
  try {
    const page = await open(browser)
    const field = page.locator("textarea")
    // The bubble around the box is its frame, so the box draws no edge of its own on focus (Drop comment #14).
    const box = page.locator('[data-slot="comment-composer"]')
    assert.equal(await box.getAttribute("data-frame"), "none")
    assert.equal(await box.getAttribute("data-size"), "sm")
    await field.focus()
    const group = page.locator('[data-slot="prompt-input-group"]')
    assert.equal(await group.evaluate((element) => getComputedStyle(element).borderTopColor), "rgba(0, 0, 0, 0)")
    // A pasted picture joins the draft and sends nothing, so the reader can still say what it shows (Drop comment #2).
    await pastePicture(page, "original.png")
    await page.waitForTimeout(100)
    assert.deepEqual(await page.evaluate(() => submissions), [])
    assert.deepEqual(await page.evaluate(() => draft.images.files.value.map((file) => file.name)), ["original.png"])
    await field.fill("Keep this feedback")
    await field.press("Enter")
    await page.waitForFunction(() => submissions.length === 1)
    assert.deepEqual(await page.evaluate(() => submissions), [{ body: "Keep this feedback", files: ["original.png"] }])
    assert.equal(await field.inputValue(), "")
    assert.deepEqual(await page.evaluate(() => draft.images.files.value), [])

    // Nothing waits on the first: the next comment takes text and pictures and sends too.
    await field.pressSequentially("And the next")
    await pastePicture(page, "next.png")
    await field.press("Enter")
    await page.waitForFunction(() => submissions.length === 2)
    assert.deepEqual(await page.evaluate(() => submissions.at(-1)), { body: "And the next", files: ["next.png"] })
    assert.equal(await field.inputValue(), "")

    // Escape discards an idle draft: the first press asks, the second discards, as in every ViteHub comment box.
    await field.fill("Not this one")
    await page.waitForTimeout(2100)
    await field.press("Escape")
    assert.equal(await page.evaluate(() => cancellations), 0)
    await field.press("Escape")
    assert.equal(await page.evaluate(() => cancellations), 1)
    assert.equal(await page.evaluate(() => unhandledEscapes), 0)
    assert.equal(await field.inputValue(), "")
  } finally {
    await browser.close()
  }
})

test(
  "mention choices remain visible, survive replacement, and Send leaves the draft empty",
  { timeout: 60_000 },
  async () => {
    const browser = await chromium.launch()
    try {
      const page = await open(browser)
      await page.locator("#app").evaluate((el) => {
        Object.assign(el.style, { width: "288px", maxHeight: "300px", overflowY: "auto" })
      })
      const field = page.locator("textarea")
      for (const [index, query] of ["@fp", "@p."].entries()) {
        await field.fill(query)
        await page.getByRole("option", { name: "F.P. Silva" }).waitFor()
        await field.press("Enter")
        assert.equal(await field.inputValue(), "@F.P. Silva ")
        assert.equal(await page.evaluate(() => submissions.length), index)
        await field.press("Enter")
        assert.deepEqual(await page.evaluate(() => submissions.at(-1).mentions), ["reviewer"])
      }

      await field.fill("@An")
      const option = page.getByRole("option").filter({ hasText: "Ana Ruiz" })
      await option.waitFor()
      assert.equal(
        await option.evaluate((el) => {
          const rect = el.getBoundingClientRect()
          return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
        }),
        true,
      )
      await option.click()
      await page.evaluate(() => draft.images.add([new File(["retained"], "retained.png", { type: "image/png" })]))
      await page.evaluate(() => replaceComposer())
      assert.match(await field.inputValue(), /@Ana Ruiz/)
      await page.getByRole("button", { name: "Comment", exact: true }).click()
      assert.deepEqual(await page.evaluate(() => submissions.at(-1).mentions), ["ana"])
      assert.deepEqual(await page.evaluate(() => submissions.at(-1).files), ["retained.png"])
      assert.equal(await field.inputValue(), "")
      assert.deepEqual(await page.evaluate(() => draft.mentions.value), [])

      // Send with a lookup still open sends what was typed and empties the draft.
      await page.evaluate(() => replaceComposer(false))
      await field.fill("@An")
      await option.waitFor()
      await page.getByRole("button", { name: "Comment", exact: true }).click()
      assert.equal(await page.evaluate(() => submissions.at(-1).body), "@An")
      assert.equal(await field.inputValue(), "")
      assert.deepEqual(await page.evaluate(() => draft.mentions.value), [])
    } finally {
      await browser.close()
    }
  },
)

// Two Vite servers and a browser start inside it, which takes more than the default 5 s on a busy CI runner.
// A dictation tool pastes what was said, often several lines. The comment goes in the paste itself: if the field took
// the text first, the card would grow to hold it and be painted that tall for a few frames before the send closed it.
test("pasted text sends in the paste, so the box never grows to hold it", { timeout: 60_000 }, async () => {
  const browser = await chromium.launch()
  try {
    const page = await open(browser)
    const field = page.locator("textarea")
    const said = "The order makes me read it twice.\r\nSay what changes first, then why.\nAnd drop the last sentence."
    const paste = (text) =>
      field.evaluate((field, text) => {
        const clipboard = new DataTransfer()
        clipboard.setData("text/plain", text)
        const height = field.offsetHeight
        const event = new ClipboardEvent("paste", { clipboardData: clipboard, cancelable: true, bubbles: true })
        field.dispatchEvent(event)
        return {
          handled: event.defaultPrevented,
          sent: submissions.length,
          held: field.value,
          grew: field.offsetHeight - height,
        }
      }, text)
    await field.focus()
    const count = await page.evaluate(() => submissions.length)
    assert.deepEqual(await paste(said), { handled: true, sent: count + 1, held: "", grew: 0 })
    assert.deepEqual(await page.evaluate(() => submissions.at(-1)), {
      body: "The order makes me read it twice.\nSay what changes first, then why.\nAnd drop the last sentence.",
      files: [],
    })
    assert.equal(await field.inputValue(), "")

    // The paste lands where the caret is, over what was selected, as the browser would have put it.
    await field.fill("Keep this, not that")
    await field.evaluate((field) => field.setSelectionRange(11, 19))
    assert.equal((await paste("the other one")).handled, true)
    assert.equal(await page.evaluate(() => submissions.at(-1).body), "Keep this, the other one")

    await field.fill("Keep old END")
    await field.evaluate((field) => {
      field.maxLength = field.value.length
      field.setSelectionRange(5, 8)
    })
    assert.equal((await paste("XYZ++++")).handled, true)
    assert.equal(await page.evaluate(() => submissions.at(-1).body), "Keep XYZ END")

    // Blank text is not a comment: the browser pastes it and nothing sends.
    const before = await page.evaluate(() => submissions.length)
    assert.deepEqual(await paste("  \n"), { handled: false, sent: before, held: "", grew: 0 })
  } finally {
    await browser.close()
  }
})

test(
  "guest lookups preserve keyboard input in the pin, anchored dock, and default dock composers",
  { timeout: 30_000 },
  async () => {
    const browser = await chromium.launch()
    try {
      for (const inDock of [false, true, "panel"]) {
        // Each presentation starts with an empty draft; remounting intentionally preserves existing text.
        const page = await open(browser)
        await page.evaluate(() => {
          window.guest = true
        })
        await page.evaluate((inDock) => replaceComposer(inDock), inDock)
        const field = inDock === "panel" ? page.getByPlaceholder("Comment on this page") : page.locator("textarea")
        await field.focus()
        await field.pressSequentially("@An")
        await page.getByText("Sign in to mention someone.").waitFor()
        assert.equal(await field.inputValue(), "@An")
        if (inDock !== "panel") assert.equal(await page.evaluate(() => draft.body.value), "@An")
        await page.close()
      }
    } finally {
      await browser.close()
    }
  },
)
