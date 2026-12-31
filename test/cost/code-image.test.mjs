import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { renderCodeSvg } from "../../server/utils/code-image.ts"

test("code images preserve long internal whitespace without spending hundreds of milliseconds trimming it", async () => {
  await renderCodeSvg({ code: "warm up" })
  const tabs = "\t".repeat(19_000)
  const start = process.threadCpuUsage()
  const { svg } = await renderCodeSvg({ code: `<${tabs}>&\t \r\n\u00a0` })
  const { user } = process.threadCpuUsage(start)
  assert.ok(svg.includes(`&lt;${"  ".repeat(tabs.length)}&gt;&amp;</tspan>`))
  assert.ok(user < 250_000, `render used ${user / 1000} ms of CPU`)
})
