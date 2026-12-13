import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { test } from "vite-plus/test"
const { trimViteHubUiCss } = await import("../../scripts/vite-hub-ui-css.ts")

const source = readFileSync(createRequire(import.meta.url).resolve("@vite-hub/ui/styles.css"), "utf8")
const trimmed = trimViteHubUiCss(source)
const has = (css, part) => css.includes(part)

test("drop pages keep the styles of every @vite-hub/ui part Drop renders", () => {
  for (const part of [
    "[data-comment-trigger]",
    "[data-slot=comment-count]",
    "[data-slot=comment-card][data-kind=composer]",
    "[data-slot=comment-thread]",
    "[data-slot=comment-composer]",
    "[data-slot=comment-panel]",
    "[data-slot=comment-list-number]",
    "[data-slot=comment-list-body]",
    "[data-slot=comment-list-text]",
    "[data-slot=comment-list-meta]",
    "[data-slot=comment-selection-bar]",
    "[data-slot=prompt-input]",
    "[data-slot=attachment]",
    "[data-slot=avatar-stack]",
    "[data-slot=device-frame]",
    "[data-slot=copy-button]",
    "[data-slot=connection-status]",
    "[data-slot=relative-time]",
    "[data-slot=code-block]",
    ".vh-typeset",
    ".vh-editor-toolbar",
    ".vh-image-dialog",
    ".collaboration-carets__caret",
    "--vh-border:",
    "@keyframes connection-status-pulse",
    '@import "./comment-marks.css"',
  ])
    assert.ok(has(trimmed, part), `${part} keeps its rules`)
})

test("drop pages leave out the chat, agent, workspace and Console parts", () => {
  for (const part of [
    "[data-slot=agent-session]",
    "[data-slot=chat-session]",
    "[data-slot=tool-list]",
    "[data-slot=message-scroller]",
    "[data-slot=comment-page-island]",
    "[data-slot=filter-search]",
    ".vh-ws-shell",
    ".vh-primitive-rail",
    "comark-chat/style.css",
    "@xterm/xterm",
  ]) {
    assert.ok(has(source, part), `${part} is in @vite-hub/ui's stylesheet`)
    assert.ok(!has(trimmed, part), `${part} is trimmed`)
  }
  assert.ok(trimmed.length < source.length / 2)
})
