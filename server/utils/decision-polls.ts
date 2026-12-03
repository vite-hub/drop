import { createMarkdownParser, type Node as ComarkNode } from "@comark/html/parse"
import attributes from "@comark/html/plugins/attributes"
import components from "@comark/html/plugins/components"
import frontmatter from "@comark/html/plugins/frontmatter"
import taskList from "@comark/html/plugins/task-list"
import { HTTPError } from "h3"
import { MAX_QUIZ_ID } from "#shared/quiz"
import type { DropDecision } from "#shared/types"
import { textValue } from "#shared/utils/text"

const MAX_QUESTIONS = 10
export const MAX_POLLS_MARKDOWN = 8000
const MAX_QUESTION = 160
const MAX_OPTION_TITLE = 160
const MAX_OPTION_DETAIL = 400
const MAX_NOTE = 80
const MIN_OPTIONS = 2
const MAX_OPTIONS = 9

const PROPS = new Set(["id", ":multiple", "multiple", ":decide", "decide", "note", "class"])
const parse = createMarkdownParser({ plugins: [taskList(), components(), attributes()], registerDefaultPlugins: false })
const parseDoc = createMarkdownParser({
  plugins: [frontmatter(), taskList(), components(), attributes()],
  registerDefaultPlugins: false,
})

type Element = [string, Record<string, unknown>, ...ComarkNode[]]
const isElement = (node: ComarkNode | undefined): node is Element => Array.isArray(node) && typeof node[0] === "string"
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
const unshown = (node: ComarkNode): boolean =>
  isElement(node) &&
  node[0] !== "input" &&
  node[0] !== "br" &&
  (!clean(childrenOf(node)) || childrenOf(node).some(unshown))

function refuse(message: string): never {
  throw new HTTPError({ status: 400, message })
}

function within(value: string, max: number, what: string) {
  if (value.length > max) refuse(`${what} is ${value.length} characters; keep it to ${max}.`)
  return value
}

const isOn = (value: unknown) => value === true || value === "true" || value === ""
const isOff = (value: unknown) => value === false || value === "false"
const isList = (node: ComarkNode) => isElement(node) && (node[0] === "ul" || node[0] === "ol")

function option(item: Element, id: string): DropDecision["options"][number] {
  const parts = childrenOf(item)
  const [first] = parts
  const paragraph = isElement(first) && first[0] === "p" ? first : undefined
  const [box] = paragraph ? childrenOf(paragraph) : parts
  if (!isElement(box) || box[0] !== "input")
    refuse(`Poll #${id} has an option without a checkbox. Write each option as - [ ] Option.`)
  const [, attrs] = box
  if (isOn(attrs[":checked"]) || isOn(attrs.checked) || attrs.checked === "checked")
    refuse(`Poll #${id} marks an option [x]. Mark no option in a poll: write each as - [ ] Option.`)
  if (parts.some(isList))
    refuse(`An option in poll #${id} has a list inside it. Give each option one line and an optional > detail.`)
  if (parts.some(unshown))
    refuse(
      `An option in poll #${id} has an image or other content the questions pill can't show. Put it in the doc outside the poll.`,
    )
  const title = within(
    clean(parts.filter((node) => !(isElement(node) && node[0] === "blockquote"))),
    MAX_OPTION_TITLE,
    `An option in poll #${id}`,
  )
  if (!title) refuse(`Poll #${id} has an empty option.`)
  const detail = within(
    clean(parts.filter((node) => isElement(node) && node[0] === "blockquote")),
    MAX_OPTION_DETAIL,
    `The > line under "${title}" in poll #${id}`,
  )
  const recommended =
    item[1].recommended ?? item[1][":recommended"] ?? paragraph?.[1].recommended ?? paragraph?.[1][":recommended"]
  const label =
    recommended === undefined || isOff(recommended) || isOn(recommended) ? "" : textValue(recommended)?.trim()
  return {
    title,
    ...(detail ? { detail } : {}),
    ...(recommended === undefined || isOff(recommended) ? {} : { recommended: label || "Recommended" }),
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
      `Poll #${id} has ${unknown.map((key) => key.replace(/^:/, "")).join(", ")}. A poll on Drop takes #id, multiple, decide, and note="placeholder".`,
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
  const multiple = props.multiple ?? props[":multiple"]
  if (multiple !== undefined && !isOn(multiple) && !isOff(multiple))
    refuse(`Poll #${id} has multiple="${textValue(multiple)}". Write multiple, or leave it out for one answer.`)
  const decide = props.decide ?? props[":decide"]
  if (decide !== undefined && !isOn(decide) && !isOff(decide))
    refuse(`Poll #${id} has decide="${textValue(decide)}". Write decide for one shared answer, or leave it out.`)
  const note = textValue(props.note)?.trim()
  return {
    id: id!,
    question,
    options: [...options.filter((item) => item.recommended), ...options.filter((item) => !item.recommended)],
    ...(isOn(multiple) ? { multiple: true as const } : {}),
    ...(isOn(decide) ? { decide: true as const } : {}),
    ...(note && !isOn(note) && !isOff(note)
      ? { note: within(note, MAX_NOTE, `The note placeholder of poll #${id}`) }
      : {}),
  }
}

export async function pollsOf(markdown: string): Promise<DropDecision[]> {
  const { nodes } = await parse(markdown)
  const seen = new Set<string>()
  const polls: DropDecision[] = []
  for (const node of nodes) {
    if (typeof node === "string" && !node.trim()) continue
    if (!isElement(node))
      refuse("Write decisions as ::poll blocks only, with nothing between them. Put context in the drop itself.")
    const [tag] = node
    if (tag === "question" || tag === "recall")
      refuse(`decisions take ::poll blocks. A ::${tag} checks a right answer; ask it as a ::poll instead.`)
    if (tag !== "poll")
      refuse("Write decisions as ::poll blocks only, with nothing between them. Put context in the drop itself.")
    polls.push(poll(node, seen))
  }
  if (!polls.length)
    refuse("decisions has no ::poll block. Write one like ::poll{#layout} with a question and - [ ] options.")
  if (polls.length > MAX_QUESTIONS) refuse(`decisions asks ${polls.length} questions; ask ${MAX_QUESTIONS} at most.`)
  return polls
}

export async function docPolls(markdown: string, ids: string[]): Promise<DropDecision[] | undefined> {
  if (!ids.length) return undefined
  if (ids.length > MAX_QUESTIONS)
    refuse(`This doc asks ${ids.length} questions with ::poll; ask ${MAX_QUESTIONS} at most.`)
  if (ids.some((id) => !id))
    refuse("Give every ::poll an #id, like ::poll{#layout}. Drop keeps each answer by its poll's id.")
  const { nodes } = await parseDoc(markdown)
  const found = new Map<string, Element>()
  const walk = (list: ComarkNode[]) => {
    for (const node of list) {
      if (!isElement(node)) continue
      const id = node[0] === "poll" ? textValue(node[1].id)?.trim() : undefined
      if (id && ids.includes(id)) {
        if (found.has(id)) refuse(`Two polls use #${id}. Give each its own id.`)
        found.set(id, node)
      }
      walk(childrenOf(node))
    }
  }
  walk(nodes)
  const seen = new Set<string>()
  return ids.map((id) => poll(found.get(id) ?? refuse(`Drop couldn't read poll #${id}.`), seen))
}
