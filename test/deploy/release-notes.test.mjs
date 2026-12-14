import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { parseMarkdown } from "comark"
import { visit } from "comark/utils"
import { test } from "vite-plus/test"
import { releaseSections } from "../../app/utils/releaseSections.ts"
import { githubBody, parseNotes } from "../../scripts/release-notes.mjs"

const notes = `---
title: "Watch a drop from any agent"
date: 2026-12-11
---

Agents now get a watch URL with every publish.
`

test("each release has at most three pictures with alt text and a published file", async () => {
  const releases = new URL("../../content/releases/", import.meta.url)
  for (const file of readdirSync(releases).filter((name) => name.endsWith(".md"))) {
    const { body } = parseNotes(readFileSync(new URL(file, releases), "utf8"))
    let pictures = 0
    visit(
      await parseMarkdown(body),
      (node) => node[0] === "img",
      ([, { src, alt }]) => {
        pictures++
        assert.ok(alt.trim(), `${file}: describe ${src}`)
        assert.ok(existsSync(new URL(`../../public${src}`, import.meta.url)), `${file}: missing ${src}`)
      },
    )
    assert.ok(pictures <= 3, `${file} has ${pictures} pictures. Choose at most three.`)
  }
})

test("a release's notes are a title, a date and what changed", () => {
  assert.deepEqual(parseNotes(notes), {
    title: "Watch a drop from any agent",
    date: "2026-12-11",
    body: "Agents now get a watch URL with every publish.",
  })
})

test("notes without a title, a date or a body stop the release check", () => {
  assert.throws(() => parseNotes("Agents now get a watch URL."), /need a `title`/)
  assert.throws(() => parseNotes(notes.replace("date: 2026-12-11", "date: next Friday")), /need a `date`/)
  assert.throws(() => parseNotes(notes.replace(/Agents.*\n/, "")), /nothing under it/)
})

test("the GitHub release reads the notes first and keeps uppt's commit list under them", () => {
  const body = "> uppt's preamble\n\n## 👉 Changelog\n\n### 🩹 Fixes\n\n- A fix (#1)\n"
  const release = githubBody(parseNotes(notes), body)
  assert.equal(
    release,
    "## Watch a drop from any agent\n\nAgents now get a watch URL with every publish.\n\n## 👉 Changelog\n\n### 🩹 Fixes\n\n- A fix (#1)\n",
  )
  assert.equal(githubBody(parseNotes(notes), release), release)
  assert.equal(
    githubBody(parseNotes(notes), ""),
    "## Watch a drop from any agent\n\nAgents now get a watch URL with every publish.\n",
  )
})

test("the GitHub release loads the notes' pictures and links from drop.vitehub.dev", () => {
  const pictured = parseNotes(
    notes.replace("Agents", "![The watch URL](/releases/0.5.0/watch.webp)\n\nSee [the docs](/docs/agents). Agents"),
  )
  assert.match(
    githubBody(pictured, ""),
    /!\[The watch URL\]\(https:\/\/drop\.vitehub\.dev\/releases\/0\.5\.0\/watch\.webp\)\n\nSee \[the docs\]\(https:\/\/drop\.vitehub\.dev\/docs\/agents\)/,
  )
})

test("the GitHub release leaves external URLs and code examples alone", () => {
  const examples = [
    "![External picture](//images.example.org/pill.webp)",
    "[External docs](https://example.org/docs)",
    "Write `[the docs](/docs/agents)` in the notes.",
    "",
    "```md",
    "![Example](/releases/0.5.0/watch.webp)",
    "```",
    "~~~md",
    "![Example](/releases/0.5.0/watch.webp)",
    "~~~~",
  ].join("\n")
  assert.equal(githubBody({ title: "Examples", body: examples }, ""), `## Examples\n\n${examples}\n`)
})

test("the timeline folds secondary notes and keeps upgrade instructions visible", async () => {
  const { nodes } = await parseMarkdown("Try it.\n\n---\n\n- A fix.\n\n---\n\nBack up D1.")
  const { lead, more, upgrade } = releaseSections(nodes)
  assert.deepEqual(lead, nodes.slice(0, 1))
  assert.deepEqual(more, nodes.slice(2, 3))
  assert.deepEqual(upgrade, nodes.slice(4))
  for (const plain of [nodes.slice(0, 1), nodes.slice(0, 3)]) {
    assert.deepEqual(releaseSections(plain), { lead: plain, more: [], upgrade: [] })
  }
})
