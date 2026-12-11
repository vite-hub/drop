import { readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { measure } from "./measure.mjs"

const { values } = parseArgs({
  options: { "build-log": { type: "string" }, budget: { type: "string", default: "perf/budget.json" } },
})
const budget = JSON.parse(readFileSync(values.budget, "utf8"))
const buildLog = values["build-log"] ?? process.env.PERF_BUILD_LOG
const measured = measure({ buildLog, forbidden: budget.forbiddenStartupSources ?? [] })

const rows = []
const walk = (limits, actual, path) => {
  for (const [key, limit] of Object.entries(limits)) {
    if (key.startsWith("_")) continue
    const label = [...path, key].join(".")
    if (typeof limit === "object" && !Array.isArray(limit)) walk(limit, actual?.[key], [...path, key])
    else if (typeof limit === "number") rows.push([label, actual?.[key], limit])
  }
}
for (const key of ["workerStartupGraph", "workerUpload", "clientRoutes"]) walk(budget[key] ?? {}, measured[key], [key])
if (measured.buildWarnings) {
  walk(budget.buildWarnings ?? {}, measured.buildWarnings, ["buildWarnings"])
  if (budget.maxServerUtilsIneffectiveImports !== undefined) {
    rows.push([
      "buildWarnings.serverUtilsIneffectiveImports",
      measured.buildWarnings.serverUtilsIneffectiveImports,
      budget.maxServerUtilsIneffectiveImports,
    ])
  }
} else {
  console.log("No build log (--build-log or PERF_BUILD_LOG): build warnings not checked.")
}

const failures = []
const lines = rows.map(([label, value, limit]) => {
  const ok = typeof value === "number" && value <= limit
  if (!ok) failures.push(`${label}: ${value ?? "missing"} is over the ceiling ${limit}`)
  return `${ok ? "pass" : "FAIL"}  ${label.padEnd(58)} ${String(value ?? "-").padStart(12)} / ${String(limit).padStart(12)}`
})
for (const hit of measured.workerStartupGraph.forbiddenFound) {
  failures.push(`forbidden source "${hit.pattern}" is in the Worker startup graph: ${hit.source} (via ${hit.file})`)
  lines.push(`FAIL  forbidden ${hit.pattern} in ${hit.file}`)
}
console.log(`${"".padEnd(6)}${"metric".padEnd(58)} ${"measured".padStart(12)} / ${"ceiling".padStart(12)}`)
console.log(lines.join("\n"))
if (failures.length) {
  console.error(`\nPerformance budget exceeded (${failures.length}):\n  ${failures.join("\n  ")}`)
  process.exit(1)
}
console.log(`\nPerformance budget: ${rows.length} metrics within their ceilings.`)
