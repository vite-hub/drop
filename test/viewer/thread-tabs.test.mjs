import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { transpileModule } from "typescript"
import { test } from "vite-plus/test"
import { nextTick, ref } from "vue"

function handler(path, name, bindings) {
  const source = readFileSync(new URL("../../app/components/" + path, import.meta.url), "utf8")
  const block = source.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n\\}`))[0]
  return new Function(...Object.keys(bindings), transpileModule(block, {}).outputText + "\nreturn " + name)(
    ...Object.values(bindings),
  )
}

test("closing and reopening a thread restores its files and mentions once alongside persisted text", async () => {
  const arrivingDrafts = new Map()
  const hold = handler("DropViewer.vue", "holdThread", {
    arrivingDrafts,
    threadChats: new Map(),
    nextTick,
  })
  const draft = { body: "Hi @Bea", files: [new File(["image"], "photo.png")], mentions: ["bea"] }
  hold("one", { hasDraft: true, snapshot: () => draft })
  hold("one", null)
  const restored = []
  const chat = { snapshot: () => ({ body: draft.body }), restore: (value) => restored.push(value) }
  hold("two", chat)
  await nextTick()
  assert.deepEqual(restored, [])
  hold("one", chat)
  await nextTick()
  assert.deepEqual(restored, [{ ...draft, body: "" }])
  assert.equal(arrivingDrafts.size, 0)
})

test("thread Escape returns to Chat without reaching Inbox or overriding a composer", () => {
  class Element {
    closest() {
      return this
    }
  }
  const calls = []
  const escape = handler("viewer/ViewerReviewLayout.vue", "escape", {
    Element,
    activeSurface: ref("thread:one"),
    emit: (name) => calls.push(name),
  })
  const event = {
    target: new Element(),
    preventDefault: () => calls.push("prevent"),
    stopPropagation: () => calls.push("stop"),
  }
  escape({ ...event, defaultPrevented: true })
  assert.deepEqual(calls, [])
  escape(event)
  assert.deepEqual(calls, ["prevent", "stop", "chat"])
})

test("a closed thread's attachments count before taking the Chat reply", async () => {
  const bindings = { arrivingDrafts: new Map(), threadChats: new Map(), nextTick }
  const hold = handler("DropViewer.vue", "holdThread", bindings)
  const threadTab = ref()
  const open = handler("DropViewer.vue", "openChatThread", {
    ...bindings,
    comments: ref([]),
    threadTab,
    showThread: () => {
      if (threadTab.value) bindings.threadChats.set("one", { fileCount: 0 })
    },
    showChat: () => {},
  })
  const files = Array.from({ length: 4 }, () => new File(["image"], "photo.png"))
  hold("one", { hasDraft: true, snapshot: () => ({ files, body: "", mentions: [] }) })
  hold("one", null)
  const counts = []
  await open("one", (count) => counts.push(count))
  assert.deepEqual(counts, [])
  threadTab.value = "one"
  await open("one", (count) => {
    counts.push(count)
    return undefined
  })
  assert.deepEqual(counts, [4])
  assert.equal(bindings.arrivingDrafts.get("one").files, files)
})

test("an Inbox link to another reply refreshes and reveals it in the active thread", async () => {
  const comment = { id: "one", n: 1, replies: [] }
  const revealed = []
  const route = { query: { comment: "1" } }
  const open = handler("DropViewer.vue", "openLinkedComment", {
    route,
    textValue: (value) => value,
    hasComments: ref(true),
    activeComment: ref(comment),
    inInbox: ref(true),
    drop: ref({ kind: "text" }),
    comments: ref([comment]),
    nextTick,
    state: {
      preferPrimaryComments() {},
      comments: { refresh: () => comment.replies.push({ id: "second" }) },
    },
    site: null,
    activityScope: ref(),
    commentsStatus: ref(),
    focusComment: (item, options) => revealed.push(item.replies.find(({ id }) => id === options.linkedReply)),
  })
  await open()
  assert.deepEqual(revealed, [])
  route.query.reply = "second"
  await open()
  assert.deepEqual(revealed, [{ id: "second" }])
})

test("an area reply without a screenshot keeps the pick instead of sending without context", async () => {
  const open = { type: "new", pending: { kind: "area" } }
  const popover = ref(open)
  const reply = handler("DropViewer.vue", "replyInThread", {
    popover,
    threadTab: ref("one"),
    draftScope: ref("scope"),
    page: ref("/"),
    autoShot: ref(null),
    MAX_COMMENT_IMAGES: 4,
    annotations: { shotFor: async () => null },
    send() {},
    changeLines: () => "",
    sendToThread: () => assert.fail("sent without the selected area"),
  })
  const result = await reply("one", "Move this", [], [])
  assert.match(result.error, /select the area again/)
  assert.deepEqual(popover.value, open)
})
