import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { Builder, By, until } from "selenium-webdriver"
import firefox from "selenium-webdriver/firefox.js"
import { Command } from "selenium-webdriver/lib/command.js"
import { HTTP_PORT, startFixture } from "./drop-fixture.mjs"
import { report, results, step } from "./util.mjs"

const binary = process.argv[2] ?? process.env.DROP_E2E_FIREFOX
if (!binary) throw new Error("Pass the Firefox binary: node harness/onboarding-firefox.mjs <path>")
const headless = process.env.DROP_E2E_HEADED !== "1"
const source = fileURLToPath(new URL("../.output/firefox-mv3", import.meta.url))
const shots = join(results, "onboarding")
const out = { browser: "firefox", checks: {} }
mkdirSync(shots, { recursive: true })

const fixture = await startFixture()
const xpiDir = mkdtempSync(join(tmpdir(), "drop-onboarding-xpi-"))
const xpi = join(xpiDir, "drop.xpi")
execFileSync("zip", ["-qr", xpi, "."], { cwd: source })

const options = new firefox.Options().setBinary(binary).windowSize({ width: 960, height: 1000 })
if (headless) options.addArguments("-headless")
const service = new firefox.ServiceBuilder().addArguments("--allow-system-access")
const driver = await new Builder().forBrowser("firefox").setFirefoxOptions(options).setFirefoxService(service).build()

const button = (name) => driver.wait(until.elementLocated(By.xpath(`//button[normalize-space()="${name}"]`)), 10_000)
const statusText = () => driver.findElement(By.css("[data-testid=drop-status]")).getText()

async function checkAddress(allow) {
  await button("Check").click()
  await driver.setContext(firefox.Context.CHROME)
  try {
    await driver.wait(
      () =>
        driver.executeScript((grant) => {
          const prompt = document.getElementById("addon-webext-permissions-notification")
          if (!prompt?.getBoundingClientRect().width) return false
          const action = grant ? prompt.button : prompt.secondaryButton
          if (action.disabled) return false
          action.click()
          return true
        }, allow),
      10_000,
    )
  } finally {
    await driver.setContext(firefox.Context.CONTENT)
  }
}

try {
  out.version = (await driver.getCapabilities()).get("browserVersion")
  await driver.execute(new Command("install addon").setParameter("path", xpi).setParameter("temporary", true))

  out.checks.welcome = await step("the welcome tab renders", async () => {
    for (;;) {
      for (const handle of await driver.getAllWindowHandles()) {
        await driver.switchTo().window(handle)
        const url = await driver.getCurrentUrl()
        if (url.startsWith("moz-extension://") && url.endsWith("/welcome.html")) {
          const heading = await driver.wait(until.elementLocated(By.css("h1")), 5000)
          return { url, heading: await heading.getText() }
        }
      }
      await driver.sleep(250)
    }
  })

  out.checks.check = await step(
    "step 2 can retry a denied site permission and find a Drop on this computer",
    async () => {
      await button("Choose a Drop").click()
      await driver.findElement(By.xpath(`//label[contains(., "A team or self-hosted Drop")]`)).click()
      await driver.findElement(By.css("#drop-address")).sendKeys(`http://localhost:${HTTP_PORT}`)
      await checkAddress(false)
      await driver.wait(async () => (await statusText()).includes("Press Check and choose Allow"), 5000)
      await checkAddress(true)
      await driver.wait(async () => (await statusText()).startsWith("Found"), 10_000)
      const text = await statusText()
      writeFileSync(join(shots, "welcome-2-found-firefox.png"), await driver.takeScreenshot(), "base64")
      if (text !== `Found Acme Drop at localhost:${HTTP_PORT}.`) throw new Error(text)
      return text
    },
    35_000,
  )

  out.checks.pin = await step(
    "optional examples work with the Firefox toolbar button",
    async () => {
      await button("Continue").click()
      await driver.wait(until.elementLocated(By.xpath("//*[normalize-space()='Site access granted']")), 5000)
      await button("Skip for now").click()
      const ready = await driver.wait(until.elementLocated(By.css("[data-step=ready]")), 5000)
      const examples = await ready.findElement(By.css("[data-testid=try-pages]"))
      if (await examples.isDisplayed()) throw new Error("Examples should be optional")
      await ready.findElement(By.css("summary")).click()
      await driver.wait(until.elementIsVisible(examples), 5000)
      const text = await ready.getText()
      writeFileSync(join(shots, "welcome-examples-firefox.png"), await driver.takeScreenshot(), "base64")
      if (
        !text.includes("next to the address bar") ||
        !text.includes("Comments") ||
        text.includes("Pin Drop") ||
        text.includes("PDF")
      )
        throw new Error(text)
      return text
    },
    20_000,
  )
} finally {
  await driver.quit()
  fixture.close()
  rmSync(xpiDir, { recursive: true, force: true })
}

report(out, "onboarding-firefox")
