import assert from "node:assert/strict"
import { readdir, readFile } from "node:fs/promises"
import { test } from "vite-plus/test"
import { parseYAML } from "confbox/yaml"
import { migrate, reset } from "../cost/harness.mjs"

migrate()
reset()

const root = new URL("../../skills/", import.meta.url)
const names = (await readdir(root, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

test("ships the built-in skills", () => {
  assert.deepEqual(names.sort(), ["before-after-evidence", "data-explorer", "prototype"])
})

for (const name of names) {
  test(`${name}: frontmatter names the folder and describes when to use it`, async () => {
    const markdown = await readFile(new URL(`${name}/SKILL.md`, root), "utf8")
    const frontmatter = parseYAML(markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "")
    assert.equal(frontmatter.name, name)
    assert.match(frontmatter.name, /^[a-z0-9-]{1,64}$/)
    assert.ok(typeof frontmatter.description === "string" && frontmatter.description.length > 40)
    assert.match(frontmatter.description, /Use when/)
  })
}

test("SKILL_NAMES matches the full loaded skill catalog", async () => {
  const { SKILL_NAMES } = await import("../../server/utils/skill-names.ts")
  const { loadSkills } = await import("../../server/utils/skills.ts")
  const loaded = (await loadSkills()).map((skill) => skill.name).toSorted()
  assert.deepEqual([...SKILL_NAMES].toSorted(), loaded)
})

test("the Git plugin points to Comark UI and ships the Drop publishing files", async () => {
  const name = "before-after-evidence"
  const { findSkill } = await import("../../server/utils/skills.ts")
  const files = (await findSkill(name)).files
  const plugin = await readFile(new URL(`${name}/SKILL.md`, root), "utf8")
  assert.ok(plugin.includes(`https://comark-ui.onmax.me/.well-known/skills/${name}/SKILL.md`))
  for (const path of ["references/drop.md", "scripts/compress-screenshot.py"]) {
    assert.equal(
      files.find((file) => file.path === path).text,
      await readFile(new URL(`${name}/${path}`, root), "utf8"),
    )
  }
})

test("the published evidence skill's live example opens a tour of the after preview", async () => {
  const { lintMarkdown, renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")
  const { findSkill } = await import("../../server/utils/skills.ts")
  const files = (await findSkill("before-after-evidence")).files
  const blocks = files.find((file) => file.path === "references/blocks.md").text
  const example = blocks.match(/^```md\n(::before-after.*?)\n```/ms)?.[1]
  assert.ok(example)
  assert.deepEqual(await lintMarkdown(example), [])
  const { html, tour } = await renderMarkdownCached("90afe145-94f4-4ba3-bccd-33767107255f.md", async () => example)
  assert.equal(tour.length, 1)
  assert.equal(tour[0].target, "#status-filter")
  assert.equal(tour[0].after, "https://pr.example/orders")
  assert.match(html, /Open preview tour/)
})
