import assert from "node:assert/strict"
import { isDeepStrictEqual } from "node:util"
import { beforeEach, test } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { insertDrop, migrate, objects, reset, sql, state, who } from "../cost/harness.mjs"
import { mcpClient } from "../mcp/client.mjs"

const { default: commentPost } = await import("../../server/api/drops/[id]/comments.post.ts")
const { default: replyPost } = await import("../../server/api/comments/[id]/replies.post.ts")
const { default: threadDelete } = await import("../../server/api/comments/[id]/index.delete.ts")
const { default: threadPatch } = await import("../../server/api/comments/[id]/index.patch.ts")
const { default: messagePatch } = await import("../../server/api/comments/[id]/messages/[messageId].patch.ts")
const { default: replyDelete } = await import("../../server/api/comments/[id]/replies/[messageId].delete.ts")
const { default: answerPut } = await import("../../server/api/drops/[id]/decision.put.ts")
const { default: answerPatch } = await import("../../server/api/drops/[id]/decision/[messageId].patch.ts")
const { default: dropPatch } = await import("../../server/api/drops/[id].patch.ts")
const { default: draft } = await import("../../server/mcp/tools/draft.ts")
const { default: updateDrop } = await import("../../server/mcp/tools/update_drop.ts")
const { createDocDrop, findDrop, publishApp } = await import("../../server/utils/drops.ts")
const { writeBoard } = await import("../../server/utils/boards.ts")

// Each change below runs once per database write it makes, with that write refused. A change that answers with an error
// must have left what people see as it was, and one that answers with success must have saved all of it. Writes nobody
// loses anything by, such as the history line or the Inbox update, may fail after the change is saved.
// It then runs again with each write saved but its answer lost. Nobody can tell that apart from a refusal, so the change
// may answer either way, but what people see has to be all of the change or none of it.
migrate()
beforeEach(() => reset())

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
const agent = { ...who, actorKind: "agent", actorName: "Claude Code" }
const layout = { id: "layout", question: "Which?", options: [{ title: "A" }, { title: "B" }] }

async function call(handler, params, method, body, key) {
  const event = new H3Event(
    new Request("https://drop.example/x?v=1&revision=0", {
      method,
      headers: {
        ...(body && !(body instanceof FormData) ? { "content-type": "application/json" } : {}),
        ...(key ? { "idempotency-key": key, "x-drop-account": who.userId } : {}),
      },
      body: body instanceof FormData ? body : body && JSON.stringify(body),
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {} }
  event.context.params = params
  const value = await Promise.resolve()
    .then(() => handler(event))
    .catch((error) => error)
  const response = await toResponse(value, event)
  if (!response.ok) throw new Error(`answered ${response.status}`)
  return response.json()
}
const tool = async (definition, input) => {
  state.who = agent
  const { result, error } = await mcpClient([definition])(definition, input)
  if (error || result.isError) throw new Error(error?.message ?? result.content[0].text)
}
const withImage = (data) => {
  const body = new FormData()
  body.append("data", JSON.stringify(data))
  body.append("image", new Blob([PNG]), "mock.png")
  return body
}
const page = { kind: "page", selector: "", ox: 0, oy: 0, body: "Mine" }
const comment = (requestId) => call(commentPost, { id: "doc" }, "POST", withImage({ ...page, requestId }))
const file = (text) => ({ filename: "plan.md", bytes: new TextEncoder().encode(text) })
const picture = "3f0c1f56-7f3c-4f0e-8a55-0a4c1f0f4a11.png"

const changes = {
  "write a comment": async () => {
    insertDrop("doc")
    const requestId = crypto.randomUUID()
    return () => comment(requestId)
  },
  "publish a doc": async () => () => createDocDrop(who, file("# Plan")),
  "publish an app": async () => () => publishApp(who, { files: { "index.html": "<p>1</p>" } }),
  "delete a comment": async () => {
    insertDrop("doc")
    const { id } = await comment()
    return () => call(threadDelete, { id }, "DELETE")
  },
  "delete a reply": async () => {
    insertDrop("doc")
    const { id } = await comment()
    const reply = await call(replyPost, { id }, "POST", withImage({ body: "Reply" }))
    return () => call(replyDelete, { id, messageId: reply.id }, "DELETE")
  },
  "edit a comment": async () => {
    insertDrop("doc")
    const { id, messageId } = await comment()
    return () => call(messagePatch, { id, messageId }, "PATCH", { body: "Changed" })
  },
  "resolve a comment": async () => {
    insertDrop("doc")
    const { id } = await comment()
    return () => call(threadPatch, { id }, "PATCH", { resolved: true })
  },
  "reopen a comment": async () => {
    insertDrop("doc")
    const { id } = await comment()
    await call(threadPatch, { id }, "PATCH", { resolved: true })
    return () => call(threadPatch, { id }, "PATCH", { resolved: false })
  },
  "answer a question": async () => {
    insertDrop("doc", { decisions: JSON.stringify([layout]) })
    return () => call(answerPut, { id: "doc" }, "PUT", { question: "layout", options: [0] })
  },
  "edit an answer": async () => {
    insertDrop("doc", { decisions: JSON.stringify([layout]) })
    await call(answerPut, { id: "doc" }, "PUT", { question: "layout", options: [], text: "Mine", message: true })
    const { id: messageId } = sql.prepare("SELECT id FROM drop_pick_messages").get()
    return () => call(answerPatch, { id: "doc", messageId }, "PATCH", { body: "Changed" })
  },
  "rename a drop": async () => {
    insertDrop("doc")
    return () => call(dropPatch, { id: "doc" }, "PATCH", { title: "New" })
  },
  "move a drop": async () => {
    insertDrop("box", { kind: "folder", blob_key: null })
    insertDrop("doc")
    return () => call(dropPatch, { id: "doc" }, "PATCH", { folder: "box" })
  },
  "move a drop to the Trash": async () => {
    insertDrop("doc")
    return () => call(dropPatch, { id: "doc" }, "PATCH", { trashed: true })
  },
  "restore a drop": async () => {
    insertDrop("doc", { trashed_at: 5 })
    return () => call(dropPatch, { id: "doc" }, "PATCH", { trashed: false })
  },
  "publish a doc with a linked picture": async () => {
    insertDrop("shot", { kind: "image", blob_key: picture, filename: "a.png" })
    return () => createDocDrop(who, file(`# Plan\n\n![a](/f/${picture})`))
  },
  "publish a version of a doc": async () => {
    const { id } = await createDocDrop(who, file("# Plan\n\nOne"))
    return () => createDocDrop(who, { ...file("# Plan\n\nTwo"), supersedes: id, base: 1 })
  },
  "publish a version of an app": async () => {
    const { id } = await publishApp(who, { files: { "index.html": "<p>1</p>", "old.js": "1" } })
    return () => publishApp(who, { id, files: { "index.html": "<p>2</p>" } })
  },
  "save a board": async () => {
    insertDrop("board", { kind: "board", filename: "b.excalidraw" })
    const empty = JSON.stringify({ type: "excalidraw", elements: [], files: {} })
    objects.set("board.md", { body: new Blob([empty]), uploadedAt: new Date() })
    const box = { id: "a", type: "rectangle", x: 0, y: 0, width: 9, height: 9, version: 1, versionNonce: 1 }
    return async () => writeBoard(await findDrop("board"), { who, elements: [{ ...box, isDeleted: false }] })
  },
  "answer a question in words": async () => {
    insertDrop("doc", { decisions: JSON.stringify([layout]) })
    const answer = { question: "layout", options: [], text: "Mine", message: true }
    sql.exec("INSERT INTO drop_pick_resolutions (drop_id, question_id, at) VALUES ('doc', 'layout', 1)")
    const key = crypto.randomUUID()
    let sent = false
    return () => {
      // The interrupted attempt holds its key for a while, so the second one goes out once that has run out.
      if (sent) sql.exec("DELETE FROM vitehub_idempotency_keys")
      sent = true
      return call(answerPut, { id: "doc" }, "PUT", answer, key)
    }
  },
  "delete an answer": async () => {
    insertDrop("doc", { decisions: JSON.stringify([layout]) })
    await call(answerPut, { id: "doc" }, "PUT", { question: "layout", options: [], text: "Mine", message: true })
    const { id: messageId } = sql.prepare("SELECT id FROM drop_pick_messages").get()
    return () => call(answerPatch, { id: "doc", messageId }, "PATCH", { body: "" })
  },
  "delete an answer with a picture": async () => {
    insertDrop("doc", { decisions: JSON.stringify([layout]) })
    const answer = { question: "layout", options: [], text: "Mine", message: true }
    await call(answerPut, { id: "doc" }, "PUT", withImage(answer))
    const { id: messageId } = sql.prepare("SELECT id FROM drop_pick_messages").get()
    return () => call(answerPatch, { id: "doc", messageId }, "PATCH", { body: "" })
  },
  "write a draft": async () => {
    insertDrop("doc", { publication_actor_kind: "agent" })
    return () => tool(draft, { previous: "doc", base: 1, markdown: "# Draft" })
  },
  "link resources": async () => {
    insertDrop("doc")
    return () => tool(updateDrop, { id: "doc", resources: [{ url: "https://github.com/a/b/pull/1" }] })
  },
}

// The page keeps what someone wrote when it hears of a failure and sends it again with the same key. A picture goes before
// the words it came with, so a removal that fails halfway still has something to remove. Doing these again finishes them.
const finishedByRetry = new Set([
  "write a comment",
  "answer a question in words",
  "delete a comment",
  "delete a reply",
  "delete an answer with a picture",
])

/** What people see, without the ids and times that differ between two runs. */
async function seen() {
  const text = (key) => objects.get(key)?.body.text()
  const kept = "SELECT * FROM drops WHERE id NOT IN (SELECT drop_id FROM comment_attachments) ORDER BY id"
  const rows = sql.prepare(kept).all()
  const drops = await Promise.all(
    rows.map(async (drop) => ({
      kind: drop.kind,
      title: drop.title,
      version: drop.version,
      share: drop.share,
      inFolder: Boolean(drop.parent_id) && drop.kind !== "image",
      trashed: Boolean(drop.trashed_at),
      resources: drop.resources,
      content: await text(drop.blob_key),
    })),
  )
  const images = "(SELECT count(*) FROM drops WHERE id IN (SELECT value FROM json_each(m.attachments)))"
  const pictures = sql.prepare("SELECT blob_key, parent_id FROM drops WHERE kind = 'image' ORDER BY id").all()
  const files = sql.prepare("SELECT path, blob_key FROM drop_files ORDER BY drop_id, path").all()
  const drafts = [...objects.keys()].filter((key) => key.startsWith("previews/"))
  return {
    drops: drops.map((drop) => JSON.stringify(drop)).sort(),
    pictures: pictures.map(({ blob_key, parent_id }) => [objects.has(blob_key), Boolean(parent_id)]),
    files: await Promise.all(files.map(async ({ path, blob_key }) => [path, await text(blob_key)])),
    threads: sql.prepare("SELECT status FROM vitehub_comment_threads").all(),
    messages: sql
      .prepare(`SELECT body, ${images} images FROM vitehub_comment_messages m ORDER BY created_at, id`)
      .all(),
    answers: sql.prepare("SELECT choices, text FROM drop_picks").all(),
    resolved: sql.prepare("SELECT question_id FROM drop_pick_resolutions").all(),
    said: sql.prepare("SELECT body FROM drop_pick_messages").all(),
    drafts: await Promise.all(drafts.map(async (key) => JSON.parse(await text(key)).markdown)),
  }
}

/** Runs `change` with its write number `index` refused, or saved with its answer lost on the way back. */
async function interrupted(index, lost, change) {
  let writes = 0
  let batch
  const prepare = sql.prepare.bind(sql)
  const exec = sql.exec.bind(sql)
  const interrupts = () => ++writes === index
  sql.prepare = (query) => {
    const statement = prepare(query)
    if (!/^\s*(insert|update|delete)\b/i.test(query)) return statement
    if (lost && batch) batch.wrote = true
    else if (interrupts()) {
      if (!lost) throw new Error(`refused: ${query}`)
      for (const method of ["all", "get", "run"]) {
        const send = statement[method].bind(statement)
        statement[method] = (...params) => {
          send(...params)
          throw new Error(`answer lost: ${query}`)
        }
      }
    }
    return statement
  }
  sql.exec = (query) => {
    exec(query)
    const ended = query === "COMMIT" && batch
    batch = query === "BEGIN" ? {} : undefined
    if (ended?.wrote && interrupts()) throw new Error("answer lost: batch")
  }
  try {
    const error = await change().then(
      () => null,
      (failure) => failure,
    )
    return { reached: writes >= index, error }
  } finally {
    delete sql.prepare
    delete sql.exec
  }
}

for (const [name, prepare] of Object.entries(changes)) {
  const start = async () => {
    reset()
    state.who = who
    return prepare()
  }
  const around = async () => {
    const change = await start()
    const before = await seen()
    await change()
    const after = await seen()
    assert.notDeepEqual(after, before)
    return { before, after }
  }

  test(`${name}: the answer matches what was saved whichever write is refused`, async () => {
    const { before, after } = await around()
    const wrong = []
    for (let index = 1; ; index++) {
      const change = await start()
      const { reached, error } = await interrupted(index, false, change)
      if (!reached) break
      const retried = error && finishedByRetry.has(name)
      if (retried) await change()
      const now = await seen()
      try {
        assert.deepEqual(now, error && !retried ? before : after)
      } catch (difference) {
        wrong.push(
          `write ${index}, ${error ? `told it failed (${error.message})` : "told it worked"}: ${difference.message}`,
        )
      }
    }
    assert.deepEqual(wrong, [])
  }, 30_000)

  test(`${name}: nothing is left half saved whichever write loses its answer`, async () => {
    const { before, after } = await around()
    const wrong = []
    for (let index = 1; ; index++) {
      const change = await start()
      const { reached, error } = await interrupted(index, true, change)
      if (!reached) break
      if (error && finishedByRetry.has(name)) await change().catch((gone) => assert.equal(gone.message, "answered 404"))
      const now = await seen()
      if (error && isDeepStrictEqual(now, before)) continue
      try {
        assert.deepEqual(now, after)
      } catch (difference) {
        wrong.push(`write ${index}, ${error?.message ?? "told it worked"}: ${difference.message}`)
      }
    }
    assert.deepEqual(wrong, [])
  }, 30_000)
}
