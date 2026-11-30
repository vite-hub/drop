import { createMarkdownParser, type Node } from "@comark/html/parse"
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
const hasLink = (node: Node): boolean =>
  isElement(node) && (node[1].href !== undefined || childrenOf(node).some(hasLink))

function linkTitle(body: Node[], href: string | undefined, id: string): Node[] {
  if (!href) return body
  const at = body.findIndex(isElement)
  const first = body[at]
  if (!first || !isElement(first) || !HEADINGS.has(first[0]) || hasLink(first))
    return [...body, ["p", {}, ["a", { href, class: "drop-task-source" }, id]]]
  const [tag, attrs, ...inside] = first
  return body.with(at, [tag, attrs, ["a", { href, class: "drop-task-link" }, ...inside]])
}

async function taskHtml([, attrs, ...children]: Element, fallbackId: string, state: State) {
  const id = (textValue(attrs.id)?.trim() || fallbackId).slice(0, MAX_QUIZ_ID)
  const href = safeHref(attrs.href)
  const slot = (name: string) => children.find((child): child is Element => slotName(child) === name)
  const body = linkTitle(
    children.flatMap((child) => {
      const name = slotName(child)
      if (name === undefined) return [child]
      return name === "default" && isElement(child) ? childrenOf(child) : []
    }),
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

const parseTasks = createMarkdownParser({})
const TASK_OPEN = /^\s*:{2,}task(?![\w-])/m
const FENCE = /^\s*(`{3,}|~{3,})/

function taskLines(markdown: string) {
  const lines: number[] = []
  let fence: string | undefined
  for (const [index, text] of markdown.split("\n").entries()) {
    const marks = FENCE.exec(text)?.[1]
    if (marks && (!fence || (marks[0] === fence[0] && marks.length >= fence.length))) fence = fence ? undefined : marks
    else if (!fence && TASK_OPEN.test(text)) lines.push(index + 1)
  }
  return lines
}

const tasksIn = (nodes: Node[]): Element[] =>
  nodes.flatMap((node) => (!isElement(node) ? [] : node[0] === "task" ? [node] : tasksIn(childrenOf(node))))

export async function taskIdProblems(markdown: string) {
  if (!TASK_OPEN.test(markdown)) return []
  const lines = taskLines(markdown)
  const seen = new Set<string>()
  return tasksIn((await parseTasks(markdown)).nodes).flatMap((task, index) => {
    const id = textValue(task[1].id)?.trim()
    const message = !id
      ? "This task has no #id."
      : id.length > MAX_QUIZ_ID
        ? `This task's #id is longer than ${MAX_QUIZ_ID} characters.`
        : seen.has(id)
          ? `Another task already uses #${id}.`
          : undefined
    if (id) seen.add(id)
    if (!message) return []
    const fix = "Give each task its own short #id that never changes, such as the issue key: :::task{#ENG-221}."
    return [{ line: lines[index] ?? 1, message: `${message} A decision is kept by its task's id.`, fix }]
  })
}
