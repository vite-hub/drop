# Firefox Add-ons listing

| Field | Value |
| --- | --- |
| Name | Drop |
| Add-on URL | `vitehub-drop` (`drop` is taken): https://addons.mozilla.org/firefox/addon/vitehub-drop/ |
| Summary | Comment on HTTPS sites: click anything on the page and save a note with a screenshot to a site review or to your private notes. Works with drop.vitehub.dev or your own Drop. |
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
Drop puts a review toolbar on any website, even one you don't run.

Press Drop next to the address bar, then click anything on the page and write a note about it. Drop saves the note with a screenshot of what you saw, so you can find it later, share it, and hand it to the people who fix it.

**What you can do**

- Comment: click an element and write a note. Each note keeps a screenshot, the page's address and the element you picked.
- Highlight: draw on the page with a marker, a pen or arrows, and comment on it.
- Start capture follows links on one site in background tabs, two levels deep by default. Choose Save private drop to send the HTML copy, including personal data, to your Drop.
- Measure: check sizes and gaps between elements.
- See your notes on the page again when you come back.

**Where comments go**

If someone made a review of the site and shared it with you, your comments go to that review, and everyone on it sees them. Otherwise they go to your private notes in your Drop, one set of notes per site. Drop honors choices saved in earlier versions.

**Your Drop**

The extension works with drop.vitehub.dev, or with your team's own Drop: type its address on the welcome page.

**Privacy**

The extension asks for no website when you install it. It runs on a page only after you press it, or on sites you choose. It talks only to your Drop: no analytics, no ads, no tracking. A screenshot leaves your browser only when you press Send. In Firefox, press Drop again after the page changes, or turn on "On this site".

Comments work on HTTPS and local HTTP pages. On other HTTP pages, measure and highlight still work. If the browser needs permission to take a screenshot, press Drop in the browser toolbar and retry it, or send without one.

Firefox 128 or newer. Guide: https://drop.vitehub.dev/docs/extension
```
