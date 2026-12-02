import type { ComarkPlugin, Node } from "@comark/html/parse"
import type { NodeHandler } from "@comark/html/render"
import { escapeUTF8 as escapeHtml } from "entities"
import { defaultTreeAdapter as htmlTree, parseFragment, type DefaultTreeAdapterTypes as Html } from "parse5"
import {
  MAX_TASK_OPTION,
  MAX_TASK_OPTIONS,
  MAX_TASK_THREAD,
  MAX_TASK_TITLE,
  QUEUE_MARK,
  type QueueTask,
} from "#shared/queue"
import { MAX_DOC_BLOCKS, MAX_QUIZ_ID } from "#shared/quiz"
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

function taskParts(children: Node[]) {
  const slot = (name: string) => children.find((child): child is Element => slotName(child) === name)
  const body = children.flatMap((child) => {
    const name = slotName(child)
    if (name === undefined) return [child]
    return name === "default" && isElement(child) ? childrenOf(child) : []
  })
  return { body, options: optionsOf(slot("options")), context: slot("context") }
}

async function taskHtml([, attrs, ...children]: Element, fallbackId: string, state: State) {
  const id = (textValue(attrs.id)?.trim() || fallbackId).slice(0, MAX_QUIZ_ID)
  const parts = taskParts(children)
  const body = linkTitle(parts.body, safeHref(attrs.href), id)
  const { options, context } = parts
  const label = escapeHtml(id)
  const thread = safeHref(attrs.thread)
  const waits = thread && thread.length <= MAX_TASK_THREAD ? ` data-thread="${escapeHtml(thread)}"` : ""
  const optionItems = await mapInOrder(
    options,
    async (option, index) => `<li data-key="${index + 1}">${await renderEach(option, ["li", {}], state)}</li>`,
  )
  return (
    `<article class="drop-task" data-quiz-id="${label}" data-quiz-kind="task"${waits}><span data-key="done" hidden></span>` +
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

export const TASK_OPEN = /:task(?![\w-])/

interface TaskBlock {
  line: number
  id?: string
}

export const taskBlocks: ComarkPlugin<{ taskBlocks: TaskBlock[] }> = {
  name: "drop-task-blocks",
  post({ tokens, tree, parsedLines }) {
    let at = 0
    const lines = tokens.flatMap((token) => {
      if (token.map) at = token.map[0] + (parsedLines ?? 0) + 1
      return [token, ...(token.children ?? [])].flatMap((part) =>
        part.tag === "task" && !part.type.endsWith("_close") ? [at] : [],
      )
    })
    const shown = new Set(renderedTasks(tree.nodes))
    tree.meta.taskBlocks = tasksIn(tree.nodes).flatMap((task, index) =>
      shown.has(task) ? [{ line: lines[index] ?? 1, id: textValue(task[1].id)?.trim() || undefined }] : [],
    )
  },
}

const tasksIn = (nodes: Node[]): Element[] =>
  nodes.flatMap((node) =>
    !isElement(node) ? [] : node[0] === "task" ? [node, ...tasksIn(childrenOf(node))] : tasksIn(childrenOf(node)),
  )

function renderedTasks(nodes: Node[]): Element[] {
  return nodes.flatMap((node) => {
    if (!isElement(node)) return []
    if (node[0] !== "task") return renderedTasks(childrenOf(node))
    const { body, options, context } = taskParts(childrenOf(node))
    return [node, ...renderedTasks([...body, ...options.flat(), ...(context ? childrenOf(context) : [])])]
  })
}

export function taskIdProblems(tasks: TaskBlock[]) {
  const seen = new Set<string>()
  return tasks.flatMap(({ line, id }) => {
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
    return [{ line, message: `${message} A decision is kept by its task's id.`, fix }]
  })
}

const attribute = (node: Html.Element, name: string) => node.attrs.find((attr) => attr.name === name)?.value
const hasClass = (node: Html.Element, name: string) =>
  attribute(node, "class")
    ?.split(/[\t\n\f\r ]+/)
    .includes(name) ?? false

function firstElement(parent: Html.ParentNode, matches: (node: Html.Element) => boolean): Html.Element | undefined {
  for (const child of parent.childNodes) {
    if (!htmlTree.isElementNode(child)) continue
    if (matches(child)) return child
    const descendant = firstElement(child, matches)
    if (descendant) return descendant
  }
}

function textContent(node: Html.ChildNode): string {
  if (htmlTree.isTextNode(node)) return node.value
  return htmlTree.isElementNode(node) ? node.childNodes.map(textContent).join("") : ""
}

const words = (node: Html.Element | undefined) => (node ? textContent(node) : "").replace(/\s+/g, " ").trim()

export function queueTasks(html: string): QueueTask[] {
  if (!html.includes(QUEUE_MARK)) return []
  const queue = firstElement(parseFragment(html), (node) => attribute(node, QUEUE_MARK) !== undefined)
  if (!queue) return []
  return queue.childNodes
    .filter((child) => htmlTree.isElementNode(child))
    .flatMap((task) => {
      const id = attribute(task, "data-quiz-id")
      if (id === undefined || task.tagName !== "article" || !hasClass(task, "drop-task")) return []
      const children = task.childNodes.filter((child) => htmlTree.isElementNode(child))
      const body = children.find((node) => hasClass(node, "drop-task-body"))
      const heading = body && firstElement(body, (node) => /^h[1-6]$/.test(node.tagName))
      const options = children
        .filter((node) => hasClass(node, "drop-task-options"))
        .flatMap((list) => list.childNodes.filter((child) => htmlTree.isElementNode(child)))
        .filter((node) => node.tagName === "li" && attribute(node, "data-key") !== undefined)
        .slice(0, MAX_TASK_OPTIONS)
        .map((option) => words(option).slice(0, MAX_TASK_OPTION))
      const thread = attribute(task, "data-thread")
      return [
        {
          id,
          title: (words(heading) || words(body) || id).slice(0, MAX_TASK_TITLE),
          options,
          ...(thread ? { thread } : {}),
        },
      ]
    })
    .slice(0, MAX_DOC_BLOCKS)
}
