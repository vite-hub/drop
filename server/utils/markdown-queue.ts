import type { Node } from "@comark/html/parse"
import type { NodeHandler } from "@comark/html/render"
import { escapeUTF8 as escapeHtml } from "entities"
import { MAX_QUIZ_ID } from "#shared/quiz"
import { textValue } from "#shared/utils/text"

export const QUEUE_TAGS = ["queue", "task", "template"]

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

function optionsOf(slot: Element | undefined): Node[][] {
  const list = slot && childrenOf(slot).find((child) => isElement(child) && (child[0] === "ul" || child[0] === "ol"))
  if (!list || !isElement(list)) return []
  return childrenOf(list).flatMap((item) => (isElement(item) && item[0] === "li" ? [childrenOf(item)] : []))
}

async function mapInOrder<T>(items: T[], render: (item: T, index: number) => Promise<string>) {
  const parts: string[] = []
  for (const [index, item] of items.entries()) parts.push(await render(item, index))
  return parts
}

const renderEach = async (children: Node[], parent: Element, state: State) =>
  (await mapInOrder(children, (child) => state.one(child, state, parent))).join("")

const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"])

function linkTitle(body: Node[], href: string | undefined, id: string): Node[] {
  if (!href) return body
  const at = body.findIndex(isElement)
  const first = body[at]
  if (!first || !isElement(first) || !HEADINGS.has(first[0]))
    return [...body, ["p", {}, ["a", { href, class: "drop-task-source" }, id]]]
  const [tag, attrs, ...inside] = first
  return body.with(at, [tag, attrs, ["a", { href, class: "drop-task-link" }, ...inside]])
}

async function taskHtml([, attrs, ...children]: Element, fallbackId: string, state: State) {
  const id = (textValue(attrs.id)?.trim() || fallbackId).slice(0, MAX_QUIZ_ID)
  const href = safeHref(attrs.href)
  const slot = (name: string) => children.find((child): child is Element => slotName(child) === name)
  const body = linkTitle(
    children.filter((child) => slotName(child) === undefined),
    href,
    id,
  )
  const options = optionsOf(slot("options"))
  const context = slot("context")
  const label = escapeHtml(id)
  const optionItems = await mapInOrder(
    options,
    async (option, index) => `<li data-key="${index + 1}">${await renderEach(option, ["li", {}], state)}</li>`,
  )
  return (
    `<article class="drop-task" data-quiz-id="${label}" data-quiz-kind="task"><span data-key="done" hidden></span>` +
    `<div class="drop-task-body">${await renderEach(body, ["div", {}], state)}</div>` +
    (optionItems.length ? `<ol class="drop-task-options">${optionItems.join("")}</ol>` : "") +
    (context
      ? `<aside class="drop-task-context">${await renderEach(childrenOf(context), ["p", {}], state)}</aside>`
      : "") +
    `</article>`
  )
}

export const renderQueue: NodeHandler = async (node, state) => {
  const children = childrenOf(node)
  let n = 0
  const parts = await mapInOrder(children, (child) =>
    isElement(child) && child[0] === "task" ? taskHtml(child, `task-${++n}`, state) : state.one(child, state, node),
  )
  return `<section class="drop-queue" data-drop-queue>${parts.join("")}</section>`
}

export const renderTask: NodeHandler = (node, state) => taskHtml(node, "task", state)
