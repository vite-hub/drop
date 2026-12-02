import type { Node } from "@comark/html/parse"
import type { NodeHandler } from "@comark/html/render"
import { escapeUTF8 as escapeHtml } from "entities"
import { MAX_QUIZ_ID } from "#shared/quiz"
import { textValue } from "#shared/utils/text"

export const RETIRED_TAGS = ["queue", "task"]

type Element = Parameters<NodeHandler>[0]
type State = Parameters<NodeHandler>[1]

const isElement = (child: Node): child is Element => Array.isArray(child) && typeof child[0] === "string"
const childrenOf = ([, , ...children]: Element): Node[] => children
const slotName = (child: Node) => (isElement(child) && child[0] === "template" ? textValue(child[1].name) : undefined)

function safeHref(input: unknown) {
  const value = textValue(input)?.trim()
  if (!value) return
  try {
    const url = new URL(value)
    if (url.protocol === "http:" || url.protocol === "https:") return url.href
  } catch {}
}

async function renderEach(children: Node[], parent: Element, state: State) {
  let html = ""
  for (const child of children) html += await state.one(child, state, parent)
  return html
}

async function taskHtml([, attrs, ...children]: Element, fallbackId: string, state: State) {
  const id = (textValue(attrs.id)?.trim() || fallbackId).slice(0, MAX_QUIZ_ID)
  const href = safeHref(attrs.href)
  const label = escapeHtml(id)
  let body = ""
  let options = ""
  let context = ""
  for (const child of children) {
    const name = slotName(child)
    const inside = name !== undefined && isElement(child) ? childrenOf(child) : [child]
    if (name === undefined || name === "default") body += await renderEach(inside, ["div", {}], state)
    else if (name === "options") options = await renderEach(inside, ["div", {}], state)
    else if (name === "context") context = await renderEach(inside, ["p", {}], state)
  }
  return (
    `<article class="drop-task" data-quiz-id="${label}">` +
    `<p class="drop-task-id">${href ? `<a href="${escapeHtml(href)}">${label}</a>` : label}</p>${body}` +
    (options ? `<div class="drop-task-options">${options}</div>` : "") +
    (context ? `<aside class="drop-task-context">${context}</aside>` : "") +
    `</article>`
  )
}

export const renderQueue: NodeHandler = async (node, state) => {
  let n = 0
  let html = ""
  for (const child of childrenOf(node))
    html +=
      isElement(child) && child[0] === "task"
        ? await taskHtml(child, `task-${++n}`, state)
        : await state.one(child, state, node)
  return `<section class="drop-queue"><p class="drop-queue-retired">This queue is read-only. Tasks are now reviewed as drops in a folder.</p>${html}</section>`
}

export const renderTask: NodeHandler = (node, state) => taskHtml(node, "task", state)
