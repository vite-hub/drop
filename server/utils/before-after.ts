import type { Node } from "@comark/html/parse"
import { siteAddress } from "#shared/review"
import { textValue } from "#shared/utils/text"

export interface TourStep {
  target: string
  priority: number
  title: string
  before: string
  image: string
  alt: string
  after: string
}

function page(value: unknown) {
  const href = textValue(value)
  if (href && siteAddress(href) && !href.includes("*")) return new URL(href)
}

export function tourStep(node: Node): TourStep | undefined {
  if (!Array.isArray(node) || node[0] !== "before-after") return
  const [, props, first, second, extra] = node
  if (
    extra ||
    !Array.isArray(first) ||
    first[0] !== "screenshot" ||
    !Array.isArray(second) ||
    second[0] !== "screenshot"
  )
    return
  const before = page(first[1].href)
  const after = page(second[1].href)
  const image = textValue(first[1].src)
  if (!image || !textValue(second[1].src)) return
  const target = textValue(props.target)?.trim()
  const priority = Number(props.priority ?? 0)
  const title = textValue(props.title) ?? textValue(second[1].alt)
  if (!before || !after || before.href === after.href || after.hash || !title || !target || !Number.isFinite(priority))
    return
  return {
    target,
    priority,
    title,
    before: before.href,
    image,
    alt: textValue(first[1].alt) ?? "Before",
    after: after.href,
  }
}
