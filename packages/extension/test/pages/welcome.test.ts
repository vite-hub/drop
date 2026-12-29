import { afterEach, describe, expect, test, vi } from "vite-plus/test"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { send } from "../../lib/messages"
import { DEFAULT_DROP } from "../../lib/page"
import { linkTo } from "../fake-drop"
import Welcome from "../../entrypoints/welcome/App.vue"
import { choose, DROP, press, render, settle, SIGN_IN_WINDOW, startBrowser, type } from "./browser"

afterEach(() => {
  document.body.innerHTML = ""
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const status = (wrapper: Awaited<ReturnType<typeof render>>) => wrapper.find("[data-testid=drop-status]").text()
const heading = (wrapper: Awaited<ReturnType<typeof render>>) => wrapper.find("h1").text()
const granted = (wrapper: Awaited<ReturnType<typeof render>>) => ({
  site: wrapper.find("[data-testid=grant-site]").attributes("data-done") === "true",
  account: wrapper.find("[data-testid=grant-account]").attributes("data-done") === "true",
})

function progress(wrapper: Awaited<ReturnType<typeof render>>) {
  const bar = wrapper.find("[data-testid=step]")
  if (!bar.exists()) return undefined
  const segments = bar.findAll("[aria-hidden=true]")
  const label = bar.get("span:not([aria-hidden])")
  expect(label.classes()).not.toContain("sr-only")
  return {
    label: label.text(),
    segments: segments.length,
    filled: segments.filter((segment) => segment.attributes("data-done") === "true").length,
  }
}

function mockWelcomeTab() {
  // SAFETY: the fake types getCurrent() as returning void; the real API resolves to the tab.
  vi.spyOn(fakeBrowser.tabs, "getCurrent").mockResolvedValue({ id: 9 } as never)
  return vi.spyOn(fakeBrowser.tabs, "remove").mockResolvedValue(undefined)
}

async function atStep2() {
  const browser = await startBrowser()
  const wrapper = await render(Welcome)
  await press(wrapper, "Choose a Drop")
  return { browser, wrapper }
}

async function checkOwn(address: string) {
  const { browser, wrapper } = await atStep2()
  await choose(wrapper, "team")
  await type(wrapper, "#drop-address", address)
  await wrapper.find("form").trigger("submit")
  await settle()
  return { browser, wrapper }
}

async function atConnect() {
  const found = await checkOwn("drop.example.com")
  await press(found.wrapper, "Continue")
  return found
}

const continueButton = (wrapper: Awaited<ReturnType<typeof render>>) =>
  wrapper.findAll("button").find((button) => button.text() === "Continue")!

describe("welcome", () => {
  test("Get started goes straight to the connection without making people choose a server", async () => {
    await startBrowser()
    const wrapper = await render(Welcome)
    await press(wrapper, "Get started")
    expect(heading(wrapper)).toBe("Connect to your Drop")
    expect(progress(wrapper)).toEqual({ label: "Step 2 of 2", segments: 2, filled: 2 })
  })

  test("choosing a server stays in the first step and focuses its heading", async () => {
    await startBrowser()
    const wrapper = await render(Welcome)
    expect(heading(wrapper)).toBe("Comment on any website")
    expect(progress(wrapper)).toEqual({ label: "Step 1 of 2", segments: 2, filled: 1 })
    await press(wrapper, "Choose a Drop")
    expect(heading(wrapper)).toBe("Where is your Drop?")
    expect(document.activeElement).toBe(wrapper.find("h1").element)
    expect(progress(wrapper)).toEqual({ label: "Step 1 of 2", segments: 2, filled: 1 })
    await press(wrapper, "Continue")
    expect(document.activeElement).toBe(wrapper.find("h1").element)
    expect(progress(wrapper)).toEqual({ label: "Step 2 of 2", segments: 2, filled: 2 })
  })

  test("skipping the connection also ends the progress bar", async () => {
    const { wrapper } = await atConnect()
    await press(wrapper, "Skip for now")
    expect(progress(wrapper)).toBeUndefined()
  })

  test("step 1 limits team visibility to shared reviews and does not promise screenshots", async () => {
    await startBrowser()
    const wrapper = await render(Welcome)
    const pitch = wrapper.get("[data-testid=pitch]").text()
    expect(pitch).toContain("On shared reviews, your team can reply.")
    expect(pitch).not.toMatch(/screenshot/i)
  })

  test("step 2 picks drop.vitehub.dev without asking the browser anything", async () => {
    const { browser, wrapper } = await atStep2()
    expect(wrapper.find("[role=radio][aria-checked=true]").exists()).toBe(true)
    expect(continueButton(wrapper).attributes("disabled")).toBeUndefined()
    await press(wrapper, "Continue")
    expect(browser.asked).toEqual([])
    expect(heading(wrapper)).toBe("Connect to your Drop")
    expect(wrapper.text()).toContain("drop.vitehub.dev")
  })

  test("step 2 finds an own Drop after the browser allows it", async () => {
    const { browser, wrapper } = await checkOwn("drop.example.com")
    expect(browser.asked).toEqual(["https://drop.example.com/*"])
    expect(status(wrapper)).toBe("Found Example Drop at drop.example.com.")
    await press(wrapper, "Continue")
    expect(await fakeBrowser.storage.local.get("drop")).toEqual({ drop: DROP })
    expect(heading(wrapper)).toBe("Connect to your Drop")
    expect(granted(wrapper)).toEqual({ site: true, account: false })
    expect(wrapper.text()).not.toContain("Choose Allow in your browser")
  })

  test("step 2 explains the browser's prompt before it shows", async () => {
    const { wrapper } = await atStep2()
    await choose(wrapper, "team")
    expect(status(wrapper)).toContain("choose Allow to check this address.")
    expect(continueButton(wrapper).attributes("disabled")).toBeDefined()
  })

  test.each([
    ["a typo", "not an address", "That isn't a web address. It looks like drop.example.com."],
    ["plain http", "http://drop.example.com", "Use an address that starts with https://."],
    ["an address nothing answers at", "drop.exmaple.com", "Nothing answers at drop.exmaple.com. Check the spelling"],
    ["a site that isn't a Drop", "www.example.com", "www.example.com is a website, but not a Drop."],
    ["a Drop that needs an update", "old.example.com", "This Drop needs an update before the extension works."],
    ["an address that redirects", "go.example.com", "go.example.com sends visitors on to another address."],
  ])("step 2 explains %s", async (_name, address, message) => {
    const { browser, wrapper } = await checkOwn(address)
    expect(status(wrapper)).toContain(message)
    expect(wrapper.find("[role=alert]").exists()).toBe(true)
    expect(continueButton(wrapper).attributes("disabled")).toBeDefined()
    expect(browser.granted.size).toBe(0)
  })

  test("step 2 offers the address a Drop says it lives at, and asks for it again", async () => {
    const { browser, wrapper } = await checkOwn("acme.example.com")
    expect(status(wrapper)).toContain("This Drop lives at drop.example.com.")
    await press(wrapper, "Use drop.example.com")
    expect(browser.asked).toEqual(["https://acme.example.com/*", "https://drop.example.com/*"])
    expect(status(wrapper)).toBe("Found Example Drop at drop.example.com.")
    expect(wrapper.find<HTMLInputElement>("#drop-address").element.value).toBe("drop.example.com")
  })

  test("step 2 says so when the browser doesn't allow the check", async () => {
    const browser = await startBrowser()
    browser.answers.permission = false
    const wrapper = await render(Welcome)
    await press(wrapper, "Choose a Drop")
    await choose(wrapper, "team")
    await type(wrapper, "#drop-address", "drop.example.com")
    await wrapper.find("form").trigger("submit")
    await settle()
    expect(status(wrapper)).toContain("Press Check and choose Allow.")
    expect(continueButton(wrapper).attributes("disabled")).toBeDefined()
    browser.answers.permission = true
    await wrapper.find("form").trigger("submit")
    await settle()
    await press(wrapper, "Continue")
    expect(granted(wrapper).site).toBe(true)
  })

  test("step 3 connects and shows the account", async () => {
    const { browser, wrapper } = await atConnect()
    await press(wrapper, "Connect")
    expect(browser.asked).toEqual([`${DROP}/*`])
    expect(heading(wrapper)).toBe("You're connected")
    expect(wrapper.find("[data-testid=account]").text()).toBe("Example Reviewer")
    expect(wrapper.text()).toContain("reviewer@example.com · drop.example.com")
  })

  test("site access comes first on hosted Drop and a denial can be retried", async () => {
    const browser = await startBrowser({ drop: DEFAULT_DROP })
    const wrapper = await render(Welcome)
    await press(wrapper, "Choose a Drop")
    await press(wrapper, "Continue")
    expect(granted(wrapper)).toEqual({ site: false, account: false })
    expect(wrapper.text()).toContain("Choose Allow in your browser")
    browser.answers.permission = false
    await press(wrapper, "Connect")
    expect(fakeBrowser.identity.launchWebAuthFlow).not.toHaveBeenCalled()
    expect(wrapper.find("[role=alert]").text()).toContain("Your browser blocked access to drop.vitehub.dev")
    browser.answers.permission = true
    browser.answers.consent = "deny"
    await press(wrapper, "Connect")
    expect(granted(wrapper)).toEqual({ site: true, account: false })
    expect(wrapper.find("[role=alert]").text()).toContain("choose Allow in Drop")
    browser.answers.consent = "approve"
    await press(wrapper, "Connect")
    expect(heading(wrapper)).toBe("You're connected")
    expect(browser.asked).toEqual([`${DEFAULT_DROP}/*`, `${DEFAULT_DROP}/*`])
  })

  test.each(["close", "cancel", "deny"] as const)("only account approval remains after %s", async (consent) => {
    const { browser, wrapper } = await atConnect()
    browser.answers.consent = consent
    await press(wrapper, "Connect")
    expect(heading(wrapper)).toBe("Connect to your Drop")
    expect(granted(wrapper)).toEqual({ site: true, account: false })
    expect(wrapper.find("[role=alert]").text()).toContain("Press Connect again and choose Allow in Drop.")
    browser.answers.consent = "approve"
    await press(wrapper, "Connect")
    expect(heading(wrapper)).toBe("You're connected")
    expect(browser.asked).toEqual([`${DROP}/*`])
  })

  test("Connect closes a sign-in window left open and both pages end connected", async () => {
    const { browser, wrapper } = await atConnect()
    browser.answers.consent = "hang"
    await press(wrapper, "Connect")
    expect(granted(wrapper)).toEqual({ site: true, account: false })
    browser.answers.consent = "approve"
    const again = await send("link.start", {})
    await settle()
    expect(browser.closed).toHaveBeenCalledExactlyOnceWith(SIGN_IN_WINDOW)
    expect(again.ok).toBe(true)
    expect(heading(wrapper)).toBe("You're connected")
    expect(wrapper.find("[role=alert]").exists()).toBe(false)
  })

  test("a sign-in window the extension can't find gets its own message", async () => {
    const { browser, wrapper } = await atConnect()
    browser.answers.consent = "busy"
    await press(wrapper, "Connect")
    expect(browser.closed).not.toHaveBeenCalled()
    const alert = wrapper.find("[role=alert]").text()
    expect(alert).toBe("A Drop sign-in window is still open. Close it, then press Connect again.")
  })

  test("changing the address clears its grant indicator and any previous consent error", async () => {
    const { browser, wrapper } = await atConnect()
    browser.answers.consent = "deny"
    await press(wrapper, "Connect")
    await press(wrapper, "Change address")
    await choose(wrapper, "drop.vitehub.dev")
    await press(wrapper, "Continue")
    expect(granted(wrapper).site).toBe(false)
    expect(wrapper.find("[role=alert]").exists()).toBe(false)
  })

  test.each(["popup", "draft"])("connects from a %s and takes you back to the page", async (source) => {
    history.replaceState(null, "", source === "popup" ? "/welcome.html?from=popup&back=42" : "/welcome.html?back=42")
    try {
      const browser = await startBrowser()
      await fakeBrowser.storage.local.set({ drop: DROP })
      const sourceWindow = await fakeBrowser.windows.create({ focused: false })
      if (sourceWindow?.id === undefined) throw new Error("Missing source window ID")
      const sourceTab = await fakeBrowser.tabs.create({ windowId: sourceWindow.id })
      const tabs: {
        update: (id: number, options: { active: boolean }) => Promise<typeof sourceTab | undefined>
      } = fakeBrowser.tabs
      const update = vi.spyOn(tabs, "update").mockResolvedValue(sourceTab)
      const focus = vi.spyOn(fakeBrowser.windows, "update")
      const remove = mockWelcomeTab()
      const wrapper = await render(Welcome)
      expect(heading(wrapper)).toBe("Connect to your Drop")
      expect(progress(wrapper)).toBeUndefined()
      expect(wrapper.text().includes("Press Send again")).toBe(source === "draft")
      browser.answers.consent = "deny"
      await press(wrapper, "Connect")
      expect(update).not.toHaveBeenCalled()
      expect(focus).not.toHaveBeenCalled()
      expect(remove).not.toHaveBeenCalled()
      browser.answers.consent = "approve"
      await press(wrapper, "Connect")
      expect(update).toHaveBeenCalledWith(42, { active: true })
      expect(update).toHaveBeenCalledBefore(focus)
      expect(focus).toHaveBeenCalledWith(sourceWindow.id, { focused: true })
      expect(focus).toHaveBeenCalledBefore(remove)
      expect(remove).toHaveBeenCalledWith(9)
    } finally {
      history.replaceState(null, "", "/")
    }
  })

  test.each(["Connect", "Cancel"])("%s still works when the source tab has closed", async (action) => {
    history.replaceState(null, "", "/welcome.html?back=42")
    try {
      await startBrowser({ drop: DEFAULT_DROP })
      vi.spyOn(fakeBrowser.tabs, "update").mockRejectedValue(new Error("Tab closed"))
      const remove = mockWelcomeTab()
      const wrapper = await render(Welcome)
      await press(wrapper, action)
      if (action === "Cancel") {
        expect(remove).toHaveBeenCalledWith(9)
        return
      }
      expect(heading(wrapper)).toBe("You're connected")
      expect(wrapper.text()).toContain("original tab is no longer available")
      expect(remove).not.toHaveBeenCalled()
      await press(wrapper, "Done")
      expect(remove).toHaveBeenCalledWith(9)
    } finally {
      history.replaceState(null, "", "/")
    }
  })

  test("skipping leaves the examples optional and still offers to connect", async () => {
    const { browser, wrapper } = await atConnect()
    await press(wrapper, "Skip for now")
    expect(heading(wrapper)).toBe("Try Drop without connecting")
    await press(wrapper, "Connect")
    expect(heading(wrapper)).toBe("You're connected")
    expect(browser.asked).toEqual([`${DROP}/*`])
    expect(await fakeBrowser.storage.local.get("hand")).toEqual({})
  })

  test("points unpinned Firefox users to the Extensions menu", async () => {
    const getURL = vi
      .spyOn(fakeBrowser.runtime, "getURL")
      .mockImplementation((path) => `moz-extension://test-extension-id${path}`)
    try {
      const { default: FirefoxWelcome } = await import("../../entrypoints/welcome/App.vue")
      await startBrowser()
      const wrapper = await render(FirefoxWelcome)
      await press(wrapper, "Choose a Drop")
      await press(wrapper, "Continue")
      await press(wrapper, "Skip for now")
      expect(wrapper.text()).toContain("Extensions menu")
    } finally {
      getURL.mockRestore()
    }
  })

  test("an already connected, pinned user keeps their site and global settings", async () => {
    const browser = await startBrowser({ hand: "everywhere", pinned: true, drop: DEFAULT_DROP })
    const kept = ["https://www.example.com"]
    await fakeBrowser.storage.local.set({ kept })
    await linkTo(browser.drop)
    const wrapper = await render(Welcome)
    await press(wrapper, "Choose a Drop")
    await press(wrapper, "Continue")
    expect(heading(wrapper)).toBe("You're connected")
    expect(wrapper.text()).toContain("next to the address bar")
    expect(wrapper.text()).not.toContain("Pin Drop")
    expect(wrapper.text()).not.toContain("Extensions menu")
    expect(browser.asked).toEqual([])
    expect(await fakeBrowser.storage.local.get(["hand", "kept"])).toEqual({ hand: "everywhere", kept })
  })

  test("restores missing site access without asking an existing account to reconnect", async () => {
    const browser = await startBrowser({ drop: DEFAULT_DROP })
    await linkTo(browser.drop)
    const wrapper = await render(Welcome)
    await press(wrapper, "Choose a Drop")
    await press(wrapper, "Continue")
    expect(granted(wrapper)).toEqual({ site: false, account: true })
    await press(wrapper, "Connect")
    expect(browser.asked).toEqual([`${DEFAULT_DROP}/*`])
    expect(fakeBrowser.identity.launchWebAuthFlow).not.toHaveBeenCalled()
    expect(heading(wrapper)).toBe("You're connected")
  })

  test("connecting completes setup without opening an example or requesting more permissions", async () => {
    const { browser, wrapper } = await atConnect()
    await press(wrapper, "Connect")
    expect(progress(wrapper)).toBeUndefined()
    expect(continueButton(wrapper)).toBeUndefined()
    expect(document.activeElement).toBe(wrapper.find("h1").element)
    expect(wrapper.find("[data-testid=try-pages]").element.closest("details")?.open).toBe(false)
    expect(wrapper.text()).toContain("Done")
    expect(wrapper.text()).toContain("Pin Drop")
    expect(wrapper.find("[data-testid=how]").text()).toContain("Comments")
    expect(wrapper.text()).not.toContain("On every page")
    expect(browser.asked).toEqual([`${DROP}/*`])
    expect(wrapper.find("[data-testid=shortcut]").text()).toMatch(/Alt\s*Shift\s*D/)
    const opened = vi.spyOn(fakeBrowser.tabs, "create")
    const pages = wrapper.findAll("[data-testid=try-pages] a")
    expect(pages.map((page) => page.attributes("href"))).toEqual([
      "https://arxiv.org/pdf/1706.03762",
      "https://en.wikipedia.org/wiki/Large_language_model",
      "https://github.com/vuejs/core",
    ])
    await pages[1]!.trigger("click")
    expect(opened).toHaveBeenCalledWith({ url: "https://en.wikipedia.org/wiki/Large_language_model" })
    expect(wrapper.find("[role=status]").text()).toBe("Opened in a new tab")
  })

  test("Change address keeps the Drop that step 2 found", async () => {
    const { wrapper } = await atConnect()
    await press(wrapper, "Change address")
    expect(status(wrapper)).toBe("Found Example Drop at drop.example.com.")
    expect(continueButton(wrapper).attributes("disabled")).toBeUndefined()
  })
})
