import { afterEach, describe, expect, test, vi } from "vite-plus/test"
import { fakeBrowser } from "wxt/testing/fake-browser"
import Options from "../../entrypoints/options/App.vue"
import Popup from "../../entrypoints/popup/App.vue"
import { dropTitle } from "../../lib/page"
import { linkTo } from "../fake-drop"
import { choose, DROP, press, render, settle, startBrowser } from "./browser"

afterEach(() => {
  document.body.innerHTML = ""
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function onSite(url: string) {
  const tab = await fakeBrowser.tabs.create({ url, active: true })
  // SAFETY: the fake types query() as returning void; the real API resolves to the matching tabs.
  vi.spyOn(fakeBrowser.tabs, "query").mockResolvedValue([tab] as never)
  // SAFETY: the popup injects through scripting, which the fake browser doesn't implement; the result isn't checked.
  vi.spyOn(fakeBrowser.scripting, "executeScript").mockResolvedValue([] as never)
  return tab
}

const switchFor = (wrapper: Awaited<ReturnType<typeof render>>, label: string) =>
  wrapper.findAll("[role=switch]").find((item) => item.attributes("aria-label") === label)!

describe("popup", () => {
  test("keeps Settings available if the background fails to load", async () => {
    await startBrowser()
    await onSite("https://www.example.com/")
    vi.spyOn(fakeBrowser.runtime, "sendMessage").mockRejectedValue(new Error("Background unavailable"))
    const wrapper = await render(Popup)
    expect(wrapper.get("[role=alert]").text()).toContain("Background unavailable")
    await press(wrapper, "Settings")
    expect(fakeBrowser.runtime.openOptionsPage).toHaveBeenCalled()
  })

  test("offers site access recovery for a saved account", async () => {
    const browser = await startBrowser()
    await fakeBrowser.storage.local.set({ drop: DROP })
    await linkTo(browser.drop)
    const tab = await onSite("https://www.example.com/")
    const wrapper = await render(Popup)
    const create = vi.spyOn(fakeBrowser.tabs, "create")
    expect(wrapper.find("[data-testid=account]").text()).toBe("Example Reviewer")
    await press(wrapper, "Restore site access")
    expect(create).toHaveBeenCalledWith({
      url: `${fakeBrowser.runtime.getURL("/welcome.html")}?from=popup&back=${tab.id}`,
    })
    expect(browser.asked).toEqual([])
  })

  test("opens the connection steps in a tab that survives the permission prompt", async () => {
    const browser = await startBrowser()
    const tab = await onSite("https://www.example.com/")
    const wrapper = await render(Popup)
    const create = vi.spyOn(fakeBrowser.tabs, "create")
    await press(wrapper, "Connect to Drop")
    expect(create).toHaveBeenCalledWith({
      url: `${fakeBrowser.runtime.getURL("/welcome.html")}?from=popup&back=${tab.id}`,
    })
    expect(browser.asked).toEqual([])
  })

  test("offers to connect, and keeps Drop on this site once the browser allows it", async () => {
    const browser = await startBrowser()
    await onSite("https://www.example.com:8443/pricing")
    const wrapper = await render(Popup)
    expect(wrapper.find("[data-testid=site]").text()).toBe("www.example.com:8443")
    expect(wrapper.text()).toContain("Connect to Drop")
    expect(wrapper.text()).toContain("Not connected")

    await switchFor(wrapper, "On this site").trigger("click")
    await settle()
    expect(browser.asked).toEqual(["https://www.example.com/*"])
    expect(await fakeBrowser.storage.local.get("kept")).toEqual({ kept: ["https://www.example.com:8443"] })
    expect(wrapper.find("[data-testid=site]").text()).toBe("www.example.com:8443")
    expect(switchFor(wrapper, "On this site").attributes("aria-checked")).toBe("true")
    await switchFor(wrapper, "On this site").trigger("click")
    await settle()
    expect(switchFor(wrapper, "On this site").attributes("aria-checked")).toBe("false")
    expect(wrapper.text()).not.toContain("On every page")
  })

  test.each(["chrome", "firefox"])(
    "%s retries a denied site without granting access to other sites",
    async (browserName) => {
      if (browserName === "firefox")
        vi.spyOn(fakeBrowser.runtime, "getURL").mockImplementation((path) => `moz-extension://test-extension-id${path}`)
      const { default: SitePopup } = await import("../../entrypoints/popup/App.vue")
      const browser = await startBrowser()
      await onSite("https://www.example.com/")
      browser.answers.permission = false
      const wrapper = await render(SitePopup)
      const site = switchFor(wrapper, "On this site")
      await site.trigger("click")
      await settle()
      expect(wrapper.text()).toContain("Turn this on again and choose Allow")
      expect(site.attributes("aria-checked")).toBe("false")
      expect(await fakeBrowser.storage.local.get("kept")).toEqual({})
      browser.answers.permission = true
      await site.trigger("click")
      await settle()
      expect(site.attributes("aria-checked")).toBe("true")
      expect(browser.asked).toEqual(["https://www.example.com/*", "https://www.example.com/*"])
    },
  )

  test("does not offer to keep the hand on Drop itself", async () => {
    await startBrowser()
    await onSite("https://drop.vitehub.dev/")
    const wrapper = await render(Popup)
    expect(wrapper.text()).toContain("This is your Drop.")
    expect(wrapper.find("[data-testid=site]").text()).toBe("ViteHub Drop")
    expect(wrapper.find("[role=switch]").exists()).toBe(false)
  })

  test("names a team Drop after its domain on its own pages, and other sites by their host", async () => {
    await startBrowser()
    await fakeBrowser.storage.local.set({ drop: DROP })
    await onSite(`${DROP}/d/abc`)
    const onDrop = await render(Popup)
    expect(onDrop.find("[data-testid=site]").text()).toBe("Example Drop")
    document.body.innerHTML = ""
    await onSite("https://www.example.org/")
    const elsewhere = await render(Popup)
    expect(elsewhere.find("[data-testid=site]").text()).toBe("www.example.org")
  })

  test("shows the account and turns the site switch on while the hand is on every page", async () => {
    const browser = await startBrowser({ hand: "everywhere" })
    await fakeBrowser.storage.local.set({ drop: DROP })
    await linkTo(browser.drop)
    await onSite("https://www.example.com/")
    const wrapper = await render(Popup)
    expect(wrapper.find("[data-testid=account]").text()).toBe("Example Reviewer")
    expect(wrapper.text()).not.toContain("Connect to Drop")
    const site = switchFor(wrapper, "On this site")
    expect(site.attributes("aria-checked")).toBe("true")
    expect(site.attributes("disabled")).toBeDefined()
    expect(wrapper.text()).toContain("Change this in Settings.")
    await press(wrapper, "Settings")
    expect(fakeBrowser.runtime.openOptionsPage).toHaveBeenCalled()
  })
})

describe("options", () => {
  test("restores site access without disconnecting the saved account", async () => {
    const browser = await startBrowser()
    await fakeBrowser.storage.local.set({ drop: DROP })
    await linkTo(browser.drop)
    const wrapper = await render(Options)
    await press(wrapper, "Restore site access")
    expect(browser.asked).toEqual([`${DROP}/*`])
    expect(fakeBrowser.identity.launchWebAuthFlow).not.toHaveBeenCalled()
    expect(wrapper.find("[data-testid=account]").text()).toBe("Connected as Example Reviewer")
    expect(wrapper.text()).not.toContain("Restore site access")
  })

  test("denying all sites in Settings keeps click-to-open", async () => {
    const browser = await startBrowser()
    browser.answers.permission = false
    const wrapper = await render(Options)
    await choose(wrapper, "On every page")
    expect(wrapper.find("[data-testid=hand-warning]").text()).toContain("read and change all your data")
    await press(wrapper, "Save")
    expect(browser.asked).toEqual(["<all_urls>"])
    expect(wrapper.find("[data-testid=hand-denied]").exists()).toBe(true)
    expect(await fakeBrowser.storage.local.get("hand")).toEqual({})
  })

  test("changes the Drop only after Use this Drop, and says that disconnects", async () => {
    const browser = await startBrowser()
    await fakeBrowser.storage.local.set({ drop: DROP })
    await linkTo(browser.drop)
    const wrapper = await render(Options)
    expect(wrapper.find("[data-testid=account]").text()).toBe("Connected as Example Reviewer")
    expect(wrapper.find<HTMLInputElement>("#drop-address").element.value).toBe("drop.example.com")

    await choose(wrapper, "drop.vitehub.dev")
    expect(wrapper.text()).toContain("Changing your Drop disconnects this browser.")
    await press(wrapper, "Use this Drop")
    expect(await fakeBrowser.storage.local.get("drop")).toEqual({})
    expect(wrapper.text()).toContain("Not connected")
    expect(wrapper.text()).not.toContain("Changing your Drop")
  })

  test("disconnects, saves the hand, and removes kept sites", async () => {
    const browser = await startBrowser()
    await fakeBrowser.storage.local.set({ drop: DROP, kept: ["https://www.example.com", "https://acme.example.com"] })
    browser.granted.add("https://www.example.com/*")
    await linkTo(browser.drop)
    const wrapper = await render(Options)

    await press(wrapper, "Disconnect")
    expect(await fakeBrowser.storage.local.get("link")).toEqual({})

    expect(wrapper.findAll("button").some((button) => button.text() === "Save")).toBe(false)
    await choose(wrapper, "On every page")
    await press(wrapper, "Save")
    expect(await fakeBrowser.storage.local.get("hand")).toEqual({ hand: "everywhere" })

    expect(wrapper.find("[data-testid=kept-sites]").text()).toContain("acme.example.com")
    await press(wrapper, "Remove www.example.com")
    expect(await fakeBrowser.storage.local.get("kept")).toEqual({ kept: ["https://acme.example.com"] })
    expect(browser.granted.has("https://www.example.com/*")).toBe(false)
  })

  test("shows the beta note only on a beta version", async () => {
    await startBrowser()
    vi.spyOn(fakeBrowser.runtime, "getManifest").mockReturnValue({ version: "0.1.0.7" } as never)
    const wrapper = await render(Options)
    expect(wrapper.find("[data-testid=beta]").text()).toContain("You're on the beta.")
  })
})

test.each([
  ["https://drop.vitehub.dev", "ViteHub Drop"],
  ["https://drop.acme.dev", "Acme Drop"],
  ["https://review.acme.co.uk", "Acme Drop"],
  ["https://acme.dev", "Acme Drop"],
  ["https://drop.acme.workers.dev", "Acme Drop"],
  ["http://localhost:3000", "Your team's Drop"],
  ["http://127.0.0.1:3000", "Your team's Drop"],
  ["http://[::1]:3000", "Your team's Drop"],
])("calls %s %s", (drop, title) => {
  expect(dropTitle(drop)).toBe(title)
})
