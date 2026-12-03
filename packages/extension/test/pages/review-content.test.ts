import mountReview from "virtual:drop-review"
import { afterEach, expect, test, vi } from "vite-plus/test"
import { defineContentScript } from "wxt/utils/define-content-script"
import type { PillStart } from "../../lib/host"
import { send } from "../../lib/messages"

vi.mock("virtual:drop-review", () => ({ default: vi.fn() }))
vi.mock("../../lib/messages", () => ({ send: vi.fn() }))

afterEach(() => {
  document.querySelector("vitehub-pill")?.remove()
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
