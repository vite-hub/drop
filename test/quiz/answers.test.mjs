import assert from "node:assert/strict"
import { H3Event } from "h3"
import { beforeEach, test, vi } from "vite-plus/test"
import { insertDrop, insertVersion, migrate, reset, sql, state, who } from "../cost/harness.mjs"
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
      .slice(-12)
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
      "picked_label",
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
    results: { counts: { tacos: 1 }, total: 1 },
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
  state.who = null
  assert.equal((await detail("quiz")).quiz, undefined, "a guest's answers don't count")
  state.who = { ...ada, actorKind: "agent", actorName: "Claude Code" }
  assert.equal((await detail("quiz")).quiz, undefined, "agents read answers through read_drop")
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
    results: { counts: { streams: 1 }, total: 1 },
  })
  assert.deepEqual((await detail("notes")).quiz.answers, {
    next: { choice: ["streams"], correct: null, note: "Streams would fix my uploads\nand my imports" },
  })

  state.who = bob
  await post("notes", vote(["workers"], "Workers"))
  assert.deepEqual((await detail("notes")).quiz, {
    answers: { next: { choice: ["workers"], correct: null, note: "Workers" } },
    results: { next: { counts: { streams: 1, workers: 1 }, total: 2 } },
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

  await post("notes", vote(["workers"], "x".repeat(2000)))
  await assert.rejects(post("notes", vote(["workers"], "x".repeat(2001))), status(400), "longer than the cap")
  assert.equal((await answersOf("notes", "ada"))[0].latest.note.length, 2000)
  await quizDoc("notes-q", { visibility: "public", access: "view" })
  assert.deepEqual((await post("notes-q", { id: "capital", kind: "question", choice: ["paris"], note: "Hi" })).answer, {
    choice: ["paris"],
    correct: true,
  })
  assert.equal(sql.prepare("SELECT note FROM drop_answers WHERE link = 'notes-q'").get().note, null)
})

test("a queue's tasks take a decision, an undo, and keep their own cap; the doc stops showing tasks it dropped", async () => {
  const { renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")
  const task = (id, options = "") => `:::task{#${id}}\n### Task ${id}\n${options}:::\n`
  const queue = (...tasks) => `::queue\n${tasks.join("\n")}::\n`
  const render = async (name, source) => (await renderMarkdownCached(name, async () => source)).html
  const both = await render("both.md", queue(task("ENG-1", "\n#options\n- Merge\n- Close\n"), task("ENG-2")))
  const one = await render("one.md", queue(task("ENG-2")))
  const blocks = quizBlocks(both)
  assert.deepEqual(blocks.get("ENG-1"), { kind: "task", keys: new Set(["done", "1", "2"]), correct: new Set() })
  assert.deepEqual(blocks.get("ENG-2"), { kind: "task", keys: new Set(["done"]), correct: new Set() })
  const long = await render("long.md", queue(...Array.from({ length: MAX_QUIZ_BLOCKS + 1 }, (_, n) => task(`T-${n}`))))
  assert.equal(quizBlocks(long).get(`T-${MAX_QUIZ_BLOCKS}`)?.kind, "task")
  const longId = "x".repeat(101)
  assert.deepEqual([...quizBlocks(await render("long-id.md", queue(task(longId)))).keys()], [longId.slice(0, 100)])

  await quizDoc("queue", { version: 2, visibility: "public", access: "view" }, one)
  insertVersion("queue", 1)
  await cachedMarkdown(
    "queue-v1.md",
    async () => "# Queue",
    async () => ({ title: "Queue", html: both }),
  )
  state.who = ada
  const decide = (id, choice, note = "") => post("queue", { id, kind: "task", choice, correct: null, note }, 1)
  assert.deepEqual(await decide("ENG-1", ["2"], "after the release"), {
    answer: { choice: ["2"], correct: null, note: "after the release" },
    applied: true,
  })
  assert.deepEqual((await decide("ENG-2", ["done"])).answer, { choice: ["done"], correct: null, note: "" })
  for (const choice of [["3"], ["done", "1"]]) await assert.rejects(decide("ENG-1", choice), status(400))
  await assert.rejects(decide("ENG-2", ["1"]), status(400), "a task without options is only done")
  assert.deepEqual((await decide("ENG-2", [])).answer, { choice: [], correct: null, note: "" }, "Ctrl+Z")

  const earlier = crypto.randomUUID()
  const later = crypto.randomUUID()
  const orderedDecision = (session, issuedAt, choice, sequence = 1) =>
    post("queue", { id: "ENG-2", kind: "task", choice, order: { session, sequence, issuedAt } })
  const done = { choice: ["done"], correct: null, note: "" }
  assert.deepEqual(await orderedDecision(later, 2000, ["done"]), { answer: done, applied: true })
  assert.deepEqual(await orderedDecision(earlier, 1000, []), { answer: done, applied: false })
  assert.deepEqual(await orderedDecision(earlier, 1500, ["done"], 2), { answer: done, applied: false })

  assert.deepEqual(Object.keys((await detail("queue", 1)).quiz.answers).sort(), ["ENG-1", "ENG-2"])
  assert.deepEqual(Object.keys((await detail("queue")).quiz.answers), ["ENG-2"], "ENG-1 left the doc")
  assert.equal((await quizResults("queue")).size, 0, "a decision isn't a vote")

  const poll = (id) => ({ id, kind: "poll", choice: ["a"], correct: null })
  for (let n = 0; n < MAX_QUIZ_BLOCKS; n++) assert.ok(await recordAnswer("doc", "ada", poll(`q${n}`)))
  assert.ok(await recordAnswer("doc", "ada", { id: "ENG-9", kind: "task", choice: ["done"], correct: null, note: "" }))
  assert.equal(await recordAnswer("doc", "ada", poll("one-more")), false, "tasks don't free room for polls")
})

test("publishing a queue needs a short, unique #id on each task, and a task renders all its Markdown", async () => {
  const { lintMarkdown, renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")
  const problems = async (source) =>
    (await lintMarkdown(source)).filter(({ rule }) => rule === "drop/task-id").map(({ line }) => line)
  const fenced = "```md\n::queue\n:::task\n### Shown as code\n:::\n::\n```\n\n"
  const source = `${fenced}::queue\n:::task{#a}\n### A\n:::\n\n:::task\n### B\n:::\n\n:::task{#a}\n### C\n:::\n\n:::task{#${"x".repeat(101)}}\n### D\n:::\n::\n`
  assert.deepEqual(await problems(source), [14, 18, 22])
  assert.deepEqual(await problems(`::queue\n:::task{#a}\n### A\n:::\n::\n`), [])
  assert.deepEqual(await problems(`---\ntitle: Queue\n---\n\n${source}`), [18, 22, 26])
  assert.deepEqual(await problems(`::queue\n:::task{#ENG-221}\n### A\n:::\n::\n\n:task[Second]{#ENG-221}\n`), [7])
  assert.deepEqual(await problems(`::queue\n:::task\n### A\n:::\n::\n\n$$\nx`), [2])
  assert.deepEqual(
    await problems("---\r\ntitle: Queue\r\n---\r\n\r\n::queue\r\n:::task\r\n### A\r\n:::\r\n::\r\n"),
    [6],
  )
  assert.deepEqual(
    await problems(`::queue\n:::task{#a}\n### A\n\n#options\nExample: :task[Not shown]\n\n- Yes\n- No\n:::\n::\n`),
    [],
  )
  assert.deepEqual(await problems(`::queue\n:::task\n### A\n:::\n::\n\n- one\n-`), [2])
  const formula =
    "$$\n\\begin{gathered}\n::task::State \\to \\mathrm{done} \\\\\n::\n\\mathrm{job}::State \\to \\mathrm{idle}\n\\end{gathered}\n$$\n"
  assert.deepEqual(await lintMarkdown(formula), [])
  const broken = await lintMarkdown(`---\ntitle: [\n---\n\n::queue\n:::task\n### A\n:::\n::\n`)
  assert.deepEqual(
    broken.map(({ rule }) => rule),
    ["comark/invalid-frontmatter"],
  )

  const { html } = await renderMarkdownCached(
    "slots.md",
    async () =>
      `::queue\n:::task{#a href="https://example.com/a"}\n#default\n### [The proposal](https://example.com/proposal)\nBody\n\n#context\nWhy\n:::\n::\n`,
  )
  assert.doesNotMatch(html, /drop-task-link/)
  assert.match(html, /href="https:\/\/example.com\/proposal"/)
  assert.match(html, /Body/)
  assert.match(html, /<a href="https:\/\/example.com\/a" class="drop-task-source">a<\/a>/)
})
