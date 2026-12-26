import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import * as v from "valibot"
import { sendFile } from "../../app/utils/send-file.ts"
import { MIB } from "../../shared/quotas.ts"

afterEach(() => vi.unstubAllGlobals())

function upload(name, size) {
  const form = new FormData()
  form.set("file", new File([new Uint8Array(size)], name))
  return sendFile("/api/files", form, v.object({ id: v.string() }))
}

for (const [name, limit] of [
  ["page.HTML", 4],
  ["photo.jpg", 25],
]) {
  test(`${name} over the limit fails before opening a request`, async () => {
    const request = vi.fn()
    vi.stubGlobal("XMLHttpRequest", request)
    await assert.rejects(upload(name, limit * MIB + 1), {
      status: 413,
      statusText: `The file exceeds the ${limit} MiB limit.`,
    })
    assert.equal(request.mock.calls.length, 0)
  })

  test(`${name} at the limit reaches the network and reports a dropped connection`, async () => {
    class Request extends EventTarget {
      open() {}
      setRequestHeader() {}
      send() {
        this.dispatchEvent(new Event("error"))
      }
    }
    vi.stubGlobal("XMLHttpRequest", Request)
    await assert.rejects(upload(name, limit * MIB), { status: 0 })
  })
}
