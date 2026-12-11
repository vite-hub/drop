import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { gzipSync } from "node:zlib"
import { parseArgs } from "node:util"

const ROUTES = {
  "/": "pages/index.vue",
  "/drops": "pages/drops/index.vue",
  "/d/[id]/[[slug]]": "pages/d/[id]/[[slug]].vue",
  "/drops/[id]": "pages/drops/[id].vue",
}
const STARTUP_RUNS = 5
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[\\d;]*m`, "g")
const subject = (line) => line.slice(line.indexOf("]") + 1).trim()

const gzipSize = (buffer) => gzipSync(buffer).length
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

const STATIC_IMPORT = /(?:^|[\n;}])\s*(?:import|export)\s*(?:[^"'()]*?\sfrom\s*)?["']([^"']+)["']/g

function startupGraph(serverDir, forbidden) {
  const entry = resolve(serverDir, "index.mjs")
  const seen = new Set([entry])
  const queue = [entry]
  while (queue.length) {
    const file = queue.pop()
    let source
    try {
      source = readFileSync(file, "utf8")
    } catch {
      continue
    }
    for (const [, spec] of source.matchAll(STATIC_IMPORT)) {
      if (!spec.startsWith(".")) continue
      const target = resolve(dirname(file), spec)
      if (!seen.has(target)) {
        seen.add(target)
        queue.push(target)
      }
    }
  }
  let rawBytes = 0
  let gzipBytes = 0
  const found = new Map()
  for (const file of seen) {
    let buffer
    try {
      buffer = readFileSync(file)
    } catch {
      continue
    }
    rawBytes += buffer.length
    gzipBytes += gzipSize(buffer)
    if (!forbidden.length) continue
    let sources = []
    try {
      sources = JSON.parse(readFileSync(`${file}.map`, "utf8")).sources ?? []
    } catch {}
    for (const pattern of forbidden) {
      const hit = sources.find((source) => source.includes(pattern))
      if (hit) found.set(pattern, { file: relative(serverDir, file), source: hit })
    }
  }
  return {
    files: seen.size,
    rawBytes,
    gzipBytes,
    forbiddenFound: [...found].map(([pattern, where]) => ({ pattern, ...where })),
  }
}

function workerUpload(outputDir) {
  const outdir = mkdtempSync(join(tmpdir(), "drop-perf-"))
  try {
    const out = execFileSync(
      "pnpm",
      [
        "exec",
        "wrangler",
        "deploy",
        "--dry-run",
        "--outdir",
        outdir,
        "--config",
        join(outputDir, "server/wrangler.json"),
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, NO_COLOR: "1" } },
    )
    const match = /Total Upload:\s*([\d.]+) KiB \/ gzip:\s*([\d.]+) KiB/.exec(out)
    if (!match) throw new Error("wrangler deploy --dry-run printed no 'Total Upload' line")
    return { rawKiB: Number(match[1]), gzipKiB: Number(match[2]) }
  } finally {
    rmSync(outdir, { recursive: true, force: true })
  }
}

function clientRoutes(publicDir) {
  const manifest = JSON.parse(readFileSync(join(publicDir, "manifest.json"), "utf8"))
  const entryKey = Object.keys(manifest).find((key) => manifest[key].isEntry && manifest[key].name === "entry")
  if (!entryKey) throw new Error("No entry chunk in manifest.json")
  const closure = (key) => {
    const keys = new Set()
    const visit = (k) => {
      if (keys.has(k) || !manifest[k]) return
      keys.add(k)
      for (const imported of manifest[k].imports ?? []) visit(imported)
    }
    visit(key)
    const js = new Set()
    const css = new Set()
    for (const k of keys) {
      js.add(manifest[k].file)
      for (const file of manifest[k].css ?? []) css.add(file)
    }
    return { js, css }
  }
  const sizeOf = (...keys) => {
    const js = new Set()
    const css = new Set()
    for (const key of keys) {
      const part = closure(key)
      part.js.forEach((file) => js.add(file))
      part.css.forEach((file) => css.add(file))
    }
    let jsRaw = 0
    let jsGzip = 0
    let cssBytes = 0
    for (const file of js) {
      const buffer = readFileSync(join(publicDir, file))
      jsRaw += buffer.length
      jsGzip += gzipSize(buffer)
    }
    for (const file of css) cssBytes += readFileSync(join(publicDir, file)).length
    return { jsRawBytes: jsRaw, jsGzipBytes: jsGzip, cssBytes, totalBytes: jsRaw + cssBytes, files: js.size + css.size }
  }
  const result = { entry: sizeOf(entryKey) }
  for (const [route, key] of Object.entries(ROUTES)) {
    if (!manifest[key]) throw new Error(`${key} is not in manifest.json`)
    result[route] = sizeOf(entryKey, key)
  }
  return result
}

function buildWarnings(logPath) {
  const log = readFileSync(logPath, "utf8").replaceAll(ANSI, "")
  const lines = log.split("\n").filter((line) => line.includes("INEFFECTIVE_DYNAMIC_IMPORT"))
  return {
    ineffectiveDynamicImports: lines.length,
    serverUtilsIneffectiveImports: lines.filter((line) => subject(line).startsWith("server/utils/")).length,
  }
}

function startupTiming(outputDir) {
  const dir = mkdtempSync(join(tmpdir(), "drop-startup-"))
  try {
    const runs = []
    for (let i = 0; i < STARTUP_RUNS; i++) {
      const profile = join(dir, `run-${i}.cpuprofile`)
      try {
        execFileSync(
          "pnpm",
          [
            "exec",
            "wrangler",
            "check",
            "startup",
            "--config",
            join(outputDir, "server/wrangler.json"),
            "--outfile",
            profile,
          ],
          { stdio: "pipe", encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } },
        )
      } catch (error) {
        const text = `${error.stdout ?? ""}${error.stderr ?? ""}`
        return { error: /ERROR\]\s*(.*)/.exec(text)?.[1]?.trim() ?? "wrangler check startup failed" }
      }
      const { nodes, samples, timeDeltas } = JSON.parse(readFileSync(profile, "utf8"))
      const idle = new Set(
        nodes
          .filter((node) => /^\((idle|program|garbage collector)\)$/.test(node.callFrame.functionName))
          .map((node) => node.id),
      )
      let busy = 0
      samples.forEach((id, index) => {
        if (!idle.has(id)) busy += timeDeltas[index + 1] ?? timeDeltas[index]
      })
      runs.push(busy / 1000)
    }
    return { runs: STARTUP_RUNS, medianNonIdleMs: Math.round(median(runs) * 10) / 10 }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export function measure({ outputDir = ".output", buildLog, startup = false, forbidden = [] } = {}) {
  const result = {
    workerStartupGraph: startupGraph(join(outputDir, "server"), forbidden),
    workerUpload: workerUpload(outputDir),
    clientRoutes: clientRoutes(join(outputDir, "public")),
  }
  if (buildLog) result.buildWarnings = buildWarnings(buildLog)
  if (startup) result.startupTiming = startupTiming(outputDir)
  return result
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: {
      out: { type: "string" },
      "build-log": { type: "string" },
      startup: { type: "boolean", default: false },
      forbid: { type: "string", multiple: true, default: [] },
      output: { type: "string", default: ".output" },
    },
  })
  const budgetForbidden = (() => {
    try {
      return JSON.parse(readFileSync("perf/budget.json", "utf8")).forbiddenStartupSources ?? []
    } catch {
      return []
    }
  })()
  const result = measure({
    outputDir: values.output,
    buildLog: values["build-log"] ?? process.env.PERF_BUILD_LOG,
    startup: values.startup,
    forbidden: [...new Set([...budgetForbidden, ...values.forbid])],
  })
  const json = `${JSON.stringify(result, null, 2)}\n`
  if (values.out) writeFileSync(values.out, json)
  else process.stdout.write(json)
}
