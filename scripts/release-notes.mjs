// A release's notes are content/releases/<version>.md: what changed for the people who use Drop, with a title and a
// date in its front matter (RELEASING.md). The release workflow runs this:
//
//   node scripts/release-notes.mjs check <version>    fails unless that file has a title, a date and a body
//   node scripts/release-notes.mjs github <version>   reads the GitHub release's body on stdin and prints it with the
//                                                     notes above the commit list

import { readFileSync } from "node:fs"

// uppt's heading for the commit list in a release PR's body, which becomes the GitHub release's body.
const CHANGELOG = "## 👉 Changelog"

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
  const commits = body.indexOf(CHANGELOG)
  return `## ${notes.title}\n\n${notes.body}\n${commits < 0 ? "" : `\n${body.slice(commits).trimEnd()}\n`}`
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
