import assert from "node:assert/strict"
import { mkdir } from "node:fs/promises"
import { chromium } from "playwright"

const origin = new URL(process.env.DROP_URL ?? "http://127.0.0.1:3029")
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname), "Run it against a local Drop: it signs up an account")
const shots = process.env.SHOTS
if (shots) await mkdir(shots, { recursive: true })

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
let failed = 0
function check(ok, what) {
  console.log(`${ok ? "PASS" : "FAIL"} ${what}`)
  if (!ok) failed++
}
async function api(path, body) {
  const response = await context.request.fetch(new URL(path, origin).href, {
    method: body ? "POST" : "GET",
    headers: { origin: origin.origin },
    ...(body ? { data: body } : {}),
  })
  if (!response.ok()) throw new Error(`${path} answered ${response.status()}: ${(await response.text()).slice(0, 200)}`)
  return response.json()
}

await api("/api/auth/sign-up/email", {
  name: "Rosa Diaz",
  email: `webhooks-${crypto.randomUUID()}@example.test`,
  password: "webhook-settings-password",
})
const me = await api("/api/me")
const budget = await api("/api/folders", { title: "Budget" })
await api("/api/drops", { filename: "q4-plan.md", content: "# Q4 plan\n", title: "Q4 plan" })

const NOW = Date.now()
const HOSTS = ["hooks.example.com", "ci.example.org"]
const CODE = "K7Q-4PZ"
const view = (patch) => ({
  owner: { kind: "user", id: me.id },
  managerId: me.id,
  description: null,
  events: ["approval.granted", "decision.changed"],
  scope: { kind: "folder", id: budget.id, title: "Budget" },
  verified: true,
  pausedReason: null,
  code: null,
  rotating: false,
  createdBy: me.id,
  createdAt: NOW - 86_400_000,
  updatedAt: NOW - 3_600_000,
  activatedAt: NOW - 3_600_000,
  ...patch,
})
const fake = {
  enabled: true,
  signInAgain: false,
  calls: [],
  groups: [
    {
      owner: { kind: "user", id: me.id, name: "Rosa Diaz" },
      used: 2,
      hosts: HOSTS,
      limit: 3,
      canManage: true,
      webhooks: [
        view({
          id: "w-status",
          name: "Status board",
          description: "Moves cards when a budget is approved.",
          host: "hooks.example.com",
          status: "active",
        }),
        view({
          id: "w-review",
          name: "Review bot",
          host: "ci.example.org",
          events: ["comment.created"],
          scope: { kind: "drop", id: "d-q4", title: "Q4 plan" },
          status: "awaiting_code",
          verified: false,
          code: { expiresAt: NOW + 8 * 60_000, attemptsLeft: 5 },
          activatedAt: null,
        }),
      ],
    },
    {
      owner: { kind: "team", id: "team-design", name: "Design team" },
      used: 2,
      hosts: [HOSTS[0]],
      limit: 5,
      canManage: true,
      policy: { policy: "delegates", delegates: ["u-lena"], hosts: [HOSTS[0]] },
      webhooks: [
        view({
          id: "w-release",
          owner: { kind: "team", id: "team-design" },
          managerId: "u-lena",
          name: "Release board",
          host: "hooks.example.com",
          scope: { kind: "all", id: null, title: null },
          status: "active",
          rotating: true,
        }),
        view({
          id: "w-ops",
          owner: { kind: "team", id: "team-design" },
          managerId: "u-omar",
          name: "Ops alerts",
          host: "ci.example.org",
          events: ["comment.created"],
          status: "paused",
          pausedReason: "manager_lost",
        }),
      ],
    },
  ],
}
const all = () => fake.groups.flatMap((group) => group.webhooks)
const find = (id) => all().find((hook) => hook.id === id)
const fail = (route, status, code, statusText = code) =>
  route.fulfill({ status, json: { status, statusText, data: { code } } })

await context.route(
  (url) => url.pathname.startsWith("/api/webhooks"),
  async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace(/^\/api\/webhooks/, "")
    const method = request.method()
    const body = request.postDataJSON?.() ?? null
    fake.calls.push({ method, path, body })
    if (method === "GET" && path === "")
      return route.fulfill({ json: { enabled: fake.enabled, hosts: HOSTS, groups: fake.enabled ? fake.groups : [] } })
    if (method !== "GET" && fake.signInAgain) return fail(route, 403, "WEBHOOK_SIGN_IN_AGAIN")
    if (path === "/estimate")
      return route.fulfill({
        json: {
          events: body.events,
          scope: body.scope.kind,
          documents: body.scope.kind === "drop" ? 1 : 12,
          futureDocuments: body.scope.kind !== "drop",
          activity: { count: 7, partial: true, since: NOW - 86_400_000 },
        },
      })
    if (method === "POST" && path === "") {
      const group = fake.groups.find((item) =>
        body.owner.kind === "user" ? item.owner.kind === "user" : item.owner.id === body.owner.id,
      )
      const hook = view({
        id: `w-${fake.calls.length}`,
        owner: body.owner.kind === "user" ? { kind: "user", id: me.id } : body.owner,
        name: body.name,
        description: body.description ?? null,
        host: new URL(body.url).hostname,
        events: body.events,
        scope: { kind: body.scope.kind, id: body.scope.id ?? null, title: body.scope.kind === "all" ? null : "Budget" },
        status: "unverified",
        verified: false,
        activatedAt: null,
      })
      group.webhooks.push(hook)
      group.used++
      return route.fulfill({ json: hook })
    }
    const policy = path.match(/^\/policies\/(.+)$/)
    if (policy) {
      const group = fake.groups.find((item) => item.owner.id === policy[1])
      group.policy = { policy: body.policy, delegates: body.delegates, hosts: body.hosts }
      return route.fulfill({ json: group.policy })
    }
    const [, id, action, delivery] = path.match(/^\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?/) ?? []
    const hook = find(id)
    if (!hook) return fail(route, 404, "WEBHOOK_NOT_FOUND")
    if (method === "PATCH") {
      if (body.events?.some((event) => !hook.events.includes(event)) && !body.confirm)
        return fail(route, 409, "WEBHOOK_CONFIRM_BROADER")
      Object.assign(hook, { ...body, confirm: undefined })
      if (body.url)
        Object.assign(hook, {
          host: new URL(body.url).hostname,
          status: "paused",
          pausedReason: "url_changed",
          verified: false,
          url: undefined,
        })
      return route.fulfill({ json: hook })
    }
    if (method === "DELETE") {
      for (const group of fake.groups) group.webhooks = group.webhooks.filter((item) => item !== hook)
      return route.fulfill({ json: { ok: true } })
    }
    if (action === "test") {
      if (hook.status !== "paused") hook.status = "awaiting_code"
      hook.code = { expiresAt: Date.now() + 600_000, attemptsLeft: 5 }
      return route.fulfill({ json: { response: { status: 200, ok: true, ms: 84 }, code: hook.code } })
    }
    if (action === "verify") {
      if (body.code.replace(/\s/g, "").toUpperCase() !== CODE) {
        hook.code.attemptsLeft--
        return fail(route, 400, "WEBHOOK_CODE_WRONG", `That's not the code. ${hook.code.attemptsLeft} tries left.`)
      }
      if (hook.status !== "paused") hook.status = "verified"
      Object.assign(hook, { verified: true, code: null })
      return route.fulfill({ json: hook })
    }
    if (action === "activate" || action === "resume") {
      Object.assign(hook, { status: "active", pausedReason: null, managerId: me.id })
      return route.fulfill({
        json: { webhook: hook, secret: action === "activate" ? "whsec_demo_9f2c41d07b8e" : null },
      })
    }
    if (action === "pause")
      return route.fulfill({ json: Object.assign(hook, { status: "paused", pausedReason: "owner" }) })
    if (action === "rotate") {
      hook.rotating = !body?.confirm
      return route.fulfill({ json: { webhook: hook, secret: body?.confirm ? null : "whsec_demo_rotated_51aa" } })
    }
    if (action === "deliveries" && delivery) return route.fulfill({ json: { ok: true } })
    if (action === "deliveries")
      return route.fulfill({
        json: {
          deliveries: [
            {
              id: "dl-3",
              eventId: "evt_3c9",
              type: "approval.granted",
              occurredAt: NOW - 600_000,
              attempts: 4,
              status: "failed",
              httpStatus: 502,
              durationMs: 1204,
            },
            {
              id: "dl-2",
              eventId: "evt_2b1",
              type: "decision.changed",
              occurredAt: NOW - 3_000_000,
              attempts: 1,
              status: "sent",
              httpStatus: 200,
              durationMs: 96,
            },
            {
              id: "dl-1",
              eventId: "evt_1a0",
              type: "approval.granted",
              occurredAt: NOW - 5_000_000,
              attempts: 2,
              status: "pending",
              httpStatus: null,
              durationMs: null,
            },
          ],
        },
      })
    return fail(route, 404, "WEBHOOK_NOT_FOUND")
  },
)
await context.route(
  (url) => url.pathname.includes("/organization/get-full-organization"),
  (route) =>
    route.fulfill({
      json: {
        id: "team-design",
        name: "Design team",
        invitations: [],
        members: [
          { id: "m1", userId: me.id, role: "owner", user: { name: "Rosa Diaz", email: "rosa@example.test" } },
          { id: "m2", userId: "u-lena", role: "member", user: { name: "Lena Park", email: "lena@example.test" } },
          { id: "m3", userId: "u-omar", role: "member", user: { name: "Omar Haddad", email: "omar@example.test" } },
        ],
      },
    }),
)

await context.route(
  (url) => url.pathname === "/api/drops",
  (route) => {
    const query = new URL(route.request().url()).searchParams
    const folder = query.get("folder")
    const team = "team-design"
    if (query.has("shared")) return route.fulfill({ json: [{ id: "design", title: "Design", kind: "folder", team }] })
    if (folder !== budget.id && folder !== "design") return route.fallback()
    const owner = folder === "design" ? { team } : {}
    return route.fulfill({
      json: [
        { ...owner, id: `${folder}-sub`, title: "Quarterly", kind: "folder" },
        { ...owner, id: `${folder}-doc`, title: "Forecast", kind: "markdown" },
      ],
    })
  },
)

const page = await context.newPage()
async function checkNestedSources(root) {
  await dialog().getByLabel("Browse inside a folder").click()
  await page.getByRole("option", { name: root, exact: true }).click()
  await dialog().getByLabel("Folder", { exact: true }).click()
  await page.getByRole("listbox").getByRole("option", { name: "Quarterly" }).click()
  await dialog()
    .getByRole("radio", { name: /^One doc/ })
    .click()
  await dialog().getByLabel("Doc", { exact: true }).click()
  await page.getByRole("option", { name: "Forecast" }).click()
  await dialog()
    .getByRole("button", { name: `Up from ${root}` })
    .click()
}
const shot = async (name) => {
  if (!shots) return
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => {})),
    ),
  )
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: name.endsWith("page") })
}
const dialog = () => page.getByRole("dialog").last()
const sent = (method, path) => fake.calls.filter((call) => call.method === method && call.path === path)
const seen = (locator) =>
  locator
    .first()
    .waitFor({ timeout: 5000 })
    .then(
      () => true,
      () => false,
    )
const confirmWith = async (label) => {
  await dialog().getByRole("button", { name: label, exact: true }).click()
  await dialog()
    .waitFor({ state: "hidden" })
    .catch(() => {})
}

await page.goto(new URL("/drops", origin).href)
await assert.doesNotReject(async () => {
  for (let tries = 0; tries < 20; tries++) {
    await page.getByRole("button", { name: "Account menu" }).click()
    if (await seen(page.getByRole("menu"))) return
    await page.waitForTimeout(500)
  }
  throw new Error("The account menu didn't open")
})
await shot("menu-desktop")
await page.getByRole("menuitem", { name: "Developers" }).click()
await page.waitForURL(/\/developers$/)
await page.getByRole("heading", { name: "Release board" }).or(page.getByText("Release board")).first().waitFor()
check(true, "Account → Developers opens the page")

const guide = page.locator("p").filter({ hasText: "Only want to hear about comments and approvals?" })
check(await seen(guide), "the page points people who only want alerts to the Inbox")
check(
  (await guide.getByRole("link", { name: "Inbox", exact: true }).getAttribute("href")) === "/inbox",
  "the guide links to the Inbox",
)
check(await seen(page.getByText("2 of 3 used")), "the personal group shows its quota")
check(await seen(page.getByText("Lena Park").first()), "a team webhook names who runs it")
await shot("overview-desktop-page")

await page.getByRole("button", { name: "New webhook" }).first().click()
const editor = dialog()
await editor.getByPlaceholder("Project status").fill("Budget approvals")
await checkNestedSources("Budget")
check(
  await editor.getByRole("button", { name: "Save draft" }).isDisabled(),
  "a draft without a URL or source can't be saved",
)
await editor.getByRole("textbox", { name: /URL/ }).fill("https://evil.example.net/in")
check(
  await seen(editor.getByText("This Drop sends only to hooks.example.com or ci.example.org.")),
  "a host outside the list is named before saving",
)
await editor.getByRole("textbox", { name: /URL/ }).fill("https://hooks.example.com/drop?token=abc")
await editor.getByRole("radio", { name: /^Comments/ }).click()
check(
  (await editor.getByRole("checkbox", { checked: true }).count()) === 1,
  "the Comments template picks only comment.created",
)
await editor.getByRole("radio", { name: /^All your docs/ }).click()
check(
  await editor.getByRole("button", { name: "Save draft" }).isDisabled(),
  "every doc needs its own yes before saving",
)
await editor.getByRole("checkbox", { name: /every doc I own/ }).click()
await editor.getByText(/plus any added later/).waitFor()
check(
  await seen(editor.getByText("12 docs now, plus any added later. 7 events in the last 24 hours (a partial count).")),
  "the estimate counts docs, later docs and a partial day of activity",
)
await editor.getByText("What your server gets").click()
check(await seen(editor.getByText('"type": "comment.created"')), "the sample body follows the picked event")
await shot("editor-desktop")
await editor.getByRole("button", { name: "Save draft" }).click()
await page.getByText("Budget approvals").waitFor()
const created = sent("POST", "")[0]?.body
check(
  created?.scope?.kind === "all" && created.events.join() === "comment.created",
  "the draft goes with the explicit scope and events",
)
check(!fake.calls.some((call) => call.path.endsWith("/test")), "saving sends no test")

const card = page.locator("li").filter({ has: page.getByText("Budget approvals", { exact: true }) })
await card.getByRole("button", { name: "Send test" }).click()
await card.getByText("It answered 200 in 84 ms.").waitFor()
await card.getByRole("textbox", { name: "Code for Budget approvals" }).fill("WRONG")
await card.getByRole("button", { name: "Verify" }).click()
await card.getByText("That's not the code. 4 tries left.").waitFor()
check(true, "a wrong code says how many tries are left")
await shot("code-desktop")
await card.getByRole("textbox", { name: "Code for Budget approvals" }).fill("k7q-4pz")
await card.getByRole("button", { name: "Verify" }).click()
await card.getByRole("button", { name: "Activate webhook" }).click()
check(
  await seen(dialog().getByText(/go to hooks.example.com, signed, with IDs only. Nothing from before is sent./)),
  "activating says where it goes and that history stays",
)
await confirmWith("Activate webhook")
await dialog().getByText("whsec_demo_9f2c41d07b8e").or(dialog().locator("input[readonly]")).first().waitFor()
check(
  await dialog().getByRole("button", { name: "Done" }).isDisabled(),
  "the secret can't be dismissed before saying it's stored",
)
await shot("secret-desktop")
await dialog().getByRole("checkbox", { name: "I've stored the secret" }).click()
await dialog().getByRole("button", { name: "Done" }).click()
check(
  sent("POST", `/${created ? fake.groups[0].webhooks.at(-1).id : ""}/activate`).length === 1,
  "activation is one explicit call",
)

const status = page.locator("li").filter({ has: page.getByText("Status board", { exact: true }) })
await status.getByRole("button", { name: "Actions for Status board" }).click()
await page.getByRole("menuitem", { name: "Edit" }).click()
await dialog()
  .getByRole("checkbox", { name: /^Comments/ })
  .click()
await dialog().getByRole("button", { name: "Save", exact: true }).click()
await page.getByText("Send more than before?").waitFor()
check(
  await seen(dialog().getByText(/hooks.example.com will start getting comments/)),
  "the wider edit names the new events",
)
await shot("broader-desktop")
await confirmWith("Send more")
await page.getByText("Saved").first().waitFor()
const patches = sent("PATCH", "/w-status")
check(
  patches.length === 2 && !patches[0].body.confirm && patches[1].body.confirm === true,
  "the wider edit is sent with confirm only after the person agrees",
)

await status.getByRole("button", { name: "Actions for Status board" }).click()
await page.getByRole("menuitem", { name: "Edit" }).click()
await dialog()
  .getByRole("textbox", { name: /New URL/ })
  .fill("https://ci.example.org/drop")
check(await seen(dialog().getByText("Changing the URL pauses this webhook")), "a new URL warns before saving")
await dialog().getByRole("button", { name: "Save", exact: true }).click()
await confirmWith("Change URL")
await status.getByRole("button", { name: "Send test" }).waitFor()
check(
  await seen(status.getByText("Paused because its URL changed.", { exact: false })),
  "the paused card says why and asks for a test",
)

const release = page.locator("li").filter({ has: page.getByText("Release board", { exact: true }) })
await release.getByRole("button", { name: "Actions for Release board" }).click()
await page.getByRole("menuitem", { name: "Deliveries" }).click()
await dialog().getByText("evt_3c9").waitFor()
check(
  (await dialog()
    .getByRole("button", { name: /^Send .* again$/ })
    .count()) === 2,
  "finished deliveries can go again, a pending one can't",
)
await shot("deliveries-desktop")
await dialog()
  .getByRole("button", { name: /^Send approval.granted/ })
  .first()
  .click()
await confirmWith("Send again")
check(sent("POST", "/w-release/deliveries/dl-3/replay").length === 1, "a replay posts to the agreed route")
await page.keyboard.press("Escape")

await release.getByRole("button", { name: "Switch to the new secret" }).click()
await confirmWith("Switch")
check(
  sent("POST", "/w-release/rotate").some((call) => call.body?.confirm === true),
  "switching secrets confirms the rotation",
)

await page.getByRole("radio", { name: /^Owners and admins/ }).click()
await page.getByRole("button", { name: "Save rules" }).click()
check(await seen(dialog().getByText("Tighten the team's webhooks?")), "tightening the rules warns about pausing")
await confirmWith("Save and pause those")
check(sent("PUT", "/policies/team-design")[0]?.body?.policy === "admins", "the rules go to the team's policy route")

await release.getByRole("button", { name: "Actions for Release board" }).click()
await page.getByRole("menuitem", { name: "Pause" }).click()
await release.getByText("Paused", { exact: true }).waitFor()
check(true, "pausing shows the paused state")
const ops = page.locator("li").filter({ has: page.getByText("Ops alerts", { exact: true }) })
check(
  await seen(ops.getByText(/Another manager has to resume it/)),
  "a webhook whose manager left says who may resume it",
)
await ops.getByRole("button", { name: "Actions for Ops alerts" }).click()
await page.getByRole("menuitem", { name: "Delete" }).click()
await confirmWith("Delete")
await ops.waitFor({ state: "detached" })
check(sent("DELETE", "/w-ops").length === 1, "deleting asks, then removes it")

fake.signInAgain = true
await status.getByRole("button", { name: "Send test" }).click()
await page.getByText("Sign in again to continue").waitFor()
check(
  (await page.getByRole("link", { name: "Sign in again" }).getAttribute("href")) === "/signin?redirect=%2Fdevelopers",
  "a stale sign-in links back here after signing in",
)
await shot("reauth-desktop")
fake.signInAgain = false
await page.reload()
await status.getByRole("button", { name: "Send test" }).click()
await status.getByRole("textbox", { name: "Code for Status board" }).fill(CODE)
await status.getByRole("button", { name: "Verify" }).click()
await status.getByRole("button", { name: "Resume" }).click()
await confirmWith("Resume webhook")
await status.getByText("Active", { exact: true }).first().waitFor()

await page.setViewportSize({ width: 390, height: 844 })
await page.reload()
await page.getByText("Status board").first().waitFor()
await page.evaluate(() =>
  document.querySelector("#__nuxt").__vue_app__.$nuxt.callHook("app:data:refresh", ["shared-with-me"]),
)
await shot("overview-mobile-page")
check(await page.getByRole("button", { name: "New webhook" }).first().isDisabled(), "a full group can't add another")
await page.getByRole("button", { name: "New webhook" }).last().click()
await dialog().getByPlaceholder("Project status").waitFor()
await shot("editor-mobile")
await checkNestedSources("Design")
await dialog().getByRole("textbox", { name: /URL/ }).fill("https://ci.example.org/drop")
check(
  await seen(dialog().getByText("This Drop sends only to hooks.example.com.")),
  "a team editor accepts only the subset of hosts the team allows",
)
const description = await dialog()
  .getByText("Saving makes an inactive draft and sends nothing. You test it next.")
  .boundingBox()
const close = await dialog().getByRole("button", { name: "Close", exact: true }).boundingBox()
assert(description && close)
check(
  description.x + description.width <= close.x || description.y >= close.y + close.height,
  "the close button leaves the draft explanation readable",
)
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
check(!overflow, "nothing scrolls sideways on a phone")
await page.keyboard.press("Escape")

fake.enabled = false
await page.setViewportSize({ width: 1280, height: 900 })
await page.reload()
await page.getByText("Webhooks are off on this Drop").waitFor()
check(true, "a Drop without hosts says webhooks are off")
check((await guide.count()) === 0, "the Inbox guide stays hidden while webhooks are off")
await shot("off-desktop")

await browser.close()
console.log(failed ? `${failed} failed` : "all passed")
process.exit(failed ? 1 : 0)
