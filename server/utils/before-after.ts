import type { ElementNode, Node } from "@comark/html/parse"
import * as m from "markshape"
import { comark } from "markshape/comark"
import { siteAddress } from "#shared/review"

export interface TourStep {
  target: string
  priority: number
  title: string
  before: string
  image: string
  alt: string
  after: string
}

const page = m.pipe(
  m.string(),
  m.check(
    (href) => !!siteAddress(href) && !href.includes("*"),
    "This is not the full address of a page. Write it as in https://example.com/settings.",
  ),
)

const Screenshot = m.block("screenshot", {
  loose: true,
  props: { src: m.pipe(m.string(), m.minLength(1)), href: page, alt: m.optional(m.string()) },
})

const url = (screenshot?: { href?: string }) => (screenshot?.href ? URL.parse(screenshot.href) : null)

export const BeforeAfter = m.pipe(
  m.block("before-after", {
    loose: true,
    description: "A change to one page: the screenshot before it, then the screenshot after it.",
    props: {
      target: m.pipe(
        m.string(),
        m.check(
          (target) => !!target.trim(),
          "The target is empty. Write the CSS selector of what changed, as in #save.",
        ),
      ),
      priority: m.optional(m.number(), 0),
      title: m.optional(m.string()),
    },
    fragments: { screenshots: m.pipe(m.array(Screenshot), m.minLength(2), m.maxLength(2)) },
  }),
  m.check(
    ({ screenshots: [before, after] }) => !url(before) || !url(after) || url(before)!.href !== url(after)!.href,
    "Both screenshots have the same href. Give the second the page after the change.",
    { path: ["screenshots", 1, "href"] },
  ),
  m.check(
    ({ screenshots: [, after] }) => !url(after)?.hash,
    "The second href has a fragment, which the tour uses. Remove it.",
    {
      path: ["screenshots", 1, "href"],
    },
  ),
  m.check(
    ({ title, screenshots: [, after] }) => !!(title ?? after?.alt),
    "The change has no title. Add a title, or an alt to the second screenshot.",
    {
      path: ["title"],
    },
  ),
)

const blocks = comark()

export function readBeforeAfter(node: ElementNode) {
  return m.safeParse(BeforeAfter, blocks.from(node))
}

export function tourStep(node: Node): TourStep | undefined {
  if (!Array.isArray(node) || node[0] !== "before-after") return
  const { success, output } = readBeforeAfter(node)
  if (!success) return
  const [before, after] = output.screenshots
  return {
    target: output.target.trim(),
    priority: output.priority,
    title: output.title ?? after!.alt!,
    before: url(before)!.href,
    image: before!.src,
    alt: before!.alt ?? "Before",
    after: url(after)!.href,
  }
}
