# Firefox Add-ons listing

| Field | Value |
| --- | --- |
| Name | Drop |
| Add-on URL | `vitehub-drop` (`drop` is taken): https://addons.mozilla.org/firefox/addon/vitehub-drop/ |
| Summary | Click anything on a webpage to save a note with a screenshot. Draw and measure on the page, or capture a private HTML copy. Comments go to a site review or your private notes, on drop.vitehub.dev or your team's own Drop. |
| Categories | Web Development (AMO doesn't combine "doesn't fit" with a category) |
| Tags | None. AMO offers a fixed list, and none of it fits |
| Homepage | https://drop.vitehub.dev/docs/extension |
| Support site | https://github.com/vite-hub/drop/issues |
| Privacy policy | The text of [PRIVACY.md](PRIVACY.md), without its first paragraph |
| License | AMO's "Other": name "Business Source License 1.1", text of the repository's `LICENSE` |
| Notes to reviewer | AMO caps the field at 3,000 characters, so paste a summary of [AMO-REVIEWER-NOTES.md](AMO-REVIEWER-NOTES.md) and its test steps, with a link to the full file |
| Screenshots | Use the [Chrome upload order and captions](CHROME-LISTING.md#screenshots), but replace #2 with #6, `wiki-list.png` and caption it “See your notes for a page in one place”. Firefox doesn't let Drop run in its built-in PDF viewer. |
| Icon | `public/icon/128.png`, uploaded under Images (AMO shows its default icon otherwise) |

## Description

AMO renders Markdown here, not HTML.

```text
Drop lets you comment on web pages. Press **Drop** next to the address bar, choose **Add comment**, click something on the page and write a note. It's saved with a screenshot, and you'll see it on the page again when you come back. You can also draw on the page and measure sizes and gaps.

Notes are kept in Drop, a web app for reviewing documents and websites. Sign in to drop.vitehub.dev or your team's own Drop to save them. If the site has a review you can comment on, your comments go there and everyone on that review sees them. Otherwise they go to your private notes.

Use Copy comments to paste unanswered feedback from across the site into any agent. Comments work on HTTPS pages and local HTTP addresses. On other HTTP pages you can still draw and measure.

**HTML copies**

Drop copies the current screen by default. **Capture linked pages** follows links on the same site in background tabs, up to 100 pages. When you choose **Save private drop**, the HTML copy is sent to your Drop. It can include personal data shown on those pages.

**Privacy**

The extension has no access to any site when you install it. It runs on a page after you press it, or automatically on sites you turn on. In Firefox, press **Drop** again after the page changes, or turn on **On this site**. It sends data only to the Drop you choose, and a comment's screenshot only when you press **Send**. There are no analytics, ads or tracking.

Requires Firefox 128 or newer. Guide: https://drop.vitehub.dev/docs/extension
```
