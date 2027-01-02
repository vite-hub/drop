import assert from "node:assert/strict"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { build } from "vite-plus"
import { test } from "vite-plus/test"
import { compileScript, parse } from "vue/compiler-sfc"

// Run the same view as the viewer with a delayed initial sync and a real Comark document.
const root = fileURLToPath(new URL("../../", import.meta.url))
const fixture = root + "node_modules/.cache/live-editor/"
async function editorBundle() {
  mkdirSync(fixture, { recursive: true })
  const vue =
    'import {onMounted,onScopeDispose,computed,ref,watch,nextTick,shallowRef,toRef,useTemplateRef} from "vue";\n'
  writeFileSync(
    fixture + "comments.ts",
    vue +
      'import {useDebounceFn,useEventListener} from "@vueuse/core";\nimport {syncKey} from "~/utils/editor-sync";\n' +
      readFileSync(root + "app/composables/useEditorComments.ts", "utf8"),
  )
  for (const [component, id] of [
    ["ViewerEditor.client", "Editor"],
    ["ViewerEditorContent", "Content"],
  ]) {
    const source = readFileSync(root + "app/components/viewer/" + component + ".vue", "utf8")
    const script = compileScript(parse(source).descriptor, { id, inlineTemplate: true }).content
    const imports =
      'import {useEditorComments} from "./comments"; import {EDITOR_TOOLS, SELECTION_BAR} from "~/utils/editor-tools";\n'
    writeFileSync(fixture + id + ".ts", vue + imports + script)
  }
  writeFileSync(
    fixture + "main.ts",
    `
    import {createApp,ref,h} from "vue"
    import * as Y from "yjs"
    // A copy of its own, as Realtime bundles one: its sync plugin has another key than the app's y-tiptap.
    import {prosemirrorJSONToYDoc, ySyncPlugin} from "@tiptap/y-tiptap?realtime"
    import {closeHistory} from "@tiptap/pm/history"
    window.closeHistory = closeHistory
    import {Editor} from "@tiptap/vue-3"
    import {createEditorCodec} from "comark-ui/editor"
    import Viewer from "./Editor.ts"
    import Content from "./Content.ts"
    import { createEditorHandoff } from "~/utils/editor-handoff"
    import { editorPosition } from "~/utils/editor-position"
    window.editorPosition = editorPosition
    window.usePeople = () => ({people: ref([])})
    window.useNotify = () => ({})
    window.usePrompt = () => () => null
    const synced = ref(false)
    const refused = ref(false)
    const codec = createEditorCodec({kit: {starterKit: {undoRedo: {}}}})
    async function main() {
      const editor = new Editor({extensions: codec.extensions(), content: window.savedContent ?? await codec.fromMarkdown("The **coast**.\\n\\nThe **coast**.\\n")})
      if (window.collaborative) {
        const doc = prosemirrorJSONToYDoc(editor.schema, editor.getJSON(), "body")
        const body = doc.getXmlFragment("body")
        editor.registerPlugin(ySyncPlugin(body))
        const peer = new Y.Doc()
        Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc))
        window.remoteEdit = () => {
          peer.getXmlFragment("body").get(0).get(0).insert(0, "Remote ")
          Y.applyUpdate(doc, Y.encodeStateAsUpdate(peer))
        }
        const history = new Y.UndoManager(body)
        window.undoLocal = () => {
          body.get(0).get(0).insert(0, "Local ")
          history.undo()
        }
      }
      const firstKeys = document.querySelector("textarea")
      const buffer = createEditorHandoff(() => firstKeys, () => {})
      firstKeys.addEventListener("keydown", buffer.keydown)
      firstKeys.addEventListener("keyup", buffer.keyup)
      firstKeys.addEventListener("paste", buffer.paste)
      firstKeys.focus()
      window.navigate = async () => {
        if (await buffer.wait()) window.location.hash = "next"
      }
      const app = createApp({render: () => h(Viewer, {
        editor, firstKeys, commands: buffer.commands, synced: synced.value, refused: refused.value, dropId: "example", comments: window.comments ?? [], popover: null, marked: true, shownWhileHidden: [],
        onFocused: inserted => { window.handoff = inserted; window.focusedAtHandoff = editor.view.hasFocus(); window.buffered = buffer.finish(inserted) },
        onAnchors: selectors => { window.selectors = selectors },
        onEscape: () => { window.leftEditor = true },
        source: "The **coast**.\\n\\nThe **coast**.\\n",
        point: window.savedContent ? undefined : async () => ({blocks: [["p", "The coast."], ["p", "The coast."]], index: 1, offset: 4}),
      })})
      app.component("ViewerEditorContent", Content)
      app.component("ViewerEditorDocument", {render() { return this.$slots.default?.() }})
      for (const name of ["ViewerMentionMenu", "ViewerCodeLanguages", "UiSkeleton", "Icon", "ViewerToolButton"]) app.component(name, {render: () => null})
      app.mount("#app")
      window.changeDraft = () => editor.commands.setContent("<p>Changed draft</p>")
      window.sync = value => { synced.value = value }
      window.refuse = () => { editor.setEditable(false); refused.value = true }
      window.save = () => codec.toMarkdown(editor.getJSON())
    }
    main()
  `,
  )
  const [output] = await build({
    configFile: false,
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    logLevel: "error",
    plugins: [
      {
        name: "realtime-y-tiptap",
        enforce: "pre",
        async resolveId(id, importer) {
          if (id !== "@tiptap/y-tiptap?realtime") return
          const { id: file } = await this.resolve("@tiptap/y-tiptap", importer)
          return `${file}?realtime`
        },
      },
    ],
    resolve: {
      alias: { "~": root + "app", "#shared": root + "shared" },
      dedupe: ["@tiptap/core", "@tiptap/pm", "@tiptap/vue-3", "vue", "comark-ui"],
    },
    build: {
      write: false,
      lib: { entry: fixture + "main.ts", formats: ["iife"], name: "EditorFixture" },
      minify: false,
    },
  })
  return output.output.find((item) => item.type === "chunk").code
}

test("the editor handles handoff, reconnect and refusal", { timeout: 60000 }, async () => {
  const script = await editorBundle()
  const browser = await chromium.launch()
  async function openEditor(comments = [], content = null, collaborative = false) {
    const page = await browser.newPage()
    await page.setContent('<textarea></textarea><div id="app"></div>')
    await page.evaluate(
      ([items, saved, shared]) => {
        window.collaborative = shared
        window.comments = items
        window.savedContent = saved
      },
      [comments, content, collaborative],
    )
    await page.addScriptTag({ content: script })
    await page.waitForFunction(() => window.sync !== undefined)
    return page
  }
  try {
    const pasted = await openEditor()
    await pasted.evaluate(() => {
      const source = Object.assign(document.createElement("textarea"), { value: "## Plan\n\n- one\n- two" })
      document.body.append(source)
      source.select()
      document.execCommand("copy")
      source.remove()
      document.querySelector("textarea").focus()
    })
    await pasted.keyboard.press("ControlOrMeta+V")
    await pasted.evaluate(() => window.sync(true))
    await pasted.waitForSelector(".ProseMirror h2")
    assert.equal(await pasted.locator(".ProseMirror h2").textContent(), "Plan")
    assert.equal(await pasted.locator(".ProseMirror li").count(), 2)
    assert.equal(await pasted.evaluate(() => window.buffered), "## Plan\n\n- one\n- two")
    await pasted.close()
    const shared = await openEditor(
      [{ id: "second", kind: "text", quote: "coast", selector: "article > p:nth-of-type(2)", resolved: false }],
      null,
      true,
    )
    await shared.evaluate(() => window.sync(true))
    await shared.waitForFunction(() => CSS.highlights.get("vh-comment")?.size === 1)
    await shared.evaluate(() => {
      window.initial = CSS.highlights.get("vh-comment")
      window.remoteEdit()
    })
    await shared.waitForFunction(() => CSS.highlights.get("vh-comment") !== window.initial)
    assert.equal(await shared.evaluate(() => [...CSS.highlights.get("vh-comment")][0]?.toString()), "coast")
    await shared.evaluate(() => window.undoLocal())
    await shared.waitForFunction(() => window.selectors?.get("second")?.selector.endsWith("p:nth-of-type(2)"))
    await shared.close()
    const inherited = await openEditor(
      [{ id: "old", kind: "text", quote: "Trip", selector: "article", inheritedAnchor: true, resolved: false }],
      {
        type: "doc",
        content: ["Trip", "Stop"].map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
      },
    )
    await inherited.evaluate(() => window.sync(true))
    await inherited.waitForSelector(".ProseMirror:focus")
    await inherited.waitForFunction(() => CSS.highlights.get("vh-comment")?.size === 1)
    await inherited.evaluate(() => {
      const { editor } = document.querySelector(".ProseMirror")
      editor.commands.deleteRange({ from: 0, to: editor.state.doc.firstChild.nodeSize })
      editor.commands.insertContentAt(editor.state.doc.content.size, "<p>Trip</p>")
    })
    assert.equal(await inherited.evaluate(() => window.selectors?.get("old")), null)
    assert.equal(await inherited.evaluate(() => CSS.highlights.get("vh-comment").size), 0)
    await inherited.close()
    const repeated = await openEditor([
      { id: "second", kind: "text", quote: "coast", selector: "article > p:nth-of-type(2)", resolved: false },
    ])
    await repeated.evaluate(() => window.sync(true))
    await repeated.waitForSelector(".ProseMirror:focus")
    await repeated.waitForFunction(() => CSS.highlights.get("vh-comment")?.size === 1)
    await repeated.evaluate(() => {
      window.beforeInsert = CSS.highlights.get("vh-comment")
      const { editor } = document.querySelector(".ProseMirror")
      editor.commands.insertContentAt(0, "<p>The <strong>coast</strong>.</p>")
    })
    await repeated.waitForFunction(() => {
      if (CSS.highlights.get("vh-comment") === window.beforeInsert) return false
      const [range] = CSS.highlights.get("vh-comment")
      return (
        range?.startContainer.parentElement.closest("p") === document.querySelector(".ProseMirror p:nth-of-type(3)")
      )
    })
    const selector = await repeated.evaluate(() => window.selectors.get("second").selector)
    assert.match(selector, /p:nth-of-type\(3\)$/)
    const saved = await repeated.evaluate(() => document.querySelector(".ProseMirror").editor.getJSON())
    await repeated.close()
    const reopened = await openEditor(
      [{ id: "second", kind: "text", quote: "coast", selector, resolved: false }],
      saved,
    )
    await reopened.evaluate(() => window.sync(true))
    await reopened.waitForSelector(".ProseMirror:focus")
    await reopened.waitForFunction(() => {
      const [range] = CSS.highlights.get("vh-comment")
      return (
        range?.startContainer.parentElement.closest("p") === document.querySelector(".ProseMirror p:nth-of-type(3)")
      )
    })
    await reopened.evaluate(() => {
      const { editor } = document.querySelector(".ProseMirror")
      const end = editor.state.doc.content.size
      editor.commands.insertContentAt(end, "<p>The <strong>coast</strong>.</p>")
      editor.view.dispatch(window.closeHistory(editor.state.tr))
      editor.commands.deleteRange({ from: editor.state.doc.child(0).nodeSize * 2, to: end })
    })
    await reopened.waitForFunction(() => window.selectors.get("second") === null)
    assert.equal(await reopened.evaluate(() => CSS.highlights.get("vh-comment").size), 0)
    await reopened.evaluate(() => {
      const { editor } = document.querySelector(".ProseMirror")
      editor.view.dispatch(window.closeHistory(editor.state.tr))
      editor.commands.insertContentAt(editor.state.doc.content.size, "<p>The <strong>coast</strong>.</p>")
      if (window.selectors.get("second") !== null) throw new Error("An identical replacement stole the comment")
      editor.commands.undo()
      editor.commands.undo()
    })
    await reopened.waitForFunction(() => window.selectors.get("second")?.selector.endsWith("p:nth-of-type(3)"))
    const context = await reopened.evaluate(() => {
      const { editor } = document.querySelector(".ProseMirror")
      const start = editor.state.doc.child(0).nodeSize + editor.state.doc.child(1).nodeSize + 1
      editor.view.dispatch(editor.state.tr.insertText("Another coast. ", start))
      return window.selectors.get("second").quoteContext
    })
    assert.deepEqual(context, { prefix: "Another coast. The ", suffix: "." })
    await reopened.close()

    const page = await openEditor()
    await page.keyboard.type("old ")
    await page.evaluate(() => window.sync(true))
    await page.waitForSelector(".ProseMirror:focus")
    assert.equal(await page.evaluate(() => window.focusedAtHandoff), true)
    await page.keyboard.type("west ")
    assert.equal(await page.evaluate(() => window.save()), "The **coast**.\n\nThe old west **coast**.\n")
    await page.keyboard.press("Home")
    await page.waitForFunction(
      () => document.querySelector(".ProseMirror").editor.state.selection.$head.parentOffset === 0,
    )
    await page.evaluate(() => window.sync(false))
    await page.evaluate(() => window.sync(true))
    await page.waitForSelector(".ProseMirror:focus")
    await page.keyboard.type("New ")
    assert.equal(await page.evaluate(() => window.save()), "The **coast**.\n\nNew The old west **coast**.\n")

    await page.keyboard.press("Escape")
    assert.equal(await page.evaluate(() => window.leftEditor), true)

    for (const [keys, expected, afterSync = []] of [
      [["a", "b", "c", "Shift+ArrowLeft"], "The acoast.", ["Shift+ArrowLeft", "Backspace"]],
      [["Backspace"], "Thecoast."],
      [["Backspace", "Backspace", "X"], "ThXcoast."],
      [["A", "B", "ArrowLeft", "X", "Backspace", "Y"], "The AYBcoast."],
      [["X", "Y", "Shift+ArrowLeft", "Backspace"], "The Xcoast."],
      [["X", "Y", "Control+a", "Backspace"], "The coast."],
      [["Delete"], "The oast."],
      [["ArrowLeft", "!"], "The! coast."],
      [["Enter"], "The\ncoast."],
    ]) {
      const key = await openEditor()
      for (const name of keys) await key.keyboard.press(name)
      await key.evaluate(() => window.sync(true))
      await key.waitForSelector(".ProseMirror:focus")
      for (const name of afterSync) await key.keyboard.press(name)
      const paragraphs = await key.locator(".ProseMirror p").allTextContents()
      assert.equal(
        paragraphs
          .slice(1)
          .map((text) => text.trim())
          .join("\n"),
        expected,
        keys.join(" "),
      )
      await key.close()
    }

    const changed = await openEditor()
    await changed.keyboard.type("pending")
    await changed.evaluate(async () => {
      const navigation = window.navigate()
      window.changeDraft()
      window.sync(true)
      await navigation
    })
    assert.equal(await changed.evaluate(() => window.handoff), false)
    assert.equal(await changed.evaluate(() => window.buffered), "pending")
    assert.equal(await changed.evaluate(() => window.location.hash), "")
    await changed.close()

    const refused = await openEditor()
    await refused.keyboard.type("never inserted ")
    await refused.evaluate(() => window.refuse())
    await refused.waitForFunction(() => window.handoff === false)
    assert.equal(await refused.evaluate(() => window.save()), "The **coast**.\n\nThe **coast**.\n")
  } finally {
    await browser.close()
  }
})
