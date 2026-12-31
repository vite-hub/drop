import { type H3Event, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { WriterAgentInput, agentMetadata } from "#shared/agent"
import type { AppServer } from "#shared/types"
import { LIFETIMES, MAX_KEEP_REASON, PUBLICATION_INTENTS } from "#shared/expiry"
import { MAX_SLUG, slugify } from "#shared/links"
import { appLinkIssues, appPageLinks, MAX_LISTED_PAGES } from "#shared/project-bundle"
import { isSitePattern, reviewBookmarklet, reviewQuery, reviewSnippet } from "#shared/review"
import { PageActionsInput } from "#shared/page-actions"
import { PositionSchema } from "#shared/schemas"
import { SHARE_LABELS, SHARES } from "#shared/share"
import { fromBase64 } from "#shared/utils/bytes"
import { BoardInput } from "../mcp/board"
import { dropLine, folderLife, mcpDrop, pagesSection, SHARE_INPUT } from "../mcp/format"
import { applyChanges, boardChanges, emptyBoard, serializeBoard } from "#shared/board"
import { changedNotice, resolveComments, Resolves } from "./comments"
import { noticeComments } from "./presence"
import {
  createDocDrop,
  type DropRow,
  findDrop,
  findDropByRef,
  lifetimeFields,
  MAX_FILE_BYTES,
  ONLY_HTML_ACTIONS,
  permissions,
  publishApp,
  readBytes,
  readText,
  requirePublishBase,
  toSummary,
} from "./drops"
import { liveRevision } from "./drops/revision"
import { requireMetadataChange, updateDrop } from "./drop-update"
import { embedSection, embedWarnings, privateEmbeds } from "./embed-access"
import { planPlacement, requireFolder } from "./folders"
import type { Identity } from "./identity"
import { sendInbox } from "./inbox"
import { existingDecision, requirePrivateQueue } from "./queue-decision"
import { notifyQueues } from "./inbox-notices"
import { logError } from "./logs"
import { createSiteDrop, PreviewPullsInput } from "./review"
import { createLinkDrop } from "./link-items"
import { DecisionsInput, toDecisions } from "./decisions"
import { LabelInput, labeler, syncExistingLabel, withLabels } from "./labels"
import { alertPhones } from "./push"
import { requireMultipart, stagedArchive, type StagedApp } from "./app-upload"
import { readAppArchive, readServerArchive } from "./app-archive"
import { perDropOrigins } from "./content-origin"
import {
  appendResources,
  addedResources,
  frontmatterResources,
  resourceList,
  ResourcesInput,
  saveResources,
} from "./resources"
import { MAX_DOCUMENT_BYTES, MIB } from "#shared/quotas"
import { MAX_RESOURCE_URL } from "#shared/resources"
import { signUpload } from "./uploads"
import { DocImagesInput, linkImages, planImages, signImageUpload, tightImageStorage } from "./doc-images"

const MARKDOWN_FILE = /\.(?:md|markdown)$/i
const MAX_CHANGELOG = 200
const MAX_NOTE = 500
const LONG_CHANGELOG = `Keep changelog to ${MAX_CHANGELOG} characters, like a commit message. The content shows the drop as it is now, not what changed.`
const NoteLength = v.pipe(v.string(), v.maxCodePoints(MAX_NOTE))
const ChangelogLength = v.pipe(v.string(), v.maxCodePoints(MAX_CHANGELOG))
const IMAGES_NEED_MARKDOWN =
  "images go with a Markdown doc: pass markdown, or file with a .md name, and write each image as ./<name>."
const MAX_EDITS = 50

export const PublishInput = v.object({
  publicationIntent: v.optional(
    v.pipe(
      v.picklist(PUBLICATION_INTENTS),
      v.description(
        "For a new drop, explicit if the user requested this publication or scheduled this delivery, implicit if you chose to publish the work to Drop, unknown if unsure. Asking for the work alone does not request publication. Later versions keep the original intent.",
      ),
    ),
  ),
  notify: v.optional(
    v.pipe(
      v.boolean(),
      v.description(
        'Set true only when the user asked for a notice in Drop or their Inbox. "Let me know" alone means a reply in the chat. Sends the finished Drop to their own Inbox for review. Leave off for drafts and progress updates. If the result includes image upload URLs, no notice is sent; after uploading every image, call notify_user with kind: "review", the dropId, and a message body, without to.',
      ),
    ),
  ),
  urgent: v.optional(
    v.pipe(
      v.boolean(),
      v.description(
        "Also alert the user's own phone now, on its lock screen, with the title and changelog. Only for what they must act on in person and can't wait for them to open their Inbox, such as a code that is about to expire. Leave off for finished work and ordinary decisions.",
      ),
    ),
  ),
  agent: v.optional(WriterAgentInput),
  markdown: v.optional(
    v.pipe(
      v.string(),
      v.maxLength(MAX_DOCUMENT_BYTES),
      v.description("A doc in Markdown. For a doc saved on disk, pass file with its .md name instead and upload it."),
    ),
  ),
  html: v.optional(
    v.pipe(
      v.string(),
      v.maxLength(MAX_DOCUMENT_BYTES),
      v.description(
        "A self-contained HTML page. If a container switches views, change its data-comment-id with each view so comments stay with it. For a page saved on disk, pass file with its .html name instead.",
      ),
    ),
  ),
  edits: v.optional(
    v.pipe(
      v.array(
        v.object({
          find: v.pipe(
            v.string(),
            v.minLength(1),
            v.description(
              "Text to replace, copied exactly from read_drop, whitespace included. It must be in the doc exactly once when its turn comes; add the text around it until it is.",
            ),
          ),
          replace: v.pipe(v.string(), v.description('The text that takes its place. "" deletes it.')),
        }),
      ),
      v.minLength(1),
      v.maxLength(MAX_EDITS),
      v.description(
        "With previous, instead of markdown or html: exact text replacements, applied in order to the latest version of a Markdown or HTML doc and published as its next version. For a small change to a large doc, so the whole text doesn't pass through you twice. If any edit fails, nothing is published.",
      ),
    ),
  ),
  files: v.optional(
    v.pipe(
      v.record(v.string(), v.string()),
      v.description(
        `A small hand-written static app: path to UTF-8 contents, with an index.html, at most ${MAX_FILE_BYTES} bytes in all. With previous, send only the files that changed; every other file carries over. For a built app (a dist/ folder), use archive.`,
      ),
    ),
  ),
  archive: v.optional(
    v.pipe(
      v.object({
        multipart: v.optional(v.boolean()),
        server: v.optional(
          v.pipe(
            v.object({
              command: v.optional(
                v.pipe(
                  v.array(v.pipe(v.string(), v.minLength(1), v.maxLength(1024))),
                  v.minLength(1),
                  v.maxLength(64),
                  v.description(
                    'The command that starts the server from the top of the archive, as arguments, such as ["node", "server.js"]. Leave it out for a Nitro build (.output), which starts with node server/index.mjs.',
                  ),
                ),
              ),
              env: v.optional(
                v.pipe(
                  v.record(
                    v.pipe(v.string(), v.regex(/^[A-Za-z_][A-Za-z0-9_]*$/)),
                    v.pipe(v.string(), v.maxLength(4096)),
                  ),
                  v.maxEntries(64),
                  v.description(
                    "Public environment values for the server. Anyone who can open the app can read them. DROP_APP_URL is already set to the app's own origin.",
                  ),
                ),
              ),
              connections: v.optional(
                v.pipe(
                  v.record(
                    v.pipe(v.string(), v.regex(/^[A-Za-z_][A-Za-z0-9_]*$/)),
                    v.pipe(v.string(), v.regex(/^[a-z0-9][a-z0-9_-]{0,63}$/)),
                  ),
                  v.maxEntries(16),
                  v.description(
                    "Backend connections that this Drop's operator defined, by name, such as { \"API_URL\": \"crm\" }. The server gets each variable set to the connection's address on the app's own origin, which its pages can call too. Drop adds the operator's credentials; the app never sees them. They work once a Drop admin approves this version, and never while the app has a public link.",
                  ),
                ),
              ),
            }),
            v.description(
              "A built Node server instead of a static app, such as a Nitro or Nuxt .output folder. It runs in each reader's browser, never on Drop, listens on PORT, and keeps its data only in that browser tab. Needs per-drop app origins.",
            ),
          ),
        ),
      }),
      v.description(
        "A built app: a static one, such as a dist/ folder with its index.html at the top, binary files (fonts, images, wasm) included, or a built Node server with server. Pass {} and you get an uploadUrl: upload the folder with `tar -czf - -C <folder> . | curl --fail-with-body -T - '<uploadUrl>'`, which publishes it and prints the drop. It replaces every file of the app, so with previous upload the whole folder again. On self-hosted instances with Multipart enabled, pass { multipart: true } for a resumable build upload that skips unchanged files.",
      ),
    ),
  ),
  removes: v.optional(
    v.pipe(
      v.array(v.string()),
      v.maxLength(200),
      v.description(
        "With previous and an app: paths to delete from it. A file leaves an app only when it's named here. Pass files: {} to only delete.",
      ),
    ),
  ),
  file: v.optional(
    v.pipe(
      v.object({
        name: v.pipe(v.string(), v.description("File name with its extension, e.g. before.png.")),
        base64: v.optional(
          v.pipe(
            v.string(),
            v.maxLength(Math.ceil(MAX_FILE_BYTES / 3) * 4 + 1024),
            v.description(
              "The file's bytes, base64-encoded. Only for small files you already hold as text. For a file on disk, such as a screenshot, leave it out.",
            ),
          ),
        ),
      }),
      v.description(
        `Any other file: a screenshot, a video, a PDF, or a doc saved as .md or .html, which publishes like markdown or html. For a generated screenshot, try local lossless compression before naming the file. At most 25 MiB on Pro and self-hosted Drops, 4 MiB on Free, and ${MAX_DOCUMENT_BYTES / MIB} MiB for .md, .html and .txt. Images get pin and area comments. Embed its fileUrl in a doc to make it part of that doc. Without base64 you get an uploadUrl: upload the file with \`curl --fail-with-body -T <path> '<uploadUrl>'\`, then check the returned id and version. Images and binary files also return a fileUrl. For a .md with images, it also prints each image's uploadUrl.`,
      ),
    ),
  ),
  images: v.optional(DocImagesInput),
  site: v.optional(
    v.pipe(
      v.object({
        url: v.pipe(
          v.string(),
          v.maxLength(300),
          v.description(
            "The address people review: one origin like https://pr123.preview.example.com, or a pattern like https://*.preview.example.com, where * stands for one label, so one site drop covers every pull request's preview. **. covers any depth, like https://**.example.com. https, or http on localhost.",
          ),
        ),
        previewPulls: v.optional(PreviewPullsInput),
      }),
      v.description(
        "A live website to review in place, such as a preview deploy, staging, or a dev server. People comment on its pages with a bookmarklet, or a script tag in preview builds; their comments arrive here with screenshots.",
      ),
    ),
  ),
  board: v.optional(BoardInput),
  link: v.optional(
    v.pipe(
      v.object({
        url: v.pipe(
          v.string(),
          v.maxLength(MAX_RESOURCE_URL),
          v.description("https, or http on localhost, like https://github.com/acme/app/pull/123."),
        ),
      }),
      v.description(
        "A link to a page outside Drop, such as a pull request, listed in its folder next to the docs and files that go with it, with the site's icon. It opens the page. Give it a title (a GitHub pull request without one takes its own title if its repository is public, else repo#number) and say in note what it is. Give a drop's own URL instead and the link stands for that drop in this folder's review: people step to it with J and K and approve it there, and it still lives in its own folder, so nothing is copied. It has no versions: change it with update_drop.",
      ),
    ),
  ),
  title: v.optional(v.string()),
  slug: v.optional(
    v.pipe(
      v.string(),
      v.minLength(1),
      v.maxLength(MAX_SLUG),
      v.description(
        "The readable part of the drop's link, like hipoteca-madrid: a few lowercase words and dashes that say what it is. Pick one for every new drop. Later versions keep it unless you pass another; old links keep working.",
      ),
    ),
  ),
  previous: v.optional(
    v.pipe(
      v.string(),
      v.description(
        "Id or link of the drop this publishes the next version of. It keeps that drop's sharing, lifetime and link unless you pass them. Its link then opens the new version. The next version is the whole drop as it stands now, written for someone who never saw the last one; what changed goes in changelog.",
      ),
    ),
  ),
  base: v.optional(
    v.pipe(
      v.number(),
      v.integer(),
      v.minValue(1),
      v.description(
        "With previous: the version you read with read_drop. When the drop has a newer version, the call fails with a conflict and publishes nothing, so you don't write over changes and comments you haven't seen; read the drop again and build on the latest. Without it, the version goes on top of the latest.",
      ),
    ),
  ),
  revision: v.optional(
    v.pipe(v.string(), v.description("With base, pass the revision returned by read_drop for inline Markdown edits.")),
  ),
  changelog: v.optional(
    v.pipe(
      v.string(),
      v.minLength(1),
      v.metadata({ maxLength: MAX_CHANGELOG }),
      v.description(
        'Required unless you pass note, and preferred over it for versioned drops. This version\'s line in the history, like a commit message: for a new drop what it is, for a next version what changed and which comments it answers. People read it in Activity, beside a diff against the version before. It is the only place that says what changed: the content never does. Leave out of the content an opening or section on what changed, quotes of the parts you rewrote, words that only make sense next to the last version ("now", "no longer", "updated"), and a version number in the title, unless the person asks for it there or the drop is itself a changelog.',
      ),
    ),
  ),
  note: v.optional(
    v.pipe(
      v.string(),
      v.minLength(1),
      v.metadata({ maxLength: MAX_NOTE }),
      v.description(
        "Required for a link or site unless you pass changelog, and preferred over it there: what the page is.",
      ),
    ),
  ),
  lifetime: v.optional(
    v.pipe(
      v.picklist(LIFETIMES),
      v.description(
        "Required for a new drop. temporary: prototypes and one-off answers, gone 14 days after the last visit. review: docs going through feedback, 30 days. keep: never expires, for pull request assets and anything linked from somewhere lasting; needs keepReason.",
      ),
    ),
  ),
  keepReason: v.optional(
    v.pipe(
      v.string(),
      v.maxLength(MAX_KEEP_REASON),
      v.description(
        "Why it should be kept, in a sentence or two (e.g. the pull request it belongs to). The owner sees it.",
      ),
    ),
  ),
  share: v.optional(v.pipe(v.picklist(SHARES), v.description(SHARE_INPUT))),
  resolves: v.optional(Resolves),
  resources: v.optional(
    v.pipe(
      ResourcesInput,
      v.description(
        "Links the drop belongs with, shown with their sites' icons at the top of its page: the pull request it documents, that PR's preview deploy, the issue. Every version shows the same ones. With previous, these are added to the drop's links; one already there keeps its place, so pass them again freely. Replace or clear them with update_drop. A Markdown doc can also list them under resources in its front matter, the only way a .md file sent to an upload URL carries them.",
      ),
    ),
  ),
  label: v.optional(LabelInput),
  decisions: v.optional(DecisionsInput),
  actions: v.optional(PageActionsInput),
  folder: v.optional(
    v.pipe(
      v.string(),
      v.description(
        "Id or link of the folder to put the drop in: the one list_folders describes as the place for it. It then shares and lives with the folder, so it needs no lifetime. Leave it out when no folder fits; the drop goes at the top. With previous, moves the drop there.",
      ),
    ),
  ),
  decisionKey: v.optional(
    v.pipe(
      v.string(),
      v.maxLength(160),
      v.regex(/^[a-z0-9._-]+(?::[a-z0-9._-]+)*$/),
      v.description(
        "For a new Markdown card in a private Inbox queue you own. Use a stable key per decision across your queues. Repeating it returns the existing card with reused: true, without editing or reopening it. For edits omit the key and pass previous and base.",
      ),
    ),
  ),
  position: v.optional(PositionSchema),
})

export type PublishInput = v.InferOutput<typeof PublishInput>
type PublishRequest = PublishInput & { taskFolderId?: string }

export async function publishInput(
  who: Identity,
  input: PublishRequest,
  event: H3Event,
  upload?: Uint8Array | StagedApp,
) {
  const given = (["markdown", "html", "edits", "files", "archive", "file", "site", "board", "link"] as const).filter(
    (key) => input[key] !== undefined,
  )
  if (given.length !== 1)
    throw new HTTPError({
      status: 400,
      message: "Pass exactly one of markdown, html, edits, files, archive, file, site, board, or link.",
    })
  if (
    input.images &&
    !(input.markdown !== undefined || input.edits || (input.file && MARKDOWN_FILE.test(input.file.name)))
  )
    throw new HTTPError({ status: 400, message: IMAGES_NEED_MARKDOWN })
  const unversioned = input.link || input.site
  const changelog = unversioned ? (input.note ?? input.changelog) : (input.changelog ?? input.note)
  if (!changelog?.trim())
    throw new HTTPError({
      status: 400,
      message: unversioned
        ? "Pass note describing the link or site."
        : "Pass changelog describing this drop or what changed in this version.",
    })
  if ((!unversioned || input.changelog !== undefined) && !v.is(ChangelogLength, input.changelog ?? changelog))
    throw new HTTPError({ status: 400, message: LONG_CHANGELOG })
  if (input.note && !v.is(NoteLength, input.note))
    throw new HTTPError({ status: 400, message: `Keep note to ${MAX_NOTE} characters.` })
  const { text, result } = await publishDrop(who, input, changelog, event, upload)
  if (!("id" in result))
    return { text: `Nothing published yet. ${text}`, result: { ...result, publicationStatus: "upload_required" } }
  const pending = "images" in result
  const drop = { ...result, publicationStatus: pending ? "images_pending" : "published" }
  if (!input.notify && !input.urgent) return { text, result: drop }
  if (pending) {
    const warning = `No ${input.notify ? "Inbox notice" : "phone alert"} was sent because image uploads are pending. Call notify_user with kind: "review", this dropId, ${input.urgent ? "urgent: true, " : ""}and a message body (no to) after uploading every image.`
    return { text: `${text}\n\n${warning}`, result: { ...drop, notificationSkipped: warning } }
  }
  if (input.notify)
    try {
      await sendInbox(event, who, { kind: "review", dropId: drop.id, body: changelog }, agentMetadata(input.agent))
    } catch (error) {
      logError(event, error, { action: "notify-publish", drop: { id: drop.id } })
      const warning = "The Drop was published, but its Inbox notice failed. Do not publish it again."
      return { text: `${text}\n${warning}`, result: { ...drop, notificationError: warning } }
    }
  if (!input.urgent || "reused" in result) return { text, result: drop }
  const phones = await alertPhones(event, who, { title: drop.title, body: changelog, url: drop.url })
  return { text: `${text}\n${phones}`, result: { ...drop, phones } }
}

async function publishDrop(
  who: Identity,
  input: PublishRequest,
  changelog: string,
  event: H3Event,
  upload?: Uint8Array | StagedApp,
) {
  const agent = agentMetadata(input.agent)
  if (input.base === undefined && typeof input.resolves?.[0] === "object")
    throw new HTTPError({ status: 400, message: "Pass previous and base with the threads you reviewed." })
  if (input.revision !== undefined && input.base === undefined)
    throw new HTTPError({ status: 400, message: "Pass base with revision." })
  if (input.base !== undefined && !input.previous)
    throw new HTTPError({ status: 400, message: "base is the version you read of previous: pass previous with it." })
  if (input.edits && !input.previous)
    throw new HTTPError({ status: 400, message: "edits change an existing doc: pass previous with them." })
  if (!input.previous && !input.folder && !input.lifetime)
    throw new HTTPError({
      status: 400,
      message: "Say how long this drop should live: lifetime temporary, review, or keep.",
    })
  const folder = input.folder && !input.previous ? await requireFolder(input.folder, who, event) : undefined
  if (input.decisionKey !== undefined) {
    if (
      input.markdown === undefined ||
      input.previous ||
      input.notify ||
      input.images?.length ||
      (input.share && input.share !== "private")
    )
      throw new HTTPError({
        status: 400,
        message: "Use decisionKey only for new private Markdown cards without notify or image uploads.",
      })
    await requirePrivateQueue(who, folder)
    const existing = await existingDecision(who, input.decisionKey, event)
    if (existing) return existing
  }
  if (input.actions && input.html === undefined && !input.file)
    throw new HTTPError({ status: 400, message: ONLY_HTML_ACTIONS })
  const decisions = await toDecisions(input.decisions)
  const newLabel = input.previous ? undefined : labeler(agent?.session, input.label)
  if (input.slug !== undefined && !slugify(input.slug))
    throw new HTTPError({ status: 400, message: "Use letters or numbers in the slug." })
  const links = input.resources ? resourceList(input.resources) : undefined
  if (links && input.file && input.file.base64 === undefined && !upload)
    throw new HTTPError({
      status: 400,
      message:
        "An upload URL has no room for resources. List them under resources in a .md file's front matter, put them on the doc that embeds the file, or set them with update_drop once it's uploaded.",
    })
  if (input.position && !input.folder && !input.previous)
    throw new HTTPError({ status: 400, message: "position puts a drop in its folder: pass folder with it." })
  const placeNew =
    input.position && !input.previous ? await planPlacement(folder ?? null, undefined, input.position) : undefined
  if (input.link) {
    if (input.previous || input.resolves || input.removes)
      throw new HTTPError({
        status: 400,
        message: "A link has no versions. Change its address, title, or note with update_drop.",
      })
    const resources = links && addedResources(null, links)
    const row = await createLinkDrop(
      who,
      {
        url: input.link.url,
        title: input.title,
        slug: input.slug,
        folder,
        share: input.share,
        publicationIntent: input.publicationIntent,
        lifetime: input.lifetime,
        keepReason: input.keepReason,
        note: changelog,
        agent,
        decisions,
      },
      event,
    )
    if (resources) await saveResources(row, resources)
    await placeNew?.(row.id)
    if (placeNew) await notifyQueues(event, row.parentId)
    const drop = mcpDrop(
      (await withLabels([toSummary((await findDrop(row.id, event)) ?? row)], [row]))[0]!,
      event.url.origin,
    )
    return { text: `Added a link:\n${dropLine(drop)}${folderLife(drop, input.lifetime)}`, result: drop }
  }
  if (input.site) {
    if (input.previous || input.resolves || input.removes)
      throw new HTTPError({
        status: 400,
        message: "A site has no versions. Change it with update_drop, and resolve its comments there.",
      })
    const resources = links && addedResources(null, links)
    const row = await createSiteDrop(
      who,
      {
        url: input.site.url,
        previewPulls: input.site.previewPulls,
        title: input.title,
        slug: input.slug,
        folder,
        share: input.share,
        publicationIntent: input.publicationIntent,
        lifetime: input.lifetime,
        keepReason: input.keepReason,
        note: changelog,
        agent,
        decisions,
        labeler: newLabel,
      },
      event,
    )
    if (resources) await saveResources(row, resources)
    await placeNew?.(row.id)
    if (placeNew) await notifyQueues(event, row.parentId)
    const drop = mcpDrop(
      (await withLabels([toSummary((await findDrop(row.id, event)) ?? row)], [row]))[0]!,
      event.url.origin,
    )
    const siteUrl = row.siteUrl!
    if (!isSitePattern(siteUrl)) {
      const query = reviewQuery(siteUrl, new URL(input.site.url))
      if (query.size) drop.url += `?${query}`
    }
    const script = reviewSnippet(event.url.origin)
    return {
      text: `Created a site review:\n${dropLine(drop)}${folderLife(drop, input.lifetime)}\n\nShare the link with reviewers. If ${siteUrl} blocks embedding, reviewers can use the extension or bookmarklet on the site. To show the Comment button on preview builds only, add this tag there. Keep it out of production.\n${script}\n\nRead comments with read_drop.`,
      result: { ...drop, siteUrl, script, bookmarklet: reviewBookmarklet(event.url.origin) },
    }
  }
  let previous = input.previous ? await findDropByRef(input.previous, event) : null
  if (previous?.expired && permissions(previous, who).manage)
    throw new HTTPError({
      status: 409,
      message: `${input.previous} is in the Trash. Restore it with update_drop first, or publish a new drop.`,
    })
  const can = previous && permissions(previous, who)
  if (input.previous && (!previous || !can || !can.view))
    throw new HTTPError({ status: 404, message: `No drop you can publish to with id ${input.previous}.` })
  if (previous && can && !can.edit)
    throw new HTTPError({
      status: 403,
      message: `${input.previous} isn't yours, and its owner doesn't let others publish to it. Don't publish a copy: tell the user what you would change, so they comment on it or ask its owner to share it as "${SHARE_LABELS.public_edit}".`,
    })
  if (previous?.head) previous = await findDrop(previous.id, event)
  if (previous) requirePublishBase(previous, who, input)
  if (input.position && previous && !previous.parentId && !input.folder)
    throw new HTTPError({ status: 400, message: "position puts a drop in its folder, and previous isn't in one." })
  if (previous?.kind === "site" || previous?.kind === "link")
    throw new HTTPError({
      status: 400,
      message: `previous is a ${previous.kind}, which has no versions. Change it with update_drop.`,
    })
  if (previous && (input.folder || input.share || input.slug))
    requireMetadataChange(previous, { share: input.share, folder: input.folder || undefined })
  const movesTo = previous && input.folder ? await requireFolder(input.folder, who, event, previous) : null
  let place = placeNew
  if (previous && input.position) {
    const target = movesTo ?? (previous.parentId ? await requireFolder(previous.parentId, who, event) : null)
    place = await planPlacement(target, previous.id, input.position)
  }
  let resources = links
  if (resources) addedResources(previous, resources)
  const share = input.share ? { share: input.share } : {}
  const life = {
    publicationIntent: input.publicationIntent,
    lifetime: input.lifetime,
    keepReason: input.keepReason,
    note: changelog,
    agent,
    base: input.base,
    revision: input.revision,
  }

  if (!upload && (input.archive || (input.file && input.file.base64 === undefined)) && !folder && !previous?.parentId)
    lifetimeFields(who, input, previous, event)
  let row
  const planned = planImages(input.images ?? [], event.url.origin)
  let warnings: string[] = []
  let appPaths: string[] | undefined
  if (input.files || input.archive) {
    if (previous && previous.kind !== "app")
      throw new HTTPError({ status: 400, message: "previous is a doc; publish files only to an app." })
    if (input.archive && !perDropOrigins(event))
      throw new HTTPError({
        status: 400,
        message:
          "This Drop can't serve built apps: each needs an origin of its own (a DROP_CONTENT_ORIGIN with a *). Publish a small app with files instead.",
      })
    if (input.archive && input.removes)
      throw new HTTPError({
        status: 400,
        message: "An archive replaces the whole app: leave removes out and upload the whole folder.",
      })
    if (input.archive?.multipart && !upload) {
      requireMultipart(event)
      const pinned = previous ? { ...input, previous: previous.id, base: previous.version } : input
      const { url, expiresAt } = await signUpload(event, who, pinned)
      const clientUrl = new URL("/upload-app.mjs", event.url.origin).href
      return {
        text: `Download ${clientUrl} and run node upload-app.mjs <built-folder> '${url}' within one hour. For an app with a server, pack the folder first with tar -czf app.tar.gz -C <built-folder> . and pass app.tar.gz instead. Repeat the same command to resume, or pass --abort instead of the folder to cancel. The manifest replaces the entire app.`,
        result: { uploadUrl: url, clientUrl, method: "PUT" as const, expiresAt: new Date(expiresAt).toISOString() },
      }
    }
    if (input.archive && !upload) {
      const { url, expiresAt } = await signUpload(event, who, input)
      return {
        text: `Upload the built folder within 15 minutes, once:\ntar -czf - -C <folder> . | curl --fail-with-body -T - '${url}'\nIt publishes the app and prints it as JSON, with any warnings. On a problem it prints {"error": "…"}. If the error names a file to fix, correct it and reuse the URL while valid.`,
        result: { uploadUrl: url, method: "PUT" as const, expiresAt: new Date(expiresAt).toISOString() },
      }
    }
    const archive = await uploadedApp(upload, input.archive?.server)
    row = await publishApp(
      who,
      {
        id: previous?.id,
        name: input.title,
        slug: input.slug,
        files: archive?.files ?? input.files ?? {},
        staged: upload instanceof Uint8Array ? undefined : upload,
        archive: archive?.server,
        removes: input.removes,
        replace: !!input.archive,
        folder,
        decisions,
        labeler: newLabel,
        ...share,
        ...life,
      },
      event,
    )
    warnings = row.warnings
    appPaths = row.paths
  } else {
    if (previous?.kind === "app")
      throw new HTTPError({ status: 400, message: "previous is an app; publish its next version with files." })
    if (input.removes) throw new HTTPError({ status: 400, message: "removes only applies to apps." })
    let filename: string, bytes: Uint8Array
    if (input.file) {
      filename = input.file.name
      if (upload instanceof Uint8Array) bytes = upload
      else if (input.file.base64 === undefined) {
        const { url, expiresAt } = await signUpload(event, who, input)
        return {
          text: `Upload ${filename} within 15 minutes, once:\ncurl --fail-with-body -T <path to ${filename}> '${url}'\n${
            input.images?.length
              ? "It publishes the doc and prints it as JSON. Its images field has an uploadUrl for each image. Upload each with curl --fail-with-body -T and verify its returned fileUrl."
              : "Check the JSON response for the drop id and version. Images and binary files also return a fileUrl."
          } On a problem it prints {"error": "…"}. If the error names a file to fix, correct it and reuse the URL while valid.`,
          result: { uploadUrl: url, method: "PUT" as const, expiresAt: new Date(expiresAt).toISOString() },
        }
      } else {
        try {
          bytes = fromBase64(input.file.base64.replace(/\s+/g, ""))
        } catch {
          throw new HTTPError({ status: 400, message: "file.base64 isn't valid base64." })
        }
      }
    } else if (input.board) {
      if (previous && previous.kind !== "board")
        throw new HTTPError({ status: 400, message: "previous isn't a board; publish a board only to a board." })
      const board = emptyBoard()
      try {
        const { put } = boardChanges(board, { add: input.board.items, edges: input.board.edges }, who.actorName)
        applyChanges(board, put)
      } catch (error) {
        throw new HTTPError({ status: 400, message: error instanceof Error ? error.message : String(error) })
      }
      filename = "board.excalidraw"
      bytes = new TextEncoder().encode(serializeBoard(board))
    } else {
      const html = input.edits ? previous?.kind === "html" : !!input.html
      if (html && input.images) throw new HTTPError({ status: 400, message: IMAGES_NEED_MARKDOWN })
      const source = input.edits ? await editedText(previous, input.edits) : (input.markdown ?? input.html)!
      if (!source.trim()) throw new HTTPError({ status: 400, message: "The doc is empty." })
      if (input.edits && previous) {
        life.base ??= previous.version
        life.revision ??= liveRevision(previous)
      }
      filename = html ? "doc.html" : "doc.md"
      bytes = new TextEncoder().encode(source)
    }
    if (MARKDOWN_FILE.test(filename) && bytes.byteLength <= MAX_DOCUMENT_BYTES) {
      let markdown: string
      try {
        markdown = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
      } catch {
        throw new HTTPError({ status: 400, statusText: "Text files must contain valid UTF-8." })
      }
      const linked = await linkImages(markdown, previous, event.url.origin, planned)
      if (linked.missing.length)
        throw new HTTPError({
          status: 400,
          message: `The doc links to ${linked.missing.map((name) => `./${name}`).join(", ")}, which ${linked.missing.length === 1 ? "isn't" : "aren't"} in images${previous ? " or on the doc already" : ""}. Add ${linked.missing.length === 1 ? "it" : "them"} to images, or fix the link.`,
        })
      if (linked.markdown !== markdown) bytes = new TextEncoder().encode(linked.markdown)
    }
    const listed = MARKDOWN_FILE.test(filename) ? frontmatterResources(new TextDecoder().decode(bytes)) : []
    if (listed.length) {
      resources = [...(links ?? []), ...listed]
      addedResources(previous, resources)
    }
    const created = await createDocDrop(
      who,
      {
        filename,
        bytes,
        title: input.title,
        slug: input.slug,
        nameFromSlug: !input.file,
        supersedes: previous?.id,
        decisionKey: input.decisionKey,
        taskFolderId: input.decisionKey ? folder?.id : input.taskFolderId,
        folder,
        decisions,
        actions: input.actions,
        labeler: newLabel,
        ...share,
        ...life,
      },
      event,
    ).catch(async (error: unknown) => {
      if (input.decisionKey && /unique/i.test(String(error))) {
        const winner = await existingDecision(who, input.decisionKey, event)
        if (winner) return winner
      }
      throw error
    })
    if ("result" in created) return created
    row = created
    if (row.kind === "html")
      warnings = appLinkIssues({ "doc.html": new TextDecoder().decode(bytes) }, ["doc.html"]).filter(
        (issue) => !issue.startsWith("doc.html links to"),
      )
    if (row.warnings.length) {
      const { problemLine } = await import("./markdown-document")
      warnings = row.warnings.map(problemLine)
    }
    if (previous && (input.share || input.slug))
      await updateDrop(
        (await findDrop(row.id, event))!,
        who,
        { ...share, ...(input.slug ? { slug: input.slug } : {}) },
        event,
      )
  }
  if (previous && input.folder) await updateDrop((await findDrop(row.id, event))!, who, { folder: input.folder }, event)
  await place?.(row.id)

  const { threads, changed } =
    previous && input.resolves?.length
      ? await resolveComments(previous, input.resolves, who, agent)
      : { threads: [], changed: [] }
  if (previous && threads.length) await noticeComments(event, previous, threads)
  const resolved = threads.map((thread) => thread.n)

  const fresh = (await findDrop(row.id, event)) ?? row
  if (place) await notifyQueues(event, fresh.parentId)
  if (previous && input.label && permissions(fresh, who).manage) await syncExistingLabel(fresh, input.label)
  const linkWarnings: string[] = []
  if (resources) {
    const saved = await appendResources(fresh.id, resources)
    if (saved === undefined)
      linkWarnings.push(
        "Resources changed during publishing. Check the current links and use update_drop to add missing ones.",
      )
    else fresh.resources = saved
  }
  const drop = mcpDrop((await withLabels([toSummary(fresh)], [fresh]))[0]!, event.url.origin, fresh)
  const pages = appPaths ? appPageLinks(drop.url, appPaths) : []
  const images = await Promise.all(planned.map((image) => signImageUpload(event, who, row, image)))
  const storageLeft = images.length ? await tightImageStorage((fresh.raw ?? fresh).ownerId, images.length) : undefined
  const embeds = embedWarnings(await privateEmbeds([fresh], who, event))
  const result = {
    ...drop,
    ...(images.length ? { images } : {}),
    ...(storageLeft === undefined ? {} : { storageLeftBytes: storageLeft }),
    ...(pages.length ? { pages: pages.slice(0, MAX_LISTED_PAGES) } : {}),
    ...(resolved.length ? { resolved } : {}),
    ...(changed.length ? { changed } : {}),
    ...(warnings.length || embeds.length || linkWarnings.length
      ? { warnings: [...warnings, ...embeds, ...linkWarnings] }
      : {}),
  }
  const lead =
    fresh.kind === "markdown"
      ? "It published with these Comark lint warnings."
      : `These references point at nothing in the ${input.files ? "app" : "page"}.`
  const check =
    (warnings.length
      ? `\n\n${lead} Fix them and publish again with previous:\n${warnings.map((warning) => `- ${warning}`).join("\n")}`
      : "") +
    embedSection(embeds) +
    (linkWarnings.length ? `\n\n${linkWarnings[0]}` : "")
  return {
    text: `Published${drop.version > 1 ? ` v${drop.version}` : ""}${resolved.length ? `, resolved ${resolved.map((n) => `#${n}`).join(", ")}` : ""}:\n${dropLine(drop)}${folderLife(drop, input.lifetime)}${pages.length > 1 ? `\n\n${pagesSection(pages)}` : ""}${images.length ? `\n\n${imagesSection(images, storageLeft)}` : ""}${check}${changedNotice(changed)}`,
    result,
  }
}

async function editedText(previous: DropRow | null, edits: NonNullable<PublishInput["edits"]>) {
  if (!previous?.blobKey || (previous.kind !== "markdown" && previous.kind !== "html"))
    throw new HTTPError({
      status: 400,
      message: "previous isn't a Markdown or HTML doc; edits only change the text of one.",
    })
  let text = await readText(previous.blobKey)
  for (const [index, { find, replace }] of edits.entries()) {
    let found = 0
    for (let at = text.indexOf(find); at !== -1; at = text.indexOf(find, at + 1)) found++
    if (found !== 1) {
      const where = `v${previous.version} of ${previous.id}${index ? " after the edits before it" : ""}`
      throw new HTTPError({
        status: 409,
        message: `Edit ${index + 1} of ${edits.length} failed, so nothing was published: its find text ${
          found
            ? `is in ${where} ${found} times. Add the text around it until it matches once.`
            : `isn't in ${where}. Copy it exactly from read_drop, whitespace included.`
        }`,
      })
    }
    text = text.replace(find, () => replace)
  }
  return text
}

async function uploadedApp(upload: Uint8Array | StagedApp | undefined, server: Partial<AppServer> | undefined) {
  if (upload instanceof Uint8Array) {
    const read = await readAppArchive(upload, server)
    return "server" in read ? { server: { ...read, body: upload } } : { files: read.files }
  }
  const staged = upload && stagedArchive(upload)
  if (!staged) return undefined
  const read = await readServerArchive(await readBytes(staged.blobKey), server)
  return { server: { ...read, key: staged.blobKey, size: staged.size } }
}

function imagesSection(images: { name: string; uploadUrl: string }[], storageLeft?: number) {
  const left =
    storageLeft === undefined
      ? ""
      : ` Storage left: ${storageLeft < MIB ? `${Math.floor(storageLeft / 1024)} KiB` : `${Math.floor((storageLeft / MIB) * 10) / 10} MiB`} for ${images.length === 1 ? "this image" : `these ${images.length} images together`}. Uploads past that fail and leave the doc without them: check their sizes first, and compress them or ask the user to free storage.`
  return `Image uploads pending. Upload each image once within 15 minutes and check its returned fileUrl before sharing the doc.${left}\n${images.map((image) => `curl --fail-with-body -T <path to ${image.name}> '${image.uploadUrl}'`).join("\n")}`
}
