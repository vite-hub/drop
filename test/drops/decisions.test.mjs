import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { beforeEach, test } from "vite-plus/test"
import { H3Event } from "vite-hub/server"
import { mcpClient } from "../mcp/client.mjs"
import { event, sql, state, migrate, reset, insertDrop, who, queries } from "../cost/harness.mjs"
const { default: publish } = await import("../../server/mcp/tools/publish.ts")
const { default: readDrop } = await import("../../server/mcp/tools/read_drop.ts")
const { default: pick } = await import("../../server/api/drops/[id]/decision.put.ts")
const { default: unpick } = await import("../../server/api/drops/[id]/decision.delete.ts")
const { default: editAnswer } = await import("../../server/api/drops/[id]/decision/[messageId].patch.ts")
const { default: resolveThread } = await import("../../server/api/drops/[id]/decision-thread.patch.ts")
const { default: reply } = await import("../../server/mcp/tools/reply.ts")
const { default: boardGet } = await import("../../server/api/drops/[id]/board/index.get.ts")
const { default: folderCommentsGet } = await import("../../server/api/drops/[id]/folder-comments.get.ts")
const { default: folderDecisionsGet } = await import("../../server/api/drops/[id]/folder-decisions.get.ts")
const { default: listGet } = await import("../../server/api/drops/index.get.ts")
const { dropDetail, findDrop, findDropAt } = await import("../../server/utils/drops.ts")
const { parseFrameMessage } = await import("../../shared/frame-messages.ts")
const { optimisticAnswer, standingPick, toggleOption, writeAnswer } = await import("../../app/utils/decision-answer.ts")
const { questionSeal, tally } = await import("../../shared/poll-results.ts")
const { addThread } = await import("../../server/utils/comments.ts")
const { writeBoard } = await import("../../server/utils/boards.ts")
const { updateDrop } = await import("../../server/utils/drop-update.ts")

migrate()
const mate = { ...who, userId: "mate", name: "Mate", email: "mate@example.com", actorName: "Mate" }
beforeEach(() => {
  reset()
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com')").run()
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
})

const rpc = mcpClient([publish, readDrop, reply])
async function call(tool, input) {
  const body = await rpc(tool, input)
  if (body.error) return { isError: true, message: body.error.message }
  return body.result.isError
    ? { isError: true, message: body.result.content.map((b) => b.text).join(" ") }
    : body.result
}

const poll = (id, question, options, props = "") =>
  `::poll{#${id}${props}}\n${question}\n\n${options.map((option) => `- [ ] ${option}`).join("\n")}\n::`
const decision = poll("layout", "Which layout?", ["Tabs\n  > One page", "Sidebar"])
const stored = {
  id: "layout",
  question: "Which layout?",
  options: [{ title: "Tabs", detail: "One page" }, { title: "Sidebar" }],
}
const doc = (extra = {}) => ({ markdown: "# Plan\n\nOne", note: "First", lifetime: "review", ...extra })

function put(id, person, body, query = "", headers = {}) {
  state.who = person
  const request = new H3Event(
    new Request(`https://drop.example/api/drops/${id}/decision${query}`, {
      method: "PUT",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  )
  request.context.params = { id }
  request.context.log = { set() {}, error() {}, warn() {} }
  return pick(request)
}
function del(id, person, query = "", headers = {}) {
  state.who = person
  const request = event(`/api/drops/${id}/decision${query}`, "DELETE")
  for (const [name, value] of Object.entries(headers)) request.req.headers.set(name, value)
  request.context.params = { id }
  return unpick(request)
}

test("a decision publishes on any kind, each version declares its own, and a bad one is refused", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  assert.deepEqual(JSON.parse(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(made.id).decisions), [stored])
  const app = (
    await call(publish, {
      files: { "index.html": "<h1>x</h1>" },
      note: "app",
      lifetime: "review",
      decisions: decision,
    })
  ).structuredContent
  assert.ok(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(app.id).decisions)
  const site = (
    await call(publish, {
      site: { url: "https://pr1.example.com" },
      note: "s",
      lifetime: "temporary",
      decisions: decision,
    })
  ).structuredContent
  assert.ok(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(site.id).decisions)
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nTwo" }))
  assert.equal(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(made.id).decisions, null)
  for (const [bad, message] of [
    ["", /decisions/],
    [[stored], /decisions/],
    [Array.from({ length: 11 }, (_, i) => poll(`q${i}`, "q", ["a", "b"])).join("\n\n"), /10 at most/],
    [poll("q", "q", ["only"]), /2 to 6/],
    [
      poll(
        "q",
        "q",
        Array.from({ length: 7 }, (_, i) => `o${i}`),
      ),
      /2 to 6/,
    ],
    [poll("q", "x".repeat(161), ["a", "b"]), /keep it to 160/],
    [poll("q", "q", ["a", `b\n  > ${"x".repeat(401)}`]), /keep it to 400/],
    ["::poll\nq\n\n- [ ] a\n- [ ] b\n::", /#id/],
    [`${poll("q", "q", ["a", "b"])}\n\n${poll("q", "r", ["a", "b"])}`, /Two polls use #q/],
    [poll("q", "q", ["a", "b"], ' closes="2027-01-01"'), /takes #id, multiple/],
    ["::question{#q}\nq\n\n- [x] a\n- [ ] b\n::", /ask it as a ::poll/],
    [`Context first\n\n${decision}`, /::poll blocks only/],
    ["::poll{#q}\nq\n\n- [x] a\n- [ ] b\n::", /Mark no option/],
    [poll("q", "", ["a", "b"]), /no question/],
    ["::poll{#q}\nq\n\n- [ ] a\n- b\n::", /without a checkbox/],
    ["::poll{#q}\nq\n\n- [ ] a\n  - nested\n- [ ] b\n::", /list inside it/],
    [poll("q", "q", ["a", "b"], ' multiple="maybe"'), /multiple="maybe"/],
  ]) {
    const result = await call(publish, doc({ decisions: bad }))
    assert.equal(result.isError, true, String(bad))
    assert.match(result.message, message)
  }
})

test("a doc's top-level ::poll blocks are its questions: polls at the end leave the page, one mid-doc leaves a button", async () => {
  const markdown = [
    "# Plan\n\nIntro",
    poll("layout", "Which layout?", ["Tabs", "Sidebar"]),
    poll("accent", "Which accent?", ["Blue", "Amber"]),
    "## Later\n\nMore",
    "## Notes\n\nNotes",
    "## Platforms\n\nWeb first",
    ":::tip\n::::poll{#inner}\nA vote?\n\n- [ ] Yes\n- [ ] No\n::::\n:::",
    poll("ship", "Where first?", ["Web", "iOS"], " multiple"),
  ].join("\n\n")
  const made = (await call(publish, doc({ markdown }))).structuredContent
  const saved = JSON.parse(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(made.id).decisions)
  assert.deepEqual(
    saved.map(({ id, multiple }) => [id, multiple]),
    [
      ["layout", undefined],
      ["accent", undefined],
      ["ship", true],
    ],
  )
  const { html, decisions } = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.equal(decisions.length, 3)
  assert.match(html, /<nav class="drop-questions" aria-label="Questions">/)
  for (const [at, id] of ["layout", "accent"].entries()) {
    assert.ok(html.includes('data-question="' + id + '"'))
    assert.ok(html.includes('aria-controls="drop-options-' + at + '"'))
    assert.ok(html.includes('id="drop-options-' + at + '" inert'))
  }
  assert.match(html, /Question 1<\/span><span class="drop-question-text">Which layout\?/)
  assert.match(html, /Question 2<\/span><span class="drop-question-text">Which accent\?/)
  for (const id of ["layout", "accent", "ship"]) assert.doesNotMatch(html, new RegExp(`data-quiz-id="${id}"`))
  assert.doesNotMatch(html, /data-question="ship"/)
  assert.match(html, /data-quiz-id="inner"/)
  assert.match(html, /cto-rail/, "the side outline follows the last poll, which still leaves the page")
  assert.ok(html.indexOf("drop-questions") < html.indexOf("More"))

  // A doc published before its polls were questions keeps them as votes in the page.
  sql.prepare("UPDATE drops SET decisions = NULL WHERE id = ?").run(made.id)
  const old = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.match(old.html, /data-quiz-id="layout"/)
  assert.doesNotMatch(old.html, /drop-questions/)

  const both = await call(publish, doc({ markdown, decisions: decision }))
  assert.equal(both.isError, true)
  assert.match(both.message, /Leave out decisions/)
  const bad = await call(publish, doc({ markdown: `# Plan\n\n${poll("q", "q", ["only"])}` }))
  assert.equal(bad.isError, true)
  assert.match(bad.message, /2 to 6/)
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nNo questions now" }))
  assert.equal(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(made.id).decisions, null)
})

test("publish and the page agree on which polls are questions, past a comment card and inside a <pre>", async () => {
  const markdown = [
    '# Plan\n\n:comment[Intro]{note="Keep it short."}',
    poll("layout", "Which layout?", ["Tabs", "Sidebar"]),
    "## Later\n\nMore",
    `<pre>\n${poll("example", "An example?", ["Yes", "No"])}\n</pre>`,
  ].join("\n\n")
  const made = (await call(publish, doc({ markdown }))).structuredContent
  const saved = JSON.parse(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(made.id).decisions)
  assert.deepEqual(
    saved.map(({ id }) => id),
    ["layout"],
  )
  const { html } = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.match(
    html,
    /<button type="button" data-question="layout"[^>]*><span class="drop-question-n">Question 1<\/span><span class="drop-question-text">Which layout\?<\/span>/,
  )
  assert.doesNotMatch(html, /data-quiz-id="layout"/)
})

test("an older version keeps the questions it was published with, and none of them turns back into a vote", async () => {
  const markdown = ["# Plan\n\nIntro", poll("layout", "Which layout?", ["Tabs", "Sidebar"]), "## Later\n\nMore"].join(
    "\n\n",
  )
  const made = (await call(publish, doc({ markdown }))).structuredContent
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nNo questions now" }))
  await call(publish, doc({ previous: made.id, markdown }))
  const first = await findDropAt(made.id, 1)
  assert.deepEqual(
    first.decisions.map(({ id }) => id),
    ["layout"],
  )
  const { html } = await dropDetail(first, who, "https://drop.example")
  assert.doesNotMatch(html, /data-quiz-id="layout"/)
  assert.doesNotMatch(html, /drop-questions/)
  assert.equal((await findDropAt(made.id, 2)).decisions, null)
})

test("a ::poll reads as comark-ui reads it: {recommended} on a loose option, and flags written false", async () => {
  const markdown = [
    '::poll{#layout multiple="false"}',
    "Which layout?",
    "",
    "- [ ] Tabs",
    "",
    "- [ ] Rows {recommended}",
    "  > Scans fastest.",
    '- [ ] Cards {recommended="false"}',
    '- [ ] Grid {recommended="Ana\'s pick"}',
    "::",
    "",
    '::poll{#ship multiple note="false"}',
    "Where first?",
    "",
    "- [ ] Web",
    "- [ ] iOS",
    "::",
  ].join("\n")
  const made = (await call(publish, doc({ decisions: markdown }))).structuredContent
  assert.deepEqual(JSON.parse(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(made.id).decisions), [
    {
      id: "layout",
      question: "Which layout?",
      options: [
        { title: "Rows", detail: "Scans fastest.", recommended: "Recommended" },
        { title: "Grid", recommended: "Ana's pick" },
        { title: "Tabs" },
        { title: "Cards" },
      ],
    },
    { id: "ship", question: "Where first?", options: [{ title: "Web" }, { title: "iOS" }], multiple: true },
  ])
})

test("an option cut short and repeated in full under it shows once, in full; a reply-length option fits", async () => {
  const reply =
    `Thanks! Just saw it, iOS, Watch and web and open source is a lot of work. ${"Mine is very personal. ".repeat(9)}`.trim()
  assert.ok(reply.length > 160 && reply.length <= 300)
  const clipped = `${reply.slice(0, 120)}…`
  const midWord = `${reply.slice(0, 122)}...`
  assert.match(midWord, /Mi\.\.\.$/)
  const noSpace = "先確認測試結果…"
  const fullNoSpace = "先確認測試結果是否正確，再發佈更新。"
  const made = (
    await call(
      publish,
      doc({
        decisions: poll("reply", "What goes out?", [
          `${clipped} {full-title}\n  > ${reply}`,
          `${midWord} {full-title recommended}\n  > ${reply}`,
          `${noSpace} {full-title}\n  > ${fullNoSpace}`,
          `Like only\n  > Like only`,
          `Skip\n  > Nothing goes out`,
          "x".repeat(300),
        ]),
      }),
    )
  ).structuredContent
  assert.deepEqual(
    JSON.parse(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(made.id).decisions)[0].options,
    [
      { title: reply, sourceTitle: midWord, recommended: "Recommended" },
      { title: reply, sourceTitle: clipped },
      { title: fullNoSpace, sourceTitle: noSpace },
      { title: "Like only" },
      { title: "Skip", detail: "Nothing goes out" },
      { title: "x".repeat(300) },
    ],
  )
  const long = await call(publish, doc({ decisions: poll("q", "q", ["a", "x".repeat(301)]) }))
  assert.match(long.message, /keep it to 300/)
})

test("full-title requires a continuation within the title limit", async () => {
  for (const option of [
    "Ship {full-title}\n  > Ship tomorrow.",
    "Ship… {full-title}",
    "Ship… {full-title}\n  > Wait",
  ]) {
    const result = await call(publish, doc({ decisions: poll("q", "q", [option, "Skip"]) }))
    assert.match(result.message, /put its full text on the > line/)
  }
  const tooLong = `Ship… {full-title}\n  > Ship ${"x".repeat(296)}`
  const result = await call(publish, doc({ decisions: poll("q", "q", [tooLong, "Skip"]) }))
  assert.match(result.message, /301 characters; keep it to 300/)
})

test("an ellipsis keeps a separate rationale and a detail too long to become a title", async () => {
  const rationale = "Waiting until Friday gives QA time."
  const sharedPrefix = "Keep it localized to the EU until legal signs off."
  const long = `Ship it ${"x".repeat(392)}`
  const made = await call(
    publish,
    doc({
      decisions: poll("ship", "When?", [
        `Wait...\n  > ${rationale}`,
        `Keep it local…\n  > ${sharedPrefix}`,
        `Ship it…\n  > ${long}`,
      ]),
    }),
  )
  assert.ok(made.structuredContent, made.message)
  const detail = await dropDetail(await findDrop(made.structuredContent.id), who, "https://drop.example")
  assert.deepEqual(detail.decisions[0].options, [
    { title: "Wait...", detail: rationale },
    { title: "Keep it local…", detail: sharedPrefix },
    { title: "Ship it…", detail: long },
  ])
})

test("a tally names who picked each option, with their picture when they have one", () => {
  const choices = [{ option: 0, title: "Tabs" }]
  const decision = { id: "layout", question: "Which layout?", options: [{ title: "Tabs" }, { title: "Sidebar" }] }
  const votes = [
    {
      id: "layout",
      choices,
      question: "Which layout?",
      version: 1,
      at: 1,
      by: "Mate",
      image: "https://example.com/m.png",
    },
    { id: "layout", choices, question: "Which layout?", version: 1, at: 2, by: "Ana", mine: true },
    {
      id: "layout",
      choices: [{ option: 1, title: "Sidebar" }],
      question: "Which layout?",
      version: 1,
      at: 3,
      by: null,
    },
  ]
  assert.deepEqual(tally(decision, votes, 1).voters, [
    [{ name: "Mate", image: "https://example.com/m.png" }, { name: "You" }],
    [{ name: "Someone" }],
  ])
})

test("republishing an expanded option preserves legacy and new votes even when two labels look alike", async () => {
  const title = "Thanks for sharing..."
  const full = "Thanks for sharing the details."
  const legacy = poll("reply", "What goes out?", [`${title}\n  > ${full}`, full])
  const markdown = poll("reply", "What goes out?", [`${title} {full-title}\n  > ${full}`, full])
  const made = (await call(publish, doc({ decisions: legacy }))).structuredContent
  assert.deepEqual((await put(made.id, who, { question: "reply", options: [0] })).choices, [{ option: 0, title }])
  await call(publish, doc({ previous: made.id, decisions: markdown }))
  const current = async () => {
    const detail = await dropDetail(await findDrop(made.id), who, "https://drop.example")
    return tally(detail.decisions[0], detail.decisions[0].votes, detail.version)
  }
  assert.deepEqual((await current()).voters, [[{ name: "You" }], []])
  assert.equal((await put(made.id, who, { question: "reply", options: [0] })).choices[0].title, full)
  await call(publish, doc({ previous: made.id, decisions: markdown }))
  assert.deepEqual((await current()).voters, [[{ name: "You" }], []])

  const changed = poll("reply", "What goes out?", [`${title} {full-title}\n  > Thanks for sharing nothing.`, full])
  const republished = await call(publish, doc({ previous: made.id, decisions: changed }))
  assert.ok(republished.structuredContent, republished.message)
  assert.deepEqual(await current(), { voters: [[], []], total: 1, ownWords: 0 })
})

test("a person picks, changes and clears; the pick follows the drop's versions", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  const first = await put(made.id, who, { question: "layout", options: [1] }, "?v=1&question=layout")
  assert.deepEqual([first.choices, first.version, first.by], [[{ option: 1, title: "Sidebar" }], 1, "Owner"])
  assert.deepEqual((await put(made.id, who, { question: "layout", options: [0] })).choices, [
    { option: 0, title: "Tabs" },
  ])
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_picks").get().n, 1)
  const detail = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.deepEqual(
    detail.decisions[0].pick && [detail.decisions[0].pick.choices[0].option, detail.decisions[0].pick.by],
    [0, "Owner"],
  )
  assert.equal(detail.decisions[0].question, "Which layout?")
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nTwo", decisions: decision }))
  await assert.rejects(put(made.id, who, { question: "layout", options: [1] }, "?v=1&question=layout"), { status: 409 })
  assert.equal((await dropDetail(await findDrop(made.id), who, "https://drop.example")).decisions[0].pick.version, 1)
  await assert.rejects(del(made.id, who, "?v=1&question=layout"), { status: 409 })
  await assert.rejects(del(made.id, who), { status: 400 })
  // Clearing at the new revision leaves the older revision's pick alone, and the version is required.
  assert.equal((await del(made.id, who, "?v=2&question=layout")).ok, true)
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_picks").get().n, 1)
  await put(made.id, who, { question: "layout", options: [0] }, "?v=2&question=layout")
  assert.equal((await del(made.id, who, "?v=2&question=layout")).ok, true)
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_picks").get().n, 0)
})

test("each person answers for themselves and sees the others' answers once they have; the owner sees them all", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  sql.prepare("UPDATE drops SET share = 'public' WHERE id = ?").run(made.id)
  const own = await put(made.id, who, { question: "layout", options: [0], text: "Tabs, with a footer", message: true })
  assert.equal(own.mine, true)
  const seen = async (person) =>
    (await dropDetail(await findDrop(made.id), person, "https://drop.example")).decisions[0]
  const before = await seen(mate)
  assert.deepEqual([before.pick, before.votes, before.thread], [null, undefined, []])
  // Who answered shows from the start, without what they answered. Someone signed out sees neither.
  assert.deepEqual(before.voters, [{ name: "Owner" }])
  assert.equal((await seen(null)).voters, undefined)
  // Words alone are an answer, and answering shows the others' answers and the thread.
  const words = await put(made.id, mate, { question: "layout", options: [], text: "A rail" })
  assert.deepEqual([words.mine, words.by, words.votes.length], [true, "Mate", 2])
  assert.ok(words.thread.some((message) => message.body === "Tabs, with a footer"))
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_picks").get().n, 2)
  const after = await seen(mate)
  assert.equal(after.voters, undefined)
  assert.deepEqual(
    [after.pick.text, after.votes.map((vote) => [vote.by, Boolean(vote.mine)]).sort()],
    [
      "A rail",
      [
        ["Mate", true],
        ["Owner", false],
      ],
    ],
  )
  const owner = await seen(who)
  assert.deepEqual([owner.pick.choices[0].option, owner.votes.length], [0, 2])
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const text = (await call(readDrop, { id: made.id })).content[0].text
  assert.match(text, /Each person answers for themselves\. 2 answered: 1\. Tabs: 1; own words only: 1\./)
  assert.match(text, /- Your user: 1\. Tabs, with the comment: "Tabs, with a footer" \(v1, /)
  assert.match(text, /- Mate: in their own words: "A rail" \(v1, /)
  // Clearing takes away only that person's answer, and hides the others' again.
  const cleared = await del(made.id, mate, "?v=1&question=layout")
  assert.deepEqual([cleared.ok, cleared.votes], [true, undefined])
  assert.deepEqual(
    sql
      .prepare("SELECT voter FROM drop_picks")
      .all()
      .map((row) => row.voter),
    [who.userId],
  )
  assert.equal((await seen(mate)).votes, undefined)
  state.who = { ...mate, actorKind: "agent", actorName: "Claude Code" }
  assert.match(
    (await call(readDrop, { id: made.id })).content[0].text,
    /Others' answers show once your user answers it\./,
  )
})

test("a decide poll keeps one shared answer that anyone may change", async () => {
  const shared = poll("layout", "Which layout?", ["Tabs", "Sidebar"], " decide")
  const made = (await call(publish, doc({ decisions: shared }))).structuredContent
  assert.equal(
    JSON.parse(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(made.id).decisions)[0].decide,
    true,
  )
  sql.prepare("UPDATE drops SET share = 'public' WHERE id = ?").run(made.id)
  assert.equal((await put(made.id, who, { question: "layout", options: [0] })).mine, undefined)
  const before = (await dropDetail(await findDrop(made.id), mate, "https://drop.example")).decisions[0]
  assert.deepEqual([before.pick.choices[0].title, before.votes], ["Tabs", undefined])
  await put(made.id, mate, { question: "layout", options: [1] })
  assert.deepEqual(
    sql
      .prepare("SELECT voter, user_id AS user FROM drop_picks")
      .all()
      .map((row) => ({ ...row })),
    [{ voter: "", user: "mate" }],
  )
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  assert.match(
    (await call(readDrop, { id: made.id })).content[0].text,
    /One shared answer \(decide\)\. Answered: 2\. Sidebar \(v1, by Mate, /,
  )
  // A doc's own top-level poll takes decide without a lint warning; a nested poll isn't a question, so it still warns.
  const nested = ":::tip\n::::poll{#tip decide}\nA vote?\n\n- [ ] Yes\n- [ ] No\n::::\n:::"
  const body = (await call(publish, doc({ markdown: `# Plan\n\n${shared}\n\n${nested}` }))).structuredContent
  assert.equal(body.warnings.length, 1)
  assert.match(body.warnings[0], /^11:1 comark\/quiz\/unknown-prop .*`decide` isn't a prop/)
  const bad = await call(
    publish,
    doc({ decisions: poll("layout", "Which layout?", ["Tabs", "Sidebar"], ' decide="yes"') }),
  )
  assert.equal(bad.isError, true)
  assert.match(bad.message, /Write decide for one shared answer, or leave it out/)
})

test("a pick keeps the question and option it answered when a later version reorders the options", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  await put(made.id, who, { question: "layout", options: [1] })
  const reordered = poll("layout", "Which nav?", ["Sidebar", "Tabs", "Rail"])
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nTwo", decisions: reordered }))
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const result = await call(readDrop, { id: made.id })
  const {
    decisions: [read],
  } = result.structuredContent
  assert.deepEqual([read.pick.choices[0].title, read.pick.question], ["Sidebar", "Which layout?"])
  assert.match(result.content[0].text, /1 answered: 1\. Sidebar: 1\./)
  const removed = poll("layout", "Which nav?", ["Tabs", "Rail"])
  await call(publish, doc({ previous: made.id, decisions: removed }))
  const missing = await call(readDrop, { id: made.id })
  assert.match(missing.content[0].text, /1 answered\.\n- Your user: 2\. Sidebar/)
  const current = missing.structuredContent.decisions[0]
  assert.deepEqual(tally(current, current.votes, 3), { voters: [[], []], total: 1, ownWords: 0 })
})

test("switching modes keeps the same id's personal and shared answers and threads separate", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  sql.prepare("UPDATE drops SET share = 'public' WHERE id = ?").run(made.id)
  const past = await put(made.id, who, { question: "layout", options: [0], text: "Personal", message: true })
  const seen = async (person) =>
    (await dropDetail(await findDrop(made.id), person, "https://drop.example")).decisions[0]
  const shared = poll("layout", "Which layout?", ["Tabs", "Sidebar"], " decide")
  state.who = agent
  await call(publish, doc({ previous: made.id, decisions: shared }))
  const switched = await seen(mate)
  assert.deepEqual([switched.pick, switched.thread], [null, []])
  const answer = await put(made.id, mate, { question: "layout", options: [1], text: "Shared", message: true })
  assert.equal((await seen(who)).pick.text, "Shared")
  await patch(made.id, answer.message.id, mate, "Edited shared")
  assert.equal((await seen(who)).pick.text, "Edited shared")
  await assert.rejects(patch(made.id, past.message.id, who, "Wrong mode"), { status: 409 })
  await del(made.id, mate, "?v=2&question=layout")
  assert.equal((await seen(who)).pick, null)
  await put(made.id, mate, { question: "layout", options: [1], text: "Shared again", message: true })
  state.who = agent
  await call(publish, doc({ previous: made.id, decisions: decision }))
  const owner = await seen(who)
  assert.deepEqual(
    owner.votes.map((vote) => vote.text),
    ["Personal"],
  )
  assert.deepEqual(
    owner.thread.map((message) => message.body),
    ["Personal"],
  )
  const personal = await seen(mate)
  assert.deepEqual([personal.pick, personal.votes, personal.thread], [null, undefined, []])
})

test("a ::poll keeps its answer by id when a later version reorders or rewords the questions", async () => {
  const color = poll("color", "Which colour?", ["Blue\n  > Calmer", "Red {recommended}"], ' note="Another colour?"')
  const made = (await call(publish, doc({ decisions: `${decision}\n\n${color}` }))).structuredContent
  assert.deepEqual(JSON.parse(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(made.id).decisions)[1], {
    id: "color",
    question: "Which colour?",
    options: [
      { title: "Red", recommended: "Recommended" },
      { title: "Blue", detail: "Calmer" },
    ],
    note: "Another colour?",
  })
  await put(made.id, who, { question: "color", options: [0] })
  await call(
    publish,
    doc({ previous: made.id, decisions: `${poll("color", "Which accent?", ["Red", "Blue"])}\n\n${decision}` }),
  )
  const detail = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.deepEqual(
    detail.decisions.map(({ id, pick }) => [id, pick?.choices[0]?.title ?? null, pick?.question ?? null]),
    [
      ["color", "Red", "Which colour?"],
      ["layout", null, null],
    ],
  )
})

test("the checklist shows an answer from an earlier version by the option's title, wherever that option moved", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  await put(made.id, who, { question: "layout", options: [1] })
  const moved = poll("layout", "Which layout now?", ["Grid", "Sidebar", "Tabs"])
  await call(publish, doc({ previous: made.id, decisions: moved }))
  const detail = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.deepEqual(standingPick(detail.decisions[0], detail.version).choices, [{ option: 1, title: "Sidebar" }])
  await call(publish, doc({ previous: made.id, decisions: poll("layout", "Which layout?", ["Tabs", "Grid"]) }))
  const later = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  const gone = standingPick(later.decisions[0], later.version)
  assert.deepEqual(gone.choices, [{ option: -1, title: "Sidebar" }])
  assert.deepEqual(toggleOption(later.decisions[0], gone, 0), { options: [0] })
  const twin = poll("layout", "Which layout?", ["Tabs\n  > Top", "Sidebar\n  > Left", "Sidebar\n  > Right"])
  await call(publish, doc({ previous: made.id, decisions: twin }))
  await put(made.id, who, { question: "layout", options: [2] })
  await call(publish, doc({ previous: made.id, decisions: twin }))
  const twins = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.deepEqual(standingPick(twins.decisions[0], twins.version).choices, [{ option: -1, title: "Sidebar" }])
  assert.deepEqual(tally(twins.decisions[0], twins.decisions[0].votes, twins.version), {
    voters: [[], [], []],
    total: 1,
    ownWords: 0,
  })
})

test("a poll option holds only what the checklist shows, and a nested poll can't take a question's id", async () => {
  const image = await call(
    publish,
    doc({ decisions: poll("layout", "Which layout?", ["Tabs ![comparison](https://example.com/a.png)", "Sidebar"]) }),
  )
  assert.equal(image.isError, true)
  assert.match(image.message, /image .* Put it in the doc outside the poll/)
  const nested = `${poll("layout", "Which layout?", ["Tabs", "Sidebar"])}\n\n:::tip\n::::poll{#layout}\nA vote?\n\n- [ ] Yes\n- [ ] No\n::::\n:::`
  const clash = await call(publish, doc({ markdown: `# Plan\n\n${nested}` }))
  assert.equal(clash.isError, true)
  assert.match(clash.message, /has the same id as .* Give each block its own id/)
})

test("a doc's ::poll with columns is a question of picture cards, single or multiple, and read_drop names each picture", async () => {
  const markdown = [
    "# Photos\n\nIntro",
    poll(
      "cover",
      "Which photo is the cover?",
      ["![A lake at dawn](https://example.com/lake.jpg) The lake", "A text card"],
      " columns=2 decide",
    ),
    poll(
      "album",
      "Which photos go in the album?",
      [
        "![A street market](/f/0b5e1c3a-1d2e-4f3a-8b4c-5d6e7f8a9b0c.jpg) The market\n  > The busiest day.",
        "![A temple roof](https://example.com/roof.jpg) The temple {recommended}",
        "![A boat](https://example.com/boat.jpg) The boat",
      ],
      " multiple columns",
    ),
  ].join("\n\n")
  const made = (await call(publish, doc({ markdown }))).structuredContent
  const saved = JSON.parse(sql.prepare("SELECT decisions FROM drops WHERE id = ?").get(made.id).decisions)
  assert.deepEqual(saved, [
    {
      id: "cover",
      question: "Which photo is the cover?",
      options: [
        { title: "The lake", image: { src: "https://example.com/lake.jpg", alt: "A lake at dawn" } },
        { title: "A text card" },
      ],
      columns: 2,
      decide: true,
    },
    {
      id: "album",
      question: "Which photos go in the album?",
      options: [
        {
          title: "The temple",
          image: { src: "https://example.com/roof.jpg", alt: "A temple roof" },
          recommended: "Recommended",
        },
        {
          title: "The market",
          image: { src: "/f/0b5e1c3a-1d2e-4f3a-8b4c-5d6e7f8a9b0c.jpg", alt: "A street market" },
          detail: "The busiest day.",
        },
        { title: "The boat", image: { src: "https://example.com/boat.jpg", alt: "A boat" } },
      ],
      multiple: true,
      columns: 3,
    },
  ])
  const read = await call(readDrop, { id: made.id })
  assert.match(
    read.content[0].text,
    /#cover: Which photo is the cover\?\n1\. The lake \[picture: A lake at dawn\]\n2\. A text card\nOne shared answer \(decide\)/,
  )
  assert.match(read.content[0].text, /1\. The temple \[picture: A temple roof\] \(Recommended\)/)

  // An answer keeps working by option, as for any poll.
  const answered = await put(made.id, who, { question: "album", options: [0, 2] })
  assert.deepEqual(
    answered.choices.map(({ title }) => title),
    ["The temple", "The boat"],
  )

  for (const [props, options, message] of [
    [" columns=9", ["A", "B"], /columns="9"\. Write a number from 2 to 6/],
    [" columns", ["![x](data:image/png;base64,AAAA) A", "B"], /needs an https or \/f\/ address/],
    [
      " columns",
      ["![x](https://example.com/a.jpg) ![y](https://example.com/b.jpg) A", "B"],
      /Start an option with one image/,
    ],
  ]) {
    const refused = await call(publish, doc({ markdown: `# Photos\n\n${poll("bad", "Which?", options, props)}` }))
    assert.equal(refused.isError, true, props)
    assert.match(refused.message, message)
  }
})

test("only people who can comment pick; no decision, a missing option or the Trash is a 400", async () => {
  const made = (await call(publish, doc({ decisions: decision, share: "private" }))).structuredContent
  await assert.rejects(put(made.id, { ...who, actorKind: "agent" }, { question: "layout", options: [0] }), {
    status: 403,
  })
  await assert.rejects(put(made.id, mate, { question: "layout", options: [0] }), { status: 404 })
  sql.prepare("UPDATE drops SET share = 'public' WHERE id = ?").run(made.id)
  assert.equal((await put(made.id, mate, { question: "layout", options: [1] })).by, "Mate")
  await assert.rejects(put(made.id, who, { question: "layout", options: [2] }), { status: 400 })
  await assert.rejects(put(made.id, who, { question: "layout", options: [-1] }), { status: 400 })
  await assert.rejects(put(made.id, who, { question: "layout", options: ["1"] }), { status: 400 })
  insertDrop("plain")
  await assert.rejects(put("plain", who, { question: "layout", options: [0] }), { status: 400 })
  sql.prepare("UPDATE drops SET trashed_at = ?, trash_reason = 'deleted' WHERE id = ?").run(Date.now(), made.id)
  await assert.rejects(put(made.id, who, { question: "layout", options: [0] }), { status: 400 })
})

test("a single decision takes one option, own words, or an option with a comment; a multiple one takes several and words too", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  await assert.rejects(put(made.id, who, { question: "layout", options: [0, 1] }), { status: 400 })
  await assert.rejects(put(made.id, who, { question: "layout", options: [], text: "  " }), { status: 400 })
  const commented = await put(made.id, who, { question: "layout", options: [0], text: "Tabs, with a footer" })
  assert.deepEqual([commented.choices.map((choice) => choice.option), commented.text], [[0], "Tabs, with a footer"])
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  assert.match(
    (await call(readDrop, { id: made.id })).content[0].text,
    /- Your user: 1\. Tabs, with the comment: "Tabs, with a footer" \(v1/,
  )
  const own = await put(made.id, who, { question: "layout", options: [], text: " Neither, a rail " })
  assert.deepEqual([own.choices, own.text], [[], "Neither, a rail"])
  const many = (
    await call(publish, doc({ decisions: poll("layout", "Which layout?", ["Tabs", "Sidebar"], " multiple") }))
  ).structuredContent
  const both = await put(many.id, who, { question: "layout", options: [1, 0, 1], text: "and a footer" })
  assert.deepEqual([both.choices.map((choice) => choice.option), both.text], [[0, 1], "and a footer"])
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const text = (await call(readDrop, { id: many.id })).content[0].text
  assert.match(text, /#layout: Which layout\? \(more than one option allowed\)/)
  assert.match(text, /- Your user: 1\. Tabs, 2\. Sidebar, with the comment: "and a footer" \(v1/)
})

test("a comment and its images stay through option changes, and stand alone once the option is unpicked", () => {
  const single = { ...stored, multiple: false }
  const pick = { id: "layout", choices: [{ option: 0, title: "Tabs" }], text: "With a footer", images: [{ id: "i1" }] }
  assert.deepEqual(toggleOption(single, pick, 1), { options: [1], text: "With a footer", images: ["i1"] })
  assert.deepEqual(toggleOption(single, pick, 0), { options: [], text: "With a footer", images: ["i1"] })
  assert.deepEqual(writeAnswer(pick, "  Tabs on top ", ["i1"], []), {
    options: [0],
    text: "Tabs on top",
    images: ["i1"],
  })
  assert.equal(writeAnswer({ ...pick, choices: [] }, " ", [], []), null)
})

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
function putImages(id, person, data, names, query = "") {
  state.who = person
  const form = new FormData()
  form.append("data", JSON.stringify(data))
  for (const name of names) form.append("image", new Blob([PNG], { type: "image/png" }), name)
  const request = new H3Event(
    new Request(`https://drop.example/api/drops/${id}/decision${query}`, { method: "PUT", body: form }),
  )
  request.context.params = { id }
  request.context.log = { set() {}, error() {}, warn() {} }
  return pick(request)
}
const imageRows = () =>
  sql
    .prepare("SELECT id FROM drops WHERE kind = 'image' ORDER BY id")
    .all()
    .map((row) => row.id)

test("an answer takes images next to its option, keeps or drops them, and read_drop lists them for read_file", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  const first = await putImages(made.id, who, { question: "layout", options: [1], text: "Like this" }, [
    "a.png",
    "b.png",
  ])
  assert.deepEqual([first.choices.map((choice) => choice.option), first.text], [[1], "Like this"])
  assert.equal(first.images.length, 2)
  assert.match(first.images[0].url, /^\/f\//)
  assert.deepEqual(imageRows(), first.images.map((image) => image.id).sort())

  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const text = (await call(readDrop, { id: made.id })).content[0].text
  assert.match(
    text,
    /- Your user: 2\. Sidebar, with the comment: "Like this", with images, to read with read_file by id: \w+ \(https:\/\/drop\.example\/f\//,
  )

  // Another answer's image can't be claimed, and a fifth image is one too many.
  await assert.rejects(put(made.id, who, { question: "layout", options: [1], images: ["elsewhere"] }), { status: 400 })
  await assert.rejects(
    putImages(made.id, who, { question: "layout", options: [1], images: first.images.map((image) => image.id) }, [
      "c.png",
      "d.png",
      "e.png",
    ]),
    { status: 400 },
  )

  // Keeping one drops the other, and an image alone stands as the answer.
  const [kept, gone] = first.images.map((image) => image.id)
  const second = await put(made.id, who, { question: "layout", options: [], images: [kept] })
  assert.deepEqual([second.choices, second.text, second.images.map((image) => image.id)], [[], undefined, [kept]])
  assert.ok(!imageRows().includes(gone))

  // Clearing the answer deletes its images.
  await del(made.id, who, "?v=1&question=layout")
  assert.deepEqual(imageRows(), [])
})

test("a message's images stay with it in the thread, and an image alone is a message that keeps the answer's words", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  const typed = await putImages(made.id, who, { question: "layout", options: [], text: "Fixes", message: true }, [
    "a.png",
  ])
  assert.deepEqual(
    [typed.text, typed.images, typed.message.body, typed.message.images.length],
    ["Fixes", undefined, "Fixes", 1],
  )
  const alone = await putImages(made.id, who, { question: "layout", options: [], message: true }, ["b.png"])
  assert.deepEqual([alone.text, alone.message.body, alone.message.images.length], ["Fixes", "", 1])
  const thread = await threadOf(made.id)
  assert.deepEqual(
    thread.map((message) => [message.body, message.images.map((image) => image.id)]),
    [
      ["Fixes", [typed.message.images[0].id]],
      ["", [alone.message.images[0].id]],
    ],
  )
  state.who = agent
  assert.match(
    (await call(readDrop, { id: made.id })).content[0].text,
    /- Owner, v1, [^\n]+"Fixes", with images, to read with read_file by id: \w+ \(https:\/\/drop\.example\/f\//,
  )
  state.who = who
  // Emptying a message with images deletes it and them; the answer keeps the last words.
  await patch(made.id, alone.message.id, who, "")
  assert.deepEqual(imageRows(), [typed.message.images[0].id])
  assert.equal((await threadOf(made.id)).length, 1)
})

const sharedDecision = poll("layout", "Which layout?", ["Tabs", "Sidebar"], " decide")

test("an image-only reply does not answer a fresh shared decision", async () => {
  const made = (await call(publish, doc({ decisions: sharedDecision }))).structuredContent
  const posted = await putImages(made.id, who, { question: "layout", options: [], message: true }, ["reply.png"])
  assert.equal(posted.pick, null)
  assert.deepEqual(posted.thread, [posted.message])
  state.who = agent
  const read = await call(readDrop, { id: made.id })
  assert.match(read.content[0].text, /Not answered yet/)
  assert.match(read.content[0].text, new RegExp(posted.message.images[0].id))
})

test("sending or removing an image-only reply does not renew words from before a board edit", async () => {
  const made = (
    await call(publish, {
      board: { items: [] },
      title: "Board",
      note: "First",
      lifetime: "review",
      decisions: sharedDecision,
    })
  ).structuredContent
  await put(made.id, who, { question: "layout", options: [], text: "Old answer" }, "?v=1")
  await writeBoard(await findDrop(made.id), { who, edit: { add: [{ type: "note", id: "new", text: "New" }] } })
  const row = await findDrop(made.id)
  const posted = await putImages(
    made.id,
    who,
    { question: "layout", options: [], message: true },
    ["reply.png"],
    `?v=1&revision=${row.decisionsRevisedAt}`,
  )
  assert.equal(posted.pick.beforeEdit, true)
  assert.equal(posted.pick.text, "Old answer")
  const removed = await patch(made.id, posted.message.id, who, "")
  assert.deepEqual(removed.pick, posted.pick)
  assert.deepEqual(imageRows(), [])
})

test("read_drop tells the agent the decision, the pick, and when the pick is older than the version", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  let text = (await call(readDrop, { id: made.id })).content[0].text
  assert.match(
    text,
    /## Decision\n#layout: Which layout\?\n1\. Tabs - One page\n2\. Sidebar\nEach person answers for themselves\. Nobody has answered yet\./,
  )
  await put(made.id, who, { question: "layout", options: [1] })
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const read = await call(readDrop, { id: made.id })
  assert.match(read.content[0].text, /1 answered: 2\. Sidebar: 1\.\n- Your user: 2\. Sidebar \(v1, /)
  assert.equal(read.structuredContent.decisions[0].pick.choices[0].option, 1)
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nTwo", decisions: decision }))
  text = (await call(readDrop, { id: made.id })).content[0].text
  assert.match(text, /- Your user: 2\. Sidebar \(v1.*older than v2/)
})

test("read_drop preserves answers to removed questions separately from current questions", async () => {
  const removed = poll("footer", "What should go in the footer?", ["Tabs", "Sidebar"], " multiple")
  const made = (await call(publish, doc({ decisions: `${decision}\n\n${removed}` }))).structuredContent
  await put(made.id, who, { question: "footer", options: [1], text: "and contact details" })
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  for (const decisions of [decision, undefined]) {
    await call(publish, doc({ previous: made.id, decisions }))
    const read = await call(readDrop, { id: made.id })
    assert.equal(read.structuredContent.decisions?.length, decisions && 1)
    if (decisions) assert.equal(read.structuredContent.decisions[0].pick, null)
    const [answer] = read.structuredContent.previousDecisionAnswers
    assert.deepEqual(
      [answer.id, answer.question, answer.version, answer.text],
      ["footer", "What should go in the footer?", 1, "and contact details"],
    )
    assert.match(
      read.content[0].text,
      /## Answers to earlier questions\n- #footer .*footer.*2\. Sidebar.*and contact details.*v1/,
    )
  }
})

test("an in-place board edit or link retarget makes the previous answer stale", async () => {
  for (const { source, edit } of [
    {
      source: { board: { items: [] } },
      edit: (row) => writeBoard(row, { who, edit: { add: [{ type: "note", id: "new", text: "Two" }] } }),
    },
    {
      source: { link: { url: "https://first.example/" } },
      edit: (row) => updateDrop(row, who, { url: "https://second.example/" }),
    },
  ]) {
    state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
    const made = (
      await call(publish, { ...source, title: "Plan", note: "First", lifetime: "review", decisions: decision })
    ).structuredContent
    await put(made.id, who, { question: "layout", options: [0] }, "?v=1")
    await edit(await findDrop(made.id))
    const row = await findDrop(made.id)
    assert.equal(row.version, 1)
    assert.ok(row.decisionsRevisedAt)
    await assert.rejects(put(made.id, who, { question: "layout", options: [1] }, "?v=1"), { status: 409 })
    const seen = `&seen=${await questionSeal(stored)}`
    await assert.rejects(put(made.id, who, { question: "layout", options: [1] }, `?v=1&revision=0${seen}`), {
      status: 409,
    })
    await assert.rejects(del(made.id, who, "?v=1&question=layout"), { status: 409 })
    const read = await call(readDrop, { id: made.id })
    assert.equal(read.structuredContent.decisions[0].pick.beforeEdit, true)
    assert.match(read.content[0].text, /answer was made before the content was edited/)
    const current = `?v=1&revision=${row.decisionsRevisedAt}`
    await put(made.id, who, { question: "layout", options: [1] }, current)
    assert.equal((await dropDetail(row, who, "https://drop.example")).decisions[0].pick.beforeEdit, undefined)
    await del(made.id, who, `${current}&question=layout`)
    assert.equal((await dropDetail(row, who, "https://drop.example")).decisions[0].pick, null)
  }
})

test("an answer written on an older version lands when its question still reads the same", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  const seen = `&seen=${await questionSeal(stored)}`
  const thread = async () =>
    (await dropDetail(await findDrop(made.id), who, "https://drop.example")).decisions[0].thread.map((m) => m.body)
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nTwo", decisions: decision }))
  const saved = await put(made.id, who, { question: "layout", options: [1] }, `?v=1${seen}`)
  assert.deepEqual([saved.choices, saved.version], [[{ option: 1, title: "Sidebar" }], 2])
  await put(made.id, who, { question: "layout", options: [1], text: "Why not both?", message: true }, `?v=1${seen}`)
  assert.deepEqual(await thread(), ["Why not both?"])

  // The question changed: a pick is refused and says so, a message still reaches the thread and moves no pick.
  const reworded = poll("layout", "Which layout?", ["Sidebar", "Drawer"])
  await call(publish, doc({ previous: made.id, markdown: "# Plan\n\nThree", decisions: reworded }))
  await assert.rejects(put(made.id, who, { question: "layout", options: [0] }, `?v=2${seen}`), {
    status: 409,
    statusText: /question changed/,
  })
  await put(made.id, who, { question: "layout", options: [0], text: "Drawer how?", message: true }, `?v=2${seen}`)
  assert.deepEqual(await thread(), ["Why not both?", "Drawer how?"])
  const row = sql.prepare("SELECT choices, text, version FROM drop_picks").get()
  assert.deepEqual(
    [JSON.parse(row.choices), row.text, row.version],
    [[{ option: 1, title: "Sidebar" }], "Drawer how?", 2],
  )

  // One answer for everyone has another thread, and a question that is gone takes nothing.
  await call(
    publish,
    doc({ previous: made.id, decisions: poll("layout", "Which layout?", ["Sidebar", "Drawer"], " decide") }),
  )
  await assert.rejects(
    put(made.id, who, { question: "layout", options: [], text: "Hi", message: true }, `?v=3${seen}`),
    {
      status: 409,
    },
  )
  await call(publish, doc({ previous: made.id, decisions: poll("other", "Ship it?", ["Yes", "No"]) }))
  await assert.rejects(
    put(made.id, who, { question: "layout", options: [], text: "Hi", message: true }, `?v=4${seen}`),
    {
      status: 409,
      statusText: /no longer asks/,
    },
  )
})

test("a board keeps waiting for a pick on the scene it shows, and takes a message from an older one", async () => {
  const made = (
    await call(publish, {
      board: { items: [] },
      title: "Board",
      note: "First",
      lifetime: "review",
      decisions: decision,
    })
  ).structuredContent
  await writeBoard(await findDrop(made.id), { who, edit: { add: [{ type: "note", id: "new", text: "Two" }] } })
  const seen = `&seen=${await questionSeal(stored)}`
  await assert.rejects(put(made.id, who, { question: "layout", options: [1] }, `?v=1&revision=0${seen}`), {
    status: 409,
  })
  const sent = await put(
    made.id,
    who,
    { question: "layout", options: [], text: "Hm", message: true },
    `?v=1&revision=0${seen}`,
  )
  assert.equal(sent.message.body, "Hm")
})

test("the live board snapshot carries the token needed to answer the scene it displays", async () => {
  const made = (
    await call(publish, {
      board: { items: [] },
      title: "Board",
      note: "First",
      lifetime: "review",
      decisions: decision,
    })
  ).structuredContent
  const load = () => {
    const request = event(`/api/drops/${made.id}/board?v=1`)
    request.context.params = { id: made.id }
    return boardGet(request)
  }
  state.who = who
  const before = await load()
  assert.deepEqual(before.snapshot.elements, [])
  assert.equal(before.decisionRevision, 0)
  await put(made.id, who, { question: "layout", options: [0] }, `?v=1&revision=${before.decisionRevision}`)
  await writeBoard(await findDrop(made.id), { who, edit: { add: [{ type: "note", id: "new", text: "Two" }] } })
  const after = await load()
  assert.equal(after.snapshot.elements[0].id, "new")
  assert.ok(after.decisionRevision > before.decisionRevision)
  await assert.rejects(
    put(made.id, who, { question: "layout", options: [1] }, `?v=1&revision=${before.decisionRevision}`),
    {
      status: 409,
    },
  )
  const saved = await put(made.id, who, { question: "layout", options: [1] }, `?v=1&revision=${after.decisionRevision}`)
  assert.deepEqual(saved.choices, [{ option: 1, title: "Sidebar" }])
})

test("a drop asks several questions, each answered and cleared on its own", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null, title: "Review" })
  const second = poll("color", "Which color?", ["Red", "Blue"], " multiple")
  const made = (await call(publish, doc({ decisions: `${decision}\n\n${second}`, folder: "folder" }))).structuredContent
  await assert.rejects(put(made.id, who, { question: "nope", options: [0] }), { status: 400 })
  await assert.rejects(put(made.id, who, { options: [0] }), { status: 400 })
  assert.deepEqual((await put(made.id, who, { question: "color", options: [0, 1] })).id, "color")
  await put(made.id, who, { question: "layout", options: [], text: "A rail" })
  const detail = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.deepEqual(
    detail.decisions.map(({ question, pick }) => [question, pick.id, pick.choices.length, pick.text ?? null]),
    [
      ["Which layout?", "layout", 0, "A rail"],
      ["Which color?", "color", 2, null],
    ],
  )
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  let text = (await call(readDrop, { id: made.id })).content[0].text
  assert.match(
    text,
    /## Decisions\n### 1\. #layout: Which layout\?\n1\. Tabs - One page\n2\. Sidebar\nEach person answers for themselves\. 1 answered: own words only: 1\.\n- Your user: in their own words: "A rail"/,
  )
  assert.match(
    text,
    /### 2\. #color: Which color\? \(more than one option allowed\)\n1\. Red\n2\. Blue\nEach person answers for themselves\. 1 answered: 1\. Red: 1; 2\. Blue: 1\.\n- Your user: 1\. Red, 2\. Blue/,
  )
  text = (await call(readDrop, { id: "folder" })).content[0].text
  assert.match(
    text,
    /; answered in their own words: "A rail" for "Which layout\?" \(v1, by Owner\); answered 1\. Red, 2\. Blue for "Which color\?"/,
  )
  assert.equal((await del(made.id, who, "?v=1&question=color")).ok, true)
  assert.deepEqual(
    sql
      .prepare("SELECT question_id AS id FROM drop_picks WHERE drop_id = ?")
      .all(made.id)
      .map((row) => row.id),
    ["layout"],
  )
})

test("a folder listing shows each item's pick next to the approval text", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null, title: "Review" })
  const made = (await call(publish, doc({ decisions: decision, folder: "folder" }))).structuredContent
  await put(made.id, who, { question: "layout", options: [0] })
  state.who = { ...who, actorKind: "agent", actorName: "Claude Code" }
  const text = (await call(readDrop, { id: "folder" })).content[0].text
  assert.match(text, /; answered 1\. Tabs for "Which layout\?" \(v1, by Owner\)/)
})

test("folder-decisions says where each task stands: its open question, else its latest answer", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null, title: "Review" })
  insertDrop("app", { kind: "app", parent_id: "folder", blob_key: null })
  const ask = async (title) =>
    (await call(publish, doc({ markdown: `# ${title}`, decisions: decision, folder: "folder" }))).structuredContent.id
  const first = await ask("First")
  const second = await ask("Second")
  const waitingId = await ask("Waiting")
  insertDrop("again", {
    kind: "link",
    blob_key: null,
    parent_id: "folder",
    site_url: `https://drop.example/drops/${first}`,
  })
  await put(first, who, { question: "layout", options: [0] })
  await put(first, who, { question: "layout", options: [1] })
  await put(second, who, { question: "layout", options: [], text: "With a rail" })
  state.who = who
  const request = event("/api/drops/folder/folder-decisions")
  request.context.params = { id: "folder" }
  queries.length = 0
  const { rows } = await folderDecisionsGet(request)
  assert.ok(!queries.some(({ query }) => /from "drop_files"/i.test(query)))
  const shown = (id) =>
    rows[id] && {
      version: rows[id].version,
      asking: rows[id].asking,
      open: rows[id].open,
      pick: rows[id].pick && [rows[id].pick.choices.map((choice) => choice.title), rows[id].pick.text],
    }
  assert.deepEqual(shown(first), { version: 1, asking: undefined, open: undefined, pick: [["Sidebar"], undefined] })
  assert.deepEqual(shown("again"), shown(first))
  assert.deepEqual(shown(second), { version: 1, asking: undefined, open: undefined, pick: [[], "With a rail"] })
  assert.deepEqual(shown(waitingId), { version: 1, asking: "Which layout?", open: 1, pick: undefined })
  sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'folder'").run()
  state.who = mate
  const privateRequest = event("/api/drops/folder/folder-decisions")
  privateRequest.context.params = { id: "folder" }
  await assert.rejects(folderDecisionsGet(privateRequest), { status: 404 })
})

test("folder rows show the head question only for links that open the head", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null, title: "Review" })
  const { id } = (await call(publish, doc({ decisions: decision }))).structuredContent
  for (const [child, query] of [
    ["pinned", "?v=1"],
    ["latest", ""],
  ]) {
    insertDrop(child, {
      kind: "link",
      blob_key: null,
      parent_id: "folder",
      site_url: `https://drop.example/drops/${id}${query}`,
    })
  }
  const request = event("/api/drops/folder/folder-decisions")
  request.context.params = { id: "folder" }
  assert.equal((await folderDecisionsGet(request)).rows.pinned.asking, "Which layout?")
  const next = await call(publish, doc({ previous: id, decisions: poll("color", "Which color?", ["Red", "Blue"]) }))
  assert.equal(next.structuredContent.version, 2)
  const { rows } = await folderDecisionsGet(request)
  assert.equal(rows.pinned, undefined)
  assert.deepEqual(rows.latest, { version: 2, asking: "Which color?", open: 1 })
})

test("folder decisions resolve more than one statement's worth of answer images", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null, title: "Review" })
  const expected = new Map()
  for (let index = 0; index < 26; index++) {
    const { id } = (await call(publish, doc({ note: `Drop ${index}`, decisions: decision, folder: "folder" })))
      .structuredContent
    const pick = await putImages(id, who, { question: "layout", options: [0] }, ["a.png", "b.png", "c.png", "d.png"])
    expected.set(
      id,
      pick.images.map(({ id }) => id),
    )
  }

  const request = event("/api/drops/folder/folder-decisions")
  request.context.params = { id: "folder" }
  const start = queries.length
  const { rows } = await folderDecisionsGet(request)
  const lookups = queries.slice(start).filter(({ query }) => query.includes('from "comment_attachments"'))
  assert.equal(
    lookups.reduce((total, { params }) => total + params.length, 0),
    104,
  )
  assert.ok(
    lookups.every(({ params }) => params.length <= 100),
    "each lookup fits in a D1 statement",
  )
  assert.deepEqual(
    new Map(Object.entries(rows).map(([id, { pick }]) => [id, pick.images.map(({ id }) => id)])),
    expected,
  )
})

test("folder children carry where a linked drop lives, and folder-comments lists them", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null, title: "Review" })
  insertDrop("app", { kind: "app", parent_id: "folder", blob_key: null })
  insertDrop("elsewhere", { kind: "folder", blob_key: null, title: "Elsewhere" })
  insertDrop("target", { parent_id: "elsewhere", title: "Target", updated_at: 5 })
  insertDrop("own", { parent_id: "folder", title: "Own", updated_at: 4 })
  insertDrop("link", {
    kind: "link",
    blob_key: null,
    parent_id: "folder",
    title: "Link",
    site_url: "https://drop.example/d/target?v=1",
    updated_at: 3,
  })
  const thread = (id, body, author) =>
    addThread(id, {
      fields: {
        kind: "page",
        selector: "body",
        ox: 0,
        oy: 0,
        ow: 0,
        oh: 0,
        quote: null,
        label: null,
        page: null,
        elementX: null,
        elementY: null,
      },
      body,
      author,
    })
  await thread(await findDrop("target"), "On the target", { id: "mate", name: "Mate" })
  await call(publish, doc({ previous: "target", markdown: "# New target content" }))
  assert.equal((await findDrop("target")).version, 2)
  await thread(await findDrop("target"), "On v2 only", { id: "mate", name: "Mate" })
  await thread(await findDrop("own"), "On my own", { id: "owner", name: "Owner" })
  state.who = who
  const request = event("/api/drops?folder=folder")
  const children = await listGet(request)
  const link = children.find((child) => child.id === "link")
  assert.deepEqual(link.where, { id: "elsewhere", title: "Elsewhere" })
  assert.equal(children.find((child) => child.id === "own").where, undefined)
  const folderRequest = event("/api/drops/folder/folder-comments")
  folderRequest.context.params = { id: "folder" }
  queries.length = 0
  const { comments } = await folderCommentsGet(folderRequest)
  assert.ok(!queries.some(({ query }) => /from "drop_files"/i.test(query)))
  assert.deepEqual(
    comments
      .map((comment) => [comment.drop.id, comment.drop.linked ?? false, comment.body, comment.author.name])
      .sort(),
    [
      ["own", false, "On my own", "Owner"],
      ["target", true, "On the target", "Mate"],
    ],
  )
  assert.ok(comments.every((comment) => !comment.resolved))
  assert.equal(comments.find((comment) => comment.drop.id === "target").drop.version, 1)
  sql.prepare("UPDATE drops SET quarantined_at = ? WHERE id = 'own'").run(Date.now())
  state.who = who
  const afterQuarantine = event("/api/drops/folder/folder-comments")
  afterQuarantine.context.params = { id: "folder" }
  assert.deepEqual(
    (await folderCommentsGet(afterQuarantine)).comments.map((comment) => comment.drop.id),
    ["target"],
    "a child the viewer can't open adds no comments",
  )
  sql.prepare("UPDATE drops SET share = 'private' WHERE id = 'folder'").run()
  state.who = mate
  const privateFolderRequest = event("/api/drops/folder/folder-comments")
  privateFolderRequest.context.params = { id: "folder" }
  await assert.rejects(folderCommentsGet(privateFolderRequest), { status: 404 })
})

test("a doc's Question button reaches the viewer with its poll id", () => {
  assert.deepEqual(parseFrameMessage({ __drop: true, type: "question", id: "layout" }), {
    type: "question",
    id: "layout",
  })
  assert.equal(parseFrameMessage({ __drop: true, type: "question", id: 1 }), null)
})

test("a draft's Copy prompt reaches the viewer with its draft id", () => {
  assert.deepEqual(parseFrameMessage({ __drop: true, type: "draft-prompt", id: "d1" }), {
    type: "draft-prompt",
    id: "d1",
  })
  assert.equal(parseFrameMessage({ __drop: true, type: "draft-prompt", id: "d1 in https://evil" }), null)
})

test("a number key from a frame reaches the viewer, up to the ninth option", () => {
  for (const key of ["1", "9"]) assert.equal(parseFrameMessage({ __drop: true, type: "key", key })?.key, key)
  assert.equal(parseFrameMessage({ __drop: true, type: "key", key: "0" }), null)
})

function patch(id, messageId, person, body) {
  state.who = person
  const request = new H3Event(
    new Request(`https://drop.example/api/drops/${id}/decision/${messageId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body }),
    }),
  )
  request.context.params = { id, messageId }
  request.context.log = { set() {}, error() {}, warn() {} }
  return editAnswer(request)
}
const agent = { ...who, actorKind: "agent", actorName: "Claude Code" }
const threadOf = async (id, person = who) =>
  (await dropDetail(await findDrop(id), person, "https://drop.example")).decisions[0].thread

test("each send under a question adds to its thread, the agent replies there, and read_drop lists it in order", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  const first = await put(made.id, who, { question: "layout", options: [1], text: "Tabs hide the map", message: true })
  assert.equal(first.message.body, "Tabs hide the map")
  await put(made.id, who, { question: "layout", options: [1], text: "Sidebar, then", message: true })
  // Picking another option carries the standing words along without sending them again.
  await put(made.id, who, { question: "layout", options: [0], text: "Sidebar, then" })
  state.who = agent
  const replied = await call(reply, { id: made.id, question: "layout", body: "Noted: tabs, with the map pinned." })
  assert.match(replied.content[0].text, /^Replied under #layout\./)
  const thread = await threadOf(made.id)
  assert.deepEqual(
    thread.map((message) => [message.body, message.mine, message.agent?.name ?? message.by]),
    [
      ["Tabs hide the map", true, "Owner"],
      ["Sidebar, then", true, "Owner"],
      ["Noted: tabs, with the map pinned.", false, "Claude"],
    ],
  )
  state.who = agent
  const text = (await call(readDrop, { id: made.id })).content[0].text
  assert.match(
    text,
    /Thread under it, oldest first \(answer with reply and question: "layout" only if someone is waiting on words; add resolve: true once it's settled\):\n- Owner, v1, [^\n]+"Tabs hide the map"\n- Owner, v1, [^\n]+"Sidebar, then"\n- Claude \(agent\), v1, [^\n]+"Noted: tabs, with the map pinned\."/,
  )
  state.who = { ...agent, actorName: "Executor" }
  const session = "claude:thread-1"
  await call(reply, {
    id: made.id,
    question: "layout",
    body: "Pinned it.",
    agent: { harness: "Claude Code", session: { thread: session } },
  })
  assert.deepEqual((await threadOf(made.id)).at(-1).agent, {
    name: "Claude Code",
    image: "/agents/claude.svg",
    via: "Executor",
    thread: session,
  })
  state.who = agent
  assert.match((await call(reply, { id: made.id, body: "Which?" })).message, /one of comment or question/)
  assert.match((await call(reply, { id: made.id, question: "missing", body: "Hm" })).message, /no question #missing/)
})

function settle(id, person, question, resolved, query = "?v=1&revision=0") {
  state.who = person
  const request = new H3Event(
    new Request(`https://drop.example/api/drops/${id}/decision-thread${query}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question, resolved }),
    }),
  )
  request.context.params = { id }
  request.context.log = { set() {}, error() {}, warn() {} }
  return resolveThread(request)
}
const resolutionOf = async (id, person = who) =>
  (await dropDetail(await findDrop(id), person, "https://drop.example")).decisions[0].resolved

test("an answer's thread resolves like a comment's: by reply with resolve, by hand, and reopens", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  sql.prepare("UPDATE drops SET share = 'public' WHERE id = ?").run(made.id)
  await put(made.id, who, { question: "layout", options: [1], text: "Sidebar, but narrow", message: true })
  state.who = agent
  const session = "claude:thread-1"
  const replied = await call(reply, {
    id: made.id,
    question: "layout",
    body: "Made it 240px wide.",
    resolve: true,
    agent: { harness: "Claude Code", session: { thread: session } },
  })
  assert.match(replied.content[0].text, /^Replied under #layout and resolved its thread\./)
  assert.equal(replied.structuredContent.resolved, true)
  assert.equal((await threadOf(made.id)).at(-1).body, "Made it 240px wide.")
  const resolved = await resolutionOf(made.id)
  assert.equal(resolved.by, "Claude Code")
  assert.equal(resolved.agent.thread, session)
  state.who = agent
  assert.match(
    (await call(readDrop, { id: made.id })).content[0].text,
    /Thread under it, resolved by Claude Code [^;]+; nothing to answer unless someone writes again\. Oldest first:/,
  )

  // The person writing again reopens it, as a reply on a resolved comment would need an answer.
  await put(made.id, who, { question: "layout", options: [1], text: "Still too wide", message: true })
  assert.equal(await resolutionOf(made.id), undefined)

  // The owner resolves and reopens it by hand; a voter who wrote in it may too, someone who didn't may not.
  assert.equal((await settle(made.id, who, "layout", true)).resolved.by, "Owner")
  assert.equal((await resolutionOf(made.id)).by, "Owner")
  assert.deepEqual(await settle(made.id, who, "layout", false), { resolved: null })
  assert.equal(await resolutionOf(made.id), undefined)
  await put(made.id, mate, { question: "layout", options: [0] })
  await assert.rejects(settle(made.id, mate, "layout", true), { status: 403 })
  await put(made.id, mate, { question: "layout", options: [0], text: "Tabs for me", message: true })
  assert.equal((await settle(made.id, mate, "layout", true)).resolved.by, "Mate")
  await settle(made.id, who, "layout", true)
  const cleared = await del(made.id, mate, "?question=layout&v=1")
  assert.equal(cleared.pick, null)
  assert.equal(cleared.votes, undefined)
  assert.deepEqual(
    cleared.thread.map(({ body }) => body),
    ["Tabs for me"],
  )
  assert.deepEqual(cleared.resolved, { at: cleared.resolved.at, by: null, agent: null })
  assert.deepEqual(await resolutionOf(made.id, mate), cleared.resolved)
  assert.deepEqual(await settle(made.id, mate, "layout", false), { resolved: null })
  const settled = await settle(made.id, mate, "layout", true)
  assert.deepEqual(settled.resolved, { at: settled.resolved.at, by: null, agent: null })
  assert.deepEqual(await resolutionOf(made.id, mate), settled.resolved)
  await assert.rejects(settle(made.id, who, "missing", true), { status: 404 })

  // Nothing is sent when the agent's person neither owns the drop nor wrote under the question.
  const theirs = (await call(publish, doc({ decisions: decision }))).structuredContent
  sql.prepare("UPDATE drops SET share = 'public', owner_id = 'mate' WHERE id = ?").run(theirs.id)
  state.who = agent
  const refused = await call(reply, { id: theirs.id, question: "layout", body: "Done.", resolve: true })
  assert.match(refused.message, /Only the drop's owner or someone who wrote under #layout resolves it/)
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_pick_messages WHERE drop_id = ?").get(theirs.id).n, 0)
})

test("thread actions reject stale versions and revisions without changing either poll mode", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  await settle(made.id, who, "layout", true)
  const shared = poll("layout", "Which layout?", ["Tabs", "Sidebar"], " decide")
  await call(publish, doc({ previous: made.id, decisions: shared }))
  const { version, decisionsRevisedAt } = await findDrop(made.id)
  const query = `?v=${version}&revision=${decisionsRevisedAt ?? 0}`
  await assert.rejects(settle(made.id, who, "layout", true), { status: 409 })
  await assert.rejects(settle(made.id, who, "layout", true, `?v=${version}&revision=-1`), { status: 409 })
  await assert.rejects(settle(made.id, who, "layout", true, ""), { status: 409 })
  assert.equal(await resolutionOf(made.id), undefined)
  assert.equal((await settle(made.id, who, "layout", true, query)).resolved.by, "Owner")
  assert.deepEqual(await settle(made.id, who, "layout", false, query), { resolved: null })
  assert.deepEqual(
    sql
      .prepare("SELECT shared FROM drop_pick_resolutions WHERE drop_id = ?")
      .all(made.id)
      .map(({ shared }) => shared),
    [0],
  )
})

test("a person edits or removes their own message, and the answer keeps the latest words left", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  await put(made.id, who, { question: "layout", options: [], text: "Sidebar", message: true })
  const second = await put(made.id, who, { question: "layout", options: [], text: "Sidbar, wide", message: true })
  const edited = await patch(made.id, second.message.id, who, "Sidebar, wide")
  assert.deepEqual([edited.message.body, edited.text], ["Sidebar, wide", "Sidebar, wide"])
  assert.ok((await threadOf(made.id))[1].editedAt)
  const detail = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.equal(detail.decisions[0].pick.text, "Sidebar, wide")
  await assert.rejects(patch(made.id, second.message.id, mate, "Mine now"), { status: 404 })
  await assert.rejects(patch(made.id, second.message.id, agent, "Mine now"), { status: 403 })
  const removed = await patch(made.id, second.message.id, who, "")
  assert.deepEqual([removed.message, removed.text, removed.pick.text], [null, "Sidebar", "Sidebar"])
  assert.deepEqual(
    (await threadOf(made.id)).map((message) => message.body),
    ["Sidebar"],
  )
  const [only] = await threadOf(made.id)
  const cleared = await patch(made.id, only.id, who, " ")
  assert.deepEqual([cleared.message, cleared.text, cleared.pick], [null, null, null])
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_picks").get().n, 0, "nothing left of the answer")
})

const backfillAuthors = readFileSync(
  new URL(
    "../../server/databases/default/migrations/20261203162000_drop_pick_message_authors/migration.sql",
    import.meta.url,
  ),
  "utf8",
)
const makeLegacy = (id) =>
  sql.prepare("UPDATE drop_pick_messages SET id = lower(hex(randomblob(16))), user_id = NULL WHERE id = ?").run(id)

test("a message saved with today's write names its author", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  await put(made.id, who, { question: "layout", options: [1], text: "Sidebar", message: true })
  const row = sql.prepare("SELECT user_id AS userId FROM drop_pick_messages WHERE drop_id = ?").get(made.id)
  assert.equal(row.userId, "owner")
})

test("an old note with no author takes the name of whoever saved the answer, and says You to them", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  sql.prepare("UPDATE drops SET share = 'public' WHERE id = ?").run(made.id)
  const { message } = await put(made.id, who, { question: "layout", options: [1], text: "Sidebar", message: true })
  makeLegacy(message.id)
  sql.exec(backfillAuthors)
  const [mine] = await threadOf(made.id, who)
  assert.deepEqual([mine.body, mine.by, mine.mine, mine.agent], ["Sidebar", "Owner", true, null])
  await put(made.id, mate, { question: "layout", options: [0] })
  const [theirs] = await threadOf(made.id, mate)
  assert.deepEqual([theirs.by, theirs.mine], ["Owner", false])
  state.who = agent
  assert.match((await call(readDrop, { id: made.id })).content[0].text, /\n- Owner, v1, [^\n]+"Sidebar"/)
})

test("a recovered note keeps its author and edit controls when the standing answer changes or is cleared", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  sql.prepare("UPDATE drops SET share = 'public' WHERE id = ?").run(made.id)
  const { message } = await put(made.id, who, { question: "layout", options: [1], text: "Sidbar", message: true })
  makeLegacy(message.id)
  sql.exec(backfillAuthors)
  const [old] = await threadOf(made.id)
  assert.deepEqual([old.by, old.mine], ["Owner", true])
  await put(made.id, who, { question: "layout", options: [0] })
  assert.deepEqual((await threadOf(made.id))[0], old)
  await assert.rejects(patch(made.id, old.id, mate, "Mine now"), { status: 404 })
  const edited = await patch(made.id, old.id, who, "Sidebar")
  assert.equal(edited.text, "Sidebar")
  assert.deepEqual([edited.message.by, edited.message.mine], ["Owner", true])
  await del(made.id, who, "?v=1&question=layout")
  const cleared = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.equal(cleared.decisions[0].pick, null)
  assert.deepEqual(cleared.decisions[0].thread, [edited.message])
  const afterClear = await patch(made.id, old.id, who, "Still mine")
  assert.deepEqual([afterClear.message.by, afterClear.message.mine], ["Owner", true])
})

test("authorless modern messages and unmatched or ambiguous legacy notes still say Someone", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  const { message } = await put(made.id, who, { question: "layout", options: [1], text: "Sidebar", message: true })
  sql.prepare("UPDATE drop_pick_messages SET user_id = NULL WHERE id = ?").run(message.id)
  sql.exec(backfillAuthors)
  const [modern] = await threadOf(made.id)
  assert.deepEqual([modern.by, modern.mine], [null, false])
  await assert.rejects(patch(made.id, message.id, who, "Not mine"), { status: 404 })

  makeLegacy(message.id)
  sql.prepare("UPDATE drop_pick_messages SET version = version + 1 WHERE drop_id = ?").run(made.id)
  sql.exec(backfillAuthors)
  assert.equal((await threadOf(made.id))[0].by, null)
  sql.prepare("UPDATE drop_pick_messages SET version = version - 1 WHERE drop_id = ?").run(made.id)
  sql
    .prepare(
      "INSERT INTO drop_picks (drop_id, question_id, voter, user_id, choices, text, question, version, at) SELECT drop_id, question_id, 'mate', 'mate', choices, text, question, version, at FROM drop_picks WHERE drop_id = ?",
    )
    .run(made.id)
  sql.exec(backfillAuthors)
  const [stray] = await threadOf(made.id)
  assert.deepEqual([stray.by, stray.mine], [null, false])
  state.who = agent
  assert.match((await call(readDrop, { id: made.id })).content[0].text, /\n- Someone, v1, [^\n]+"Sidebar"/)
})

test("a message under a question remembers the message it answers", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  const first = await put(made.id, who, { question: "layout", options: [], text: "Tabs", message: true })
  await put(made.id, who, {
    question: "layout",
    options: [],
    text: "And a footer",
    message: true,
    replyTo: first.message.id,
  })
  const { thread } = (await dropDetail(await findDrop(made.id), who, "https://drop.example")).decisions[0]
  assert.deepEqual(
    thread.map((message) => [message.body, message.replyTo]),
    [
      ["Tabs", undefined],
      ["And a footer", first.message.id],
    ],
  )
})

test("removing the only written answer reconciles the viewer's poll visibility", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  sql.prepare("UPDATE drops SET share = 'public' WHERE id = ?").run(made.id)
  const owner = await put(made.id, who, { question: "layout", options: [], text: "Owner's words", message: true })
  const other = await put(made.id, mate, { question: "layout", options: [], text: "Mate's words", message: true })
  assert.equal(other.votes.length, 2)
  const current = (await dropDetail(await findDrop(made.id), mate, "https://drop.example")).decisions[0]
  assert.deepEqual(optimisticAnswer(current, null, false), {
    pick: null,
    votes: undefined,
    voters: [{ name: "Owner" }],
    thread: [other.message],
  })
  assert.deepEqual(
    optimisticAnswer(
      current,
      null,
      false,
      current.thread.filter((message) => message.id !== other.message.id),
    ),
    {
      pick: null,
      votes: undefined,
      voters: [{ name: "Owner" }],
      thread: [],
    },
  )
  const removed = await patch(made.id, other.message.id, mate, " ")
  assert.deepEqual([removed.pick, removed.votes, removed.thread], [null, undefined, []])
  await put(made.id, mate, { question: "layout", options: [1] })
  const ownerRemoved = await patch(made.id, owner.message.id, who, " ")
  assert.deepEqual(
    [ownerRemoved.pick, ownerRemoved.votes.map((vote) => vote.by), ownerRemoved.thread],
    [null, ["Mate"], []],
  )
})

test("an answer as long as ten minutes of dictation saves whole, and so does its edit", async () => {
  const made = (await call(publish, doc({ decisions: decision }))).structuredContent
  const said = "Quiero decirle que está genial, y luego sigo hablando un buen rato. ".repeat(300).trim()
  assert.ok(said.length > 20_000)
  const sent = await put(made.id, who, { question: "layout", options: [1], text: said, message: true })
  assert.equal(sent.message.body, said)
  const detail = await dropDetail(await findDrop(made.id), who, "https://drop.example")
  assert.equal(detail.decisions[0].pick.text, said)
  const edited = await patch(made.id, sent.message.id, who, `${said} Y una cosa más.`)
  assert.equal(edited.text, `${said} Y una cosa más.`)
})

test("an acknowledged decision can be retried after a version change without adding another message", async () => {
  const { id } = (await call(publish, doc({ decisions: decision }))).structuredContent
  const headers = { "idempotency-key": crypto.randomUUID(), "x-drop-account": who.userId }
  const answer = { question: "layout", options: [0], text: "One message", message: true }
  assert.deepEqual(await put(id, who, answer, "?v=1", headers), { ok: true })
  sql.prepare("UPDATE drops SET version = 2 WHERE id = ?").run(id)
  assert.deepEqual(await put(id, who, answer, "?v=1", headers), { ok: true })
  await assert.rejects(put(id, who, { ...answer, text: "Changed" }, "?v=1", headers), { status: 409 })
  await assert.rejects(put(id, who, answer, "?v=1", { ...headers, "idempotency-key": crypto.randomUUID() }), {
    status: 409,
  })
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_pick_messages WHERE drop_id = ?").get(id).n, 1)
})

test("an answer retried after its receipt was lost and a new version came is still the one that was saved", async () => {
  const { id } = (await call(publish, doc({ decisions: decision }))).structuredContent
  const headers = { "idempotency-key": crypto.randomUUID(), "x-drop-account": who.userId }
  const answer = { question: "layout", options: [], text: "One message", message: true }
  const query = `?v=1&seen=${encodeURIComponent(await questionSeal(stored))}`
  await put(id, who, answer, query, headers)
  sql.exec("DELETE FROM vitehub_idempotency_keys")
  sql.prepare("UPDATE drops SET version = 2 WHERE id = ?").run(id)
  await put(id, who, { question: "layout", options: [0], text: "Newer" }, "?v=2")
  const pick = () => sql.prepare("SELECT * FROM drop_picks WHERE drop_id = ?").get(id)
  const newer = pick()
  await put(id, who, answer, query, headers)
  assert.deepEqual(pick(), newer)
  assert.equal(sql.prepare("SELECT count(*) AS n FROM drop_pick_messages WHERE drop_id = ?").get(id).n, 1)
})

for (const body of ["Mine, longer", ""]) {
  test(`a concurrent deletion preserves the replacement answer on ${body ? "edit" : "delete"}`, async () => {
    const { id } = (await call(publish, doc({ decisions: decision }))).structuredContent
    const { message } = await put(id, who, { question: "layout", options: [], text: "Mine", message: true })
    state.holdWrites = async () => {
      state.holdWrites = undefined
      sql.exec("DELETE FROM drop_pick_messages")
      sql.exec("UPDATE drop_picks SET text = 'Replacement'")
    }
    await assert.rejects(patch(id, message.id, who, body), { status: 404 })
    assert.equal(sql.prepare("SELECT text FROM drop_picks").get()?.text, "Replacement")
  })
}

test("a queued clear removes the answer only for the account that saved it, and can be retried", async () => {
  const { id } = (await call(publish, doc({ decisions: decision }))).structuredContent
  await put(id, who, { question: "layout", options: [0] })
  const picks = () => sql.prepare("SELECT count(*) AS n FROM drop_picks WHERE drop_id = ?").get(id).n
  const headers = { "idempotency-key": crypto.randomUUID(), "x-drop-account": "someone-else" }
  await assert.rejects(del(id, who, "?v=1&question=layout", headers), { status: 401 })
  assert.equal(picks(), 1)
  headers["x-drop-account"] = who.userId
  assert.equal((await del(id, who, "?v=1&question=layout", headers)).ok, true)
  assert.equal((await del(id, who, "?v=1&question=layout", headers)).ok, true)
  assert.equal(picks(), 0)
})
