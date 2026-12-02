import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import ts from "typescript"
import { useRafFn, useTimeoutFn } from "@vueuse/core"
import { afterEach, test, vi } from "vite-plus/test"
import { ref } from "vue"
import { saveRetryDelay } from "../../app/utils/backoff.ts"

test("a board save that keeps failing waits twice as long each time, then keeps trying once a minute", () => {
  const delays = [1, 2, 3, 4, 5, 6, 20].map((failures) => saveRetryDelay(failures))
  assert.deepEqual(delays, [5000, 10_000, 20_000, 40_000, 60_000, 60_000, 60_000])
})

afterEach(() => vi.useRealTimers())

const source = readFileSync(new URL("../../app/components/viewer/ViewerBoard.vue", import.meta.url), "utf8")
const syncSource = source.slice(source.indexOf("function restoreSnapshot("), source.indexOf("</script>"))
const code = ts.transpileModule(syncSource, { compilerOptions: { target: ts.ScriptTarget.ESNext } }).outputText

function viewerSync(unsaved, fetch, emit = () => {}) {
  return new Function(
    "props",
    "emit",
    "saving",
    "unsaved",
    "$fetch",
    "reportClientError",
    "httpStatus",
    "errorText",
    "saveRetryDelay",
    "window",
    "document",
    "requestAnimationFrame",
    "ref",
    "useTimeoutFn",
    "useIntervalFn",
    "useRafFn",
    `${code}; return { sync, restoreSnapshot }`,
  )(
    { drop: { id: "board" } },
    emit,
    {},
    unsaved,
    fetch,
    (kind, error) => {
      if (kind === "board-pull") throw error
    },
    (error) => error.status,
    () => "refused",
    saveRetryDelay,
    { addEventListener() {}, removeEventListener() {} },
    { hidden: false },
    () => {},
    ref,
    useTimeoutFn,
    (callback, interval) => {
      const timer = setInterval(callback, interval)
      return { pause: () => clearInterval(timer) }
    },
    useRafFn,
  )
}

for (const status of [429, 503, 403, 413])
  test(`board sync ${status}: retries transient failures and parks permanent refusals`, async () => {
    vi.useFakeTimers()
    const unsaved = { value: undefined }
    const post = vi.fn().mockRejectedValueOnce({ status }).mockResolvedValue({})
    const scene = [{ id: "one", version: 1 }]
    const api = { getSceneElementsIncludingDeleted: () => scene, getSceneElements: () => [] }
    const { sync } = viewerSync(unsaved, (_url, options) =>
      options?.method === "POST" ? post() : Promise.resolve({ snapshot: { elements: [] } }),
    )
    const board = sync({ restoreElements: (elements) => elements }, api, [], true)
    board.onChange(scene)
    await vi.advanceTimersByTimeAsync(700)
    assert.equal(post.mock.calls.length, 1)
    assert.ok(unsaved.value)
    // Selection/pointer callbacks carry the same versions and must neither postpone nor restart a save.
    for (let n = 0; n < 120; n++) {
      board.onChange(scene)
      await vi.advanceTimersByTimeAsync(1000)
    }
    const transient = status === 429 || status === 503
    assert.equal(post.mock.calls.length, transient ? 2 : 1)
    assert.equal(unsaved.value === undefined, transient)
    board.stop()
    await vi.advanceTimersByTimeAsync(0)
  })

for (const kind of ["MCP note", "layer reorder"])
  test(`a commenter can answer after polling a normalized ${kind}, but not on a stale scene`, async () => {
    vi.useFakeTimers()
    const first = { id: "first", version: 1, versionNonce: 10, index: "a0" }
    const second = { id: "second", version: 1, versionNonce: 20, index: "a1" }
    const initial = [first, second]
    const elements =
      kind === "MCP note"
        ? [...initial, { id: "note", version: 1, versionNonce: 30, index: null }]
        : [{ ...first, version: 2, index: "a2" }, second]
    const emit = vi.fn()
    let snapshot = { snapshot: { elements }, decisionRevision: 42 }
    const fetch = vi.fn(async () => snapshot)
    const { sync, restoreSnapshot } = viewerSync({}, fetch, emit)
    const ex = {
      restoreElements: (input) =>
        input.map((element, index) =>
          element.index && (!index || input[index - 1].index < element.index)
            ? { ...element }
            : { ...element, index: `a${index}`, version: element.version + 1, versionNonce: 99 },
        ),
      reconcileElements: (local, remote) =>
        Array.from(new Map([...local, ...remote].map((element) => [element.id, element])).values()).sort(
          (left, right) => (left.index < right.index ? -1 : 1),
        ),
      CaptureUpdateAction: { NEVER: "NEVER" },
    }
    let scene = restoreSnapshot(ex, initial)
    const api = {
      getSceneElementsIncludingDeleted: () => scene,
      getAppState: () => ({}),
      updateScene: ({ elements: updated }) => {
        scene = updated
      },
    }
    const board = sync(ex, api, initial, false)
    await vi.advanceTimersByTimeAsync(3000)
    assert.deepEqual(
      scene.map(({ id }) => id),
      kind === "MCP note" ? ["first", "second", "note"] : ["second", "first"],
    )
    assert.deepEqual(emit.mock.lastCall, ["revision", 42])
    assert.equal(fetch.mock.calls.length, 1)

    snapshot = { ...snapshot, decisionRevision: 43 }
    scene = scene.map((element) => ({ ...element, version: element.version + 1 }))
    await vi.advanceTimersByTimeAsync(3000)
    assert.deepEqual(emit.mock.lastCall, ["revision", null])
    board.stop()
  })
