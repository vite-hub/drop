import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { frontmatterYaml, joinFrontmatter, splitFrontmatter } from "../../shared/frontmatter.ts"

test("the editor gets the body; publishing puts the front matter back without the old supersedes", () => {
  const source = "---\ntitle: Plan\nsupersedes: 3f1c7a52-0000-4000-8000-000000000000\n---\n\n# Plan\n\nText.\n"
  const { frontmatter, body } = splitFrontmatter(source)
  assert.equal(body, "# Plan\n\nText.\n")
  assert.equal(joinFrontmatter(frontmatter, "# Plan\n\nEdited.\n"), "---\ntitle: Plan\n---\n\n# Plan\n\nEdited.\n")
})

test("docs without front matter round-trip unchanged, and front matter left empty disappears", () => {
  assert.deepEqual(splitFrontmatter("# Plan\n"), { frontmatter: "", body: "# Plan\n" })
  assert.equal(joinFrontmatter("", "# Plan\n"), "# Plan\n")
  assert.equal(joinFrontmatter("---\nsupersedes: abc\n---\n", "# Plan\n"), "# Plan\n")
})

test("empty padded front matter leaves the first section and horizontal rule in the body", () => {
  const section = "# Important\n\n---\n\nEnd"
  const { frontmatter, body } = splitFrontmatter(`--- \n--- \n\n${section}`)
  assert.equal(body, section)
  assert.equal(joinFrontmatter(frontmatter, body), section)
})

test("padded fences preserve header fields even when the first key starts with dashes", () => {
  const yaml = "---custom: value\r\ntitle: Plan\r\n"
  const source = `---\t\r\n${yaml}--- \n\n# Plan`
  const { frontmatter, body } = splitFrontmatter(source)
  assert.equal(frontmatterYaml(source), yaml)
  assert.equal(joinFrontmatter(frontmatter, body), source)
})

test("resources are read inside padded fences", async () => {
  const { frontmatterResources } = await import("../../server/utils/resources.ts")
  const url = "https://example.com/plan"
  assert.deepEqual(frontmatterResources(`---\t\nresources:\n  - ${url}\n--- \n`), [{ url }])
})

test("publication removes only the root supersedes from flow and indented mappings", async () => {
  const { parseYAML } = await import("confbox")
  for (const yaml of [
    '{"supersedes": "old", "title": "Plan", "nested": {"supersedes": "keep"}}',
    "  supersedes: old\n  title: Plan\n  nested:\n    supersedes: keep",
  ]) {
    const published = joinFrontmatter(`---\n${yaml}\n---\n`, "# Plan")
    assert.deepEqual(parseYAML(frontmatterYaml(published)), { title: "Plan", nested: { supersedes: "keep" } })
  }
})

test("front matter that isn't valid YAML still loses its supersedes line", () => {
  for (const line of ["supersedes: old", '"supersedes": old', "supersedes : old"]) {
    const source = `---\ntitle: [Plan\n${line}\n---\n\n# Plan`
    assert.equal(joinFrontmatter(splitFrontmatter(source).frontmatter, "# Plan"), "---\ntitle: [Plan\n---\n\n# Plan")
  }
})
