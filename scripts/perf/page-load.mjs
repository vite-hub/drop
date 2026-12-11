import { spawn, execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { createServer } from "node:net"
import { setTimeout as delay } from "node:timers/promises"
import { parseArgs } from "node:util"
import { chromium } from "playwright"

const MARKDOWN = `# The Field Guide to Reliable Releases

A practical release process turns a risky event into a sequence of small, visible checks. This guide follows a sample service from a developer's laptop through review and into production.

## Start with a small change

Before opening a pull request, run the focused checks and describe the user impact. Keep each change easy to review. A short feedback loop catches mistakes before they spread.

> [!TIP] Keep the rollback command beside the deployment steps so the person on call can find it quickly.

## What the pipeline checks

| Stage | Check | Owner |
| --- | --- | --- |
| Build | Compile the app and assets | CI |
| Review | Confirm behavior and migration safety | Maintainer |
| Preview | Open the changed route in a browser | Author |
| Release | Watch health metrics after deploy | On call |

## Example configuration

\`\`\`ts
export const release = {
  region: "eu-west",
  checks: ["typecheck", "unit", "smoke"],
  rollbackOn: "error-rate",
}
\`\`\`

A release candidate should include a clear version, a tested migration, and a short list of expected changes. Keep database work compatible with the previous app version so rollback stays possible.

## Before deployment

- Confirm the preview uses the latest commit.
- Check that the migration preserves existing records.
- Verify the health endpoint and the main user flow.
- Share the release window with the people who need to know.

## After deployment

Watch error rate, latency, and queue depth for several minutes. Compare them with the same period before release. If a metric crosses its agreed limit, roll back first and investigate with a stable service.

A good runbook records the decision, the command, and the result. Update it when the real release teaches the team something new.

## Ownership and communication

The release owner keeps the change moving and records the final decision. The reviewer checks that the proposed behavior matches the request, while the person on call watches the service after the change reaches production. Name each role in the pull request so the handoff does not depend on memory.

| Signal | Expected result | Response |
| --- | --- | --- |
| Error rate | At or below the normal range | Roll back if it stays high |
| Request latency | Within the service objective | Check traces and recent changes |
| Queue depth | Returning to its usual level | Pause producers if it keeps growing |

## Verify the result

Check one public page and one signed-in flow after the deployment. Compare the rendered content with the preview, then make sure links, images, and downloadable files still open. A passing health endpoint only confirms that the process is alive; it does not prove that the main user journey works.

Keep the observation window long enough to include normal traffic. Record the start time, the build identifier, and any unusual metric. If the team needs to investigate later, these details connect the report to the exact release.

## Improve the next run

After the release, remove steps that no longer catch problems and add a check for each failure that escaped. Keep examples small enough to run locally. A short, repeatable checklist gives the next owner a useful starting point without turning every release into a ceremony.
`

const DEFAULT_RUNS = 5
const PORT_RETRIES = 8
const waitForPort = async (url, child, startupError, logs) => {
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    const failure = startupError() ?? child.exitCode ?? child.signalCode
    if (failure !== null) throw new Error(`Preview exited early (${failure}):\n${logs()}`)
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1000) })
      await response.body?.cancel()
      return
    } catch {}
    await delay(250)
  }
  throw new Error(`Preview did not start at ${url}:\n${logs()}`)
}

async function freePort() {
  const server = createServer()
  await new Promise((resolveListen, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolveListen)
  })
  const { port } = server.address()
  await new Promise((resolveClose, reject) => server.close((error) => (error ? reject(error) : resolveClose())))
  return port
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2)
}
const quote = (value) => `'${String(value).replaceAll("'", "''")}'`

function seedSql(id, blobKey) {
  const now = Date.now()
  return `INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('perf-benchmark-owner', 'Performance benchmark', 'perf@example.test', ${now}, ${now});\nINSERT INTO drops (id, owner_id, kind, title, filename, blob_key, content_type, size, version, slug, share, actor_kind, actor_name, created_at, updated_at, placed_at, lifetime) VALUES (${quote(id)}, 'perf-benchmark-owner', 'markdown', 'The Field Guide to Reliable Releases', 'field-guide.md', ${quote(blobKey)}, 'text/markdown', ${Buffer.byteLength(MARKDOWN)}, 1, 'field-guide-to-reliable-releases', 'public', 'agent', 'Performance benchmark', ${now}, ${now}, ${now}, 'keep');\nINSERT INTO drop_texts (drop_id, text) VALUES (${quote(id)}, ${quote(MARKDOWN)});\n`
}

function medianSummary(runs) {
  return Object.fromEntries(
    [
      "ttfbMs",
      "fcpMs",
      "lcpMs",
      "hydrationEndMs",
      "longTaskMs",
      "requests",
      "transferredBytes",
      "hydrationWarnings",
    ].map((key) => [key, median(runs.map((run) => run[key]))]),
  )
}

async function runLoad(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1365, height: 768 } })
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await cdp.send("Network.enable")
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true })
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
    connectionType: "cellular4g",
  })
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 })
  await page.addInitScript(() => {
    window.__perf = { fcp: null, lcp: null, longTaskMs: 0 }
    new PerformanceObserver((entries) => {
      for (const entry of entries.getEntries())
        if (entry.name === "first-contentful-paint") window.__perf.fcp = entry.startTime
    }).observe({ type: "paint", buffered: true })
    new PerformanceObserver((entries) => {
      const items = entries.getEntries()
      if (items.length) window.__perf.lcp = items.at(-1).startTime
    }).observe({ type: "largest-contentful-paint", buffered: true })
    new PerformanceObserver((entries) => {
      window.__perf.longTaskMs += entries.getEntries().reduce((sum, entry) => sum + entry.duration, 0)
    }).observe({ type: "longtask", buffered: true })
  })
  const requests = new Set()
  const errors = []
  page.on("request", (request) => requests.add(request))
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`))
  page.on("console", (message) => {
    if (message.type() === "warning" && /hydration|mismatch/i.test(message.text()))
      errors.push(`console: ${message.text()}`)
  })
  try {
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 90_000 })
    if (!response?.ok()) throw new Error(`Page returned ${response?.status() ?? "no response"}`)
    await page.waitForFunction(
      () => {
        const control = document.querySelector('[data-usage="more"]')
        const listeners = Object.getOwnPropertySymbols(control ?? {}).find((symbol) => symbol.description === "_vei")
        return Object.values(listeners ? control[listeners] : {}).some(
          (listener) => typeof listener?.value === "function",
        )
      },
      null,
      { timeout: 90_000 },
    )
    const hydrationEndMs = await page.evaluate(() => performance.now())
    await page.waitForLoadState("load", { timeout: 90_000 })
    await page.waitForTimeout(500)
    const metrics = await page.evaluate(() => {
      const navigation = performance.getEntriesByType("navigation")[0]
      const resources = performance.getEntriesByType("resource")
      return {
        ttfbMs: navigation.responseStart - navigation.requestStart,
        fcpMs: window.__perf.fcp,
        lcpMs: window.__perf.lcp,
        longTaskMs: window.__perf.longTaskMs,
        transferredBytes: navigation.transferSize + resources.reduce((sum, entry) => sum + entry.transferSize, 0),
      }
    })
    const markdownVisible = await page
      .frameLocator('iframe[title="The Field Guide to Reliable Releases"]')
      .getByRole("heading", { name: "The Field Guide to Reliable Releases" })
      .count()
    if (!markdownVisible) throw new Error("Seeded Markdown title did not render")
    return {
      ...metrics,
      hydrationEndMs,
      requests: requests.size,
      transferredBytes: Math.round(metrics.transferredBytes),
      hydrationWarnings: errors.length,
      errors,
    }
  } finally {
    await context.close()
  }
}

function compare(summary, baseline) {
  const keys = [
    "ttfbMs",
    "fcpMs",
    "lcpMs",
    "hydrationEndMs",
    "longTaskMs",
    "requests",
    "transferredBytes",
    "hydrationWarnings",
  ]
  return ["metric | baseline | current | change", "--- | ---: | ---: | ---:"]
    .concat(
      keys.map((key) => {
        const before = baseline.summary?.[key] ?? baseline[key]
        const current = summary[key]
        if (before === undefined) return `${key} | n/a | ${current} | n/a`
        const change = typeof before === "number" && typeof current === "number" ? current - before : "n/a"
        return `${key} | ${before} | ${current} | ${change}`
      }),
    )
    .join("\n")
}

async function main() {
  const { values } = parseArgs({
    options: {
      json: { type: "boolean", default: false },
      runs: { type: "string", default: String(DEFAULT_RUNS) },
      dir: { type: "string", default: process.cwd() },
      compare: { type: "string" },
    },
  })
  const runsCount = Number(values.runs)
  if (!Number.isInteger(runsCount) || runsCount < 1) throw new Error("--runs must be a positive integer")
  const dir = resolve(values.dir)
  const config = join(dir, ".output/server/wrangler.json")
  if (!existsSync(config)) throw new Error(`No built Worker at ${config}; build the project in --dir first`)
  const port = await freePort()
  const tempDir = mkdtempSync(join(tmpdir(), "drop-page-load-"))
  const stateDir = join(tempDir, "state")
  const seedFile = join(tempDir, "seed.sql")
  const markdownFile = join(tempDir, "field-guide.md")
  const id = `perf${Date.now().toString(36)}`
  const blobKey = `perf/${id}.md`
  const baseUrl = `http://127.0.0.1:${port}`
  const log = []
  let child
  let childClosed
  let browser
  const append = (chunk) => {
    log.push(chunk.toString())
    while (log.join("").length > 24_000) log.shift()
  }
  try {
    writeFileSync(seedFile, seedSql(id, blobKey))
    writeFileSync(markdownFile, MARKDOWN)
    const wrangler = (args) =>
      execFileSync("pnpm", ["exec", "wrangler", ...args], {
        cwd: dir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, NO_COLOR: "1" },
      })
    wrangler(["d1", "migrations", "apply", "DB", "--local", "--config", config, "--persist-to", stateDir])
    wrangler(["d1", "execute", "DB", "--local", "--config", config, "--persist-to", stateDir, "--file", seedFile])
    wrangler([
      "r2",
      "object",
      "put",
      `vitehub-drop/${blobKey}`,
      "--local",
      "--config",
      config,
      "--persist-to",
      stateDir,
      "--file",
      markdownFile,
      "--content-type",
      "text/markdown",
    ])
    const attempts = []
    for (let attempt = 0; attempt < PORT_RETRIES; attempt++) {
      child = spawn(
        "pnpm",
        [
          "exec",
          "wrangler",
          "dev",
          "--config",
          config,
          "--enable-containers=false",
          "--port",
          String(port),
          "--persist-to",
          stateDir,
          "--var",
          "BETTER_AUTH_SECRET:drop-perf-local-only",
          "--var",
          "GITHUB_CLIENT_ID:drop-perf-local-client",
          "--var",
          "GITHUB_CLIENT_SECRET:drop-perf-local-secret",
          "--var",
          "DROP_ADMINS:perf@example.test",
        ],
        {
          cwd: dir,
          env: { ...process.env, NO_COLOR: "1" },
          stdio: ["ignore", "pipe", "pipe"],
        },
      )
      child.stdout.on("data", append)
      child.stderr.on("data", append)
      let spawnError
      child.on("error", (error) => (spawnError = error.message))
      childClosed = new Promise((closed) => child.once("close", closed))
      try {
        await waitForPort(
          baseUrl,
          child,
          () => spawnError,
          () => log.join(""),
        )
        break
      } catch (error) {
        attempts.push(error.message)
        child.kill("SIGTERM")
        await childClosed
        child = null
        if (attempt === PORT_RETRIES - 1) throw new Error(attempts.join("\n"), { cause: error })
      }
    }
    browser = await chromium.launch({ headless: true })
    const url = `${baseUrl}/d/${id}/field-guide-to-reliable-releases`
    const warmup = await runLoad(browser, url)
    if (warmup.hydrationWarnings) throw new Error(`Warmup has browser errors:\n${warmup.errors.join("\n")}`)
    const results = []
    for (let index = 0; index < runsCount; index++) {
      const result = await runLoad(browser, url)
      results.push(result)
      if (result.hydrationWarnings) throw new Error(`Run ${index + 1} has browser errors:\n${result.errors.join("\n")}`)
    }
    const result = {
      commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).trim(),
      url,
      throttling: { network: "Fast 4G, 150 ms RTT, 1.6 Mbps down, 750 Kbps up", cpu: "4x" },
      hydrationSignal: "DropViewer More control has a mounted Vue click handler",
      warmupDiscarded: true,
      runs: results,
      summary: medianSummary(results),
    }
    if (values.compare)
      result.comparison = compare(result.summary, JSON.parse(readFileSync(resolve(values.compare), "utf8")))
    if (values.json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    else {
      console.log(`Page load benchmark (${runsCount} cold runs; one warmup discarded)`)
      console.log(`Commit: ${result.commit}`)
      console.log(`Throttle: ${result.throttling.network}, ${result.throttling.cpu} CPU`)
      console.table(result.summary)
      if (result.comparison) console.log(result.comparison)
    }
  } catch (error) {
    throw new Error(`${error.message}\n${log.join("")}`, { cause: error })
  } finally {
    try {
      if (browser) await browser.close()
    } finally {
      try {
        if (child && child.exitCode === null && child.signalCode === null) {
          child.kill("SIGTERM")
          await Promise.race([childClosed, delay(5000)])
          if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL")
        }
      } finally {
        rmSync(tempDir, { recursive: true, force: true })
      }
    }
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
