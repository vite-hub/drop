import { spawn } from "node:child_process"
import { once } from "node:events"
import { fileURLToPath } from "node:url"
import { expect, test } from "vite-plus/test"

const browsers = fileURLToPath(new URL("../harness/fidelity/browsers.mjs", import.meta.url))
const idle = "setInterval(() => {}, 1000)"
const runner = `
  import { spawn } from "node:child_process"
  import { stopWith } from ${JSON.stringify(browsers)}
  const child = spawn(process.execPath, ["-e", ${JSON.stringify(idle)}], { stdio: "ignore" })
  stopWith(child)
  console.log(child.pid)
  ${idle}
`

function running(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

test.each(["SIGTERM", "SIGINT"] as const)("%s to the fidelity harness stops its browser too", async (signal) => {
  const node = spawn(process.execPath, ["--input-type=module", "-e", runner], { stdio: ["ignore", "pipe", "inherit"] })
  const [line] = await once(node.stdout, "data")
  const pid = Number(line)
  try {
    expect(running(pid)).toBe(true)
    node.kill(signal)
    await once(node, "close")
    await expect.poll(() => running(pid)).toBe(false)
  } finally {
    if (running(pid)) process.kill(pid)
  }
})
