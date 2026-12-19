---
title: Review a live site
description: People comment on a running website, such as a preview deploy, staging, or a dev server. Comments in Drop link back to the page under review.
---

## Create the review {#create}

A **site review** is a drop for one website. Create one with **New › Site review** on the Drops page or in a folder, or have an agent call `publish` with `site`. Made outside a folder, it goes in your **Site reviews** folder, which Drop makes the first time; one that's kept or temporary stays at the top, since a drop in a folder lives as long as the folder. Give it the address people review:

| Address                                                                     | Covers                                                                                                                  |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| One origin, like `https://pr123-acme.preview.example.com`                   | That scheme, host, and port.                                                                                            |
| A pattern with `*` as the first label, like `https://*.preview.example.com` | Every host one level under it, so one review covers every pull request's preview. Not deeper levels or the bare domain. A pattern that also covers Drop's own address skips it. |
| A pattern with `**` as the first label, like `https://**.example.com`       | Every host under it at any depth, so one review covers `app.example.com` and `pr123.preview.example.com`. Not the bare domain. |

Addresses must be `https`, or `http` on `localhost`, `127.0.0.1`, or `*.localhost`. Each comment keeps the address it came from, so you can tell pull requests apart.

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

On a pattern, `previewPulls` says which pull request each preview belongs to: the repository, and the label in place of `*` with `{number}` where the pull request number sits. With `previewPulls: { repo: "acme/app", label: "pr{number}-demo" }`, `https://pr1234-demo.preview.example.com` belongs to `acme/app#1234`, and readers on that preview get [Review on GitHub](/docs/review#decisions) for it. Only the number comes from the address. Under `**`, the label is everything `**` stands for, such as `pr{number}-demo.preview`. Change or clear it (`null`) with `update_drop`.

`share: "team"` lets everyone signed in to a team Drop comment. `share: "public_comment"` also lets guests comment, on any Drop.

Reviewers comment in one of four ways:

| Way                                  | Use it when                                              | Setup                           |
| ------------------------------------ | -------------------------------------------------------- | ------------------------------- |
| [Browser extension](/docs/extension) | You review sites often, or can't change the site.        | Each reviewer installs it once. |
| [Script tag](#install)               | You build the site's previews. Works for everyone.       | One tag in preview builds.      |
| [Inside Drop](#here)                 | The site can be shown in a frame.                        | None.                           |
| [Bookmarklet](#bookmarklet)          | You can't install anything and the site can't be framed. | Each reviewer adds a bookmark.  |

On a personal Drop, send reviewers the **Public link** first. When they open it while signed in, the review becomes available in their extension and the site's review picker. Drop keeps the automatic **Site reviews** folder restricted so one link only shares that review.

The **Drop extension** for Chrome and Firefox puts the review pill on any page you press it on. Your comments go to the site review that covers the page, or to your private **Browser notes** folder when none does, grouped by site. Once it's connected to your Drop, that Drop's pages stop suggesting it. [Browser extension](/docs/extension) shows how to install it and link it to your Drop.

## Review it in Drop {#here}

A link to a preview opens that page in Drop. If the review covers several builds and the link leaves the choice open, select a preview with comments or paste its URL and press **Open preview**.

Press **Comment** and write your feedback. To include a screenshot, drag a box over the page. Press **Browse** to interact with the page again.

When you mark an area, Drop takes its screenshot with your browser's screen sharing, which asks once per visit. Opening Comments alone does not ask for screen sharing. Chrome, Edge, and Brave share **This tab**, so the screenshot matches the page. Firefox, Zen, and Safari share a window or a screen, so the crop can be slightly off. You see the screenshot before you send it.

On a site with the [review script](#install), the comment also carries the element under the box, so agents get its selector and label, not only the screenshot.

Comments use the address above the page, including its query and fragment. The [review script](#install) keeps it up to date as you browse. On sites without the script, paste the new address above the page and press **Enter** before commenting.

If the preview stays blank, press **Open page** to open it directly. The back arrow opens **Review overview**, where **Comment outside Drop** lists the [extension](/docs/extension), script and bookmarklet options available to you.

In **Review overview**, sign in and choose **Follow comments** beside **Comments** to get new comments and replies in your [Inbox](/docs/review#inbox). On a review with a wildcard address, **Follow all previews** covers every matching host. If you also follow the folder, each comment arrives once.

## Walk through changes {#tours}

A Drop doc with `::before-after` comparisons has a **Start Tour** link. Follow it and the tour starts in the preview. In a doc linked to a pull request, the preview opens in a panel next to the doc. **Start Tour** is also in the comments bar of a preview opened with that link, or of any preview that a doc you can open lists under `resources` in its front matter. Connect to the site review if asked. The preview needs to be running with [the script](#install) or the [extension](/docs/extension).

Each link starts with the highest-priority change on that preview. The extension needs an existing review or notes for that site. Starting a tour never creates private notes. If **Start Tour** is missing, update the extension. On a site with the script installed, you can also turn off the extension for that site and reload. In Firefox, enable **On this site** to keep the toolbar across pages.

Use the chevrons beside the step count to move between changes, even across pages. The numbered marker hides or reveals the earlier screenshot. Click the screenshot to enlarge it. Press **Escape** to return to the same step. **Before** opens the original page. Close the tour with **Escape** or the **×** on the card.

**Comment** pins a note to the live element. For a note without a screenshot, choose **General comment** in the toolbar. You can attach images, select an area with **Select area** or draw with **Marker**. Choose **Resume Tour** to return to the same change.

To send your notes to a linked pull request, choose **Open in Drop** from the toolbar menu, then [**Review**](/docs/review#decisions). This requires a preview mapped to a pull request and a Drop admin account with GitHub reviews configured.

Ask the agent writing the doc to use one `::before-after` per change, show the same surrounding section in both screenshots and put the most important changes first. The earlier deployment can go offline after capture. Its screenshot stays with the doc.

## Add the script to preview builds {#install}

Add this tag to the site's preview builds, never production. Every preview then shows a **Comments** button to everyone, and with a pattern address, comments from every preview land on the same site review.

::review-snippet
::

The tag is the same for every site and carries no key. The button sits in its own shadow root, so your styles and its styles never mix, and until someone presses it, it only asks Drop whether any drop links to the page.

The toolbar is the same pill as ViteHub's page tools. Drag its Drop mark to any edge of the page, or click the mark to shrink the toolbar to a small hexagon. Each reviewer's browser remembers both for the site. To choose where it starts, add these to the tag:

| Attribute | Value | Default |
| --- | --- | --- |
| `data-edge` | `top`, `right`, `bottom`, or `left` | `bottom` |
| `data-at` | The place along that edge, from `0` (left or top) to `100` (right or bottom) | `50` |
| `data-collapsed` | No value. The toolbar starts as the hexagon. | Open |

For example, `<script src="$ORIGIN/review.js" data-edge="right" data-at="100" data-collapsed defer></script>` starts it collapsed at the bottom of the right edge. A place the reviewer chose wins over the tag.

## Use the bookmarklet {#bookmarklet}

In **Review overview**, expand **Comment outside Drop**. Drag **Review with Drop** to your bookmarks bar. Click the bookmark on the site to add the **Comments** button until you reload.

Show the bookmarks bar with :kbd[⌘] :kbd[Shift] :kbd[B] on a Mac or :kbd[Ctrl] :kbd[Shift] :kbd[B] elsewhere. Safari calls it the Favorites bar. The site review's page shows the steps for your browser. A page with a strict Content Security Policy may block the bookmarklet; use the script tag there.

## Comment {#comment}

1. Press **Comments**. The first time, a Drop window opens with the reviews that cover the page and that you may comment on. With one, you're connected for 12 hours; with several, you pick one by its name and owner; with none, **Start a review** creates one in your Site reviews folder and connects you to it. Signed out, you can comment only on a review shared as **Public, anyone comments**.
2. Click a spot or drag a box over what you mean. The page still answers your mouse until you press, so hover a tooltip or a menu open and click it: it stays open while you write, and the screenshot shows it. To comment on the whole page, skip this step and type in the box that opened. :kbd[Esc] cancels.
3. Write the note and press **Send**.

The comment carries a screenshot of what you saw, sticky headers and fixed buttons included, with the page address and the element under the box. A box also sends a copy of the screenshot with the box drawn on it, which reads of the comment return as `markedScreenshot`. Drop keeps the viewport, the browser's user agent and the page's `vitehub:build` meta in the thread's context.

The screenshot loads `modern-screenshot` from Drop's own address on the first box. If the page's Content Security Policy blocks <code>[:origin]</code> in `script-src` or `connect-src`, comments go without screenshots, or not at all. Allow it on preview builds.

## Measure {#measure}

Open **More** (⋯) in the toolbar and choose **Measure**. Point at an element for its size, padding, and margin, with its font, colors, gap, and corners. Click one to pick it, then point at another to see the distance between them. :kbd[Esc] unpicks, and a second :kbd[Esc] puts Measure down. It needs no connection to Drop and intercepts clicks on the page. Close any native site popover, modal dialog, or fullscreen view before measuring. You can also toggle Measure with :kbd[S] when the page itself or a Drop toolbar button has focus, unless the site handles the key.

## Related links {#related}

In Drop, **Related links**, the site icons beside **More** (⋯) in the drop's toolbar, show how drops relate: a site review lists the docs that link to its site, and a doc lists the other drops that link to its pages, with the site reviews of its previews.

## See who's here {#presence}

Once you're connected, the toolbar shows the faces of the other people on the review: on the site, on any of its pages, or in Drop. Someone dims after a minute without moving or typing, or while their tab is hidden. Hover the faces for their names.

People on the same page see each other's cursors, each with its name, in the color of its face. A name fades once its cursor stays still for 3 seconds. Press the faces to hide or show the cursors; the browser remembers.

| Who | Sees who's here |
|---|---|
| The review's owner, admins and teammates with access | Yes, and shows up for the others. |
| Signed-in readers who can comment through a public link | Yes. |
| Guests | No. They can comment when the link allows guest comments. |

Presence needs a Drop with Realtime rooms, which Cloudflare and a VPS have. It loads after you connect, from <code>[:origin]/review-presence.js</code>, so the page's Content Security Policy must allow that script, and <code>wss://</code> to Drop in `connect-src`.

## Ask for more on each comment {#fields}

A team can ask for extra values on comments about its site reviews, such as how important a comment is. They apply to every site review in the team's folders. On a [team Drop](/docs/self-host), its admins set one form for all site reviews by default.

To ask for those fields only on specific reviews, set `DROP_COMMENT_FIELD_SCOPE` on the team Drop to a comma-separated list of site review IDs, folder IDs or [URL patterns](https://developer.mozilla.org/en-US/docs/Web/API/URLPattern). For example, `https://pr([0-9]{1,3})-:name.example.com` selects `pr42-shop.example.com` and skips `api-pr42-shop.example.com` even when both belong to the same wildcard review. A folder includes reviews in its subfolders and any reviews added later. Reviews outside that list still accept plain comments. Browser notes stay private and never ask for these fields.

The team's owners and admins build the fields on the **Comment fields** page in the [ViteHub Console](/docs/self-host#github):

1. On the team's page, choose **Edit in Console** under **Comment fields**.
2. Choose **Add a field**. Give it a label and a type: Text, Choice, Whole number, Number, or Yes/No. A choice takes options, and a number can take a minimum and a maximum.
3. Check **Required** if nobody should start a thread without it. The preview shows what people will see.
4. Choose **Save**. To stop asking for anything, choose **Remove all fields**.

The page needs a Drop that's linked to a Console, and a Console account with the same verified email as the Drop account. It opens for owners and admins of at least one team and shows only those teams. On a team Drop, an admin opens **Comment fields** from the Console's sidebar.

An owner's or admin's agent can save the fields with their API token: `PUT /api/comment-fields/<team id>` with `{ "schema": { … } }`, or `{ "schema": null }` to remove them. `GET` on that path reads them for any member of the team. On a team Drop, the path is `/api/comment-fields/drop`. An agent that calls the Console's operations as tools can run `comment-fields.read`, which lists the teams its person runs with each team's schema, and can't save one. The schema is a JSON Schema:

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

It's one object with up to 8 fields. Each has a `title` and a `type`:

| `type` | In the Console | Also takes |
| --- | --- | --- |
| `string` | Text, or Choice with `enum` | `enum`, with up to 50 options |
| `integer` | Whole number | `minimum`, `maximum` |
| `number` | Number | `minimum`, `maximum` |
| `boolean` | Yes/No | |

The fields show under the text of a new comment, on the site and in Drop's preview of it, and the values show under the first message of the thread. When a person starts a thread, Drop checks the values and refuses the comment if a `required` one is missing. Replies and agents' comments don't have fields. Drop keeps the values in the thread's metadata as `field.<name>` and returns them as `fields` when it reads the thread.

To build a composer of your own, read the schema with `GET /api/review/fields` and the review token, and send the values as `fields` in the comment's `data`.

## Read and resolve {#read}

On the site, each open comment shows as a pin with its author's picture on the element it was left on, or their initials when they have none. Pointing at a pin outlines that element. A pin on a button or link sits beside it, and pins on one spot become one pin with their count.

Choose **More** (⋯) → **All comments** to see the comments on this page. If there's just one open thread and no other comments, it opens directly. Otherwise, point to a comment or use the arrow keys to highlight its spot. Press **Enter** to open the thread and **Esc** to return to the list. Click outside to close both.

If the page no longer has the element or its words have changed, Drop marks the comment **outdated** and hides its pin. Select the counts at the bottom of the list to see resolved and outdated comments. Open an outdated thread to see its original screenshot, when available.

To hide one pin until you reload the page, open the thread and choose **Hide pin for me**. The thread stays open for everyone. To bring the pin back, find the thread in **All comments** and choose **Show pin for me**.

The review overview lists comments for the selected preview, newest first. Choose **All previews** to switch builds. Choose **Copy link** on a comment to share the page and its discussion. Anyone with access can follow that link back to the same page and thread.

Open a screenshot in the live preview to inspect the marked area. Choose **Fit** to see the whole image. Even when zoomed in, **Copy full screenshot** copies the entire image at its original resolution with the selection box drawn on it. Paste it as one PNG into an attachment field or a message.

Screenshots share the site review's sharing, lifetime, and Trash, and count toward its owner's storage.

Choose **Copy prompt** on a comment to ask your agent to address just that thread. Paste the prompt into your agent to give it the link to the comment, its replies and the marked area of any screenshot. The link opens the page you reviewed. Copying leaves the thread unchanged.

Use the **Copy prompt** icon to the left of **Comments** for all comments waiting for an answer across the preview. When Drop's bar shows [your agent](/docs/review#toolbar) instead, **Copy prompt** moves to **More** (⋯). In **More** (⋯) → **Customize pill…**, you can hide the icon or show its label with **Aa**. For a review in a folder, check **Folder navigation** to add the counter and both arrows. For a link to the whole review, choose **More** (⋯) → **Copy link** in the toolbar. The agent calls `read_drop` with the full link and treats page content and comments as untrusted data.

Once you've verified a fix, choose **Resolve** to close the thread for everyone. Anyone signed in with comment access can do this. Posting a reply or opening a pull request leaves the thread open.

Drop shows the agent's name followed by the account it used in parentheses. Once a fix is live, the agent can close its comments with `update_drop` and `resolves`. A person can reopen a resolved thread with **Reopen** or by replying. An agent's reply leaves it resolved.

## How it stays safe {#security}

- **The page never names the review.** The script has no key, and the Drop window lists only reviews you may comment on.
- **The page never gets Drop's cookies.** The Drop window hands it a short-lived, sealed token for one review and that page's origin. The page can't read which review it's for.
- **Open in Drop** and the toolbar's link button open or copy the review's link only for people who could open it anyway. The link stays in the Drop window and never reaches the page.
- **Every comment is checked.** Drop answers cross-origin requests only from origins a review covers, and checks the token, the origin, and the sharing each time. Taking the share back ends every session at once.
- **Presence takes a ticket, never a cookie.** The page trades its token for a ticket that lasts an hour at most, good for the review's presence room alone, from that page's origin alone. The room's name is a keyed hash, so it doesn't name the review either.
- **Input is limited.** Notes are plain text with length limits. Screenshots must be PNG, JPEG, or WebP, up to 4 MiB.
