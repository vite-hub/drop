// What the owner waits for after pressing Send: the database round trips of one private message, one after another.
import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import {
  deferring,
  insertDrop,
  migrate,
  queries,
  reset,
  roundTrips,
  settle,
  sql,
  state,
  who,
} from "../cost/harness.mjs"

const { default: messagePost } = await import("../../server/api/drops/[id]/agent/messages/index.post.ts")
const { authRequest } = await import("../../server/utils/logs.ts")

const ada = { ...who, userId: "ada", name: "Ada", role: "admin" }

migrate()
beforeEach(() => {
  reset()
  state.who = ada
  state.identities = { ada }
  sql.prepare("INSERT INTO user (id, name, email, role) VALUES ('ada', 'Ada', 'ada@example.com', 'admin')").run()
  insertDrop("doc", { owner_id: "ada", version: 2 })
  sql.exec(`INSERT INTO drop_agent_sessions (drop_id, owner_id, session, last_published_at)
    VALUES ('doc', 'ada', 'session-1', 1)`)
})

function send(requestId = crypto.randomUUID()) {
  const event = deferring(
    new Request("https://drop.example/api/drops/doc/agent/messages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "Ship it", requestId }),
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {}, getContext: () => ({}) }
  event.context.params = { id: "doc" }
  // As server/middleware/0.01.auth-request.ts does, so the notices run after the response.
  return authRequest.run(event, () => messagePost(event))
}

test("a private message waits for eight round trips and reads its status from the row it inserted", async () => {
  // Comments reads its tables' shape once per process, on its first query (COMMENTS_R0019); a Worker pays that once.
  await send()
  await settle()
  const from = queries.length
  let sent
  const trips = await roundTrips(async () => (sent = await send()))
  await settle()
  assert.equal(sent.status.status, "sent")
  assert.equal(sent.status.session, "session-1")
  assert.equal(sent.message.body, "Ship it")
  const feed = queries.slice(from).filter(({ query }) => /agent_feed_events/.test(query))
  assert.deepEqual(
    feed.map(({ query }) => query.trim().split(/\s+/)[0].toLowerCase()),
    ["insert"],
  )
  // 10 before the status came from the insert, which now runs beside the read of the message, and the session lookup
  // ran beside the request's replay check. Comments spends six of the eight storing the message.
  assert.equal(trips, 8)
})

test("a request sent twice answers with the first message and the status it has by now", async () => {
  const requestId = crypto.randomUUID()
  const first = await send(requestId)
  sql.prepare("UPDATE agent_feed_events SET status = 'delivered', acked_at = 9").run()
  const again = await send(requestId)
  await settle()
  assert.equal(again.message.id, first.message.id)
  assert.deepEqual(again.status, { status: "delivered", session: "session-1", at: 9 })
  assert.equal(sql.prepare("SELECT count(*) AS n FROM agent_feed_events").get().n, 1)
})
