import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { chromium } from "playwright"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"
import { compileScript, parse } from "vue/compiler-sfc"

const require = createRequire(import.meta.url)
const source = readFileSync(new URL("../../app/components/inbox/InboxConversation.vue", import.meta.url), "utf8")
const script = compileScript(parse(source).descriptor, { id: "conversation", inlineTemplate: true }).content
const component = transpileModule(script.replace("import.meta.client", "false"), {
  compilerOptions: { module: ModuleKind.CommonJS },
}).outputText

test("typing skips message bodies while new responses and viewer changes update the thread", async ({
  onTestFinished,
}) => {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage()
  await page.setContent('<div id="app"></div>')
  await page.addScriptTag({ path: require.resolve("vue/dist/vue.global.prod.js") })
  await page.addScriptTag({
    content: `
    Object.assign(window, Vue)
    const exports = {}, require = () => ({ ...Vue, RelativeTime: () => null })
    ${component}
    const author = { id: "ada", name: "Ada" }
    let visits = 0
    const first = { id: "1", author, get body() { visits++; return "Hello" } }
    const data = shallowRef({ items: [first] }), me = shallowRef(author), text = ref("")
    const useMe = () => ({ data: me }), useDraft = () => ({ text, ready: ref(true) })
    const useInbox = () => ({ items: ref([]), markRead() {} }), conversationNeedsRefresh = () => false
    const useInboxDelivery = () => ({ entries: ref([]), onSent() {} })
    const statusRef = ref("success")
    const useApi = () => ({ data, status: statusRef })
    const useInboxCopy = () => ({ at: ref(null) }), prefetchedOptions = () => ({})
    createApp(exports.default, { id: "thread" })
      .component("AuthorAvatar", () => null)
      .component("UiButton", () => null)
      .component("MessageMarkdown", { props: ["body"], template: "<div>{{ body }}</div>" })
      .component("UiTextarea", {
        props: ["modelValue"],
        template: '<textarea :value="modelValue" @input="$emit(\\'update:modelValue\\', $event.target.value)"/>'
      }).mount("#app")
    visits = 0
    `,
  })
  const messages = page.getByRole("list")
  assert.match(await messages.innerText(), /You/)
  await page.locator("textarea").fill("draft")
  assert.equal(await page.evaluate("text.value"), "draft")
  assert.equal(await page.evaluate("visits"), 0)
  await page.evaluate('statusRef.value = "error"')
  assert.equal(await messages.count(), 0)
  await page.evaluate('statusRef.value = "pending"')
  assert.match(await messages.innerText(), /Hello/)
  await page.evaluate('me.value = { id: "bob" }')
  assert.match(await messages.innerText(), /Ada/)
  await page.evaluate('data.value = { items: [{ ...first, body: "Updated" }, { id: "2", author, body: "Reply" }] }')
  assert.match(await messages.innerText(), /Updated.*Reply/s)
  assert.equal(await page.locator("textarea").inputValue(), "draft")
  await page.evaluate("me.value = author")
  await page.evaluate('data.value = { items: [{ id: "3", author: { ...author, agent: "Codex" }, body: "Ready" }] }')
  assert.match(await messages.innerText(), /^Codex\s*Ada/)
  assert.equal(await page.locator("textarea").getAttribute("aria-label"), "Reply to Codex")
  await page.evaluate('data.value = { items: [{ ...data.value.items[0], recipientName: "Bob" }] }')
  assert.equal(await page.locator("textarea").getAttribute("aria-label"), "Reply to Bob")
})
