import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ModuleKind, transpileModule } from "typescript"
import { test } from "vite-plus/test"
import * as ui from "vite-hub/ui"
import * as vue from "vue"
import { compileScript, parse } from "vue/compiler-sfc"
import { renderToString } from "vue/server-renderer"
import { QuestionMarkdown } from "../../app/components/viewer/question-markdown.ts"
import { pullRequestProps } from "../../app/utils/pull-request.ts"

const path = new URL("../../app/components/viewer/ViewerPullRequest.vue", import.meta.url)
const { outputText } = transpileModule(
  compileScript(parse(readFileSync(path, "utf8")).descriptor, {
    id: "pull-request",
    inlineTemplate: true,
    templateOptions: { ssr: false },
  }).content,
  { compilerOptions: { module: ModuleKind.CommonJS } },
)
const modules = { vue, "vite-hub/ui": ui }

const pull = { url: "https://github.com/acme/app/pull/7", repo: "acme/app", number: 7 }
// What /api/drops/[id]/github-pull returns for an open pull request.
const response = {
  pull,
  details: {
    number: 7,
    title: "Keep the cursor in the search box",
    body: "Stops the **search box** losing focus. [Issue](/acme/app/issues/42)",
    state: "open",
    isDraft: false,
    author: { login: "ana", id: "1" },
    branches: { head: { ref: "fix/focus" }, base: { ref: "main" } },
    labels: [{ name: "bug", colour: "d73a4a" }],
    stats: { additions: 12, deletions: 3, changedFileCount: 2 },
    updatedAt: "2026-12-01T10:00:00.000Z",
    mergeState: "clean",
  },
  reviewers: [{ actor: { login: "lena", id: "2" }, state: "approved" }],
  checks: {
    summary: { state: "success", total: 1 },
    items: [{ id: "c1", name: "unit tests", state: "success" }],
  },
  errors: {},
}

const render = (data) => {
  const exports = {}
  const read = { data: vue.ref(data), error: vue.ref(), status: vue.ref("success"), refresh: async () => {} }
  new Function("require", "exports", "computed", "useGitHubPull", "pullRequestProps", "errorText", outputText)(
    (id) => modules[id],
    exports,
    vue.computed,
    () => read,
    pullRequestProps,
    (_error, fallback) => fallback,
  )
  const app = vue.createSSRApp(() =>
    vue.h(exports.default, {
      dropId: "d1",
      review: { ...pull, connected: true },
      refreshTarget: async () => {},
      open: true,
    }),
  )
  app.component("MessageMarkdown", QuestionMarkdown)
  app.component("ViewerGitHubReview", { template: "<form data-test='review-box'>Send review</form>" })
  return renderToString(app)
}

test("the Pull request tab shows the details, reviewers and checks under the review box", async () => {
  const html = await render(response)
  assert.match(html, /Keep the cursor in the search box/)
  assert.match(html, /Stops the <strong>search box<\/strong> losing focus\./)
  assert.ok(html.includes('href="https://github.com/acme/app/issues/42" target="_blank"'))
  assert.match(html, /lena/)
  assert.match(html, /fix\/focus/)
  assert.match(html, /bug/)
  assert.match(html, /1 check/i)
  assert.ok(html.indexOf("review-box") !== -1, "the review box renders")
  assert.ok(html.indexOf("review-box") < html.indexOf("Keep the cursor"), "the review box sits above the details")
})

test("the review box stays when GitHub could not be read", async () => {
  const html = await render({ pull, errors: { details: { code: "forbidden", message: "GitHub said no." } } })
  assert.match(html, /review-box/)
  assert.match(html, /GitHub said no\./)
})
