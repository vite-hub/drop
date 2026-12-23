import { spawn } from "node:child_process"
import { once } from "node:events"
import { fileURLToPath } from "node:url"
import { expect, test } from "vite-plus/test"

const browsers = fileURLToPath(new URL("../harness/fidelity/browsers.mjs", import.meta.url))
const runner = `
  import { spawn } from "node:child_process"
  import { stopWith } from ${JSON.stringify(browsers)}
  const browser = "console.log('ready'); setTimeout(() => {}, 20_000)"
  stopWith(spawn(process.execPath, ["-e", browser], { stdio: ["ignore", "inherit", "ignore"] }))
  setTimeout(() => {}, 20_000)
`

test.each(["SIGTERM", "SIGINT"] as const)(
  "%s to the fidelity harness stops its browser too",
  async (signal) => {
    const harness = spawn(process.execPath, ["--input-type=module", "-e", runner], {
      stdio: ["ignore", "pipe", "inherit"],
    })
    await once(harness.stdout, "data")
    const signalled = Date.now()
    harness.kill(signal)
    // The browser holds the harness's stdout, so "close" waits for both to end.
    await once(harness, "close")
    expect(Date.now() - signalled).toBeLessThan(5_000)
  },
  30_000,
)
