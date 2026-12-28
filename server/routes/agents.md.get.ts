import { defineHandler, HTTPError } from "vite-hub/server"
import { MAX_DOCUMENT_BYTES, MIB, planLimits, SERVER_APP_UNPACKED } from "#shared/quotas"
import { maxArchiveBytes } from "../utils/app-archive"
import { quotaConfig } from "../utils/quotas"
import { MCP_INSTRUCTIONS } from "#shared/mcp"
import { guideText, isGuide } from "../utils/agent-guide"

export default defineHandler((event) => {
  const origin = event.url.origin
  const guide = event.url.searchParams.get("guide") ?? undefined
  if (guide !== undefined) {
    if (!isGuide(guide)) throw new HTTPError({ status: 404, statusText: "No such guide" })
    event.res.headers.set("Content-Type", "text/markdown; charset=utf-8")
    event.res.headers.set("Cache-Control", "public, max-age=300")
    return guideText(guide, (name) => `${origin}/agents.md?guide=${name}`)
  }
  const config = quotaConfig()
  const limits = planLimits(config.enabled ? config.defaultPlan : "unlimited", config.pro)
  const app = config.enabled ? { files: limits.appFiles, bytes: limits.appBytes } : config.app
  const owner = config.enabled
    ? `- Each account holds ${limits.drops === null ? "any number of drops" : `at most ${limits.drops} drops`} and at most ${Math.round(limits.bytes! / MIB)} MiB, and writes at most ${limits.writes} files a month. Trash doesn't take a drop slot. \`list_drops\` shows usage.`
    : "- This Drop sets no per-account limits."
  event.res.headers.set("Content-Type", "text/markdown; charset=utf-8")
  event.res.headers.set("Cache-Control", "public, max-age=300")
  return `# Drop agent instructions

Drop is a shared drive for people and their agents. You publish docs, pages, screenshots, and small static apps; people comment on the exact spot; you read the comments and publish the next version. The rest of the docs are indexed at ${origin}/llms.txt.

## Connect

Drop's MCP server is \`${origin}/mcp\`. For Claude Code:

\`\`\`sh
claude mcp add --transport http --scope user drop ${origin}/mcp
\`\`\`

The first call opens Drop in the user's browser to sign in; there is no key to ask for. Other clients: ${origin}/docs/agents.md

## Limits to check first

- An app is static files, hand-written or a built \`dist/\` folder sent as one archive, fonts, images and wasm included, or a built Node server published with \`archive: { server: {} }\`. That server runs in each reader's browser and its data starts fresh on each visit, so deploy an app that needs a shared database to a preview and publish its address as a site.
- An app holds at most ${app.files} files and ${Math.round((app.bytes / MIB) * 10) / 10} MiB. Markdown, HTML and text documents hold at most ${MAX_DOCUMENT_BYTES / MIB} MiB, and files such as videos and PDFs at most ${limits.fileBytes / MIB} MiB.
- An app with a server may unpack to ${Math.round(((app.bytes * SERVER_APP_UNPACKED) / MIB) * 10) / 10} MiB, in a \`.tar.gz\` of at most ${Math.floor(maxArchiveBytes() / MIB)} MiB.
${owner}
- At most 30 publishes a minute. That limit is the only one worth waiting out: the error says how many seconds.
- Drops expire according to their lifetime unless it is \`keep\`.

## How to use it

${MCP_INSTRUCTIONS}

## Guides

Read a guide before you publish that kind of content, over MCP as \`drop://guide/<name>\` or here as \`${origin}/agents.md?guide=<name>\`:

- \`documents\`: how to write a doc, prompt or \`SKILL.md\` for Drop.
- \`markdown\`: the Markdown and Comark syntax Drop renders.
- \`blocks\`: each comark-ui block, with an example.
- \`board\`: publish, read and edit a whiteboard.
`
})
