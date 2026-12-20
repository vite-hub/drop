import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { effectScope, onScopeDispose, ref } from "vue"
import { useTabCapture } from "../../app/composables/useTabCapture.ts"

afterEach(() => vi.unstubAllGlobals())

function display() {
  const track = Object.assign(new EventTarget(), {
    getSettings: () => ({ displaySurface: "browser" }),
    stop: vi.fn(),
  })
  return {
    get active() {
      return !track.stop.mock.calls.length
    },
    getVideoTracks: () => [track],
    getTracks: () => [track],
  }
}

function viewer() {
  const scope = effectScope()
  const share = vi.fn()
  const play = vi.fn(async () => {})
  vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia: share } })
  vi.stubGlobal("document", { createElement: () => ({ play }) })
  vi.stubGlobal("onScopeDispose", onScopeDispose)
  vi.stubGlobal("onBeforeUnmount", () => {})
  vi.stubGlobal("ref", ref)
  return { scope, share, play, capture: scope.run(useTabCapture) }
}

test("closing the viewer while choosing a tab releases a late share without playing it", async () => {
  const { scope, share, play, capture } = viewer()
  const choice = Promise.withResolvers()
  const tab = display()
  share.mockReturnValue(choice.promise)
  const pending = capture.start()
  scope.stop()
  choice.resolve(tab)
  await pending
  assert.equal(tab.active, false)
  assert.equal(play.mock.calls.length, 0)
  assert.equal(capture.active.value, false)
})

test("a playback failure releases the tab and lets the next capture start", async () => {
  const { scope, share, play, capture } = viewer()
  const first = display()
  const second = display()
  share.mockResolvedValueOnce(first).mockResolvedValueOnce(second)
  play.mockRejectedValueOnce(new Error("Playback failed"))
  await assert.rejects(capture.start(), /Playback failed/)
  assert.equal(first.active, false)
  await capture.start()
  assert.equal(capture.active.value, true)
  scope.stop()
  assert.equal(second.active, false)
})

test("stopping while playback starts keeps the capture stopped", async () => {
  const { scope, share, play, capture } = viewer()
  const playback = Promise.withResolvers()
  share.mockResolvedValue(display())
  play.mockReturnValue(playback.promise)
  const pending = capture.start()
  await vi.waitFor(() => assert.equal(play.mock.calls.length, 1))
  capture.stop()
  playback.resolve()
  await pending
  assert.equal(capture.active.value, false)
  scope.stop()
})
