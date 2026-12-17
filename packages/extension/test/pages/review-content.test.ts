import mountReview from "virtual:drop-review"
import { afterEach, expect, test, vi } from "vite-plus/test"
import { defineContentScript } from "wxt/utils/define-content-script"
import type { PillStart } from "../../lib/host"
import { send } from "../../lib/messages"

vi.mock("virtual:drop-review", () => ({ default: vi.fn() }))
vi.mock("../../lib/messages", () => ({ send: vi.fn() }))

afterEach(() => {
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

test("a page exception replaces the toolbar only when crossing between Drops", async () => {
  vi.stubGlobal("defineContentScript", defineContentScript)
  const { default: script } = await import("../../entrypoints/review.content")
  const common = { connection: null, targets: [] }
  vi.mocked(send)
    .mockResolvedValueOnce({ ...common, drop: "https://team.example", pages: { only: false, paths: ["/mine"] } })
    .mockResolvedValueOnce({ ...common, drop: "https://personal.example", pages: { only: true, paths: ["/mine"] } })
  vi.mocked(mountReview).mockImplementation(() => {
    const element = document.createElement("drop-review")
    document.documentElement.append(element)
    globalThis.__dropReviewHost!.signal.addEventListener("abort", () => element.remove())
  })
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
