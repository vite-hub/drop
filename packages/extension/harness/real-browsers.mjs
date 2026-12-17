import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const headless = process.env.DROP_E2E_HEADED !== "1"
const output = (browser) => fileURLToPath(new URL(`../.output-e2e/${browser}-mv3`, import.meta.url))
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function until(check, what, ms = 15_000) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    const value = await check()
    if (value) return value
    await wait(200)
  }
  throw new Error(`waited for ${what}`)
}

const shadow = (fn) => `(${fn})(document.querySelector("drop-review")?.shadowRoot ?? document.createElement("div"))`

function replied(type, reply) {
  if (!reply?.ok) throw new Error(`${type}: ${reply?.error}`)
  return reply.value
}

export async function chromiumBrowser() {
  const { chromium } = await import("playwright")
  const extension = output("chrome")
  const profile = mkdtempSync(join(tmpdir(), "drop-real-chromium-"))
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless,
    viewport: null,
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      "--enable-unsafe-extension-debugging",
      "--window-size=1000,700",
    ],
  })
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"))
  const id = new URL(worker.url()).host
  const welcomeUrl = `chrome-extension://${id}/welcome.html`
  const welcome = await until(
    () => context.pages().find((page) => page.url() === welcomeUrl),
    "the welcome tab",
    45_000,
  ).catch(async (error) => {
    await context.close()
    throw error
  })

  return {
    version: context.browser()?.version(),
    async open(url) {
      const page = await context.newPage()
      await page.goto(url)
      return page
    },
    run: (page, fn, arg) => page.evaluate(fn, arg),
    async background(type, payload = {}) {
      const reply = await welcome.evaluate(
        ([kind, fields]) => chrome.runtime.sendMessage({ ...fields, type: kind }),
        [type, payload],
      )
      return replied(type, reply)
    },
    startLink: () =>
      welcome.evaluate(() => {
        globalThis.__link = undefined
        chrome.runtime.sendMessage({ type: "link.start" }).then(
          (reply) => {
            globalThis.__link = reply
          },
          (error) => {
            globalThis.__link = { ok: false, error: String(error) }
          },
        )
      }),
    linkResult: () => welcome.evaluate(() => globalThis.__link),
    async consent(prefix) {
      const page = await until(
        () => context.pages().find((item) => item.url().startsWith(prefix)),
        "the consent window",
        60_000,
      )
      const url = page.url().split("?")[0]
      await page.getByRole("button", { name: "Allow", exact: true }).click()
      return url
    },
    tokens: () =>
      welcome.evaluate(async () => {
        const { links, drop } = await chrome.storage.local.get(["links", "drop"])
        const link = links[drop]
        const key = `access:${link.id}`
        const access = (await chrome.storage.session.get(key))[key]
        return {
          access: access?.token,
          expiresAt: access?.expiresAt,
          refresh: link?.refreshToken,
          clientId: link?.clientId,
        }
      }),
    async press(page) {
      await page.bringToFront()
      const session = await context.browser().newBrowserCDPSession()
      const { targetInfos } = await session.send("Target.getTargets", { filter: [{ type: "tab" }] })
      const target = targetInfos.find((item) => item.url === page.url())
      await session.send("Extensions.triggerAction", { id, targetId: target.targetId })
      await session.detach()
    },
    async pill(page, css, { click, type } = {}) {
      const element = page.locator("drop-review").locator(css)
      if (type !== undefined) await element.fill(type)
      if (click) await element.click()
    },
    pillState: (page, fn) => page.evaluate(shadow(fn)),
    async clickAt(page, x, y) {
      await page.bringToFront()
      await page.mouse.click(x, y)
    },
    async close() {
      await context.close()
      rmSync(profile, { recursive: true, force: true })
    },
  }
}

export async function firefoxBrowser({ binary, localDomains }) {
  if (!binary) throw new Error("Pass the Firefox binary: node harness/real-drop.mjs firefox <path>")
  const { Builder, By, Origin } = await import("selenium-webdriver")
  const { default: firefox } = await import("selenium-webdriver/firefox.js")
  const { Command } = await import("selenium-webdriver/lib/command.js")
  const xpiDir = mkdtempSync(join(tmpdir(), "drop-real-xpi-"))
  const xpi = join(xpiDir, "drop.xpi")
  execFileSync("zip", ["-qr", xpi, "."], { cwd: output("firefox") })

  const options = new firefox.Options()
    .setBinary(binary)
    .setPreference("network.proxy.type", 0)
    .setPreference("network.dns.localDomains", localDomains.join(","))
    .setPreference("network.captive-portal-service.enabled", false)
  if (headless) options.addArguments("-headless")
  const service = new firefox.ServiceBuilder().addArguments("--allow-system-access")
  const driver = await new Builder().forBrowser("firefox").setFirefoxOptions(options).setFirefoxService(service).build()
  await driver.execute(new Command("install addon").setParameter("path", xpi).setParameter("temporary", true))

  async function find(test) {
    for (const handle of await driver.getAllWindowHandles()) {
      await driver.switchTo().window(handle)
      if (test(await driver.getCurrentUrl())) return handle
    }
    return undefined
  }
  const welcome = await until(() => find((url) => url.endsWith("/welcome.html")), "the welcome tab", 45_000).catch(
    async (error) => {
      await driver.quit()
      throw error
    },
  )

  async function run(handle, fn, arg) {
    await driver.switchTo().window(handle)
    const reply = await driver.executeAsyncScript(
      `const done = arguments[arguments.length - 1];` +
        `Promise.resolve().then(() => (${fn})(arguments[0])).then(` +
        `(value) => done({ ok: true, value }), (error) => done({ ok: false, error: String((error && error.message) || error) }))`,
      arg,
    )
    if (!reply.ok) throw new Error(reply.error)
    return reply.value
  }

  async function root(handle) {
    await driver.switchTo().window(handle)
    return (await driver.findElement(By.css("drop-review"))).getShadowRoot()
  }

  return {
    version: (await driver.getCapabilities()).get("browserVersion"),
    async open(url) {
      await driver.switchTo().newWindow("tab")
      await driver.get(url)
      return driver.getWindowHandle()
    },
    run,
    async background(type, payload = {}) {
      const reply = await run(
        welcome,
        ([kind, fields]) =>
          browser.runtime
            .sendMessage({ ...fields, type: kind })
            .catch((error) => ({ ok: false, error: String(error) })),
        [type, payload],
      )
      return replied(type, reply)
    },
    startLink: () =>
      run(welcome, () => {
        sessionStorage.removeItem("link")
        browser.runtime.sendMessage({ type: "link.start" }).then(
          (reply) => sessionStorage.setItem("link", JSON.stringify(reply)),
          (error) => sessionStorage.setItem("link", JSON.stringify({ ok: false, error: String(error) })),
        )
        return true
      }),
    linkResult: () => run(welcome, () => JSON.parse(sessionStorage.getItem("link") ?? "null")),
    async consent(prefix) {
      const handle = await until(() => find((url) => url.startsWith(prefix)), "the consent window", 60_000)
      await driver.switchTo().window(handle)
      const url = (await driver.getCurrentUrl()).split("?")[0]
      const allow = await until(
        async () => {
          const [button] = await driver.findElements(By.xpath("//button[normalize-space(.)='Allow']"))
          return button && (await button.isEnabled()) ? button : undefined
        },
        "the Allow button",
        30_000,
      )
      await allow.click()
      return url
    },
    tokens: () =>
      run(welcome, async () => {
        const { links, drop } = await browser.storage.local.get(["links", "drop"])
        const link = links[drop]
        const key = `access:${link.id}`
        const access = (await browser.storage.session.get(key))[key]
        return {
          access: access?.token,
          expiresAt: access?.expiresAt,
          refresh: link?.refreshToken,
          clientId: link?.clientId,
        }
      }),
    async press(handle) {
      await driver.switchTo().window(handle)
      await driver.setContext(firefox.Context.CHROME)
      try {
        await driver.executeScript(
          `for (const panel of document.querySelectorAll("panel")) if (panel.state === "open") panel.hidePopup()`,
        )
        await driver
          .findElement(By.css("#drop_vitehub_dev-browser-action .unified-extensions-item-action-button"))
          .click()
      } finally {
        await driver.setContext(firefox.Context.CONTENT)
      }
    },
    async pill(handle, css, { click, type } = {}) {
      const scope = css.startsWith("[data-action=")
        ? await (await (await root(handle)).findElement(By.css(".pill-actions"))).getShadowRoot()
        : await root(handle)
      const element = await scope.findElement(By.css(css))
      if (type !== undefined) await element.sendKeys(type)
      if (click) await element.click()
    },
    async pillState(handle, fn) {
      await driver.switchTo().window(handle)
      return driver.executeScript(`return ${shadow(fn)}`)
    },
    async clickAt(handle, x, y) {
      await driver.switchTo().window(handle)
      await driver.actions().move({ x, y, origin: Origin.VIEWPORT }).click().perform()
    },
    async close() {
      await driver.quit()
      rmSync(xpiDir, { recursive: true, force: true })
    },
  }
}
