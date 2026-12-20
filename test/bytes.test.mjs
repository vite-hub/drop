import assert from "node:assert/strict"
import { test, vi } from "vite-plus/test"
import { base64, fromBase64 } from "../shared/utils/bytes.ts"

test("base64 encodes only the requested image bytes, including padding", () => {
  const bytes = Uint8Array.of(0, 0xfb, 0xff, 0xff, 0)
  for (const [size, encoded] of ["", "+w==", "+/8=", "+///"].entries()) {
    const view = bytes.subarray(1, 1 + size)
    assert.equal(base64(view), encoded)
    assert.deepEqual(fromBase64(encoded), view)
  }
})

test("the Firefox 128 extension can encode an image without Buffer or toBase64", () => {
  const view = Uint8Array.of(0, 1, 0).subarray(1, 2)
  Object.defineProperty(view, "toBase64", { value: undefined })
  vi.stubGlobal("Buffer", undefined)
  try {
    assert.equal(base64(view), "AQ==")
  } finally {
    vi.unstubAllGlobals()
  }
})
