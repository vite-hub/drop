import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { chromium } from "playwright"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"
import { compileScript, parse } from "vue/compiler-sfc"

const source = readFileSync(new URL("../../app/pages/teams/[id].vue", import.meta.url), "utf8")
const script = compileScript(parse(source).descriptor, { id: "team", inlineTemplate: true }).content
const component = transpileModule(script.replace("import.meta.client", "false"), {
  compilerOptions: { module: ModuleKind.CommonJS },
}).outputText

test("typing an invitation skips the roster while team and permission changes update it", async ({
  onTestFinished,
}) => {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage()
  await page.setContent('<div id="app"></div>')
  await page.addScriptTag({ path: createRequire(import.meta.url).resolve("vue/dist/vue.global.prod.js") })
  await page.addScriptTag({
    content: `
    Object.assign(window, Vue)
    const exports = {}, require = () => Vue
    ${component}
    const detail = shallowRef(null), state = ref("pending")
    const viewer = (id, role) => ({ id, teams: [{ id: "t", role }] })
    const me = shallowRef(viewer("a", "owner"))
    const useRoute = () => ({ params: { id: "t" } }), useMe = () => ({ data: me })
    const useSharedWithMe = () => ({ data: ref([]) }), useTeams = () => ({})
    const useNotify = useTeams, useConfirm = useTeams, useFolderDialog = useTeams, useSeoMeta = useTeams
    const keys = { team: useTeams }, useAsyncData = () => ({ data: detail, status: state }), WEBHOOKS_PATH = ""
    let reads = 0
    const member = (id, name, role) => ({ id, userId: id, role, user: { name, get email() { reads++; return id + "@example.com" } } })
    const members = [member("b", "Ben", "member"), member("a", "Zoe", "owner")]
    const app = createApp(exports.default)
    app.component("PageShell", { template: "<main><slot/></main>" })
    app.component("UiInput", {
      props: ["modelValue"],
      template: '<input :value="modelValue" @input="$emit(\\'update:modelValue\\', $event.target.value)">'
    })
    app.component("UiDropdownMenu", { props: ["items"], template: "<button>{{ items[0][0].label }}</button>" })
    app.component("UiButton", { template: "<button/>" })
    for (const name of ["UiAvatar", "UiSelect", "UiSkeleton", "Icon"]) app.component(name, () => null)
    app.mount("#app")
    `,
  })
  const list = page.getByRole("list")
  await page.evaluate('state.value = "error"')
  assert.equal(await list.getByRole("listitem").count(), 0)
  await page.evaluate('detail.value = { members, invitations: [] }; state.value = "success"')
  assert.match(await list.innerText(), /Zoe.*you.*Ben.*Make admin/s)
  await page.evaluate("reads = 0")
  const invite = page.locator("form button")
  assert.equal(await invite.isDisabled(), true)
  await page.locator("input").fill("draft@example.com")
  assert.equal(await invite.isEnabled(), true)
  assert.equal(await page.evaluate("reads"), 0)
  await page.evaluate('me.value = viewer("a", "admin")')
  assert.match(await list.innerText(), /Remove/)
  await page.evaluate('me.value = viewer("b", "admin")')
  assert.match(await list.innerText(), /Ben.*you/s)
  assert.equal(await list.getByRole("button").count(), 0)
  await page.evaluate(
    'detail.value = { members: members.slice(0, 1), invitations: [{ id: "c", status: "pending", email: "c@example.com" }] }',
  )
  assert.doesNotMatch(await list.innerText(), /Zoe/)
  assert.match(await list.innerText(), /c@example.com/)
})
