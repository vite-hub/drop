import assert from "node:assert/strict"
import { cp, mkdtemp, mkdir, writeFile, readFile, access, rm } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { test, vi } from "vite-plus/test"

const require = createRequire(import.meta.resolve("vite-hub"))
const { hubRateLimit } = await import(pathToFileURL(require.resolve("@vite-hub/rate-limit/vite")))
const { hubAuth } = await import(pathToFileURL(require.resolve("@vite-hub/auth/vite")))
const { hubWebhooks } = await import(pathToFileURL(require.resolve("@vite-hub/webhooks/vite")))
const { hubDatabase } = await import(pathToFileURL(require.resolve("@vite-hub/database/vite")))
const { hubSchedule } = await import(pathToFileURL(require.resolve("@vite-hub/schedule/vite")))
const { hubContent } = await import(pathToFileURL(require.resolve("@vite-hub/content/vite")))

async function fixture(run) {
  const root = await mkdtemp(join(tmpdir(), "drop-generated-roots-"))
  try {
    await mkdir(join(root, "app"))
    await mkdir(join(root, "server"))
    await writeFile(join(root, "package.json"), '{"type":"module"}')
    await run(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test("Vercel generates only daily jobs including the Events recovery sweep", () =>
  fixture(async (root) => {
    vi.stubGlobal("defineNuxtConfig", (config) => config)
    vi.stubEnv("VITEHUB_HOST", "vercel")
    vi.stubEnv("DROP_WEBHOOK_HOSTS", "hooks.example.com")
    try {
      const { default: nuxt } = await import("../../nuxt.config.ts")
      await cp("server/schedules", join(root, "server/schedules"), { recursive: true })
      const schedule = hubSchedule(nuxt.vitehub.schedule)
      const plugins = [schedule, hubDatabase(), hubWebhooks({ database: true }), ...nuxt.vite.plugins]
      const config = { root, plugins, nitro: { preset: "vercel" }, command: "build", build: {} }
      await schedule.config(config, { command: "build", mode: "production" })
      await schedule.configResolved(config)
      const source = await readFile(join(root, ".vitehub/nitro/schedule/module.mjs"), "utf8")
      const routes = JSON.parse(source.match(/^const vercelRoutes = (.+)$/m)[1])
      assert.ok(routes.some(({ route }) => route.endsWith("/events/sweep")))
      for (const job of routes) assert.equal(job.schedule, "0 0 * * *", job.route)
    } finally {
      vi.unstubAllEnvs()
      vi.unstubAllGlobals()
    }
  }))

for (const command of ["build", "serve"]) {
  test(`Rate Limit generates Nitro files at the project root during ${command}`, () =>
    fixture(async (root) => {
      const plugin = hubRateLimit({ driver: "memory" })
      const config = { root: join(root, "app"), command, nitro: {}, plugins: [], build: {} }
      await plugin.config.handler(config, { command })
      await plugin.configResolved(config)
      for (const file of ["nitro/rate-limit/plugin.ts", "rate-limit/manifest.json"])
        await access(join(root, ".vitehub", file))
      const hints = JSON.parse(await readFile(join(root, ".vitehub/hints.json"), "utf8"))
      assert.equal(hints.command, command)
      assert.deepEqual(hints.hints, [])
      for (const file of config.nitro.plugins) await access(file)
      assert.ok(config.nitro.plugins.includes(join(root, ".vitehub/nitro/rate-limit/plugin.ts")))
      await assert.rejects(access(join(root, "app/.vitehub")), { code: "ENOENT" })
    }))
}

test("Auth generates ambient types and Nitro handlers at the project root", () =>
  fixture(async (root) => {
    const plugin = hubAuth()
    const config = { root: join(root, "app"), plugins: [] }
    await plugin.configResolved(config)
    await access(join(root, ".vitehub/types/auth.d.ts"))
    await access(join(root, ".vitehub/auth/route.ts"))
    await access(join(root, ".vitehub/auth/access-middleware.ts"))
    await assert.rejects(access(join(root, "app/.vitehub")), { code: "ENOENT" })
  }))

// ViteHub 0.1 exposes Content through shared operations, without a per-definition dev handler or path import.
test("Content discovers the project-root definition and contributes loadable operations", () =>
  fixture(async (root) => {
    await writeFile(join(root, "server/content.ts"), "export default {}\n")
    const plugin = hubContent()
    const config = { root: join(root, "app"), plugins: [plugin], resolve: { alias: [] } }
    await plugin.config.handler(config)
    await plugin.configResolved(config)
    const contributions = await plugin.vitehub.operations()
    assert.equal(contributions.length, 1)
    const [contribution] = contributions
    const runtime = await import(pathToFileURL(require.resolve(contribution.module)))
    const operations = await contribution.load()
    assert.equal(operations, runtime[contribution.export])
    assert.ok(operations.some((operation) => operation.name === "content.list"))
    await assert.rejects(access(join(root, "app/.vitehub")), { code: "ENOENT" })
  }))

test("Content contributes no operations when the project has no definition", () =>
  fixture(async (root) => {
    const plugin = hubContent()
    const config = { root: join(root, "app"), plugins: [plugin], resolve: { alias: [] } }
    await plugin.config.handler(config)
    await plugin.configResolved(config)
    assert.deepEqual(await plugin.vitehub.operations(), [])
  }))

// The registry that Webhooks installs at startup has a `wake` only when the build has Queue: without it a failed
// member delivery is `failed`, never retried. Drop's own plugin turns member endpoints on, as in nuxt.config.ts.
for (const queue of [true, false]) {
  test(`Webhooks installs ${queue ? "a wake for retries" : "no wake"} when the build has ${queue ? "" : "no "}Queue`, () =>
    fixture(async (root) => {
      const plugin = hubWebhooks({ database: true, queue })
      const drop = {
        name: "drop-webhooks",
        vitehub: { webhooks: { memberEndpoints: true, events: true, reason: "test" } },
      }
      const config = { root, plugins: [plugin, drop], nitro: {}, build: {} }
      await plugin.config.handler(config, { command: "build", mode: "production" })
      const registry = await readFile(join(root, ".vitehub/nitro/webhooks/registry.mjs"), "utf8")
      assert.equal(/\bwake:/.test(registry), queue)
      const context = { root, plugins: [plugin, drop] }
      const queues = await plugin.vitehub.queues(context)
      assert.deepEqual(
        queues.map((item) => item.name),
        queue ? ["vitehub-webhooks"] : [],
      )
    }))
}
