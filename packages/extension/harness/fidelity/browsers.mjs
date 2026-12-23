import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"

async function until(check, what, ms = 60_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    const value = await check()
    if (value) return value
  }
  throw new Error(`Waited for ${what}`)
}

// A signal ends node without the "exit" event, so each one exits by hand. Nothing can run on SIGKILL.
export function stopWith(child) {
  process.once("exit", () => child.kill())
  process.once("SIGINT", () => process.exit(130))
  process.once("SIGTERM", () => process.exit(143))
}

export async function startChromium(extension) {
  const { chromium } = await import("playwright")
  const profile = mkdtempSync(join(tmpdir(), "drop-fidelity-"))
  const child = spawn(
    chromium.executablePath(),
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      "--no-first-run",
      "--no-sandbox",
      "--hide-scrollbars",
      "--disable-lcd-text",
      "--font-render-hinting=none",
      "--force-color-profile=srgb",
      "--force-device-scale-factor=1",
      "--window-size=1366,855",
      "--enable-unsafe-swiftshader",
      "about:blank",
    ],
    { stdio: "ignore" },
  )
  stopWith(child)
  const portFile = join(profile, "DevToolsActivePort")
  await until(() => existsSync(portFile) && readFileSync(portFile, "utf8").includes("\n"), "Chromium")
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${readFileSync(portFile, "utf8").split("\n")[0]}`, {
    noDefaults: true,
  })
  const [context] = browser.contexts()
  const { name } = JSON.parse(readFileSync(join(extension, "manifest.json"), "utf8"))
  const worker = await until(async () => {
    for (const item of context.serviceWorkers())
      if ((await item.evaluate(() => chrome.runtime.getManifest().name)) === name) return item
    return undefined
  }, "the extension")
  const home = await context.newPage()
  await home.goto(new URL("/welcome.html", worker.url()).href)

  return {
    version: `Chromium ${browser.version()}`,
    ext: (fn, arg) => home.evaluate(fn, arg),
    async open(url, { width = 1366, height = 768, dark = false } = {}) {
      const page = await context.newPage()
      const tab = { page, requests: [], errors: [] }
      page.on("request", (request) => tab.requests.push(request.url()))
      page.on("console", (message) => message.type() === "error" && tab.errors.push(message.text()))
      page.on("pageerror", (error) => tab.errors.push(String(error)))
      await page.emulateMedia({ colorScheme: dark ? "dark" : "light" })
      await page.setViewportSize({ width, height })
      await page.goto(url)
      return tab
    },
    goto: (tab, url) => tab.page.goto(url),
    run: (tab, fn, arg) => (tab.framed ? tab.page.frames()[1] : tab.page).evaluate(fn, arg),
    async shot(tab) {
      await tab.page.bringToFront()
      const take = () => tab.page.screenshot({ animations: "allow", caret: "initial", timeout: 10_000 })
      return take().catch(take)
    },
    size: (tab, width, height) => tab.page.setViewportSize({ width, height }),
    front: (tab) => tab.page.bringToFront(),
    close: (tab) => tab.page.close(),
    async quit() {
      await browser.close()
      child.kill()
      await sleep(300)
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}

export async function startFirefox(extension) {
  const { Builder } = await import("selenium-webdriver")
  const { default: firefox } = await import("selenium-webdriver/firefox.js")
  const dir = mkdtempSync(join(tmpdir(), "drop-fidelity-"))
  const xpi = join(dir, "drop.xpi")
  execFileSync("zip", ["-qr", xpi, "."], { cwd: extension })
  const gecko =
    process.env.DROP_E2E_GECKODRIVER ?? `${homedir()}/.cache/selenium/geckodriver/linux64/0.37.1/geckodriver`
  const driver = await new Builder()
    .forBrowser("firefox")
    .setFirefoxOptions(
      new firefox.Options()
        .setBinary(process.env.DROP_E2E_FIREFOX ?? "/usr/bin/firefox")
        .enableBidi()
        .setPreference("layout.testing.overlay-scrollbars.always-visible", false)
        .setPreference("widget.gtk.overlay-scrollbars.enabled", true)
        .setPreference("ui.scrollbarFadeBeginDelay", 1)
        .setPreference("ui.scrollbarFadeDuration", 1)
        .setPreference("webgl.force-enabled", true)
        .setPreference("gfx.text.subpixel-position.force-disabled", true)
        .addArguments("-headless"),
    )
    .setFirefoxService(
      new firefox.ServiceBuilder(existsSync(gecko) ? gecko : undefined).addArguments("--allow-system-access"),
    )
    .build()
  await driver.manage().setTimeouts({ script: 60_000 })
  await driver.installAddon(xpi, true)
  const home = await until(async () => {
    for (const handle of await driver.getAllWindowHandles()) {
      await driver.switchTo().window(handle)
      if ((await driver.getCurrentUrl()).endsWith("/welcome.html")) return handle
    }
    return undefined
  }, "the welcome tab")
  const bidi = await driver.getBidi()

  async function evaluate(fn, arg) {
    const reply = await driver.executeAsyncScript(
      `const done = arguments[arguments.length - 1]; Promise.resolve((${fn})(arguments[0])).then((value) => done({ value }), (error) => done({ error: String(error) }))`,
      arg,
    )
    if (reply.error) throw new Error(reply.error)
    return reply.value
  }
  async function enter(tab) {
    await driver.switchTo().window(tab.handle)
    if (tab.framed) await driver.switchTo().frame(0)
  }
  const size = (tab, width, height) =>
    bidi.send({ method: "browsingContext.setViewport", params: { context: tab.handle, viewport: { width, height } } })
  async function scheme(dark) {
    await driver.setContext(firefox.Context.CHROME)
    await driver.executeScript(
      (value) => Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", value),
      dark ? 0 : 1,
    )
    await driver.setContext(firefox.Context.CONTENT)
  }

  return {
    version: `Firefox ${(await driver.getCapabilities()).get("browserVersion")}`,
    async ext(fn, arg) {
      await driver.switchTo().window(home)
      return evaluate(fn, arg)
    },
    async open(url, { width = 1366, height = 768, dark = false } = {}) {
      await scheme(dark)
      await driver.switchTo().newWindow("tab")
      const tab = { handle: await driver.getWindowHandle(), requests: [], errors: [] }
      await size(tab, width, height)
      await driver.get(url)
      return tab
    },
    async goto(tab, url) {
      await driver.switchTo().window(tab.handle)
      await driver.get(url)
    },
    async run(tab, fn, arg) {
      await enter(tab)
      return evaluate(fn, arg)
    },
    async shot(tab) {
      await driver.switchTo().window(tab.handle)
      return Buffer.from(await driver.takeScreenshot(), "base64")
    },
    size,
    front: (tab) => driver.switchTo().window(tab.handle),
    async close(tab) {
      await driver.switchTo().window(tab.handle)
      await driver.close()
      await driver.switchTo().window(home)
    },
    async quit() {
      await driver.quit()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
