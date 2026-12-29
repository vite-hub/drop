import { Script } from "node:vm"
import mountReview from "virtual:drop-review"
import { afterEach, expect, test, vi } from "vite-plus/test"
import { defineContentScript } from "wxt/utils/define-content-script"
import type { PillStart } from "../../lib/host"
import { send } from "../../lib/messages"

vi.mock("virtual:drop-review", () => ({ default: vi.fn() }))
vi.mock("../../lib/messages", () => ({ send: vi.fn() }))

afterEach(() => {
  globalThis.__dropExtension?.stop?.abort()
  document.querySelector("vitehub-pill")?.remove()
  document.querySelector("drop-review")?.remove()
  globalThis.__dropExtension = undefined
  globalThis.__dropReviewHost = undefined
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

test("does not mount when ViteHub's pill arrives while targets are loading", async () => {
  const targets = Promise.withResolvers<PillStart>()
  vi.mocked(send).mockReturnValueOnce(targets.promise)
  vi.stubGlobal("defineContentScript", defineContentScript)
  const { default: script } = await import("../../entrypoints/review.content")

  Reflect.apply(script.main, script, [])
  expect(send).toHaveBeenCalledWith("notes.targets", {})
  document.documentElement.append(document.createElement("vitehub-pill"))
  targets.resolve({ drop: "https://drop.example", connection: null, targets: [] })

  await targets.promise
  expect(mountReview).not.toHaveBeenCalled()
})

test("Add comment waits for slow targets and answers if the page takes over", async () => {
  vi.stubGlobal("defineContentScript", defineContentScript)
  const { fakeBrowser } = await import("wxt/testing/fake-browser")
  const { default: script } = await import("../../entrypoints/review.content")
  const targets = Promise.withResolvers<PillStart>()
  vi.mocked(send).mockReturnValueOnce(targets.promise)
  Reflect.apply(script.main, script, [])
  const first = vi.fn()
  const reply = vi.fn()
  void fakeBrowser.runtime.onMessage.trigger({ type: "pill.comment" }, {}, first)
  expect(first).not.toHaveBeenCalled()
  void fakeBrowser.runtime.onMessage.trigger({ type: "pill.comment" }, {}, reply)
  expect(first).toHaveBeenCalledWith(false)
  expect(reply).not.toHaveBeenCalled()
  void fakeBrowser.runtime.onMessage.trigger({ type: "pill.rules" }, {}, vi.fn())
  document.documentElement.append(document.createElement("vitehub-pill"))
  targets.resolve({ drop: "https://drop.example", connection: null, targets: [] })
  await vi.waitFor(() => expect(reply).toHaveBeenCalledWith(false))
  expect(mountReview).not.toHaveBeenCalled()
})

function mockToolbar() {
  vi.mocked(mountReview).mockImplementation(() => {
    const element = document.createElement("drop-review")
    document.documentElement.append(element)
    globalThis.__dropReviewHost!.signal.addEventListener("abort", () => element.remove())
  })
}

test.each(["close", "refresh"])("an old destination reply cannot undo a toolbar %s", async (action) => {
  vi.stubGlobal("defineContentScript", defineContentScript)
  const { fakeBrowser } = await import("wxt/testing/fake-browser")
  const { default: script } = await import("../../entrypoints/review.content")
  const team = { drop: "https://team.example", connection: null, targets: [] }
  vi.mocked(send).mockResolvedValue(team)
  mockToolbar()
  Reflect.apply(script.main, script, [])
  await vi.waitFor(() => expect(mountReview).toHaveBeenCalledOnce())

  const pending = Promise.withResolvers<{ drop: string }>()
  vi.mocked(send).mockClear().mockReturnValueOnce(pending.promise)
  const message = (type: string) => fakeBrowser.runtime.onMessage.trigger({ type }, {}, vi.fn())
  void message("pill.rules")
  expect(send).toHaveBeenLastCalledWith("destination.get", {})
  void message(action === "close" ? "pill.toggle" : "pill.rules")
  pending.resolve({ drop: "https://personal.example" })
  await pending.promise

  expect(send).not.toHaveBeenCalledWith("notes.targets", {})
  expect(document.querySelectorAll("drop-review")).toHaveLength(action === "close" ? 0 : 1)
})

test("a page exception replaces the toolbar only when crossing between Drops", async () => {
  vi.stubGlobal("defineContentScript", defineContentScript)
  const { default: script } = await import("../../entrypoints/review.content")
  const common = { connection: null, targets: [] }
  vi.mocked(send)
    .mockResolvedValueOnce({ ...common, drop: "https://team.example", pages: { only: false, paths: ["/mine"] } })
    .mockResolvedValueOnce({ ...common, drop: "https://personal.example", pages: { only: true, paths: ["/mine"] } })
  mockToolbar()
  Reflect.apply(script.main, script, [])
  await vi.waitFor(() => expect(mountReview).toHaveBeenCalledOnce())
  const team = globalThis.__dropReviewHost!
  history.pushState(null, "", "/other")
  team.pageChanged!()
  expect(team.signal.aborted).toBe(false)
  history.pushState(null, "", "/mine?tab=2")
  team.pageChanged!()
  expect(team.signal.aborted).toBe(true)
  await vi.waitFor(() => expect(globalThis.__dropReviewHost?.drop).toBe("https://personal.example"))
  expect(document.querySelectorAll("drop-review")).toHaveLength(1)
})

const ui = () => document.querySelector("drop-review")!.shadowRoot!

test("popup rules and SPA exceptions keep drafts with the original Drop and page", async () => {
  vi.stubGlobal("defineContentScript", defineContentScript)
  const { fakeBrowser } = await import("wxt/testing/fake-browser")
  const { reviewScript } = await import("../../../../shared/review-script")
  const { default: script } = await import("../../entrypoints/review.content")
  // Expose the shadow root and allow synthetic clicks only in this simulated browser.
  const source = reviewScript({ host: "extension" })
    .replace('mode: "closed"', 'mode: "open"')
    .replace("const trustedOnly = true", "const trustedOnly = false")
  const toolbar = new Script(source)
  vi.mocked(mountReview).mockImplementation(() => toolbar.runInThisContext())
  const team = "https://team.example"
  const personal = "https://personal.example"
  let override = false
  const attempts: unknown[] = []
  history.replaceState(null, "", "/team")
  vi.mocked(send).mockImplementation(async (type, payload) => {
    const only = override || location.pathname === "/mine"
    const drop = only ? personal : team
    if (type !== "review.host")
      return {
        drop,
        connection: drop,
        pages: { only, paths: ["/mine"] },
        targets: [
          {
            id: "shared",
            name: "Team",
            access: "Team",
            fields: only
              ? undefined
              : { type: "object", properties: { details: { type: "string", title: "Details" } } },
          },
        ],
        wholePageComments: true,
      }
    if (!("request" in payload)) throw new Error("Missing host request")
    if (payload.request.type === "session") return { name: "Ada", expiresAt: Date.now() + 60000 }
    if (
      payload.request.type === "call" &&
      payload.request.method === "POST" &&
      payload.request.path.endsWith("/replies")
    ) {
      attempts.push(payload.request.json)
      throw new Error("Lost response")
    }
    const item = {
      n: 1,
      body: drop,
      author: { name: "Ada" },
      createdAt: Date.now(),
      page: location.pathname,
      element: { selector: "body" },
      spot: { x: 10, y: 10 },
      images: [],
      replies: [],
    }
    return { status: 200, text: JSON.stringify({ threads: [item] }) }
  })
  const reply = () => ui().querySelector<HTMLTextAreaElement>(".reply textarea")!
  const comment = () => ui().querySelector<HTMLTextAreaElement>(".pop textarea")!
  async function mounted(drop: string) {
    await vi.waitFor(() => {
      expect(globalThis.__dropReviewHost?.drop).toBe(drop)
      expect(ui().querySelector(".pin")).toBeTruthy()
    })
  }
  Reflect.apply(script.main, script, [])
  await mounted(team)
  ui().querySelector<HTMLButtonElement>(".pin")!.click()
  reply().value = "Only for the team"
  reply().form!.requestSubmit()
  await vi.waitFor(() => expect(reply().readOnly).toBe(false))
  expect(attempts).toHaveLength(1)
  override = true
  void fakeBrowser.runtime.onMessage.trigger({ type: "pill.rules" }, {}, vi.fn())
  await mounted(personal)
  ui().querySelector<HTMLButtonElement>(".pin")!.click()
  expect(reply().value).toBe("")
  override = false
  void fakeBrowser.runtime.onMessage.trigger({ type: "pill.rules" }, {}, vi.fn())
  await mounted(team)
  expect(reply().value).toBe("Only for the team")
  reply().form!.requestSubmit()
  await vi.waitFor(() => expect(attempts).toHaveLength(2))
  expect(attempts[1]).toEqual(attempts[0])
  ui().querySelector(".pill-actions")!.shadowRoot!.querySelector<HTMLButtonElement>("[data-action=comments]")!.click()
  comment().value = "Unsent comment"
  const details = () => ui().querySelector<HTMLInputElement>("#field-details")!
  details().value = "A custom field"
  details().dispatchEvent(new Event("input"))
  const data = new DataTransfer()
  data.items.add(new File(["image"], "draft.png", { type: "image/png" }))
  comment().dispatchEvent(new ClipboardEvent("paste", { clipboardData: data }))
  history.pushState(null, "", "/mine")
  window.dispatchEvent(new PopStateEvent("popstate"))
  await mounted(personal)
  expect(comment().value).toBe("")
  expect(details()).toBeNull()
  history.pushState(null, "", "/team")
  window.dispatchEvent(new PopStateEvent("popstate"))
  await mounted(team)
  expect(comment().value).toBe("Unsent comment")
  expect(details().value).toBe("A custom field")
  expect(ui().querySelector('.pop img[alt="draft.png"]')).toBeTruthy()
})
