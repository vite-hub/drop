import { afterEach, describe, expect, test, vi } from "vite-plus/test"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { DEFAULT_DROP } from "../../lib/page"
import { linkTo } from "../fake-drop"
import Welcome from "../../entrypoints/welcome/App.vue"
import { choose, DROP, press, render, settle, startBrowser, type } from "./browser"

afterEach(() => {
  document.body.innerHTML = ""
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const status = (wrapper: Awaited<ReturnType<typeof render>>) => wrapper.find("[data-testid=drop-status]").text()
const heading = (wrapper: Awaited<ReturnType<typeof render>>) => wrapper.find("h1").text()

function mockWelcomeTab() {
  // SAFETY: the fake types getCurrent() as returning void; the real API resolves to the tab.
  vi.spyOn(fakeBrowser.tabs, "getCurrent").mockResolvedValue({ id: 9 } as never)
  return vi.spyOn(fakeBrowser.tabs, "remove").mockResolvedValue(undefined)
}

async function atStep2() {
  const browser = await startBrowser()
  const wrapper = await render(Welcome)
  await press(wrapper, "Get started")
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
  test("step 1 says what Drop does and moves focus to each step's heading", async () => {
    await startBrowser()
    const wrapper = await render(Welcome)
    expect(heading(wrapper)).toBe("Comment on any website")
    expect(wrapper.find("[data-testid=step]").text()).toBe("Step 1 of 3")
    await press(wrapper, "Get started")
    expect(heading(wrapper)).toBe("Where is your Drop?")
    expect(document.activeElement).toBe(wrapper.find("h1").element)
  })

  test("step 1 limits team visibility to shared reviews and does not promise screenshots", async () => {
    await startBrowser()
    const wrapper = await render(Welcome)
    const features = wrapper.get('[data-step="what"] ul').text()
    expect(features).toContain("On shared reviews, your team can see and reply to your comments.")
    expect(features).toContain("Your Drop saves comments, with screenshots when available.")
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
    expect(wrapper.text()).toContain("Site access granted")
    expect(wrapper.text()).toContain("Connect your account")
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
    expect(status(wrapper)).toContain("This Drop lives at drop.example.com. Use it?")
    await press(wrapper, "Use drop.example.com")
    expect(browser.asked).toEqual(["https://acme.example.com/*", "https://drop.example.com/*"])
    expect(status(wrapper)).toBe("Found Example Drop at drop.example.com.")
    expect(wrapper.find<HTMLInputElement>("#drop-address").element.value).toBe("drop.example.com")
  })

  test("step 2 says so when the browser doesn't allow the check", async () => {
    const browser = await startBrowser()
    browser.answers.permission = false
    const wrapper = await render(Welcome)
    await press(wrapper, "Get started")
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
    expect(wrapper.text()).toContain("Site access granted")
  })

  test("step 3 connects and shows the account", async () => {
    const { browser, wrapper } = await atConnect()
    await press(wrapper, "Connect")
    expect(browser.asked).toEqual([`${DROP}/*`])
    expect(heading(wrapper)).toBe("You're connected")
    expect(wrapper.find("[data-testid=account]").text()).toBe("Connected as Example Reviewer")
    expect(wrapper.text()).toContain("reviewer@example.com · drop.example.com")
  })

  test("site access comes first on hosted Drop and a denial can be retried", async () => {
    const browser = await startBrowser({ drop: DEFAULT_DROP })
    const wrapper = await render(Welcome)
    await press(wrapper, "Get started")
    await press(wrapper, "Continue")
    expect(wrapper.text()).toContain("Choose Allow in your browser")
    browser.answers.permission = false
    await press(wrapper, "Connect")
    expect(fakeBrowser.identity.launchWebAuthFlow).not.toHaveBeenCalled()
    expect(wrapper.find("[role=alert]").text()).toContain("Your browser blocked access to drop.vitehub.dev")
    browser.answers.permission = true
    browser.answers.consent = "deny"
    await press(wrapper, "Connect")
    expect(wrapper.text()).toContain("Site access granted")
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
    expect(wrapper.text()).toContain("Site access granted")
    expect(wrapper.find("[role=alert]").text()).toContain("Press Connect again and choose Allow in Drop.")
    browser.answers.consent = "approve"
    await press(wrapper, "Connect")
    expect(heading(wrapper)).toBe("You're connected")
    expect(browser.asked).toEqual([`${DROP}/*`])
  })

  test("changing the address clears its grant indicator and any previous consent error", async () => {
    const { browser, wrapper } = await atConnect()
    browser.answers.consent = "deny"
    await press(wrapper, "Connect")
    await press(wrapper, "Change address")
    await choose(wrapper, "drop.vitehub.dev")
    await press(wrapper, "Continue")
    expect(wrapper.text()).not.toContain("Site access granted")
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
      await press(wrapper, "Get started")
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
    await press(wrapper, "Get started")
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
    await press(wrapper, "Get started")
    await press(wrapper, "Continue")
    expect(wrapper.text()).toContain("Account connected")
    await press(wrapper, "Connect")
    expect(browser.asked).toEqual([`${DEFAULT_DROP}/*`])
    expect(fakeBrowser.identity.launchWebAuthFlow).not.toHaveBeenCalled()
    expect(heading(wrapper)).toBe("You're connected")
  })

  test("connecting completes setup without opening an example or requesting more permissions", async () => {
    const { browser, wrapper } = await atConnect()
    await press(wrapper, "Connect")
    expect(wrapper.find("[data-testid=step]").exists()).toBe(false)
    expect(continueButton(wrapper)).toBeUndefined()
    expect(document.activeElement).toBe(wrapper.find("h1").element)
    expect(wrapper.find("[data-testid=try-pages]").element.closest("details")?.open).toBe(false)
    expect(wrapper.text()).toContain("Done")
    expect(wrapper.text()).toContain("Pin Drop")
    expect(wrapper.text()).toContain("Comments")
    expect(wrapper.text()).toContain("Send")
    expect(wrapper.text()).not.toContain("On every page")
    expect(browser.asked).toEqual([`${DROP}/*`])
    expect(wrapper.find("[data-testid=shortcut]").text()).toMatch(/Or press\s+Alt\s*Shift\s*D\s+on any page\./)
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
