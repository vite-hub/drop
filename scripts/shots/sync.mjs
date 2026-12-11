import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../../", import.meta.url))
const manifest = JSON.parse(readFileSync(join(root, "shared/shots.json"), "utf8"))
const present = (shot) => !shot.planned || existsSync(join(root, "public/shots", `${shot.name}.png`))
const explore = manifest.filter((shot) => shot.explore && present(shot)).sort((a, b) => a.explore - b.explore)
if (explore.length > 5) throw new Error("Executor Explore takes at most 5 screenshots.")

const dest = join(root, "executor-app/ui/public/screenshots")
mkdirSync(dest, { recursive: true })
const wanted = new Set(explore.map((shot) => `${shot.name}.png`))
for (const file of readdirSync(dest)) if (!wanted.has(file)) rmSync(join(dest, file))
for (const shot of explore) {
  const from = join(root, "public/shots", `${shot.name}.png`)
  if (!existsSync(from)) throw new Error(`Missing ${from}`)
  copyFileSync(from, join(dest, `${shot.name}.png`))
}

const packagePath = join(root, "executor-app/package.json")
const pkg = JSON.parse(readFileSync(packagePath, "utf8"))
pkg.executor.screenshots = explore.map((shot) => ({ path: `ui/public/screenshots/${shot.name}.png`, alt: shot.alt }))
writeFileSync(packagePath, `${JSON.stringify(pkg, null, 2)}\n`)

const store = manifest.filter((shot) => shot.store).sort((a, b) => a.store - b.store)
const rows = [
  "| # | File | Shows | Caption |",
  "| --- | --- | --- | --- |",
  ...store.map(
    (shot) => `| ${shot.store} | \`${shot.name.replace("extension/", "")}.png\` | ${shot.alt} | ${shot.caption} |`,
  ),
]
const listing = join(root, "packages/extension/store/CHROME-LISTING.md")
const text = readFileSync(listing, "utf8")
const next = text.replace(
  /<!-- shots:start -->[\s\S]*?<!-- shots:end -->/,
  `<!-- shots:start -->\n${rows.join("\n")}\n<!-- shots:end -->`,
)
if (next !== text) writeFileSync(listing, next)
