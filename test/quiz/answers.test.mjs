import assert from "node:assert/strict"
import { H3Event } from "vite-hub/server"
import { beforeEach, test, vi } from "vite-plus/test"
import { insertDrop, insertVersion, migrate, planOf, queries, reset, sql, state, who } from "../cost/harness.mjs"
const { answersOf, pollNotes, quizBlocks, quizResults, recordAnswer } = await import("../../server/utils/answers.ts")
const { cachedMarkdown } = await import("../../server/utils/markdown-cache.ts")
const { MAX_QUIZ_BLOCKS } = await import("../../shared/quiz.ts")
const { default: answersPost } = await import("../../server/api/drops/[id]/answers.post.ts")
const { default: detailHandler } = await import("../../server/api/drops/[id].get.ts")

migrate()
beforeEach(() => {
  reset()
  if (sql.prepare("SELECT 1 FROM sqlite_master WHERE name = 'drop_answers'").get()) sql.exec("DELETE FROM drop_answers")
})

const ada = { ...who, userId: "ada", name: "Ada", email: "ada@example.com", actorName: "Ada" }
const bob = { ...who, userId: "bob", name: "Bob", email: "bob@example.com", actorName: "Bob" }

test("published queues keep task slot content visible without restoring task answers or authoring", async () => {
  const { lintMarkdown, renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")
  const markdown = `::queue\n:::task{#ENG-1}\n#default\n### [The proposal](https://example.com/proposal)\n\nProposal body\n\n#options\n- Merge\n- Close\n\n#context\nDecision context\n:::\n\n:::task\n### Untitled task\n:::\n::\n`
  const { html } = await renderMarkdownCached("retired.md", async () => markdown)
  assert.match(html, /Unsupported component: queue/)
  assert.ok(!html.includes("<template"), "task slot content must not be hidden inside a template")
  assert.match(html, /<a\b[^>]*href="https:\/\/example.com\/proposal"[^>]*>/)
  assert.match(html, /<p>Proposal body<\/p>/)
  assert.match(html, /<li>Merge<\/li>\s*<li>Close<\/li>/)
  assert.match(html, /Decision context/)
  assert.match(html, /<h3\b[^>]*>Untitled task/)
  assert.doesNotMatch(html, /data-quiz-kind=/)
  assert.ok(
    (await lintMarkdown(markdown)).some(
      ({ rule, severity }) => rule === "comark/unknown-component" && severity === "error",
    ),
  )
})

// What comark-quiz renders, as far as Drop reads it: each block's id and kind, and its options' keys.
const QUIZ_HTML = [
  '<div class="quiz" data-quiz-id="capital" data-quiz-kind="question"><p>Capital of France?</p>',
  '<button data-key="paris" data-correct>Paris</button><button data-key="lyon">Lyon</button></div>',
  '<div data-quiz-kind="poll" data-quiz-id="lunch"><button data-key="pizza">Pizza</button>',
  '<button data-key="tacos">Tacos</button></div>',
  '<div data-quiz-id="photosynthesis" data-quiz-kind="recall"><p>What is photosynthesis?</p></div>',
  "<p>Written <code>data-key=&quot;fake&quot;</code> in the text.</p>",
].join("")

/** A Markdown doc whose render holds the quiz, as if the server had rendered it with comark-quiz. */
async function quizDoc(id, overrides, html = QUIZ_HTML) {
  insertDrop(id, overrides)
  await cachedMarkdown(
    `${id}.md`,
    async () => "# Quiz",
    async () => ({ title: "Quiz", html }),
  )
}

function post(id, body, version) {
  const event = new H3Event(
    new Request(`https://drop.example/api/drops/${id}/answers${version ? `?v=${version}` : ""}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  )
  event.context.log = { set() {}, error() {} }
  event.context.params = { id }
  return answersPost(event)
}

function detail(id, version) {
  const event = new H3Event(new Request(`https://drop.example/api/drops/${id}${version ? `?v=${version}` : ""}`))
  event.context.log = { set() {}, error() {} }
  event.context.params = { id }
  return detailHandler(event)
}

const status = (expected) => (error) => error.status === expected

test("a database without the answers table gets it on the first read, index and triggers included", async () => {
  sql.exec("DROP TABLE drop_answers")
  assert.equal(sql.prepare("SELECT 1 FROM sqlite_master WHERE name = 'drop_answers'").get(), undefined)
  assert.deepEqual(await answersOf("doc", "ada"), [])
  assert.deepEqual(
    sql
      .prepare("SELECT name FROM sqlite_master WHERE name LIKE 'drop_answers%' ORDER BY name")
      .all()
      .map((row) => row.name),
    ["drop_answers", "drop_answers_drop_delete", "drop_answers_user_delete", "drop_answers_user_idx"],
  )
  assert.deepEqual(
    sql
      .prepare("PRAGMA table_info(drop_answers)")
      .all()
      .slice(-11)
      .map((column) => column.name),
    [
      "first_session",
      "first_sequence",
      "session",
      "sequence",
      "first_issued_at",
      "issued_at",
      "note",
      "note_at",
      "note_session",
      "note_sequence",
      "note_issued_at",
    ],
  )
})

test("a reader's first answer stays beside their latest; results count first tries and current votes, recall none", async () => {
  let now = 1
  const record = (link, userId, answer) => recordAnswer(link, userId, { correct: null, ...answer }, now++)
  await record("doc", "ada", { id: "capital", kind: "question", choice: ["lyon"], correct: false })
  await record("doc", "ada", { id: "capital", kind: "question", choice: ["paris"], correct: true })
  await record("doc", "bob", { id: "capital", kind: "question", choice: ["paris"], correct: true })
  await record("doc", "ada", { id: "lunch", kind: "poll", choice: ["pizza"] })
  await record("doc", "ada", { id: "lunch", kind: "poll", choice: ["tacos", "pizza"] })
  await record("doc", "bob", { id: "lunch", kind: "poll", choice: ["pizza"] })
  // Took the vote back: not one of the people the poll counts.
  await record("doc", "cy", { id: "lunch", kind: "poll", choice: [] })
  await record("doc", "ada", { id: "photosynthesis", kind: "recall", choice: ["knew"] })
  await record("other", "ada", { id: "capital", kind: "question", choice: ["paris"], correct: true })

  assert.deepEqual(Object.fromEntries(await quizResults("doc")), {
    capital: { kind: "question", counts: { lyon: 1, paris: 1 }, total: 2 },
    lunch: { kind: "poll", counts: { pizza: 2, tacos: 1 }, total: 2 },
  })
  assert.deepEqual(await answersOf("doc", "ada"), [
    {
      id: "capital",
      kind: "question",
      first: { choice: ["lyon"], correct: false },
      latest: { choice: ["paris"], correct: true },
      attempts: 2,
      answeredAt: 2,
    },
    {
      id: "lunch",
      kind: "poll",
      first: { choice: ["pizza"], correct: null },
      latest: { choice: ["tacos", "pizza"], correct: null, note: "" },
      attempts: 2,
      answeredAt: 5,
    },
    {
      id: "photosynthesis",
      kind: "recall",
      first: { choice: ["knew"], correct: null },
      latest: { choice: ["knew"], correct: null },
      attempts: 1,
      answeredAt: 8,
    },
  ])
  assert.deepEqual([...(await quizResults("doc", { answeredBy: "cy" })).keys()], ["lunch"])
  assert.deepEqual([...(await quizResults("doc", { question: "capital" })).keys()], ["capital"])
  assert.deepEqual([...(await quizResults("doc", { answeredBy: "nobody" })).keys()], [])
})

test("a doc keeps answers to a limited number of blocks, and the ones it has keep taking answers", async () => {
  const answer = (id) => ({ id, kind: "poll", choice: ["a"], correct: null })
  for (let n = 0; n < MAX_QUIZ_BLOCKS; n++) assert.ok(await recordAnswer("doc", "ada", answer(`q${n}`)))
  assert.equal(await recordAnswer("doc", "ada", answer("one-more")), false)
  assert.ok(await recordAnswer("doc", "bob", answer("q0")))
  assert.ok(await recordAnswer("another-doc", "ada", answer("one-more")))
  assert.equal((await quizResults("doc")).has("one-more"), false)
})

test("deleting a doc or person deletes their answers; removing an archived version keeps them", async () => {
  insertDrop("doc", { version: 2 })
  insertVersion("doc", 1)
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('ada', 'Ada', 'ada@example.com')").run()
  await recordAnswer("doc", "ada", { id: "capital", kind: "question", choice: ["paris"], correct: true })
  await recordAnswer("doc", "bob", { id: "capital", kind: "question", choice: ["lyon"], correct: false })
  sql.exec("DELETE FROM user WHERE id = 'ada'")
  assert.deepEqual(await answersOf("doc", "ada"), [])
  sql.exec("DELETE FROM drop_versions WHERE drop_id = 'doc' AND version = 1")
  assert.equal((await answersOf("doc", "bob")).length, 1, "the doc keeps them across versions")
  sql.exec("DELETE FROM drops WHERE id = 'doc'")
  assert.deepEqual(await answersOf("doc", "bob"), [])
})

test("a rendered doc's blocks are read with their kind and the keys of their own options", () => {
  const blocks = quizBlocks(QUIZ_HTML)
  assert.deepEqual([...blocks.keys()], ["capital", "lunch", "photosynthesis"])
  assert.deepEqual(blocks.get("capital"), {
    kind: "question",
    keys: new Set(["paris", "lyon"]),
    correct: new Set(["paris"]),
  })
  assert.deepEqual(blocks.get("lunch"), { kind: "poll", keys: new Set(["pizza", "tacos"]), correct: new Set() })
  assert.deepEqual(blocks.get("photosynthesis"), { kind: "recall", keys: new Set(), correct: new Set() })
  assert.deepEqual(
    quizBlocks('<div data-quiz-id="a&amp;b" data-quiz-kind="poll"><i data-key="&quot;x&quot;"></i></div>').get("a&b"),
    { kind: "poll", keys: new Set(['"x"']), correct: new Set() },
  )
})

test("a poll's results name a few of the people who picked each option, the reader first, with their pictures", async () => {
  await quizDoc("quiz", { visibility: "public", access: "view" })
  const add = sql.prepare("INSERT INTO user (id, name, email, image) VALUES (?, ?, ?, ?)")
  for (const [id, name] of ["ada", "bob", "cy", "dee"].map((id) => [id, id[0].toUpperCase() + id.slice(1)]))
    add.run(id, name, `${id}@example.com`, id === "bob" ? null : `https://example.com/${id}.png`)
  let now = 1
  for (const [id, choice] of [
    ["ada", ["pizza"]],
    ["bob", ["pizza", "tacos"]],
    ["cy", ["pizza"]],
    ["dee", ["pizza"]],
  ])
    await recordAnswer("quiz", id, { id: "lunch", kind: "poll", choice, correct: null }, now++)
  await recordAnswer("quiz", "ada", { id: "capital", kind: "question", choice: ["paris"], correct: true }, now++)

  state.who = { ...who, userId: "dee", name: "Dee", email: "dee@example.com" }
  const { results } = (await detail("quiz")).quiz
  assert.deepEqual(results.lunch, {
    counts: { pizza: 4, tacos: 1 },
    total: 4,
    voters: {
      pizza: [
        { name: "You", image: "https://example.com/dee.png" },
        { name: "Ada", image: "https://example.com/ada.png" },
        { name: "Bob" },
      ],
      tacos: [{ name: "Bob" }],
    },
  })
  state.who = ada
  assert.deepEqual(
    (await detail("quiz")).quiz.results.capital,
    { counts: { paris: 1 }, total: 1 },
    "no names on a question",
  )
})

test("opening a doc looks up voters by the reader's active polls on that doc", async () => {
  await quizDoc("quiz", { visibility: "public", access: "view" }, QUIZ_HTML + NOTE_HTML)
  const lunch = { id: "lunch", kind: "poll", choice: ["pizza"], correct: null }
  const next = { ...lunch, id: "next", choice: ["streams"] }
  sql.exec(
    "INSERT INTO user (id, name, email) VALUES ('bob', 'Bob', 'bob@example.com'), ('cy', 'Cy', 'cy@example.com')",
  )
  await recordAnswer("quiz", "cy", lunch, 1)
  await recordAnswer("quiz", "bob", lunch, 1)
  await recordAnswer("quiz", "bob", next)
  await recordAnswer("other", "ada", next)
  await recordAnswer("quiz", "ada", { ...next, choice: [] })
  await recordAnswer("quiz", "ada", lunch)

  state.who = ada
  const { results } = (await detail("quiz")).quiz
  assert.deepEqual(results.next, { counts: { streams: 1 }, total: 1 })
  assert.deepEqual(results.lunch.voters, { pizza: [{ name: "You" }, { name: "Bob" }, { name: "Cy" }] })
  const plan = planOf(queries.findLast(({ query }) => query.includes("AS mine") && query.includes("drop_answers")))
  assert.match(plan, /drop_answers_user_idx \(link=\? AND user_id=\?\)/, plan)
  assert.match(plan, /SEARCH a USING INDEX .* \(link=\? AND question=\?\)/, plan)
})

test("poll faces require a current saved selection, even when a note remains", async () => {
  await quizDoc("notes", { visibility: "public", access: "view" }, NOTE_HTML)
  sql
    .prepare("INSERT INTO user (id, name, email, image) VALUES (?, ?, ?, ?)")
    .run("ada", "Ada", ada.email, "https://example.com/ada.png")
  await recordAnswer("notes", "ada", { id: "next", kind: "poll", choice: ["streams"], correct: null })

  state.who = bob
  const session = crypto.randomUUID()
  const vote = (sequence, choice, note) => ({ id: "next", kind: "poll", choice, note, order: { session, sequence } })
  const empty = { choice: [], correct: null, note: "My note" }
  const aggregate = { counts: { streams: 1 }, total: 1 }
  const withoutFaces = { answer: empty, results: aggregate }
  const detailWithoutFaces = { answers: { next: empty }, results: { next: aggregate } }

  assert.deepEqual(await post("notes", vote(1, [], "My note")), withoutFaces, "saving a note does not unlock faces")
  assert.deepEqual((await detail("notes")).quiz, detailWithoutFaces)

  const { results } = await post("notes", vote(3, ["workers"]))
  assert.deepEqual(results.voters, {
    streams: [{ name: "Ada", image: "https://example.com/ada.png" }],
    workers: [{ name: "You" }],
  })
  assert.deepEqual((await post("notes", vote(2, []))).results, results, "an older clear cannot hide faces")

  assert.deepEqual(await post("notes", vote(5, [])), withoutFaces, "clearing the vote hides faces again")
  assert.deepEqual((await detail("notes")).quiz, detailWithoutFaces)
  assert.deepEqual(await post("notes", vote(4, ["workers"])), withoutFaces, "an older vote cannot unlock faces")
})

test("people who aren't signed in get a 401 and nothing is kept, though the doc is public", async () => {
  await quizDoc("quiz", { visibility: "public", access: "view" })
  state.who = null
  await assert.rejects(post("quiz", { id: "capital", kind: "question", choice: ["paris"], correct: true }), status(401))
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_answers").get()?.n ?? 0, 0)
})

test("a signed-in reader's answer is checked against the doc, kept, and comes back with that block's results", async () => {
  await quizDoc("quiz", { visibility: "public", access: "view" })
  state.who = ada
  assert.deepEqual(await post("quiz", { id: "capital", kind: "question", choice: ["lyon"], correct: false }), {
    answer: { choice: ["lyon"], correct: false },
    results: { counts: { lyon: 1 }, total: 1 },
  })
  assert.deepEqual(state.bursts.at(-1), { bucket: "quiz-answer", key: "quiz:ada", limit: 30, window: "1m" })
  // A second try is the latest answer; the results keep the first.
  assert.deepEqual(await post("quiz", { id: "capital", kind: "question", choice: ["paris"], correct: true }), {
    answer: { choice: ["paris"], correct: true },
    results: { counts: { lyon: 1 }, total: 1 },
  })
  state.who = bob
  assert.deepEqual(await post("quiz", { id: "lunch", kind: "poll", choice: ["tacos", "tacos"] }), {
    answer: { choice: ["tacos"], correct: null, note: "" },
    results: { counts: { tacos: 1 }, total: 1, voters: { tacos: [{ name: "You" }] } },
  })
  assert.deepEqual(await post("quiz", { id: "photosynthesis", kind: "recall", choice: ["missed"], correct: null }), {
    answer: { choice: ["missed"], correct: null },
  })

  for (const body of [
    { id: "elsewhere", kind: "question", choice: ["paris"], correct: true },
    { id: "capital", kind: "question", choice: ["marseille"], correct: false },
    { id: "capital", kind: "question", choice: ["fake"], correct: false },
    { id: "capital", kind: "poll", choice: ["paris"] },
    { id: "lunch", kind: "recall", choice: ["knew"] },
  ])
    await assert.rejects(post("quiz", body), status(400), JSON.stringify(body))
  for (const body of [
    { id: "capital", kind: "question", choice: [], correct: true },
    { id: "photosynthesis", kind: "recall", choice: ["maybe"] },
    { id: "x".repeat(101), kind: "poll", choice: ["a"] },
    { id: "lunch", kind: "poll", choice: Array.from({ length: 21 }, (_, n) => `k${n}`) },
  ])
    await assert.rejects(post("quiz", body), status(400), "the body doesn't validate")

  state.who = { ...ada, actorKind: "agent", actorName: "Claude Code" }
  await assert.rejects(post("quiz", { id: "lunch", kind: "poll", choice: ["pizza"] }), status(403))
  assert.deepEqual(Object.fromEntries(await quizResults("quiz")), {
    capital: { kind: "question", counts: { lyon: 1 }, total: 1 },
    lunch: { kind: "poll", counts: { tacos: 1 }, total: 1 },
  })
})

test("answers are validated against the displayed version and shared across the doc's versions", async () => {
  await quizDoc("quiz", { version: 2, visibility: "public", access: "view" })
  insertVersion("quiz", 1)
  await cachedMarkdown(
    "quiz-v1.md",
    async () => "# Earlier quiz",
    async () => ({ title: "Earlier quiz", html: QUIZ_HTML.replaceAll("paris", "rome") }),
  )
  state.who = ada
  const earlier = { id: "capital", kind: "question", choice: ["rome"], correct: true }
  const current = { ...earlier, choice: ["paris"] }
  await assert.rejects(post("quiz", earlier), status(400), "the latest version has different options")
  assert.deepEqual((await post("quiz", earlier, 1)).answer, { choice: ["rome"], correct: true })
  await assert.rejects(post("quiz", current, 1), status(400), "only the displayed version's options count")
  await assert.rejects(post("quiz", current, 3), status(404), "a missing version cannot accept answers")
  assert.deepEqual(await post("quiz", current, 2), {
    answer: { choice: ["paris"], correct: true },
    results: { counts: { rome: 1 }, total: 1 },
  })
  assert.equal((await answersOf("quiz", "ada"))[0].attempts, 2)
  assert.deepEqual((await detail("quiz", 1)).quiz, (await detail("quiz")).quiz)
})

test("authoritative rendered options determine correctness, including exact multiple-choice sets", async () => {
  const multi =
    '<div data-quiz-id="multi" data-quiz-kind="question"><i data-correct data-key="a&amp;b"></i>' +
    '<i data-key="c" data-correct="true"></i><i data-key="d"></i></div>'
  await quizDoc("grading", { visibility: "public", access: "view" }, QUIZ_HTML + multi)
  state.who = ada
  for (const [id, kind, choice, correct, expected] of [
    ["capital", "question", ["lyon"], true, false],
    ["capital", "question", ["paris"], false, true],
    ["capital", "question", ["paris", "lyon"], true, false],
    ["multi", "question", ["a&b"], true, false],
    ["multi", "question", ["c", "a&b"], false, true],
    ["multi", "question", ["a&b", "c", "d"], true, false],
    ["lunch", "poll", ["pizza"], true, null],
    ["photosynthesis", "recall", ["knew"], true, null],
    ["photosynthesis", "recall", ["missed"], false, null],
  ]) {
    const saved = { choice, correct: expected, ...(kind === "poll" ? { note: "" } : {}) }
    assert.deepEqual((await post("grading", { id, kind, choice, correct })).answer, saved)
    assert.deepEqual((await answersOf("grading", "ada")).find((answer) => answer.id === id).latest, saved)
  }
  assert.deepEqual((await answersOf("grading", "ada")).find((answer) => answer.id === "capital").first, {
    choice: ["lyon"],
    correct: false,
  })
})

test("reversed requests keep the first action and latest vote, including concurrent writes and a new page", async () => {
  await quizDoc("ordered", { visibility: "public", access: "view" })
  state.who = ada
  const session = "00000000-0000-4000-8000-000000000001"
  const vote = (sequence, choice) => ({ id: "lunch", kind: "poll", choice, order: { session, sequence } })
  await post("ordered", vote(2, ["tacos"]))
  assert.deepEqual((await post("ordered", vote(1, ["pizza"]))).answer, { choice: ["tacos"], correct: null, note: "" })
  let stored = (await answersOf("ordered", "ada"))[0]
  assert.deepEqual(stored.first, { choice: ["pizza"], correct: null })
  assert.deepEqual(stored.latest, { choice: ["tacos"], correct: null, note: "" })
  await Promise.all([post("ordered", vote(4, [])), post("ordered", vote(3, ["pizza"]))])
  stored = (await answersOf("ordered", "ada"))[0]
  assert.deepEqual(stored.latest, { choice: [], correct: null, note: "" })
  assert.equal(stored.attempts, 4)
  assert.deepEqual(Object.fromEntries(await quizResults("ordered")), {})
  await post("ordered", { ...vote(1, ["pizza"]), order: { session: crypto.randomUUID(), sequence: 1 } })
  assert.deepEqual((await answersOf("ordered", "ada"))[0].latest, { choice: ["pizza"], correct: null, note: "" })
  // Questions count the first action, even if it arrived last.
  const question = (sequence, choice) => ({ id: "capital", kind: "question", choice, order: { session, sequence } })
  await post("ordered", question(2, ["paris"]))
  await post("ordered", question(1, ["lyon"]))
  assert.deepEqual((await quizResults("ordered")).get("capital"), {
    kind: "question",
    counts: { lyon: 1 },
    total: 1,
  })
  for (const order of [
    { session, sequence: 0 },
    { session, sequence: 1.5 },
    { session: "invalid", sequence: 1 },
    { session, sequence: 1, issuedAt: -1 },
    { session, sequence: 1, issuedAt: 1.5 },
    { session, sequence: 1, issuedAt: Number.MAX_SAFE_INTEGER + 1 },
  ])
    await assert.rejects(post("ordered", { ...vote(5, ["tacos"]), order }), status(400))
})

test("delayed actions from another page and unordered callers cannot overwrite a newer ordered vote", async () => {
  const now = Date.now()
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(now)
  await quizDoc("tabs", { visibility: "public", access: "view" })
  state.who = ada
  const older = "00000000-0000-4000-8000-000000000001"
  const newer = "00000000-0000-4000-8000-000000000002"
  const vote = (session, sequence, issuedAt, choice) => ({
    id: "lunch",
    kind: "poll",
    choice,
    order: { session, sequence, issuedAt: issuedAt === undefined ? undefined : now * 1000 + issuedAt },
  })
  await post("tabs", vote(newer, 1, 200, ["tacos"]))
  const tacos = { choice: ["tacos"], correct: null, note: "" }
  assert.deepEqual((await post("tabs", vote(older, 1, 100, ["pizza"]))).answer, tacos)
  assert.deepEqual((await post("tabs", { id: "lunch", kind: "poll", choice: ["pizza"] })).answer, tacos)
  assert.deepEqual((await post("tabs", vote(older, 2, undefined, ["pizza"]))).answer, tacos)
  // An older page can still make a genuinely later action.
  await post("tabs", vote(older, 3, 300, ["pizza"]))
  await post("tabs", vote(newer, 2, 250, []))
  const stored = (await answersOf("tabs", "ada"))[0]
  assert.deepEqual(stored.first, { choice: ["pizza"], correct: null })
  assert.deepEqual(stored.latest, { choice: ["pizza"], correct: null, note: "" })
  assert.equal(stored.attempts, 6)
  assert.deepEqual((await quizResults("tabs")).get("lunch"), { kind: "poll", counts: { pizza: 1 }, total: 1 })
})

for (const kind of ["question", "poll"]) {
  for (const legacy of [false, true]) {
    test(`a ${legacy ? "previously stored future timestamp" : "future client clock"} cannot pin the latest ${kind} answer across pages`, async () => {
      const now = Date.now()
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(now)
      await quizDoc("clock", { visibility: "public", access: "view" })
      state.who = ada
      const id = kind === "question" ? "capital" : "lunch"
      const before = kind === "question" ? ["lyon"] : ["pizza"]
      const choice = kind === "question" ? ["paris"] : ["tacos"]
      await post("clock", {
        id,
        kind,
        choice: before,
        order: { session: crypto.randomUUID(), sequence: 1, issuedAt: Number.MAX_SAFE_INTEGER },
      })
      if (legacy) {
        // Simulate a row accepted before timestamps were bounded at the server.
        sql
          .prepare("UPDATE drop_answers SET first_issued_at = ?, issued_at = ? WHERE link = 'clock'")
          .run(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)
      } else {
        const stored = sql.prepare("SELECT issued_at FROM drop_answers WHERE link = 'clock'").get()
        assert.ok(stored.issued_at < (now + 1) * 1000, "future timestamps are bounded by server receipt time")
      }
      vi.setSystemTime(now + 10)
      const saved = await post("clock", {
        id,
        kind,
        choice,
        order: { session: crypto.randomUUID(), sequence: 1, issuedAt: (now + 10) * 1000 },
      })
      assert.deepEqual(saved.answer, {
        choice,
        correct: kind === "question" ? true : null,
        ...(kind === "poll" ? { note: "" } : {}),
      })
      const storedAnswer = (await answersOf("clock", "ada"))[0]
      assert.deepEqual(storedAnswer.latest, saved.answer)
      assert.deepEqual(storedAnswer.first.choice, before)
      assert.equal(
        sql.prepare("SELECT issued_at FROM drop_answers WHERE link = 'clock'").get().issued_at,
        (now + 10) * 1000,
      )
    })
  }
}

test("only people who can open the doc answer, and not while it's in the Trash", async () => {
  await quizDoc("mine", { visibility: "private" })
  state.who = ada
  await assert.rejects(post("mine", { id: "lunch", kind: "poll", choice: ["pizza"] }), status(404))
  state.who = who
  sql.prepare("UPDATE drops SET trashed_at = 1, trash_reason = 'deleted' WHERE id = 'mine'").run()
  await assert.rejects(post("mine", { id: "lunch", kind: "poll", choice: ["pizza"] }), status(403))
  insertDrop("page", { kind: "html", filename: "page.html", blob_key: "page.html" })
  await assert.rejects(post("page", { id: "lunch", kind: "poll", choice: ["pizza"] }), status(403))
})

test("the drop's page carries the reader's answers and the results of only the blocks they answered", async () => {
  await quizDoc("quiz", { visibility: "public", access: "view" })
  await recordAnswer("quiz", "ada", { id: "capital", kind: "question", choice: ["lyon"], correct: false })
  await recordAnswer("quiz", "ada", { id: "capital", kind: "question", choice: ["paris"], correct: true })
  await recordAnswer("quiz", "bob", { id: "capital", kind: "question", choice: ["paris"], correct: true })
  await recordAnswer("quiz", "bob", { id: "lunch", kind: "poll", choice: ["pizza"], correct: null })
  await recordAnswer("quiz", "ada", { id: "photosynthesis", kind: "recall", choice: ["knew"], correct: null })

  state.who = ada
  assert.deepEqual((await detail("quiz")).quiz, {
    answers: {
      capital: { choice: ["paris"], correct: true },
      photosynthesis: { choice: ["knew"], correct: null },
    },
    results: { capital: { counts: { lyon: 1, paris: 1 }, total: 2 } },
  })
  state.who = { ...who, userId: "cy", name: "Cy", email: "cy@example.com" }
  assert.deepEqual((await detail("quiz")).quiz, { answers: {}, results: {} }, "signed in, nothing answered yet")
  const plan = planOf(queries.findLast(({ query }) => query.includes("AS people") && query.includes("drop_answers")))
  assert.equal(plan.match(/drop_answers_user_idx \(link=\? AND user_id=\?\)/g)?.length, 2, plan)
  state.who = null
  assert.equal((await detail("quiz")).quiz, undefined, "a guest's answers don't count")
  state.who = { ...ada, actorKind: "agent", actorName: "Claude Code" }
  assert.equal((await detail("quiz")).quiz, undefined, "agents read answers through read_drop")
})

test("reader results restore a missing answers index on first use", async () => {
  await recordAnswer("doc", "ada", { id: "capital", kind: "question", choice: ["lyon"], correct: false })
  sql.exec("DROP INDEX drop_answers_user_idx")
  const results = await quizResults("doc", { answeredBy: "ada" })
  assert.deepEqual(results.get("capital"), { kind: "question", counts: { lyon: 1 }, total: 1 })
})

const NOTE_HTML =
  '<div data-quiz-kind="poll" data-quiz-id="next"><i data-key="streams"></i><i data-key="workers"></i></div>'

test("a table from before notes gets the column on the first read, and its votes read as having none", async () => {
  sql.exec("DROP TABLE IF EXISTS drop_answers")
  sql.exec(
    "CREATE TABLE drop_answers (link text NOT NULL, question text NOT NULL, user_id text NOT NULL, kind text NOT NULL, first_choice text NOT NULL, first_correct integer, choice text NOT NULL, correct integer, attempts integer NOT NULL, created_at integer NOT NULL, updated_at integer NOT NULL, first_session text, first_sequence integer, session text, sequence integer, first_issued_at integer, issued_at integer, PRIMARY KEY(link, question, user_id))",
  )
  sql.exec(`INSERT INTO drop_answers (link, question, user_id, kind, first_choice, choice, attempts, created_at, updated_at)
    VALUES ('doc', 'next', 'ada', 'poll', '["streams"]', '["streams"]', 1, 1, 1)`)
  try {
    assert.deepEqual((await answersOf("doc", "ada"))[0].latest, { choice: ["streams"], correct: null, note: "" })
    assert.ok(sql.prepare("SELECT 1 FROM pragma_table_info('drop_answers') WHERE name = 'note'").get())
  } finally {
    sql.exec("DROP TABLE drop_answers")
    await answersOf("doc", "ada")
  }
})

test("a legacy note keeps its best known timestamp when the vote changes", async () => {
  const vote = { id: "next", kind: "poll", correct: null }
  await recordAnswer("doc", "ada", { ...vote, choice: ["streams"], note: "Legacy" }, 1000)
  sql.exec("ALTER TABLE drop_answers DROP COLUMN note_at")
  try {
    assert.equal((await pollNotes("doc")).get("next")[0].at, 1000)
    await recordAnswer("doc", "ada", { ...vote, choice: ["workers"] }, 2000)
    const [note] = (await pollNotes("doc")).get("next")
    assert.deepEqual(note, { voter: "Someone", choice: ["workers"], note: "Legacy", at: 1000 })
  } finally {
    sql.exec("DROP TABLE drop_answers")
    await answersOf("doc", "ada")
  }
})

test("poll choice and note take the latest action independently", async () => {
  const session = crypto.randomUUID()
  const otherSession = crypto.randomUUID()
  const save = (sequence, choice, note, page = session) =>
    recordAnswer(
      "doc",
      "ada",
      {
        id: "next",
        kind: "poll",
        choice: [choice],
        correct: null,
        note,
        order: { session: page, sequence, issuedAt: 1000 + sequence },
      },
      20_000 + sequence,
    )

  await save(2, "workers")
  assert.deepEqual((await save(1, "streams", "New note")).answer, {
    choice: ["workers"],
    correct: null,
    note: "New note",
  })
  await save(4, "streams", undefined, otherSession)
  assert.deepEqual((await save(3, "workers", "")).answer, { choice: ["streams"], correct: null, note: "" })
  assert.equal((await save(1, "workers", "Delayed", otherSession)).answer.note, "")
  assert.equal((await save(6, "workers", "Newest", otherSession)).answer.note, "Newest")
  assert.equal((await save(5, "streams", "Delayed")).answer.note, "Newest")
  assert.deepEqual((await pollNotes("doc")).get("next"), [
    { voter: "Someone", choice: ["workers"], note: "Newest", at: 20_006 },
  ])
})

test("a voter's note is kept with their vote, comes back only to them, and an edit or an empty note replaces it", async () => {
  await quizDoc("notes", { visibility: "public", access: "view" }, NOTE_HTML)
  const session = crypto.randomUUID()
  let sequence = 0
  const vote = (choice, note) => ({
    id: "next",
    kind: "poll",
    choice,
    ...(note === undefined ? {} : { note }),
    order: { session, sequence: ++sequence },
  })
  state.who = ada
  assert.deepEqual(await post("notes", vote(["streams"], "  Streams would fix my uploads\nand my imports\n")), {
    answer: { choice: ["streams"], correct: null, note: "Streams would fix my uploads\nand my imports" },
    results: { counts: { streams: 1 }, total: 1, voters: { streams: [{ name: "You" }] } },
  })
  assert.deepEqual((await detail("notes")).quiz.answers, {
    next: { choice: ["streams"], correct: null, note: "Streams would fix my uploads\nand my imports" },
  })

  state.who = bob
  await post("notes", vote(["workers"], "Workers"))
  assert.deepEqual((await detail("notes")).quiz, {
    answers: { next: { choice: ["workers"], correct: null, note: "Workers" } },
    results: {
      next: {
        counts: { streams: 1, workers: 1 },
        total: 2,
        voters: { streams: [{ name: "Someone" }], workers: [{ name: "You" }] },
      },
    },
  })
  assert.doesNotMatch(JSON.stringify(await detail("notes")), /uploads/, "nobody else gets Ada's note")

  state.who = ada
  assert.equal((await post("notes", vote(["streams"], "Only uploads"))).answer.note, "Only uploads", "an edit replaces")
  assert.equal((await post("notes", vote(["workers"]))).answer.note, "Only uploads", "a vote without one keeps it")
  assert.deepEqual((await post("notes", { ...vote(["streams"], "Late"), order: { session, sequence: 1 } })).answer, {
    choice: ["workers"],
    correct: null,
    note: "Only uploads",
  })
  assert.equal((await post("notes", vote(["workers"], "   "))).answer.note, "", "an empty note takes it back")
  assert.equal(sql.prepare("SELECT note FROM drop_answers WHERE user_id = 'ada'").get().note, null)

  const longNote = "x".repeat(100_000)
  await post("notes", vote(["workers"], longNote))
  await assert.rejects(post("notes", vote(["workers"], longNote + "x")), status(400), "longer than the cap")
  assert.equal((await answersOf("notes", "ada"))[0].latest.note, longNote)
  await quizDoc("notes-q", { visibility: "public", access: "view" })
  assert.deepEqual((await post("notes-q", { id: "capital", kind: "question", choice: ["paris"], note: "Hi" })).answer, {
    choice: ["paris"],
    correct: true,
  })
  assert.equal(sql.prepare("SELECT note FROM drop_answers WHERE link = 'notes-q'").get().note, null)
})
