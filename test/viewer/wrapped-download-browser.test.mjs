import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { stripTypeScriptTypes } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { CONTENT_SANDBOX, previewSandbox } from "../../app/utils/feedback.ts"
import { isFramePng } from "../../app/utils/frame-png.ts"
import { planDocument } from "../../shared/documents.ts"
import { parseFrameMessage } from "../../shared/frame-messages.ts"

test("the viewer accepts only bounded PNG download requests", async () => {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10]
  const image = new Blob([Uint8Array.from(signature)], { type: "image/png" })
  const request = { __drop: true, type: "download-png", name: "wrapped.png", image }
  assert.ok(await isFramePng(image))
  assert.ok(parseFrameMessage(request))
  assert.equal(parseFrameMessage({ ...request, name: "../wrapped.png" }), null)
  assert.equal(parseFrameMessage({ ...request, image: new Blob([image], { type: "text/html" }) }), null)
  assert.equal(parseFrameMessage({ ...request, image: new Blob([""], { type: "image/png" }) }), null)
  assert.equal(await isFramePng(new Blob(["not a PNG"], { type: "image/png" })), false)
})

test("Wrapped's Download PNG works in both HTML viewer sandboxes with host confirmation", async () => {
  const skill = fileURLToPath(new URL("../../skills/wrapped/", import.meta.url))
  const dir = mkdtempSync(join(tmpdir(), "wrapped-viewer-"))
  try {
    cpSync(join(skill, "references/example"), dir, { recursive: true })
    const deck = JSON.parse(readFileSync(join(dir, "wrapped.json"), "utf8"))
    const bars = deck.slides.findIndex((slide) => slide.layout === "bars")
    const ledgerFile = join(dir, "ledger.json")
    const ledger = JSON.parse(readFileSync(ledgerFile, "utf8"))
    const series = ledger[deck.slides[bars].list].value
    for (const row of series) row.value = 0
    writeFileSync(ledgerFile, JSON.stringify(ledger))
    await promisify(execFile)(process.execPath, [join(skill, "scripts/build.mjs"), dir])
    const html = planDocument("html", readFileSync(join(dir, "wrapped.html"), "utf8"), false)
    const helpers = stripTypeScriptTypes(readFileSync(new URL("../../app/utils/frame-png.ts", import.meta.url), "utf8"))
    const browser = await chromium.launch()
    try {
      for (const isolated of [false, true]) {
        const page = await browser.newPage({
          reducedMotion: "reduce",
          acceptDownloads: true,
          viewport: { width: 480, height: 900 },
        })
        const sandbox = isolated ? CONTENT_SANDBOX : previewSandbox("html")
        const origin = isolated ? "https://content.test" : "null"
        const source = isolated
          ? 'src="https://content.test/"'
          : `srcdoc="${html.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"`
        await page.route("https://content.test/**", (route) =>
          route.fulfill({ contentType: "text/html; charset=utf-8", body: html }),
        )
        await page.route("https://drop.test/", (route) =>
          route.fulfill({
            contentType: "text/html; charset=utf-8",
            body: `<iframe sandbox="${sandbox}" ${source} style="width:390px;height:844px"></iframe>
            <button type="button" hidden>Save PNG</button>
            <script type="module">
              ${helpers}
              const iframe = document.querySelector("iframe");
              const button = document.querySelector("button");
              addEventListener("message", async (event) => {
                if (event.source !== iframe.contentWindow || event.origin !== ${JSON.stringify(origin)}) return;
                const request = event.data;
                if (request?.type !== "download-png" || !await isFramePng(request.image)) return;
                button.hidden = false;
                button.onclick = () => saveFramePng(request.image, request.name);
              });
            </script>`,
          }),
        )
        await page.goto("https://drop.test/")
        const frame = page.frames()[1]
        await frame.waitForFunction(() => document.documentElement.dataset.ready === "true")
        await frame.evaluate((slide) => window.wrapped.go(slide), bars)
        assert.equal(await frame.locator(".is-active .br-num").innerText(), "0")
        assert.equal(await frame.locator(".is-active .br-peak").textContent(), `Peak · ${series[0].label}`)
        await frame.evaluate(() => window.wrapped.go(window.wrapped.count - 1))
        const downloaded = []
        page.on("download", (download) => downloaded.push(download))
        await frame.getByRole("button", { name: "Download PNG" }).click()
        await page.getByRole("button", { name: "Save PNG" }).waitFor()
        assert.equal(downloaded.length, 0)
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          page.getByRole("button", { name: "Save PNG" }).click(),
        ])
        assert.equal(download.suggestedFilename(), "fernwood-wrapped-2026.png")
        const png = readFileSync(await download.path())
        assert.equal(png.readUInt32BE(16), 1080)
        assert.equal(png.readUInt32BE(20), 1920)
        await page.close()
      }
    } finally {
      await browser.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 60_000)
