import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { test } from "vite-plus/test"

const run = promisify(execFile)

test(
  "Wrapped's browser check measures text layout and checks names across live inline nodes",
  { timeout: 120_000 },
  async () => {
    const skill = fileURLToPath(new URL("../../skills/wrapped/", import.meta.url))
    const dir = mkdtempSync(join(tmpdir(), "wrapped-check-"))
    try {
      cpSync(join(skill, "references/example"), dir, { recursive: true })
      const deckFile = join(dir, "wrapped.json")
      const deck = JSON.parse(readFileSync(deckFile, "utf8"))
      const select = (layout, title) => ({
        ...deck.slides.find((slide) => slide.layout === layout),
        ...(title && { title }),
      })
      const statement = select("statement", "You shipped")
      const toplist = select("toplist")
      delete toplist.title
      deck.slides = [
        select("cover"),
        statement,
        select("archetype", "Finishers"),
        { ...statement, id: "narrow" },
        toplist,
        select("summary"),
      ]
      deck.brand.private = ["Ana García", "Mark"]
      writeFileSync(deckFile, JSON.stringify(deck))
      await run(process.execPath, [join(skill, "scripts/build.mjs"), dir])

      const htmlFile = join(dir, "wrapped.html")
      const html = readFileSync(htmlFile, "utf8")
        .replace(
          "</head>",
          '<style>@media (orientation: landscape) { [data-id="narrow"] .content { width: 55% } }</style></head>',
        )
        .replace(
          "</body>",
          `<script>
        document.querySelector('[data-id="narrow"] .content').insertAdjacentHTML('beforeend', '<p hidden><mark>Ana</mark> García</p>')
      </script></body>`,
        )
      writeFileSync(htmlFile, html)

      await assert.rejects(
        run(process.execPath, [join(skill, "scripts/check.mjs"), dir, "--viewports", "1200x676"], { timeout: 110_000 }),
        (error) => {
          const { stdout, stderr } = error
          assert.equal(error.code, 1, stderr)
          assert.match(stdout, /RED: /, stderr)
          const failures = stdout.split("\nFAIL ").slice(1)
          const narrow = failures
            .filter((section) => /^  landscape /m.test(section))
            .map((section) => section.split("\n")[0])
          assert.deepEqual(narrow, ["1200x676 slide 03 (narrow)"], stdout)
          assert.match(stdout, /FAIL leak dom\n  leak\s+"Ana García" from brand\.private/)
          assert.doesNotMatch(stdout, /"Mark" from brand\.private/)
          return true
        },
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
