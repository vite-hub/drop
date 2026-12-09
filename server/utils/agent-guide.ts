import { defineMcpResource } from "nitro-mcp-toolkit"
import board from "../guide/board.md?raw"
import blocks from "../guide/blocks.md?raw"
import documents from "../guide/documents.md?raw"
import markdown from "../guide/markdown.md?raw"

const GUIDE_NAMES = ["documents", "markdown", "blocks", "board"] as const

type GuideName = (typeof GUIDE_NAMES)[number]

const GUIDES: Record<GuideName, { title: string; text: string }> = {
  documents: { title: "Writing files for Drop", text: documents },
  markdown: { title: "Markdown reference", text: markdown },
  blocks: { title: "Blocks reference", text: blocks },
  board: { title: "Boards", text: board },
}

export const isGuide = (name: string | undefined): name is GuideName =>
  name !== undefined && Object.hasOwn(GUIDES, name)

export const guideText = (name: GuideName, link: (name: GuideName) => string) =>
  GUIDES[name].text.replace(/\]\((documents|markdown|blocks|board)\.md/g, (_, other: GuideName) => `](${link(other)}`)

export const guideResources = GUIDE_NAMES.map((name) =>
  defineMcpResource({
    name: `guide-${name}`,
    title: GUIDES[name].title,
    description: "How to write what you publish to Drop. Read it before you publish that kind of content.",
    uri: `drop://guide/${name}`,
    mimeType: "text/markdown",
    handler: () => guideText(name, (other) => `drop://guide/${other}`),
  }),
)
