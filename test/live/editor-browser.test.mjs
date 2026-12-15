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
  for (const [component, id] of [
    ["ViewerEditor.client", "Editor"],
    ["ViewerEditorContent", "Content"],
  ]) {
    const source = readFileSync(root + "app/components/viewer/" + component + ".vue", "utf8")
    const script = compileScript(parse(source).descriptor, { id, inlineTemplate: true }).content
    writeFileSync(
      fixture + id + ".ts",
      'import {onMounted,computed,ref,watch,nextTick,shallowRef,toRef} from "vue";\n' + script,
    )
  }
  writeFileSync(
    fixture + "main.ts",
    `
    import {createApp,ref,h} from "vue"
    import {Editor} from "@tiptap/vue-3"
    import {createEditorCodec} from "comark-ui/editor"
    import Viewer from "./Editor.ts"
    import Content from "./Content.ts"
    import { editorPosition } from "~/utils/editor-position"
    window.editorPosition = editorPosition
    window.usePeople = () => ({people: ref([])})
    window.useNotify = () => ({})
    window.usePrompt = () => () => null
    const synced = ref(false)
    const refused = ref(false)
    const codec = createEditorCodec()
    async function main() {
      const editor = new Editor({extensions: codec.extensions(), content: await codec.fromMarkdown("The **coast**.\\n\\nThe **coast**.\\n")})
      const firstKeys = document.querySelector("textarea")
      firstKeys.focus()
      const app = createApp({render: () => h(Viewer, {
        editor, firstKeys, firstCommand: window.firstCommand, synced: synced.value, refused: refused.value, dropId: "example", width: "readable",
        onFocused: inserted => { window.handoff = inserted },
        onEscape: () => { window.leftEditor = true },
        source: "The **coast**.\\n\\nThe **coast**.\\n",
        point: async () => ({blocks: [["p", "The coast."], ["p", "The coast."]], index: 1, offset: 4}),
      })})
      app.component("ViewerEditorContent", Content)
      for (const name of ["ViewerMentionMenu", "ViewerCodeLanguages", "UiSkeleton", "Icon"]) app.component(name, {render: () => null})
      app.mount("#app")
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
  try {
    const page = await browser.newPage()
    await page.setContent('<textarea></textarea><div id="app"></div>')
    await page.addScriptTag({ content: script })
    await page.waitForFunction(() => window.sync !== undefined)
    await page.keyboard.type("old ")
    await page.evaluate(() => window.sync(true))
    await page.waitForSelector(".ProseMirror:focus")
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

    for (const [command, expected] of [
      ["Backspace", "Thecoast."],
      ["Delete", "The oast."],
      ["ArrowLeft", "The! coast."],
      ["Enter", "The\ncoast."],
    ]) {
      const key = await browser.newPage()
      await key.setContent('<textarea></textarea><div id="app"></div>')
      await key.evaluate((name) => {
        window.firstCommand = name
      }, command)
      await key.addScriptTag({ content: script })
      await key.waitForFunction(() => window.sync !== undefined)
      if (command === "ArrowLeft") await key.keyboard.type("!")
      await key.evaluate(() => window.sync(true))
      await key.waitForSelector(".ProseMirror:focus")
      const paragraphs = await key.locator(".ProseMirror p").allTextContents()
      assert.equal(
        paragraphs
          .slice(1)
          .map((text) => text.trim())
          .join("\n"),
        expected,
        command,
      )
      await key.close()
    }

    const refused = await browser.newPage()
    await refused.setContent('<textarea></textarea><div id="app"></div>')
    await refused.addScriptTag({ content: script })
    await refused.waitForFunction(() => window.refuse !== undefined)
    await refused.keyboard.type("never inserted ")
    await refused.evaluate(() => window.refuse())
    await refused.waitForFunction(() => window.handoff === false)
    assert.equal(await refused.evaluate(() => window.save()), "The **coast**.\n\nThe **coast**.\n")
  } finally {
    await browser.close()
  }
})
