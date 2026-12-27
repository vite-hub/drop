// A data-explorer page draws what its data says, whatever order the rows come in: a line is named at its last point, a
// short monthly chart prints each month once, a negative amount keeps its minus with its figure, a text column's header
// sits over its text, and a table's button says how many rows it shows next.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { afterAll, expect, test } from "vite-plus/test"

const skill = fileURLToPath(new URL("../../skills/data-explorer/", import.meta.url))
const dir = mkdtempSync(join(tmpdir(), "data-explorer-display-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

// The page asks jsDelivr for Vega, and the test answers from Drop's own dev copies.
const from = createRequire(import.meta.url)
const vega = {
  "vega@6": join(dirname(from.resolve("vega")), "vega.min.js"),
  "vega-lite@6": join(dirname(from.resolve("vega-lite")), "vega-lite.min.js"),
}

const months = ["2026-01", "2026-02", "2026-03"]
const names = Array.from({ length: 15 }, (_, i) => ({ name: `Repository ${i + 1}`, stars: 100 - i }))
const report = {
  title: "Display cases",
  subtitle: "Test data",
  filters: [{ field: "team", type: "list", label: "Teams", count: "byMonth" }],
  data: {
    totals: [{ balance: -1234 }],
    // Newest month first, so each team's last row is its first point.
    byMonth: months.toReversed().flatMap((month, i) => [
      { month, team: "Alpha", count: 30 - i },
      { month, team: "Beta", count: 10 + i },
    ]),
    repos: names,
    timestamps: [1769904000000, 1767225600000].map((x, i) => ({ x, y: i + 1, team: "Alpha" })),
    numericStrings: ["2", "10"].map((x, i) => ({ x, y: i + 1, team: "Alpha" })),
    categories: ["Zebra", "Apple"].map((x, i) => ({ x, y: i + 1, team: "Alpha" })),
  },
  top: [{ type: "stats", items: [{ label: "balance", value: { data: "totals", field: "balance" }, format: "money" }] }],
  views: [
    {
      id: "overview",
      label: "Overview",
      blocks: [
        ...[
          ["Timestamp line", "line", "timestamps", "temporal"],
          ["Timestamp area", "area", "timestamps", "temporal"],
          ["Numeric strings", "line", "numericStrings", "quantitative"],
          ["Nominal categories", "line", "categories", "nominal"],
        ].map(([title, chart, data, xType]) => ({
          type: "chart",
          title,
          chart,
          data,
          xType,
          x: "x",
          y: "y",
          ...(chart === "line" ? { series: "team" } : {}),
        })),
        { type: "chart", chart: "line", title: "Per month", data: "byMonth", x: "month", y: "count", series: "team" },
        {
          type: "table",
          title: "All at once",
          data: "repos",
          columns: [
            { field: "name", label: "Name" },
            { field: "stars", label: "Stars" },
          ],
        },
        {
          type: "table",
          title: "Five at a time",
          data: "repos",
          columns: [{ field: "name", label: "Name" }],
          limit: 5,
          more: 5,
        },
      ],
    },
  ],
}

test("line names, month ticks, a negative amount, headers and the table button read right", async () => {
  writeFileSync(join(dir, "report.json"), JSON.stringify(report))
  execFileSync("node", [join(skill, "scripts/build.mjs"), "report.json", "report.html"], { cwd: dir })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1300, height: 1400 } })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on("pageerror", (error) => errors.push(String(error)))
    await page.route("https://cdn.jsdelivr.net/npm/**", (route) => {
      const name = Object.keys(vega).find((key) => route.request().url().includes(`/npm/${key}/`))
      return name ? route.fulfill({ contentType: "text/javascript", body: readFileSync(vega[name]) }) : route.abort()
    })
    await page.route("https://fonts.googleapis.com/**", (route) => route.abort())
    await page.goto(`file://${join(dir, "report.html")}#overview`)
    await page.waitForFunction(() => document.querySelector('.rp-chart[data-state="ok"] svg'))
    const block = (title) => page.locator("section.rp-block").filter({ has: page.locator("h3", { hasText: title }) })

    // Each line's name sits at its last month, on the right, not at the first row of the data.
    const chart = block("Per month").locator("svg").first()
    const assertEndpoints = async (title, teams) => {
      // Reacquire the current SVG and measure all boxes in one browser task: resize can replace it.
      await expect
        .poll(() =>
          block(title).evaluate((section, teams) => {
            const svg = section.querySelector('.rp-chart[data-state="ok"] svg')
            if (!svg) return false
            const box = svg.getBoundingClientRect()
            if (!box.width) return false
            return teams.every((team) => {
              const label = [...svg.querySelectorAll(".role-mark text")].find((el) => el.textContent === team)
              const rect = label?.getBoundingClientRect()
              return rect && rect.width > 0 && rect.x > box.x + box.width * 0.6
            })
          }, teams),
        )
        .toBe(true)
    }
    await assertEndpoints("Per month", ["Alpha", "Beta"])
    for (const title of ["Timestamp line", "Numeric strings", "Nominal categories"]) {
      await assertEndpoints(title, ["Alpha"])
    }
    await expect.poll(() => block("Timestamp area").locator('.rp-chart[data-state="ok"] svg').count()).toBe(1)

    // Three months print three labels, one per month.
    await expect
      .poll(() => chart.locator('[aria-label^="X-axis"] .role-axis-label text').allTextContents())
      .toEqual(["Jan 2026", "Feb 2026", "Mar 2026"])

    // The minus stays with the figure; only the "$" prints small.
    const stat = page.locator(".rp-stat-value").first()
    assert.equal(await stat.textContent(), "-$1,234")
    assert.deepEqual(await stat.locator("small").allTextContents(), ["$"])

    // A text column's header is left-aligned over its text; a number column's is right-aligned over its numbers.
    const headers = block("All at once").locator("th")
    const align = (th) => th.evaluate((el) => getComputedStyle(el).textAlign)
    assert.match(await align(headers.filter({ hasText: "Name" })), /^(left|start)$/)
    assert.match(await align(headers.filter({ hasText: "Stars" })), /^(right|end)$/)

    // 12 of 15 rows show; the next step shows the rest, so the button says all.
    assert.equal(await block("All at once").locator(".rp-more").textContent(), "Show all 15")
    const more = block("Five at a time").locator(".rp-more")
    assert.equal(await more.textContent(), "Show 5 more")
    await more.press("Enter")
    assert.equal(await more.evaluate((button) => button === document.activeElement), true)
    assert.equal(await more.textContent(), "Show all 15")
    await page.keyboard.press("Space")
    assert.equal(await more.count(), 0)
    const table = block("Five at a time")
    assert.deepEqual(
      await table.locator("tbody .rp-rank").allTextContents(),
      names.map((_, i) => String(i + 1)),
    )
    assert.deepEqual(
      await table.locator("tbody td[data-field=name]").allTextContents(),
      names.map((row) => row.name),
    )
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}, 60_000)
