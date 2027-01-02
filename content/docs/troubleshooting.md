---
title: Troubleshooting
description: Common Drop errors, why they happen, and how to fix them.
---

## Agents and sign-in {#sign-in}

**Every Drop tool call fails with 401.** The client's token is no longer valid (it was disconnected on the Agents page, or the database was reset). Sign the client out and back in:

| Client      | Do this                                                   |
| ----------- | --------------------------------------------------------- |
| Codex       | Run `codex mcp logout drop`, then `codex mcp login drop`. |
| Claude Code | Open `/mcp`, select Drop, and authenticate again.         |
| Others      | Remove the Drop server, add it again, and sign in.        |

Codex keeps retrying the old token until you log it out. A single 401 on first connect is normal; it starts [sign-in](/docs/agents#sign-in).

**A page says "You're signed out".** Your session ended while the page was open. Press **Sign in** to return to the same page.

**A page says "Too many requests."** You hit the request rate limit. Wait a moment and press **Try again**.

## Publishing {#publishing}

**`publish` fails with `DROP_LIMIT_REACHED` and `retryable: true`.** You hit the 30 publishes/minute limit, and nothing was published. Wait `retryAfterSeconds` and retry the same call.

**`publish` fails with `DROP_LIMIT_REACHED` and `retryable: false`.** Your plan hit the limit named in the error, and nothing was published. Check usage with `list_drops` and clear the limit before retrying:

| Limit                       | Fix                                                                                                                                                  |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Drop count                  | Move unneeded drops to the Trash.                                                                                                                    |
| Storage                     | Trashed drops and versions still count. Wait for automatic purge or permanently delete them from the Trash (cannot be undone).                       |
| Monthly file writes         | Wait for the reset on the first of next month.                                                                                                       |
| Drops set to Forever (keep) | Publish with `review` or `temporary`, or unkeep an existing drop.                                                                                    |
| App files                   | Drop source maps and unused assets from the build.                                                                                                   |
| App size                    | Compress images or load large libraries from a CDN.                                                                                                  |

Agents stop here and ask you rather than retrying or deleting your work.

**`publish` fails with a list of `line:column rule message` lines.** Markdown validation found an unclosed block, broken `{…}` attributes, an unsupported component, or an invalid annotated screenshot. Nothing was stored. Fix each listed line and publish again.

**`publish` succeeds with `warnings`.** The drop is live, but Drop flagged issues such as missing scripts, stylesheets, images, `fetch()` targets, missing app links, bare imports without an import map, or images without alt text. Fix them and republish with `previous`.

## Comments {#comments}

**"Too many comments in a minute."** Rate limit is 20 comments, replies, or edits per minute per person across drops and site reviews. Wait a moment and send again.

## Site reviews {#sites}

**"Your review session ended."** Site review sessions last 12 hours, or end sooner if you lose access. Press **Comment** or **Send** to reconnect; your draft stays intact.

**The site stays blank when you review it in Drop.** The site blocks framing. Use the [bookmarklet](/docs/sites#bookmarklet) or [add the script](/docs/sites#install) to preview builds instead.

**The bookmarklet does nothing.** The site's Content Security Policy blocks it. Add the [script tag](/docs/sites#install) to preview builds instead.

**You can't comment while signed out.** Guests can only comment on reviews shared as **Public comments**. Sign in or ask the owner to change the share.

## Prototype canvases {#canvas}

These apply to `data-src` items that load a live page in a frame on a [prototype](/docs/agents#skill) canvas.

**An item shows only its name.** It is asleep. Live frames load two at a time as you pan near them and sleep after 5 seconds out of view. Pan back to reload it.

**An item shows Retry preview.** The page timed out after 15 seconds and yielded to the next item. Click **Retry preview**, or pan away and back. Focused items and items with an open comment stay active.

**An item stays empty.** The site sends `X-Frame-Options` or a CSP `frame-ancestors` that excludes Drop. Review it as a [site review](/docs/sites) with the bookmarklet instead, and verify one item renders before publishing a live canvas.

**An item loads signed out.** Previews using `SameSite=Lax` login cookies require the preview, canvas frame, and Drop dashboard on the same site (for example `https://pr123-demo.preview.example.com`, `https://abc-drop.example.com`, and `https://drop.example.com`). A cross-site or sandboxed canvas breaks that chain. When self-hosting, configure a same-site [content origin](/docs/self-host#content-origin).

## Self-hosting {#self-host}

**Sign-in fails behind oauth2-proxy.** Check the `/signin/start` response and its `data.code`:

| Answer | Why                                                                                          |
| ------ | -------------------------------------------------------------------------------------------- |
| 401    | GitHub rejected the token.                                                                   |
| 403    | The OAuth grant needs `read:org` or organization SSO, or GitHub found no active membership.  |
| 503    | GitHub was down, returned an unreadable response, or rate-limited the request. Retry later. |

See [Reuse GitHub oauth2-proxy](/docs/self-host/vps#auth-proxy).
