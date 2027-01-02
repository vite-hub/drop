import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { computed, effectScope, nextTick, ref, watch } from "vue"
import { useTimeoutFn } from "@vueuse/core"
import { transpileModule } from "typescript"
import { test, vi } from "vite-plus/test"

const source = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const refresh = source.match(
  /(?:async function refreshUnseen\(\) \{[\s\S]*?\n\}\n)?function refreshComments\(\) \{[\s\S]*?\n\}/,
)[0]
const acknowledge = source.slice(source.indexOf("const seenList ="), source.indexOf("const visibleUnseen ="))
const showMessage = source.match(/async function showMessage\([\s\S]*?\n\}/)[0]
const unread = source.match(/^const unseen = .*$(?:\nlet unseenRequest[\s\S]*?\n\))?/m)[0]
const build = new Function(
  "computed",
  "ref",
  "watch",
  "$fetch",
  "state",
  transpileModule(
    `
    const drop = computed(() => state.drop.data.value)
    const publishedComments = computed(() => state.comments.data.value)
    const commentsOpen = ref(false), listShown = commentsOpen, commentsStatus = ref("open"), lightbox = ref(null)
    const commentsRef = ref(null), reviewLayout = ref({ commentsPlaced: false })
    const activityScope = ref(null), popover = ref(null), chatPick = ref(false)
    const pinThread = computed(() => Boolean(popover.value?.x))
    const imageComments = computed(() => publishedComments.value.filter((comment) => lightbox.value?.includes(comment.id)))
    const me = ref({}), hasComments = ref(true), siteReview = undefined
    ${unread}
    ${refresh}
    ${acknowledge}
    const comments = publishedComments, chatItems = () => state.items
    const chatRef = ref({ show: async () => {} }), threadChats = new Map([["pin", { show: async () => {} }]])
    const showChat = async () => {}, showThread = async () => {}
    ${showMessage}
    return { markSeen, unreadMessages, chatPick, chatRef, threadChats, showMessage, activityScope, commentsRef, reviewLayout, commentsOpen, lightbox, popover, unseen, refreshComments }
    `,
    {},
  ).outputText,
)

test("opening a pin or linked reply in Chat leaves hidden replies unread", async () => {
  const { fetch, scope, state, view } = viewer()
  try {
    state.comments.data.value.push({
      id: "pin",
      messageId: "root",
      version: 1,
      replies: [{ id: "earlier" }, { id: "reply" }, { id: "hidden" }],
    })
    state.items = [
      { kind: "message", id: "pin", threaded: true },
      { kind: "message", id: "earlier", threaded: true },
      { kind: "message", id: "reply", thread: "pin" },
    ]
    const show = vi.fn((target) => view.markSeen([target === "pin" ? "root" : target]))
    const inChat = vi.fn(async () => {})
    view.chatRef.value.show = inChat
    view.threadChats.get("pin").show = show
    view.activityScope.value = ["pin"]
    await view.showMessage("reply")
    assert.equal(view.activityScope.value, null)
    assert.deepEqual(show.mock.calls, [["reply"]])
    assert.equal(inChat.mock.calls.length, 0)
    assert.deepEqual(fetch.mock.calls[0][1].body.messages, ["reply"])
    assert.equal(fetch.mock.calls.filter(([, options]) => options.method === "PUT").length, 1)
    fetch.mockClear()
    await view.showMessage("earlier")
    assert.deepEqual(inChat.mock.calls, [["earlier"]])
    await view.showMessage("pin")
    assert.deepEqual(fetch.mock.calls[0][1].body.messages, ["root"])
  } finally {
    scope.stop()
  }
})

test("All comments acknowledges visible messages with a pending Chat attachment", async () => {
  const { fetch, scope, view } = viewer()
  try {
    view.popover.value = { type: "new" }
    view.chatPick.value = true
    await nextTick()
    assert.equal(fetch.mock.calls.length, 0)
    view.commentsOpen.value = true
    await nextTick()
    assert.deepEqual(fetch.mock.calls[0][1].body.messages, ["first"])
  } finally {
    scope.stop()
  }
})

test("placed comments are acknowledged only when mounted with the Drop source visible", async () => {
  const { fetch, scope, view } = viewer()
  try {
    view.reviewLayout.value.commentsPlaced = true
    await nextTick()
    assert.equal(fetch.mock.calls.length, 0)
    view.commentsRef.value = { showsDrop: false }
    await nextTick()
    assert.equal(fetch.mock.calls.length, 0)
    view.commentsRef.value.showsDrop = true
    await nextTick()
    assert.deepEqual(fetch.mock.calls[0], ["/api/drops/doc/seen", { method: "PUT", body: { messages: ["first"] } }])
  } finally {
    scope.stop()
  }
})

test("receipts follow the Activity scope and acknowledge newly shown threads on Show all", async () => {
  const { fetch, scope, state, view } = viewer()
  const thread = (id) => ({ id, messageId: id, version: 1, resolved: false, replies: [{ id: `${id}-reply` }] })
  const receipts = () =>
    fetch.mock.calls.filter(([, options]) => options.method === "PUT").map(([, options]) => options.body.messages)
  try {
    state.comments.data.value = [thread("a"), thread("b"), thread("c")]
    view.activityScope.value = ["a", "b"]
    view.commentsOpen.value = true
    await nextTick()
    assert.deepEqual(receipts(), [["a", "b"]])

    state.comments.data.value[1].replies.push({ id: "live-reply" })
    await nextTick()
    assert.equal(receipts().length, 1)

    view.activityScope.value = ["b", "c"]
    await nextTick()
    assert.deepEqual(receipts().at(-1), ["b", "c"])

    view.activityScope.value = null
    await nextTick()
    assert.deepEqual(receipts().at(-1), ["a", "b", "c"])
    assert.equal(receipts().length, 3)
  } finally {
    scope.stop()
  }
})

function viewer(unseenIds) {
  const displayed = { id: "doc", version: 1, unseen: { count: 2 } }
  const data = ref(displayed)
  const state = {
    drop: { data, refresh: vi.fn(async () => (data.value = { id: "doc", version: 2 })) },
    comments: { data: ref([{ messageId: "first", version: 1, resolved: false, replies: [] }]), refresh: vi.fn() },
  }
  const unseen = unseenIds && new Set(unseenIds)
  const fetch = vi.fn(async (_url, options) => {
    if (options.method !== "PUT") return { count: unseen?.size ?? 1 }
    for (const id of options.body.messages) unseen?.delete(id)
  })
  const scope = effectScope()
  const view = scope.run(() => build(computed, ref, watch, fetch, state))
  return { data, fetch, scope, state, view }
}

test.each(["comment refresh", "acknowledgement"])(
  "%s updates the badge without following a new version",
  async (path) => {
    const { data, fetch, scope, state, view } = viewer()
    try {
      if (path === "comment refresh") view.refreshComments()
      else view.commentsOpen.value = true
      await nextTick()
      await vi.waitFor(() => assert.equal(view.unseen.value, 1))
      assert.equal(data.value.version, 1)
      assert.equal(state.drop.refresh.mock.calls.length, 0)
      assert.deepEqual(fetch.mock.calls.at(-1), ["/api/drops/doc/seen", { query: { v: 1 } }])
      if (path === "acknowledgement") {
        assert.deepEqual(fetch.mock.calls[0], ["/api/drops/doc/seen", { method: "PUT", body: { messages: ["first"] } }])
        assert.equal(view.commentsOpen.value, true)
      }
    } finally {
      scope.stop()
    }
  },
)

test("opening a pin reads only that thread and follows new replies while it stays open", async () => {
  const { fetch, scope, state, view } = viewer()
  try {
    state.comments.data.value = ["a", "b"].map((id) => ({
      id,
      messageId: id,
      version: 1,
      mine: true,
      resolved: false,
      replies: [{ id: id + "1" }],
    }))
    view.popover.value = { type: "thread", id: "b" }
    view.commentsOpen.value = true
    await nextTick()
    state.comments.data.value[1].replies.push({ id: "b2", mine: true, agent: { name: "Claude Code" } })
    await nextTick()
    assert.deepEqual(
      fetch.mock.calls.filter(([, options]) => options.method === "PUT").map(([, options]) => options.body.messages),
      [["b1"], ["b1", "b2"]],
    )
  } finally {
    scope.stop()
  }
})

test("switching lightbox pins updates the unseen badge without reading neighboring pins", async () => {
  const { fetch, scope, state, view } = viewer(["a", "b", "c"])
  try {
    state.comments.data.value = ["a", "b", "c"].map((id) => ({ id, messageId: id, version: 1, replies: [] }))
    view.lightbox.value = ["a", "b", "c"]
    view.commentsOpen.value = true
    await nextTick()
    assert.equal(fetch.mock.calls.length, 0)
    view.popover.value = { type: "thread", id: "a", x: 10 }
    await vi.waitFor(() => assert.equal(fetch.mock.calls.length, 2))
    view.popover.value = { type: "thread", id: "b", x: 20 }
    await vi.waitFor(() => assert.equal(view.unseen.value, 1))
    assert.deepEqual(
      fetch.mock.calls.filter(([, options]) => options.method === "PUT").map(([, options]) => options.body.messages),
      [["a"], ["b"]],
    )
  } finally {
    scope.stop()
  }
})

test("local writes suppress notice self-refresh, remote changes still refresh, and focus refresh is throttled", async () => {
  vi.useFakeTimers()
  const syncBlock = source.match(/const FOCUS_REFRESH_REALTIME_MS[\s\S]*?useEventListener\("focus",[\s\S]*?\n\}\)/)[0]
  let onFocus
  let wroteCb
  const state = {
    comments: { refresh: vi.fn() },
    preferPrimaryComments: vi.fn(),
    wroteRecently: vi.fn(() => false),
    onWrote: (fn) => (wroteCb = fn),
  }
  const siteReview = { refresh: vi.fn() }
  const presence = { commentsChange: ref(0), notices: ref(0) }
  const drop = ref({ id: "doc" })
  const me = ref({ id: "ada" })
  const visitor = ref(false)
  const trashed = ref(false)
  const refreshUnseen = vi.fn()
  const scope = effectScope()
  try {
    scope.run(() =>
      new Function(
        "watch",
        "useEventListener",
        "useTimeoutFn",
        "state",
        "siteReview",
        "presence",
        "drop",
        "me",
        "visitor",
        "trashed",
        "realtimeEnabled",
        "refreshComments",
        syncBlock,
      )(
        watch,
        (event, fn) => {
          if (event === "focus") onFocus = fn
        },
        useTimeoutFn,
        state,
        siteReview,
        presence,
        drop,
        me,
        visitor,
        trashed,
        true,
        () => {
          state.comments.refresh()
          siteReview.refresh()
          refreshUnseen()
        },
      ),
    )

    // Focus right after load is throttled.
    onFocus()
    assert.equal(state.comments.refresh.mock.calls.length, 0)

    // Server notice echo right after a local write is suppressed.
    state.wroteRecently.mockReturnValue(true)
    wroteCb()
    presence.notices.value++
    await vi.advanceTimersByTimeAsync(250)
    assert.equal(state.comments.refresh.mock.calls.length, 0)
    assert.equal(state.preferPrimaryComments.mock.calls.length, 0)

    // Remote client commentsChange always triggers primary refresh even if we wrote recently.
    presence.commentsChange.value++
    await vi.advanceTimersByTimeAsync(250)
    assert.equal(state.preferPrimaryComments.mock.calls.length, 1)
    assert.equal(state.comments.refresh.mock.calls.length, 1)
    assert.equal(siteReview.refresh.mock.calls.length, 1)

    // Remote server notice after local write window triggers primary refresh.
    state.wroteRecently.mockReturnValue(false)
    presence.notices.value++
    await vi.advanceTimersByTimeAsync(250)
    assert.equal(state.preferPrimaryComments.mock.calls.length, 2)
    assert.equal(state.comments.refresh.mock.calls.length, 2)

    // Focus within realtime cooldown (30s) is skipped; after 30s it refreshes without primary.
    vi.advanceTimersByTime(29_000)
    onFocus()
    assert.equal(state.comments.refresh.mock.calls.length, 2)
    vi.advanceTimersByTime(1_000)
    onFocus()
    assert.equal(state.comments.refresh.mock.calls.length, 3)
    assert.equal(state.preferPrimaryComments.mock.calls.length, 2, "focus refresh stays on replica GET")
  } finally {
    scope.stop()
    vi.useRealTimers()
  }
})

test("a busy room still reloads comments while events keep arriving, and a closed viewer reloads nothing", async () => {
  vi.useFakeTimers()
  const syncBlock = source.match(/const FOCUS_REFRESH_REALTIME_MS[\s\S]*?useEventListener\("focus",[\s\S]*?\n\}\)/)[0]
  const state = { preferPrimaryComments: vi.fn(), wroteRecently: () => false, onWrote: vi.fn() }
  const presence = { commentsChange: ref(0), notices: ref(0) }
  const reloads = vi.fn()
  const scope = effectScope()
  try {
    scope.run(() =>
      new Function(
        "watch",
        "useEventListener",
        "useTimeoutFn",
        "state",
        "siteReview",
        "presence",
        "drop",
        "me",
        "visitor",
        "trashed",
        "realtimeEnabled",
        "refreshComments",
        syncBlock,
      )(
        watch,
        () => {},
        useTimeoutFn,
        state,
        undefined,
        presence,
        ref({ id: "doc" }),
        ref({ id: "ada" }),
        ref(false),
        ref(false),
        true,
        reloads,
      ),
    )
    for (let elapsed = 0; elapsed < 2000; elapsed += 100) {
      presence.commentsChange.value++
      await vi.advanceTimersByTimeAsync(100)
    }
    assert.ok(reloads.mock.calls.length >= 5, `reloaded ${reloads.mock.calls.length} times during 2 s of events`)

    const before = reloads.mock.calls.length
    presence.notices.value++
    await nextTick()
    scope.stop()
    await vi.advanceTimersByTimeAsync(1000)
    assert.equal(reloads.mock.calls.length, before)
  } finally {
    scope.stop()
    vi.useRealTimers()
  }
})

test("a failed acknowledgement restores only previously unread messages", async () => {
  const { view, fetch, scope } = viewer()
  try {
    view.unreadMessages.value = new Set(["first", "other"])
    fetch.mockRejectedValueOnce(new Error("offline"))
    view.markSeen(["first", "read"])
    const pending = view.unreadMessages.value
    assert.deepEqual([...pending], ["other"])
    await vi.waitFor(() => assert.deepEqual([...view.unreadMessages.value].sort(), ["first", "other"]))
    assert.notEqual(view.unreadMessages.value, pending, "Chat clears its local acknowledgement cache")
  } finally {
    scope.stop()
  }
})
