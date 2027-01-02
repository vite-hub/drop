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
  const open = handler("DropViewer.vue", "openChatThread", bindings)
  const files = Array.from({ length: 4 }, () => new File(["image"], "photo.png"))
  hold("one", { hasDraft: true, snapshot: () => ({ files, body: "", mentions: [] }) })
  hold("one", null)
  const counts = []
  await open("one", (count) => {
    counts.push(count)
    return undefined
  })
  assert.deepEqual(counts, [4])
  assert.equal(bindings.arrivingDrafts.get("one").files, files)
})
