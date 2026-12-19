import assert from "node:assert/strict"
import { expect, test, vi } from "vite-plus/test"

const chunk = vi.hoisted(() => ({ state: "down" }))
vi.mock("pdfjs-dist", () => {
  if (chunk.state === "down") throw new Error("Failed to fetch dynamically imported module")
  return { GlobalWorkerOptions: {} }
})
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "/worker.mjs" }))

const { pdfjs } = await import("../../app/utils/pdf-pages.ts")

test("pdf.js loads on the next call after its chunk failed to download", async () => {
  await expect(pdfjs()).rejects.toThrow()
  chunk.state = "up"
  const lib = await pdfjs()
  assert.equal(lib.GlobalWorkerOptions.workerSrc, "/worker.mjs")
})
