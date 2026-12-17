import comark from "comark-linter/doctor"
import { defineDoctorConfig } from "vite-doctor/config"
import vitehub from "vite-hub/doctor"

export default defineDoctorConfig({
  extends: [
    "nuxt/strict",
    "typescript/strict",
    "vue/strict",
    "vite/strict",
    "nitro/strict",
    "comark/recommended",
    "vitehub/recommended",
  ],
  extensions: [
    vitehub,
    // The skills and guides are the Markdown agents read and copy into drops, so they get the checks Drop runs when one publishes
    // (server/utils/markdown-document.ts lintMarkdown). content/docs is the docs site, made of Vue components a drop
    // can't use. Drop's skills endpoint adds pr-evidence's references/annotations.md and references/comark-ui/ from
    // comark-ui's own skill (server/utils/skills.ts), so links to them resolve only once served.
    comark({
      include: ["skills/**/*.md", "server/guide/**/*.md"],
      exclude: ["**/node_modules/**"],
      links: { skip: [/^references\/(?:annotations\.md|comark-ui\/)/] },
    }),
  ],
  rules: {
    // AGENTS.md asks for this line on every ViteHub workaround, so the next ViteHub bump finds it.
    "typescript/strict/no-comments": ["error", { apiDocs: "none", allow: ["^ Workaround: vite-hub/vitehub#\\d+$"] }],
    "vueuse/prefer-use-timers": "error",
    "nuxt/imports/prefer-alias-over-relative-parent": "off",
    "nitro/h3/prefer-nitro-h3": "off",
    "typescript/boundaries/no-inherited-key-lookup": "off",
    "typescript/boundaries/no-cross-realm-builtin-instanceof": "off",
    "vue/ssr/data-allow-mismatch-surgical": "off",
    "nuxt/middleware/no-route-middleware-api-security": [
      "warn",
      { guards: ["requireAdmin", "requireIdentity", "notesCaller"] },
    ],
  },
  overrides: [
    {
      files: ["app/server-app/**"],
      rules: {
        "nuxt/hydration/no-browser-global-in-universal-code": "off",
        "nuxt/hydration/no-browser-side-effects-in-setup": "off",
        "nuxt/hydration/prefer-usecookie-for-initial-client-state": "off",
      },
    },
    {
      files: ["app/components/ui/{Avatar,Button,Input,Kbd,RadioGroup,Switch}.vue"],
      rules: { "nuxt/imports/no-explicit-auto-import": "off" },
    },
    {
      files: ["skills/**"],
      rules: { "typescript/strict/no-comments": "off", "vueuse/prefer-use-timers": "off" },
    },
  ],
  suppressions: [
    {
      ruleId: "nuxt/imports/no-explicit-auto-import",
      file: "app/components/viewer/question-markdown.ts",
      reason:
        "The question reply renderer is also bundled and tested outside Nuxt, where Vue's h is not auto-imported.",
    },
    {
      ruleId: "nuxt/imports/no-explicit-auto-import",
      file: "app/lib/inbox-storage.client.ts",
      reason:
        "The offline Inbox e2e test bundles this file outside Nuxt (test/e2e/inbox-offline.mjs), where createLocalCache is not auto-imported.",
    },
    {
      ruleId: "nuxt/imports/no-explicit-auto-import",
      file: "app/components/viewer/ViewerDecision.vue",
      reason:
        "The viewer browser tests bundle this component outside Nuxt (test/viewer/paste-send-browser.test.mjs), where useDraft is not auto-imported.",
    },
    {
      ruleId: "vueuse/prefer-use-timers",
      file: "app/utils/frame-png.ts",
      reason:
        "A plain helper with no component lifecycle, also inlined into the Wrapped download browser test; its one timer revokes a blob URL after the download starts.",
    },
    {
      ruleId: "nuxt/imports/no-explicit-auto-import",
      file: "app/components/viewer/ViewerCommentField.vue",
      reason:
        "Keep the mention helpers explicit alongside the Person type in this mixed import. Nuxt supports the explicit import; the redundant-import warning is stylistic.",
    },
    {
      ruleId: "nuxt/middleware/no-route-middleware-api-security",
      file: "node_modules/*/vite-hub/dist/console/runtime/server/page-session.js",
      reason:
        "Public page-tool discovery filters every tool through its allowed callback: Console uses consoleAllowsRequest, and Comments checks Console access and read permission. Denied or failed checks expose no tool. Doctor cannot follow the bundled dispatcher.",
    },
    {
      ruleId: "nuxt/middleware/no-route-middleware-api-security",
      file: ".vitehub/nitro/comments/page-session.mjs",
      reason:
        "Generated re-export of the same public page-tool discovery handler. Comments checks Console section access and read permission in its allowed callback; denied or failed checks expose no tool. Doctor cannot follow the re-export and callback.",
    },
  ],
})
