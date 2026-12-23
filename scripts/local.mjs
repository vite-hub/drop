import { execFile } from "node:child_process"
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

export function readText(path) {
  try {
    return readFileSync(path, "utf8")
  } catch (error) {
    if (error.code === "ENOENT") return undefined
    throw error
  }
}

export function readJson(path) {
  const text = readText(path)
  return text === undefined ? undefined : JSON.parse(text)
}

export function writePrivate(path, text) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const next = `${path}.${process.pid}`
  writeFileSync(next, text, { mode: 0o600 })
  renameSync(next, path)
}

export const writeJson = (path, data) => writePrivate(path, JSON.stringify(data, null, 2))

export function runCommand(command, args, { cwd, env, timeout = 60_000 }) {
  return new Promise((done, fail) => {
    const child = execFile(command, args, { cwd, env, timeout }, (error, stdout, stderr) => {
      if (error && typeof error.code === "string") fail(new Error(`Could not run ${command}: ${error.code}`))
      else done({ code: error ? (error.code ?? null) : 0, timedOut: Boolean(error?.killed), stdout, stderr })
    })
    child.stdin.end()
  })
}

export const failure = (name, { stderr, stdout, code, timedOut }) =>
  new Error(
    timedOut
      ? `${name} did not finish in time`
      : `${name} failed (${code}): ${(stderr || stdout).trim().split("\n").at(-1)}`,
  )
