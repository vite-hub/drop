# Notes for AMO reviewers

Drop's extension is built with [WXT](https://wxt.dev) 0.21.5, Vue 3.5 and UI SDK from the source in
`packages/extension` of https://github.com/vite-hub/drop. To rebuild the submitted package:

```sh
pnpm install --frozen-lockfile
pnpm --filter @vite-hub/drop-extension build:firefox   # writes .output/firefox-mv3
```

The build bundles everything it runs: no remote code, no CDN fonts (Geist ships as woff2 files), and no icon API
(the MingCute icons the pages use are compiled into the bundle, and `@iconify/vue` is aliased to its offline build).

## `web-ext lint` warnings

`web-ext lint --source-dir .output/firefox-mv3` reports 0 errors and 8 warnings.

**`UNSAFE_VAR_ASSIGNMENT` in `content-scripts/review.js` (4).** The review pill fills its shadow root with bundled
CSS and markup. Its resolve button, folder check mark and sign-out menu item use SVG icons bundled in the script.
The menu sets its label with `textContent`. Only the sign-out icon goes through `insertAdjacentHTML`.

**`UNSAFE_VAR_ASSIGNMENT` in `chunks/text-control-*.js` (2).** The extension's popup, options and welcome pages
share this chunk. Both assignments come from libraries bundled with the extension.

| Library | Assignment | What it is given |
| --- | --- | --- |
| Vue `runtime-dom` | `insertStaticContent`: `template.innerHTML = …` | Static markup compiled from the extension's own `.vue` templates at build time |
| `@iconify/vue` (offline) | `svg.innerHTML = body` | The SVG body of an icon bundled in the extension |

None of them receives data from a website, a message or the network. Text from the user's Drop (names, site
origins) is rendered through Vue text interpolation only; the source has no `v-html`.

**`KEY_FIREFOX_UNSUPPORTED_BY_MIN_VERSION` and `KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION` (2).**
`browser_specific_settings.gecko.data_collection_permissions` arrived in Firefox 140 (Android 142). The extension
supports Firefox 128 ESR, so `strict_min_version` stays at 128.0; older versions ignore the key.

## Permissions

- **activeTab, scripting:** the review host goes into a tab only after a press (toolbar button, `Alt+Shift+D`, or the
  "Comment with Drop" menu item), in the top frame only. "Capture current screen" reads that tab. "Capture linked pages" also visits linked paths on the same origin in background tabs, up to 100 pages.
  It scrolls the page once to record what changes. A WebGL canvas that reads as blank is shown alone for about a second
  and photographed with `tabs.captureVisibleTab`; only the canvas is kept, in the draft.
  "Add this screen" records additional states. "Save private drop" checks the signed-in Drop account at `/api/me`
  and posts the HTML to `/api/files/private` with that Drop's browser session. The copy holds the page's fonts, images
  and visible field values, except password, one-time-code and card fields. It holds none of the page's scripts, only a
  bundled one that shows the screens. The extension never executes the captured HTML.
- **`content-scripts/frames.js` in the page's world:** registered only while "Capture linked pages" follows links, for that site
  only. Background tabs paint no frames, so content that appears on scroll would stay hidden. The script does nothing in
  a visible tab. In a hidden one it reports each observed element to the page's `IntersectionObserver` and
  `ResizeObserver` once, and runs its animation frames. It reads nothing and sends nothing.
- **Host access is optional.** The manifest asks for none. `<all_urls>` is requested only when the user turns on
  "On every page"; a single site's pattern when they keep Drop on that site or start automatic capture; the user's Drop address only when
  they connect it. "Get missing files" requests the exact sites whose files a capture couldn't read, downloads them and
  removes the permission.
- **cookies:** Firefox requires this to open linked tabs in the source container. Drop does not read or write cookie values.
- **identity:** `launchWebAuthFlow` signs in to the user's own Drop (OAuth 2.1 code flow with PKCE).
- **storage:** the Drop address, the sign-in tokens (read only by the background), the user's settings and temporary capture drafts.
- **contextMenus:** the "Comment with Drop" item.

## Data collection

`wxt.config.ts` declares six required `data_collection_permissions`. Everything leaves the browser only for the Drop
the person connects:

- `browsingActivity`: the origin and page address of a site they open Drop on or comment on.
- `websiteContent`: the screenshot and element reference of each comment, plus rendered text, visible field values, styles, fonts and
  images in saved HTML copies.
- `websiteActivity`: where they clicked for a comment, and their cursor while the toolbar is open on a shared review.
- `personalCommunications`: their comments and replies, with any images they attach.
- `authenticationInfo`: the OAuth tokens their Drop issues, kept in the background and sent only back to that Drop. Saving a copy uses the browser session on that Drop.
- `personallyIdentifyingInfo`: the account name and email their Drop returns at sign-in; others on a shared review see
  the name. The upload includes the email to check the destination account.

The privacy policy is [PRIVACY.md](PRIVACY.md), published at https://drop.vitehub.dev/docs/extension#privacy.
[PRIVACY-CLAIMS.md](PRIVACY-CLAIMS.md) names the test behind each of its claims.
