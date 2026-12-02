import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { computed, effectScope, nextTick, ref, watch } from "vue"
import { transpileModule } from "typescript"
import { test, vi } from "vite-plus/test"

const source = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const refresh = source.match(
  /(?:async function refreshUnseen\(\) \{[\s\S]*?\n\}\n)?function refreshComments\(\) \{[\s\S]*?\n\}/,
)[0]
const acknowledge = source.match(/const seenList = computed\([\s\S]*?\n\}\)\n/)[0]
const unread = source.match(/^const unseen = .*$(?:\nlet unseenRequest[\s\S]*?\n\))?/m)[0]
const build = new Function(
  "computed",
  "ref",
  "watch",
  "$fetch",
  "state",
  transpileModule(
    `
    const drop = computed(() => state.drop.data.value)
    const publishedComments = computed(() => state.comments.data.value)
    const commentsOpen = ref(false), commentsStatus = ref("open"), lightbox = ref(null)
    const me = ref({}), hasComments = ref(true), siteReview = undefined
    ${unread}
    ${refresh}
    ${acknowledge}
    return { commentsOpen, unseen, refreshComments }
    `,
    {},
  ).outputText,
)

function viewer() {
  const displayed = { id: "doc", version: 1, unseen: { count: 2 } }
  const data = ref(displayed)
  const state = {
    drop: { data, refresh: vi.fn(async () => (data.value = { id: "doc", version: 2 })) },
    comments: { data: ref([{ messageId: "first", version: 1, resolved: false, replies: [] }]), refresh: vi.fn() },
  }
  const fetch = vi.fn(async (_url, options) => (options.method === "PUT" ? undefined : { count: 1 }))
  const scope = effectScope()
  const view = scope.run(() => build(computed, ref, watch, fetch, state))
  return { data, fetch, scope, state, view }
}

test.each(["comment refresh", "acknowledgement"])(
  "%s updates the badge without following a new version",
  async (path) => {
    const { data, fetch, scope, state, view } = viewer()
    try {
      if (path === "comment refresh") view.refreshComments()
      else view.commentsOpen.value = true
      await nextTick()
      await vi.waitFor(() => assert.equal(view.unseen.value, 1))
      assert.equal(data.value.version, 1)
      assert.equal(state.drop.refresh.mock.calls.length, 0)
      assert.deepEqual(fetch.mock.calls.at(-1), ["/api/drops/doc/seen", { query: { v: 1 } }])
      if (path === "acknowledgement") {
        assert.deepEqual(fetch.mock.calls[0], ["/api/drops/doc/seen", { method: "PUT", body: { messages: ["first"] } }])
        assert.equal(view.commentsOpen.value, true)
      }
    } finally {
      scope.stop()
    }
  },
)
