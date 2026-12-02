import { createMarkdownParser, type Node as ComarkNode } from "@comark/html/parse"
import attributes from "@comark/html/plugins/attributes"
import components from "@comark/html/plugins/components"
import taskList from "@comark/html/plugins/task-list"
import { HTTPError } from "h3"
import { MAX_QUIZ_ID } from "#shared/quiz"
import type { DropDecision } from "#shared/types"
import { textValue } from "#shared/utils/text"

export const MAX_QUESTIONS = 5
export const MAX_POLLS_MARKDOWN = 4000
const MAX_QUESTION = 160
const MAX_OPTION_TITLE = 160
const MAX_OPTION_DETAIL = 400
const MAX_NOTE = 80
const MIN_OPTIONS = 2
const MAX_OPTIONS = 9

const PROPS = new Set(["id", ":multiple", "multiple", "note"])
const parse = createMarkdownParser({ plugins: [taskList(), components(), attributes()], registerDefaultPlugins: false })

type Element = [string, Record<string, unknown>, ...ComarkNode[]]
const isElement = (node: ComarkNode): node is Element => Array.isArray(node) && typeof node[0] === "string"
const childrenOf = ([, , ...children]: Element) => children

function text(nodes: ComarkNode[]): string {
  return nodes
    .map((node) => {
      if (typeof node === "string") return node
      if (!isElement(node) || node[0] === "input") return ""
      return text(childrenOf(node)) + (node[0] === "p" || node[0] === "br" ? " " : "")
    })
    .join("")
}
const clean = (nodes: ComarkNode[]) => text(nodes).replace(/\s+/g, " ").trim()

const refuse = (message: string): never => {
  throw new HTTPError({ status: 400, message })
}

function within(value: string, max: number, what: string) {
  if (value.length > max) refuse(`${what} is ${value.length} characters; keep it to ${max}.`)
  return value
}

function option(item: Element, id: string): DropDecision["options"][number] {
  const [, props] = item
  const parts = childrenOf(item)
  const checkbox = (node: ComarkNode): boolean =>
    isElement(node) &&
    (node[0] === "input"
      ? node[1].checked !== undefined || node[1][":checked"] !== undefined
      : childrenOf(node).some(checkbox))
  if (parts.some(checkbox))
    refuse(`Poll #${id} marks an option [x]. Mark no option in a poll: write each as - [ ] Option.`)
  const title = within(
    clean(
      parts.filter((node) => !(isElement(node) && (node[0] === "blockquote" || node[0] === "ul" || node[0] === "ol"))),
    ),
    MAX_OPTION_TITLE,
    `An option in poll #${id}`,
  )
  if (!title) refuse(`Poll #${id} has an empty option.`)
  const detail = within(
    clean(parts.filter((node) => isElement(node) && node[0] === "blockquote")),
    MAX_OPTION_DETAIL,
    `The > line under "${title}" in poll #${id}`,
  )
  const recommended = props.recommended ?? props[":recommended"]
  const pick = recommended === undefined ? undefined : textValue(recommended)?.trim()
  return {
    title,
    ...(detail ? { detail } : {}),
    ...(recommended === undefined ? {} : { recommended: pick && pick !== "true" ? pick : "Recommended" }),
  }
}

function poll(node: Element, seen: Set<string>): DropDecision {
  const [, props] = node
  const id = textValue(props.id)?.trim()
  if (!id) refuse("Give every ::poll an #id, like ::poll{#layout}. Drop keeps each answer by its poll's id.")
  if (id!.length > MAX_QUIZ_ID) refuse(`Poll ids are ${MAX_QUIZ_ID} characters at most.`)
  if (seen.has(id!)) refuse(`Two polls use #${id}. Give each its own id.`)
  seen.add(id!)
  const unknown = Object.keys(props).filter((key) => !PROPS.has(key))
  if (unknown.length)
    refuse(
      `Poll #${id} has ${unknown.map((key) => key.replace(/^:/, "")).join(", ")}. A poll on Drop takes #id, multiple, and note="placeholder".`,
    )
  const children = childrenOf(node)
  const lists = children.filter(
    (child): child is Element => isElement(child) && (child[0] === "ul" || child[0] === "ol"),
  )
  if (lists.length !== 1) refuse(`Poll #${id} needs one list of options, each written - [ ] Option.`)
  const question = within(
    clean(children.filter((child) => child !== lists[0])),
    MAX_QUESTION,
    `The question of poll #${id}`,
  )
  if (!question) refuse(`Poll #${id} has no question. Write it on the line under ::poll{#${id}}.`)
  const options = childrenOf(lists[0]!)
    .filter((item): item is Element => isElement(item) && item[0] === "li")
    .map((item) => option(item, id!))
  if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS)
    refuse(`Poll #${id} has ${options.length} options; give it ${MIN_OPTIONS} to ${MAX_OPTIONS}.`)
  const note = textValue(props.note)?.trim()
  return {
    id: id!,
    question,
    // comark-ui shows the recommended option first, so Drop does too.
    options: [...options.filter((item) => item.recommended), ...options.filter((item) => !item.recommended)],
    ...(props.multiple !== undefined || props[":multiple"] !== undefined ? { multiple: true as const } : {}),
    ...(note && note !== "true" ? { note: within(note, MAX_NOTE, `The note placeholder of poll #${id}`) } : {}),
  }
}

/** Reads the questions a drop asks from comark-ui ::poll blocks, the only form agents write them in. */
export async function pollsOf(markdown: string): Promise<DropDecision[]> {
  const { nodes } = await parse(markdown)
  const seen = new Set<string>()
  const polls: DropDecision[] = []
  for (const node of nodes) {
    if (typeof node === "string" && !node.trim()) continue
    if (!isElement(node))
      refuse("Write decisions as ::poll blocks only, with nothing between them. Put context in the drop itself.")
    const [tag] = node as Element
    if (tag === "question" || tag === "recall")
      refuse(`decisions take ::poll blocks. A ::${tag} checks a right answer; ask it as a ::poll instead.`)
    if (tag !== "poll")
      refuse("Write decisions as ::poll blocks only, with nothing between them. Put context in the drop itself.")
    polls.push(poll(node as Element, seen))
  }
  if (!polls.length)
    refuse("decisions has no ::poll block. Write one like ::poll{#layout} with a question and - [ ] options.")
  if (polls.length > MAX_QUESTIONS) refuse(`decisions asks ${polls.length} questions; ask ${MAX_QUESTIONS} at most.`)
  return polls
}
