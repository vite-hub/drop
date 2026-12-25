import assert from "node:assert/strict"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { createServer } from "vite-plus"
import { afterAll, beforeAll, test } from "vite-plus/test"
import { compileScript, parse } from "vue/compiler-sfc"
import { ModuleKind, transpileModule } from "typescript"

// Mounts the real consent page. Nuxt's auto-imports are page globals, and the session is a stand-in a test can change.
const source = readFileSync(new URL("../../app/pages/oauth.vue", import.meta.url), "utf8")
const root = fileURLToPath(new URL("../../node_modules/.cache/consent-browser/", import.meta.url))
rmSync(root, { force: true, recursive: true })
mkdirSync(root, { recursive: true })
writeFileSync(
  `${root}oauth.js`,
  transpileModule(
    compileScript(parse(source).descriptor, { id: "oauth", inlineTemplate: true }).content.replace(
      "const __sfc__ =",
      "export default",
    ),
    { compilerOptions: { module: ModuleKind.ESNext } },
  ).outputText,
)
writeFileSync(`${root}index.html`, '<div id="app"></div><script type="module" src="/main.js"></script>')
writeFileSync(
  `${root}main.js`,
  `import * as Vue from "vue"
  import { useEventListener, useMounted } from "@vueuse/core"
  import Page from "./oauth.js"
  const user = Vue.ref(null)
  window.account = null
  window.refreshes = 0
  Object.assign(window, Vue, {
    useEventListener,
    useMounted,
    useSeoMeta() {},
    useRoute: () => ({ query: Object.fromEntries(new URLSearchParams(location.search)), fullPath: location.pathname }),
    textValue: value => value,
    useAuthClient: () => ({}),
    useSignInMethod: async () => ({ data: Vue.ref({}) }),
    useAsyncData: () => ({ data: Vue.ref({ client_name: "Drop browser extension" }) }),
    keys: {},
    reportClientEvent() {},
    useUserSession: () => ({
      user,
      loggedIn: Vue.computed(() => Boolean(user.value)),
      ready: Vue.ref(true),
      refresh: async () => { refreshes++; user.value = account },
    }),
  })
  const app = Vue.createApp({ render: () => Vue.h(Vue.Suspense, null, { default: () => Vue.h(Page) }) })
  app.component("UiButton", { props: ["label"], setup: props => () => Vue.h("button", props.label) })
  for (const name of ["Icon", "DropMark", "AgentIcon", "UiSkeleton"]) app.component(name, { render: () => null })
  app.component("NuxtLink", { setup: (_, { slots }) => () => Vue.h("a", slots.default?.()) })
  app.mount("#app")`,
)

const EXTENSION = "https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/"

let browser
let server
beforeAll(async () => {
  browser = await chromium.launch()
  server = await createServer({
    configFile: false,
    root,
    logLevel: "warn",
    resolve: { alias: { "#shared": fileURLToPath(new URL("../../shared", import.meta.url)) } },
    server: { host: "127.0.0.1", port: 0, fs: { strict: false } },
  })
  await server.listen()
}, 30_000)
afterAll(async () => {
  await server?.close()
  await browser?.close()
})

async function open(redirectUri) {
  const page = await browser.newPage()
  const query = new URLSearchParams({ client_id: "client", sig: "sig", redirect_uri: redirectUri })
  await page.goto(`${server.resolvedUrls.local[0]}?${query}`)
  return { page, [Symbol.asyncDispose]: () => page.close() }
}

test("the consent shows up once someone who signed in from another tab comes back to the window", async () => {
  await using opened = await open(EXTENSION)
  const { page } = opened
  await page.getByRole("heading", { name: "Connect a browser extension to Drop" }).waitFor()
  await page.evaluate(() => {
    window.account = { email: "ada@example.com" }
    window.dispatchEvent(new Event("focus"))
  })
  await page.getByRole("button", { name: "Allow" }).waitFor()
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  assert.equal(await page.evaluate(() => window.refreshes), 1, "a signed-in window has nothing left to look for")
}, 30_000)

test("an agent's consent still says it's an agent", async () => {
  await using opened = await open("http://localhost:4000/callback")
  await opened.page.getByRole("heading", { name: "Connect an agent to Drop" }).waitFor()
}, 30_000)
