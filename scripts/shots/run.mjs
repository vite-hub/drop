import { spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { withFixture } from "./fixture.mjs"

const output = new URL("../../.output/", import.meta.url)
const build = await readFile(new URL("nitro.json", output), "utf8").then(JSON.parse, () => ({}))
const entry = new URL("server/index.mjs", output)
if (build.preset !== "node-server" || !existsSync(entry)) {
  console.error("shots: build Drop for Node and SQLite first: VITEHUB_HOST=node DROP_DATABASE=sqlite pnpm build")
  process.exit(1)
}

await withFixture(fileURLToPath(entry), async (fixture, signal) => {
  for (const script of ["seed.mjs", "capture.mjs"]) {
    const step = spawn(process.execPath, [fileURLToPath(new URL(script, import.meta.url))], {
      env: { ...process.env, ...fixture },
      stdio: "inherit",
      signal,
    })
    const [code, killedBy] = await once(step, "close")
    if (code !== 0) throw new Error(`${script} failed (${killedBy ?? `exit ${code}`})`)
  }
})
