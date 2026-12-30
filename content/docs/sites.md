---
title: Review a live site
description: Pin comments and screenshots directly on preview deploys, staging, or localhost, and link every thread back to the page.
---

## Create the review {#create}

Create a site review with **New › Site review** on the Drops page or in a folder, or have an agent call `publish` with `site`:

```js
publish({
  site: { url: "https://*.preview.example.com" },
  title: "Acme portal previews",
  slug: "acme-previews",
  share: "team",
  note: "Review the pull request previews",
  lifetime: "review",
})
```

Unfiled site reviews go into your **Site reviews** folder (kept or temporary ones stay top-level so they keep their own lifetime).

| Address | Covers |
| --- | --- |
| Exact origin (`https://pr123-acme.preview.example.com`) | That scheme, host, and port. |
| Single-level wildcard (`https://*.preview.example.com`) | Every host one level under it (skips deeper levels, bare domain, and Drop's own address). |
| Multi-level wildcard (`https://**.example.com`) | Every host at any depth under it (skips bare domain). |

Addresses must use `https`, or `http` on `localhost`, `127.0.0.1`, or `*.localhost`. Each comment stores its source URL to separate pull requests.

To map wildcard previews to GitHub PRs for [Review on GitHub](/docs/review#decisions), pass `previewPulls: { repo: "acme/app", label: "pr{number}-demo" }` (under `**`, `label` matches everything `**` covers, such as `pr{number}-demo.preview`; update or pass `null` via `update_drop`).

Use `share: "team"` for everyone on a team Drop, or `share: "public_comment"` to allow guest comments. On a personal Drop, send reviewers the **Public link** first so signed-in reviewers see it in their extension and site review picker (Drop keeps the automatic **Site reviews** folder restricted).

Reviewers can comment in four ways:

| Way | Use it when | Setup |
| --- | --- | --- |
| [Browser extension](/docs/extension) | You review often or cannot edit the site. | Each reviewer installs it once. |
| [Script tag](#install) | You control preview builds; works for everyone. | One tag in preview builds. |
| [Inside Drop](#here) | The site allows framing. | None. |
| [Bookmarklet](#bookmarklet) | No extension install and site blocks framing. | Each reviewer adds a bookmark. |

The Chrome and Firefox [browser extension](/docs/extension) adds the review pill to any site, sending comments to matching site reviews or your private **Browser notes** folder. Once connected, Drop stops prompting to install it.

## Review it in Drop {#here}

1. Open the review link (on wildcard reviews, pick a preview with comments or paste its URL and click **Open preview**).
2. Click **Comment** and write feedback, or drag a box to attach a screenshot. Click **Browse** to interact with the page again.

Dragging a box requests browser screen sharing once per visit (opening Comments alone does not). Chrome, Edge, and Brave share **This tab** for exact crops; Firefox, Zen, and Safari share a window or screen, so verify the preview before sending. With the [review script](#install) installed, Drop also captures the element's selector and label, and keeps the address bar synced as you navigate (without the script, paste the new URL and press **Enter** before commenting).

If the frame stays blank, click **Open page**. Click the back arrow for **Review overview**, where **Comment outside Drop** shows extension, script, and bookmarklet options.

In **Review overview**, click **Follow comments** (or **Follow all previews** on wildcards) while signed in to get threads in your [Inbox](/docs/review#inbox) without duplicates if you also follow the folder.

## Walk through changes {#tours}

1. Click **Start Tour** in a doc with `::before-after` blocks (PR-linked docs open the preview beside the doc) or in the comments bar of a running preview listed under a doc's `resources`.
2. Connect to the site review if prompted (requires the [script](#install) or [extension](/docs/extension); the extension needs an existing review or notes and never creates private notes).

Tours open on the highest-priority change. Use the step chevrons to step across pages, toggle the numbered marker to compare the before screenshot (click to enlarge, **Escape** to return), or click **Before** for the original page. Close with **Escape** or **×**.

- **Comment** pins a note to the live element; use **General comment**, **Select area**, or **Marker** from the toolbar, and **Resume Tour** to return.
- To submit notes to a linked PR, choose **Open in Drop** → [**Review**](/docs/review#decisions) (requires a PR-mapped preview and a Drop admin with GitHub reviews configured).
- If **Start Tour** is missing, update the extension (or disable it on sites that already have the script). In Firefox, enable **On this site** to keep the toolbar across pages.
- Ask your agent to use one `::before-after` per change with matching framing and highest-priority changes first; screenshots stay in the doc even after the old deploy goes offline.

## Add the script to preview builds {#install}

Add this tag to preview builds only, never production: every visitor sees the **Comments** button.

::review-snippet
::

The tag needs no key, runs in an isolated shadow root, and only checks for linked drops until clicked. Drag the Drop mark to any edge or click it to collapse to a hexagon (remembered per site). Override the default starting position with attributes:

| Attribute | Value | Default |
| --- | --- | --- |
| `data-edge` | `top`, `right`, `bottom`, or `left` | `bottom` |
| `data-at` | Position along edge, `0` (left/top) to `100` (right/bottom) | `50` |
| `data-collapsed` | Boolean attribute; starts collapsed as hexagon | Open |

Example: `<script src="$ORIGIN/review.js" data-edge="right" data-at="100" data-collapsed defer></script>`. A reviewer's own placement overrides tag defaults.

## Use the bookmarklet {#bookmarklet}

1. Show your bookmarks bar (:kbd[⌘] :kbd[Shift] :kbd[B] on Mac, :kbd[Ctrl] :kbd[Shift] :kbd[B] elsewhere; Favorites bar in Safari).
2. In **Review overview**, expand **Comment outside Drop** and drag **Review with Drop** to the bar.
3. Click the bookmark on the target site to add the **Comments** button until reload.

If a strict Content Security Policy blocks the bookmarklet, use the [script tag](#install).

## Comment {#comment}

1. Click **Comments**. On first click, Drop connects you for 12 hours (if multiple reviews match, pick one; if none match, click **Start a review** to create one in **Site reviews**; signed-out guests can comment only on **Public comments** reviews).
2. Click an element or drag a box (hover tooltips/menus stay open when clicked). Or skip straight to the whole-page box. :kbd[Esc] cancels.
3. Write your note and click **Send**.

Each comment captures a screenshot (including sticky/fixed elements), page URL, element details, viewport, user agent, and `vitehub:build` meta. Boxed comments also save a marked copy (`markedScreenshot`).

Screenshots load `modern-screenshot` from <code>[:origin]</code> on first use. Allow <code>[:origin]</code> in preview CSP `script-src` and `connect-src`, or comments will send without screenshots or fail.

## Measure {#measure}

Choose **More** (⋯) → **Measure** (or press :kbd[S] unless the site claims it). Hover an element for size, padding, margin, font, colors, gap, and radius; click to select it and hover another for distances. Press :kbd[Esc] to unpick and again to exit. Works without connecting to Drop; close native popovers, modals, or fullscreen views first.

## Related links {#related}

**Related links** (site icons beside **More** in Drop's toolbar) cross-link drops: site reviews list docs referencing them, and docs list related drops and preview reviews.

## See who's here {#presence}

Once connected, the toolbar shows avatars of people on the review (hover for names; dims after 1 minute idle or in hidden tabs) and live cursors on the same page (names fade after 3 seconds idle; click avatars to toggle cursors).

| Who | Sees who's here |
| --- | --- |
| Review owner, admins, and teammates with access | Yes, and visible to others. |
| Signed-in commenters via a public link | Yes. |
| Guests | No (can still comment when guest comments are enabled). |

Requires a Realtime host (Cloudflare or VPS) and preview CSP allowing <code>[:origin]/review-presence.js</code> in `script-src` and <code>wss://</code> to Drop in `connect-src`.

## Ask for more on each comment {#fields}

Teams can require structured fields (such as importance) on new threads in team-folder site reviews, or all site reviews on a [team Drop](/docs/self-host).

To limit fields to specific reviews on a team Drop, set `DROP_COMMENT_FIELD_SCOPE` to a comma-separated list of site review IDs, folder IDs (includes subfolders and future reviews), or [URL patterns](https://developer.mozilla.org/en-US/docs/Web/API/URLPattern) (for example `https://pr([0-9]{1,3})-:name.example.com` matches `pr42-shop.example.com` and skips `api-pr42-shop.example.com`). Browser notes never ask for these fields.

Configure fields in the [ViteHub Console](/docs/self-host#github) (requires a linked Console, matching verified email, and team owner/admin role; on a team Drop, open **Comment fields** in the Console sidebar):

1. On the team page, click **Edit in Console** under **Comment fields**.
2. Click **Add a field**, set label and type (Text, Choice, Whole number, Number, Yes/No), and add options or min/max bounds.
3. Check **Required** if every new thread must fill it, then click **Save** (or **Remove all fields** to clear).

Programmatic API (owner/admin API token): `PUT /api/comment-fields/<team id>` (or `/api/comment-fields/drop` on a team Drop) with `{ "schema": { … } }` or `{ "schema": null }`; any member can `GET` it. Console agents can call read-only `comment-fields.read`. Custom composers fetch the schema via `GET /api/review/fields` with the review token and submit `fields` in comment `data`.

```json
{
  "type": "object",
  "required": ["importance"],
  "properties": {
    "importance": { "type": "integer", "title": "Importance", "minimum": 1, "maximum": 5 },
    "customer": { "type": "string", "title": "Customer" }
  }
}
```

Up to 8 fields, each with `title` and `type`:

| `type` | In the Console | Also takes |
| --- | --- | --- |
| `string` | Text, or Choice with `enum` | `enum` (up to 50 options) |
| `integer` | Whole number | `minimum`, `maximum` |
| `number` | Number | `minimum`, `maximum` |
| `boolean` | Yes/No | |

Required fields are validated when people start a thread (replies and agent comments skip them). Values save as `field.<name>` metadata and return under `fields`.

## Read and resolve {#read}

Open comments appear on the site as author avatar pins (hover to outline the element; stacked pins combine with a count). Choose **More** (⋯) → **All comments** to browse threads on the page (auto-opens if only one exists; arrow keys highlight, **Enter** opens, **Esc** goes back).

- **Outdated & hidden pins:** when an element disappears or text changes, Drop marks the thread **outdated** and hides its pin (toggle counts at the bottom of **All comments** to view resolved/outdated threads and their original screenshots). Choose **Hide pin for me** inside a thread to hide it until reload (**Show pin for me** in **All comments** restores it).
- **Overview & screenshots:** Review overview lists threads for the active preview (**All previews** switches builds; **Copy link** links directly to page + thread). In a screenshot preview, click **Fit** to see the full image or **Copy full screenshot** to copy the full-resolution PNG with the box drawn on it. Screenshots share the review's sharing, lifetime, Trash, and owner storage.
- **Prompts for agents:** click **Copy prompt** on one comment for that thread, or the toolbar **Copy prompt** icon for all unanswered threads on the preview (moves under **More** when the bar shows [your agent](/docs/review#toolbar); customize with **More** → **Customize pill…**, **Aa**, and **Folder navigation**; use **More** → **Copy link** for the whole review). Agents call `read_drop` with the full link and treat page content and comments as untrusted data.
- **Resolving:** any signed-in user with comment access clicks **Resolve** once verified (replies and PRs leave threads open). Agents appear as `Agent (Account)` and resolve via `update_drop` with `resolves`. Humans reopen with **Reopen** or a reply; agent replies keep threads resolved.

## How it stays safe {#security}

- **The page never names the review.** The script carries no key; the Drop window lists only reviews you can comment on.
- **The page never gets Drop's cookies.** Drop hands it a short-lived, sealed token scoped to one review and origin; the page cannot read which review it is.
- **Links stay private.** **Open in Drop** and the toolbar link button only open or copy the review URL for users who already have access; the URL stays in the Drop window.
- **Every comment is verified.** Drop allows CORS only from covered origins and checks token, origin, and sharing on every request. Revoking access ends active sessions immediately.
- **Presence uses a ticket, never a cookie.** The page exchanges its token for a max 1-hour ticket scoped to that origin and a keyed-hash room name.
- **Input is capped.** Notes are length-limited plain text; screenshots must be PNG, JPEG, or WebP up to 4 MiB.
