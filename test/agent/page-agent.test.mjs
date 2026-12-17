// What a page may do in its owner's Agent panel, and what the live view may tell Drop.
import assert from "node:assert/strict"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { computed, ref, watch } from "vue"
import { useAgentAction } from "../../app/composables/useAgentAction.ts"
import { useAgentPage } from "../../app/composables/useAgentPage.ts"
import { canSuggest, isPendingStart } from "../../app/utils/agent-status.ts"
import {
  LINK_EMBED_ALLOW,
  LINK_EMBED_MAX_HEIGHT,
  LINK_EMBED_MIN_HEIGHT,
  linkEmbedUrl,
  readLinkEmbed,
} from "../../shared/link-embed.ts"

beforeEach(() => {
  vi.stubGlobal("watch", watch)
  vi.stubGlobal("ref", ref)
  vi.stubGlobal("computed", computed)
  vi.stubGlobal("errorText", (error, fallback) => error?.message ?? fallback)
})
afterEach(() => vi.unstubAllGlobals())

const DECLARED = { id: "refresh", label: "Refresh the numbers", prompt: "Re-run the report.\nKeep the layout." }

function actions(press = async () => {}) {
  const conversation = ref({ version: 1, pageActions: [DECLARED] })
  const refresh = vi.fn(async () => {})
  return { ...useAgentAction(conversation, refresh, press), refresh, conversation }
}

test("a page's button shows the declared words and nothing it sends", async () => {
  const pressed = []
  const confirm = actions(async (...args) => void pressed.push(args))
  await confirm.ask("refresh")
  assert.deepEqual({ ...confirm.action.value }, DECLARED)
  assert.deepEqual(pressed, [])
  assert.equal(await confirm.confirm(), true)
  assert.equal(pressed.length, 1)
  assert.equal(pressed[0][0], "refresh")
  assert.equal(pressed[0][2], 1)
  assert.equal(confirm.action.value, undefined)
})

test("an id the drop did not declare opens nothing and sends nothing", async () => {
  const pressed = []
  const confirm = actions(async (...args) => void pressed.push(args))
  await confirm.ask("delete-everything")
  assert.equal(confirm.action.value, undefined)
  assert.equal(await confirm.confirm(), false)
  assert.deepEqual(pressed, [])
})

test("repeated page messages keep one confirmation and one request id per press", async () => {
  const requests = []
  const confirm = actions(async (_id, requestId) => {
    requests.push(requestId)
    if (requests.length === 1) throw new Error("offline")
  })
  await confirm.ask("refresh")
  await confirm.ask("refresh")
  assert.equal(confirm.refresh.mock.calls.length, 1)
  assert.equal(await confirm.confirm(), false)
  assert.equal(confirm.error.value, "offline")
  assert.equal(await confirm.confirm(), true)
  assert.equal(requests[0], requests[1])
})

test("a confirmation is needed for every press", async () => {
  const pressed = []
  const confirm = actions(async (...args) => void pressed.push(args))
  await confirm.ask("refresh")
  await confirm.confirm()
  assert.equal(await confirm.confirm(), false)
  await confirm.ask("refresh")
  assert.equal(pressed.length, 1)
  await confirm.confirm()
  assert.equal(pressed.length, 2)
  assert.notEqual(pressed[0][1], pressed[1][1])
})

function page({ owner, shown }) {
  const panel = { ask: vi.fn(async () => {}), suggest: vi.fn() }
  const open = vi.fn(async () => panel)
  const agent = useAgentPage({ owner: ref(owner), shown: ref(shown), panel: ref(shown ? panel : null), open })
  return { agent, panel, open }
}

test("a page's messages do nothing for anyone but the owner", async () => {
  const { agent, panel, open } = page({ owner: false, shown: true })
  agent.action("refresh")
  agent.suggest("Make the title shorter")
  await vi.waitFor(() => {})
  assert.equal(panel.ask.mock.calls.length + panel.suggest.mock.calls.length + open.mock.calls.length, 0)
})

test("the owner's panel opens for a page, only when it is not shown", async () => {
  const closed = page({ owner: true, shown: false })
  closed.agent.action("refresh")
  await vi.waitFor(() => assert.deepEqual(closed.panel.ask.mock.calls, [["refresh"]]))
  assert.equal(closed.open.mock.calls.length, 1)
  const shown = page({ owner: true, shown: true })
  shown.agent.suggest("Make the title shorter")
  await vi.waitFor(() => assert.deepEqual(shown.panel.suggest.mock.calls, [["Make the title shorter"]]))
  assert.equal(shown.open.mock.calls.length, 0)
})

test("a suggestion fills an empty box or an unedited suggestion, never typed words", () => {
  assert.equal(canSuggest("", ""), true)
  assert.equal(canSuggest("Make the title shorter", "Make the title shorter"), true)
  assert.equal(canSuggest("my own draft", ""), false)
  assert.equal(canSuggest("Make the title shorter and bold", "Make the title shorter"), false)
})

test("a start is pending until the computer answers it", () => {
  assert.deepEqual(["sent", "queued", "working"].filter(isPendingStart).length, 3)
  for (const status of ["delivered", "failed", "gone", "cancelled", "replied"])
    assert.equal(isPendingStart(status), false)
})

const ORIGIN = "https://everyplace.dev"
const FRAME = { name: "the live view" }
const message = (data, origin = ORIGIN, source = FRAME) => ({ data, origin, source })
const live = { type: "everyplace:link-embed", state: "live", height: 120 }
const from = { origin: ORIGIN, frame: FRAME }

test("the live view is read from its origin and its own window", () => {
  assert.deepEqual(readLinkEmbed(message(live), from), { state: "live", height: 120 })
  assert.equal(readLinkEmbed(message(live, "https://evil.example"), from), null)
  assert.equal(readLinkEmbed(message(live, "https://everyplace.dev.evil.example"), from), null)
  assert.equal(readLinkEmbed(message(live, "null"), from), null)
  assert.equal(readLinkEmbed(message(live, ORIGIN, { name: "the page" }), from), null)
  assert.equal(readLinkEmbed(message(live), { origin: ORIGIN, frame: null }), null)
  assert.equal(readLinkEmbed(message(live, ORIGIN, null), { origin: ORIGIN, frame: null }), null)
})

test("the live view says a state and a height, and the height stays in bounds", () => {
  for (const state of ["unpaired", "live", "working", "gone"])
    assert.equal(readLinkEmbed(message({ ...live, state }), from).state, state)
  for (const data of [
    { ...live, state: "owned" },
    { ...live, height: "120" },
    { ...live, height: Infinity },
    { ...live, type: "x" },
    null,
    "live",
  ])
    assert.equal(readLinkEmbed(message(data), from), null)
  assert.equal(readLinkEmbed(message({ ...live, height: 1e6 }), from).height, LINK_EMBED_MAX_HEIGHT)
  assert.equal(readLinkEmbed(message({ ...live, height: -50 }), from).height, LINK_EMBED_MIN_HEIGHT)
  assert.equal(readLinkEmbed(message({ ...live, height: 120.6 }), from).height, 121)
})

test("the live view frame is delegated exactly the local network features", () => {
  assert.equal(LINK_EMBED_ALLOW, "local-network-access; local-network; loopback-network")
  assert.equal(linkEmbedUrl(ORIGIN, "a b/c?x"), `${ORIGIN}/link/embed?session=a%20b%2Fc%3Fx`)
})

test("polling invalidates an old confirmation and allows another button", async () => {
  const panel = actions()
  await panel.ask("refresh")
  const other = { ...DECLARED, id: "other" }
  panel.conversation.value = { version: 2, pageActions: [{ ...DECLARED, prompt: "Changed" }, other] }
  assert.equal(await panel.confirm(), false)
  await panel.ask("other")
  assert.equal(panel.action.value.id, "other")
  panel.conversation.value = { version: 3, pageActions: [DECLARED] }
  await panel.ask("refresh")
  assert.equal(panel.action.value.id, "refresh")
})

test("a stale press refreshes and requires another confirmation", async () => {
  const panel = actions(async () => {
    throw Object.assign(new Error("Page changed"), { status: 409 })
  })
  await panel.ask("refresh")
  assert.equal(await panel.confirm(), false)
  assert.equal(panel.refresh.mock.calls.length, 2)
  assert.equal(panel.action.value, undefined)
})
