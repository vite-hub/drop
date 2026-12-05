import { readFileSync } from "node:fs"

const UPPT_CHANGELOG_HEADING = "## 👉 Changelog"
const SITE = "https://drop.vitehub.dev"

export function parseNotes(markdown) {
  const [, head = "", body = ""] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(markdown) ?? []
  const field = (name) =>
    new RegExp(`^${name}:(.*)$`, "m")
      .exec(head)?.[1]
      .trim()
      .replace(/^(["'])(.*)\1$/, "$2") ?? ""
  const notes = { title: field("title"), date: field("date"), body: body.trim() }
  if (!notes.title) throw new Error("The notes need a `title` in their front matter.")
  if (!/^\d{4}-\d{2}-\d{2}$/.test(notes.date)) throw new Error("The notes need a `date` such as 2026-12-11.")
  if (!notes.body) throw new Error("The notes have a title and nothing under it.")
  return notes
}

export function githubBody(notes, body) {
  const commits = body.indexOf(UPPT_CHANGELOG_HEADING)
  // On GitHub a root-relative link or picture points nowhere, so they point at drop.vitehub.dev, which serves public/.
  const notesBody = notes.body.replaceAll("](/", `](${SITE}/`)
  return `## ${notes.title}\n\n${notesBody}\n${commits < 0 ? "" : `\n${body.slice(commits).trimEnd()}\n`}`
}

function read(version) {
  const file = `content/releases/${version}.md`
  try {
    return parseNotes(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"))
  } catch (error) {
    if (error.code === "ENOENT") throw new Error(`${file} doesn't exist.`, { cause: error })
    throw new Error(`${file}: ${error.message}`, { cause: error })
  }
}

if (import.meta.main) {
  const [command, version] = process.argv.slice(2)
  try {
    if (!version || (command !== "check" && command !== "github"))
      throw new Error("Usage: node scripts/release-notes.mjs <check|github> <version>")
    const notes = read(version)
    if (command === "github") process.stdout.write(githubBody(notes, readFileSync(0, "utf8")))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
