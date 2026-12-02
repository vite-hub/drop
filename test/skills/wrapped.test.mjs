// The wrapped skill's build fills assets/page.html, the same page an agent without Node fills by hand. This runs it on
// the example in references/example, as an agent would, and reads the page it writes.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { closeSync, cpSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, test } from "vite-plus/test"
import { displayDisagrees } from "../../skills/wrapped/scripts/lint.mjs"
import { migrate } from "../cost/harness.mjs"

migrate()

const skill = fileURLToPath(new URL("../../skills/wrapped/", import.meta.url))
const example = join(skill, "references/example")
const ledger = JSON.parse(readFileSync(join(example, "ledger.json"), "utf8"))
const wrapped = JSON.parse(readFileSync(join(example, "wrapped.json"), "utf8"))
const dirs = []
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

async function build(edit = (deck) => deck, ledgerEdit = (l) => l, files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "wrapped-"))
  dirs.push(dir)
  cpSync(example, dir, { recursive: true })
  for (const [file, contents] of Object.entries(files)) writeFileSync(join(dir, file), contents)
  writeFileSync(join(dir, "wrapped.json"), JSON.stringify(edit(structuredClone(wrapped))))
  writeFileSync(join(dir, "ledger.json"), JSON.stringify(ledgerEdit(structuredClone(ledger))))
  const logFile = join(dir, "build.log")
  const output = openSync(logFile, "w")
  const child = spawn(process.execPath, [join(skill, "scripts/build.mjs"), dir], { stdio: ["ignore", output, output] })
  closeSync(output)
  const [code] = await once(child, "close")
  const log = readFileSync(logFile, "utf8")
  assert.ok(code === 0 || code === 1, log)
  return { ok: code === 0, log, html: code === 0 ? readFileSync(join(dir, "wrapped.html"), "utf8") : "" }
}

const slide = (deck, id) => deck.slides.find((s) => s.id === id)

test("the build fills every slot of the page with the example, and nothing else", async () => {
  const { ok, log, html } = await build()
  assert.ok(ok, log)
  assert.match(log, /0 warning\(s\)/)
  assert.ok(html.includes("<title>Fernwood Wrapped 2026</title>"))
  const data = JSON.parse(/<script type="application\/json" id="wrapped-data">([\s\S]*?)<\/script>/.exec(html)[1])
  for (const [id, stat] of Object.entries(data.ledger)) {
    const { value, display, label } = ledger[id]
    assert.deepEqual(stat, { value, ...(display === undefined ? {} : { display }), label })
  }
  assert.deepEqual(data.deck, wrapped.slides)
  assert.equal(data.brand.name, "Fernwood")
  assert.match(html, /@font-face\{font-family:'Wrapped Display'/)
  assert.match(html, /:root\{--c-primary:#FF5A1F;/)
  assert.match(html, /<script id="wrapped-app">\n\/\/ Wrapped engine/)
  assert.doesNotMatch(html, /<!--@(LOGO|YEAR)-->|<!-- Paste/)
  // The page loads nothing: no URL in a src, an href or a CSS url() other than inline data.
  assert.doesNotMatch(html, /\b(?:src|href)="https?:|url\((?!data:)/)
})

test("the build rejects a number written into the copy and names the placeholder fix", async () => {
  const { ok, log } = await build((deck) => {
    slide(deck, "commits").body = ["You merged 1,288 of them."]
    return deck
  })
  assert.equal(ok, false)
  assert.match(log, /error\s+slides\[1\] \(commits\): `body` has the digits 1, 288 .*\{\{id\}\}/)
})

test("the build allows the year and a date beside a month", async () => {
  const { ok, log } = await build((deck) => {
    slide(deck, "launches").source = "Changelog · 2026, read on 1 Dec"
    return deck
  })
  assert.ok(ok, log)
})

test("the page carries only the stats the deck uses, and a name in brand.terms, a package version and a long id pass", async () => {
  const { ok, log, html } = await build(
    (deck) => {
      deck.brand.terms = ["Fernwood 4"]
      slide(deck, "intro").body = ["Fernwood 4 shipped."]
      return deck
    },
    (l) => {
      l["code.commits"].method += "; compared with npm view fernwood@4.0.0 and run 1234567890"
      l["draft.roadmap"] = { ...l["code.commits"], label: "an unpublished roadmap number" }
      return l
    },
  )
  assert.ok(ok, log)
  assert.doesNotMatch(html, /unpublished roadmap/)
  assert.doesNotMatch(html, /<p id="wrapped-missing"/)
  assert.match(html, /<meta name="description" content="Fernwood Wrapped 2026 · Made by the whole team">/)
  assert.doesNotMatch(html, /1234567890/)
  // Drop builds a link preview from the page's text: before the script runs, that is the title and tagline alone.
  const { searchableText } = await import("../../server/utils/search.ts")
  assert.equal(
    searchableText("html", html).replace(/\s+/g, " ").trim(),
    "Fernwood Wrapped 2026 · Made by the whole team",
  )
  const { ok: bare } = await build((deck) => {
    slide(deck, "intro").body = ["We shipped 4 majors."]
    return deck
  })
  assert.equal(bare, false)
})

test("the build rejects a display with a second number, the wrong sign or no number, a date outside the source, and an awards object", async () => {
  for (const display of ["4,212, up 40%", "-4,212", "zero"]) {
    const { ok, log } = await build(undefined, (l) => {
      l["code.commits"].display = display
      return l
    })
    assert.equal(ok, false, display)
    assert.match(log, /doesn't read as its value 4212/)
  }
  const zero = await build(undefined, (l) => {
    Object.assign(l["code.commits"], { value: 0, display: "one hundred" })
    return l
  })
  assert.equal(zero.ok, false)
  assert.match(zero.log, /doesn't read as its value 0/)
  const empty = await build(undefined, (l) => {
    l["code.commits"].display = ""
    return l
  })
  assert.ok(empty.ok, empty.log)
  const { ok, log } = await build((deck) => {
    slide(deck, "intro").body = ["In May 12 people joined.", "Maybe 20 shipped."]
    deck.slides.find((s) => s.layout === "awards").items = { name: "Ana" }
    return deck
  })
  assert.equal(ok, false)
  assert.match(log, /has the digits 12/)
  assert.match(log, /has the digits 20/)
  assert.match(log, /`items` must be a list/)
})

test("the build rejects a display that isn't its value and a toplist out of order", async () => {
  const { ok, log } = await build(undefined, (l) => {
    l["code.commits"].display = "99,000"
    l["code.commits.by_repo"].value.reverse()
    return l
  })
  assert.equal(ok, false)
  assert.match(log, /`display` "99,000" doesn't read as its value 4212/)
  assert.match(log, /isn't sorted largest first/)
})

test("the build compares signed displays, including typographic minus and percentages", async () => {
  const withDisplay = (value, display) => (ledger) => {
    Object.assign(ledger["code.commits"], { value, display })
    return ledger
  }
  for (const [value, display] of [
    [-12, "-12%"],
    [-0.12, "−12%"],
    [-1234, "−1.2k"],
  ]) {
    const { ok, log } = await build(undefined, withDisplay(value, display))
    assert.ok(ok, log)
  }
  for (const [value, display] of [
    [12, "-12%"],
    [-12, "+12%"],
    [0.1, "−0%"],
  ]) {
    const { ok, log } = await build(undefined, withDisplay(value, display))
    assert.equal(ok, false)
    assert.match(log, /doesn't read as its value/)
  }
})

test("the built HTML leaves out a referenced stat's provenance", async () => {
  const phone = "+1 (202) 555-0138"
  const { ok, log, html } = await build(undefined, (ledger) => {
    ledger["code.commits"].method = `Support query for ${phone}`
    return ledger
  })
  assert.ok(ok, log)
  assert.ok(!html.includes(phone))
  assert.ok(!html.includes("Support query for"))
})

test("the build rejects a placeholder the ledger doesn't hold", async () => {
  const { ok, log } = await build((deck) => {
    slide(deck, "commits").title = "You pushed {{code.comits}} commits"
    return deck
  })
  assert.equal(ok, false)
  assert.match(log, /placeholder "code\.comits" isn't in ledger\.json/)
})

test("the build warns on a hedge, a rough display that reads exact, and music words", async () => {
  const { ok, log } = await build(
    (deck) => {
      slide(deck, "repos").title = "About {{product.sessions}} sessions"
      slide(deck, "repos").kicker = "Your top songs"
      return deck
    },
    (l) => {
      l["product.sessions"].value = 182417
      l["product.sessions"].display = "182,417"
      return l
    },
  )
  assert.ok(ok, log)
  assert.match(log, /warning\s+.*\(repos\): `title` hedges a number with "About"/)
  assert.match(log, /warning\s+ledger "product\.sessions": is rough, but "182,417" reads as an exact count/)
  assert.match(log, /warning\s+.*\(repos\): `kicker` says "songs"/)
  // "about" away from a number, or before "the", is just a word.
  const plain = await build((deck) => {
    slide(deck, "sessions").body = ["Sampled, so we rounded down. Read about it in the source."]
    slide(deck, "repos").title = "All about the {{product.sessions}}"
    return deck
  })
  assert.match(plain.log, /0 warning\(s\)/)
})

test("a + display rounds down: 180K+ passes for 182,000, 190K+ doesn't", async () => {
  const { ok, log } = await build(undefined, (l) => {
    l["product.sessions"].display = "190K+"
    return l
  })
  assert.equal(ok, false)
  assert.match(log, /`display` "190K\+" doesn't read as its value 182000/)
})

test("percentage lower bounds can round down a fraction or a percentage", () => {
  for (const value of [0.64, 64]) {
    assert.equal(displayDisagrees({ value, display: "60%+" }), false)
    assert.equal(displayDisagrees({ value, display: "70%+" }), true)
  }
})

test("the build rejects a layout on two slides in a row and a lead the slide can't carry, and warns on a third use", async () => {
  const { ok, log } = await build((deck) => {
    const at = deck.slides.findIndex((s) => s.id === "sessions")
    deck.slides[at - 1] = { ...deck.slides[at - 1], layout: "bignum", stat: "code.commits", title: "Again" }
    deck.slides[at + 1].layout = "bignum"
    deck.slides[at + 1].stat = "code.commits"
    slide(deck, "word").lead = "moment"
    slide(deck, "repos").lead = "title"
    return deck
  })
  assert.equal(ok, false)
  assert.match(log, /\(sessions\): `layout` "bignum" repeats the slide before it/)
  assert.match(log, /\(word\): `lead` is "moment" but the slide has no `moment`/)
  assert.match(log, /\(repos\): `lead` is "title" but the title has no \*highlight\*/)
  assert.match(log, /warning\s+.*this is the third bignum/)
})

test("an explicit moment lead needs a layout with a moment block", async () => {
  const { ok, log } = await build((deck) => {
    slide(deck, "speed").lead = "moment"
    return deck
  })
  assert.equal(ok, false)
  assert.match(log, /\(speed\): `lead` is "moment" but stack does not render a moment block/)
})

test("custom ink is used only where it keeps text readable", async () => {
  const { ok, log, html } = await build((deck) => {
    Object.assign(deck.brand.colors, { primary: "#7D7D7D", ink: "#181818" })
    return deck
  })
  assert.ok(ok, log)
  assert.match(html, /--on-primary:#111111/)
  assert.match(html, /--c-ink:#181818;--c-black:#181818/)
})

test("brand fields reach the page: ink, headline weight, written case, motifs and embedded fonts", async () => {
  const { ok, log, html } = await build(
    (deck) => {
      deck.brand.colors.ink = "#020420"
      deck.brand.case = "written"
      deck.brand.motifs = false
      deck.brand.fonts = { display: "display.woff2", text: "display.woff2", weight: 600, license: "OFL-1.1" }
      return deck
    },
    (l) => {
      writeFileSync(join(dirs.at(-1), "display.woff2"), Buffer.from("wOF2-test-font"))
      return l
    },
  )
  assert.ok(ok, log)
  assert.match(html, /--c-ink:#020420;--c-black:#020420;--w-display:600;--case:none/)
  assert.match(html, /<html data-case="written" lang="en">/)
  assert.equal((html.match(/@font-face\{font-family:'Wrapped Display'/g) || []).length, 1)
  assert.ok(html.includes(Buffer.from("wOF2-test-font").toString("base64")))
  const data = JSON.parse(/<script type="application\/json" id="wrapped-data">([\s\S]*?)<\/script>/.exec(html)[1])
  assert.deepEqual(data.brand.fonts, { weight: 600 })
  assert.equal(data.brand.motifs, false)
  assert.doesNotMatch(html, /display\.woff2/)
  // Fonts need a licence, and a brand with no design file is warned about.
  const bare = await build((deck) => {
    delete deck.brand.design
    deck.brand.fonts = { display: "x.woff2" }
    deck.brand.case = "lower"
    return deck
  })
  assert.equal(bare.ok, false)
  assert.match(bare.log, /brand\.fonts\.license is missing/)
  assert.match(bare.log, /brand\.case is "lower"/)
  assert.match(bare.log, /warning\s+brand\.design is missing/)
})

test("the build rejects two neighbouring slides in one theme and an email in the ledger", async () => {
  const { ok, log } = await build(
    (deck) => {
      deck.slides[1].theme = deck.slides[0].theme
      return deck
    },
    (l) => {
      l["award.reviews"].method += "; ask ana@example.com"
      return l
    },
  )
  assert.equal(ok, false)
  assert.match(log, /repeats the slide before it/)
  assert.match(log, /ledger\.json holds an email address/)
})

test("the build rejects copy that echoes a number the slide already shows", async () => {
  const { ok, log } = await build((deck) => {
    slide(deck, "commits").title = "{{code.commits}} commits"
    return deck
  })
  assert.equal(ok, false)
  assert.match(
    log,
    /error\s+slides\[1\] \(commits\): \{\{code\.commits\}\} shows 2 times \(the hero, `title`\).*take it out of `title`/,
  )
})

test("the build warns when kickers or moments sit on more than about a third of the slides", async () => {
  const { ok, log } = await build((deck) => {
    for (const s of deck.slides) if (s.layout !== "summary") Object.assign(s, { kicker: "Look", moment: "Nice." })
    return deck
  })
  assert.ok(ok, log)
  assert.match(log, /warning\s+12 of 13 slides have a `kicker`; keep it on at most 5/)
  assert.match(log, /warning\s+12 of 13 slides have a `moment`; keep it on at most 5/)
})

test("the build warns when a slide carries more than about 15 words", async () => {
  const { ok, log } = await build((deck) => {
    slide(deck, "commits").body = [
      "Across {{code.prs.merged}} merged pull requests, from every corner of the code base, all year long.",
    ]
    return deck
  })
  assert.ok(ok, log)
  assert.match(log, /warning\s+slides\[1\] \(commits\): 20 words of copy; keep a slide to about 15/)
})

test("the build warns when two slides lead with the same stat", async () => {
  const { ok, log } = await build((deck) => {
    slide(deck, "sessions").stat = "code.commits"
    return deck
  })
  assert.ok(ok, log)
  assert.match(log, /warning\s+slides\[6\] \(sessions\): "code\.commits" is already the hero of slides\[1\]/)
})

test("awards celebrate: a runner-up is an error, a thin number a warning, and an award without a number builds clean", async () => {
  const lower = await build((deck) => {
    slide(deck, "awards").items[1].award = "Runner-up reviewer"
    return deck
  })
  assert.equal(lower.ok, false)
  assert.match(lower.log, /error\s+slides\[10\] \(awards\): `award` says "Runner-up"; a Wrapped only celebrates/)

  const thin = await build(
    (deck) => {
      slide(deck, "awards").items[0].statId = "award.thin"
      return deck
    },
    (l) => ({ ...l, "award.thin": { ...l["award.reviews"], value: 3, display: "3 reviews" } }),
  )
  assert.ok(thin.ok, thin.log)
  assert.match(
    thin.log,
    /warning\s+slides\[10\] \(awards\): items\[0\] \(Ana\) stands on "award\.thin", 3; .*drop `statId`/,
  )

  const bare = await build((deck) => {
    for (const item of slide(deck, "awards").items) delete item.statId
    return deck
  })
  assert.ok(bare.ok, bare.log)
  assert.match(bare.log, /0 warning\(s\)/)
  assert.match(bare.html, /"name":"Ana","award":"Most reviews given"\}/)
})

test("the build fails when a name from brand.private or a home folder reaches the page, and keeps the list out of it", async () => {
  const named = await build((deck) => {
    deck.brand.private = ["ana"]
    return deck
  })
  assert.equal(named.ok, false)
  assert.match(named.log, /error\s+"ana" from brand\.private is in the page .*credit the work to a team or an area/)

  const home = await build((deck) => {
    slide(deck, "commits").body = ["Read from /home/ana/fernwood."]
    return deck
  })
  assert.equal(home.ok, false)
  assert.match(home.log, /error\s+the page holds the home folder "\/home\/ana"/)

  // "Max" is a name, not the template's max-width; the list itself never reaches the page.
  const clean = await build((deck) => {
    deck.brand.private = ["Max", "Mark", "zoe-secret"]
    return deck
  })
  assert.ok(clean.ok, clean.log)
  assert.doesNotMatch(clean.html, /zoe-secret/)

  const wrong = await build((deck) => {
    deck.brand.private = "Ana"
    return deck
  })
  assert.equal(wrong.ok, false)
  assert.match(wrong.log, /error\s+brand\.private must be a list of names and handles/)
})

test("the build checks private names across inline highlights and in shipped assets and metadata", async () => {
  const highlighted = await build((deck) => {
    deck.brand.private = ["Ana García"]
    slide(deck, "commits").body = ["*Ana* García kept shipping."]
    return deck
  })
  assert.equal(highlighted.ok, false)
  assert.match(highlighted.log, /"Ana García" from brand\.private/)

  const asset = await build(
    (deck) => {
      deck.brand.private = ["Ana García"]
      deck.brand.mark = "symbol.svg"
      return deck
    },
    (l) => l,
    { "symbol.svg": '<svg><text><tspan>Ana</tspan> Garc&#237;a</text><image href="/Users/editor/art.svg"/></svg>' },
  )
  assert.equal(asset.ok, false)
  assert.match(asset.log, /"Ana García" from brand\.private/)
  assert.match(asset.log, /home folder "\/Users\/editor"/)

  const metadata = await build(
    (deck) => {
      deck.brand.private = ["Ana García"]
      return deck
    },
    (l) => {
      l["code.commits"].label = "Ana García's commits"
      return l
    },
  )
  assert.equal(metadata.ok, false)
  assert.match(metadata.log, /"Ana García" from brand\.private/)
})

test("awards and summary copy cannot echo numbers rendered in their own rows or cells", async () => {
  const { ok, log } = await build((deck) => {
    deck.slides.find((s) => s.layout === "awards").title = "{{award.reviews}} reviews"
    const summary = deck.slides.find((s) => s.layout === "summary")
    const first = summary.stats[0]
    summary.title = `Look back at {{${typeof first === "string" ? first : first.id}}}`
    return deck
  })
  assert.equal(ok, false)
  assert.match(log, /\{\{award\.reviews\}\} shows 2 times \(an award row, `title`\)/)
  assert.match(log, /shows 2 times \(a summary cell, `title`\)/)
})

test("Drop serves the skill's assets and scripts, and an unfilled page says what's missing", async () => {
  const { findSkill } = await import("../../server/utils/skills.ts")
  const paths = new Set(findSkill("wrapped").files.map((file) => file.path))
  for (const path of [
    "assets/page.html",
    "assets/style.css",
    "assets/fonts.css",
    "assets/wrapped.js",
    "scripts/build.mjs",
    "scripts/lint.mjs",
    "scripts/check.mjs",
    "references/deck.md",
    "references/ledger.md",
    "references/example/ledger.json",
    "references/example/wrapped.json",
  ])
    assert.ok(paths.has(path), `missing ${path}`)
  const page = readFileSync(join(skill, "assets/page.html"), "utf8")
  assert.match(page, /assets\/wrapped\.js isn't in the page/)
})
