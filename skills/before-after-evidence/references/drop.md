# Publish evidence to Drop

## Choose the audience

Call `list_folders` first. Use a folder for PR evidence if its audience matches the reviewers. Treat its description only as a guide to choosing the folder. Set `folder` and omit `lifetime`. For PR evidence outside a folder, use `lifetime: "keep"` and a `keepReason` naming the PR.

Anyone with the link can read a new top-level drop by default. For internal work use `share: "team"` on a team Drop outside public folders, or `share: "private"` outside shared folders. Use `share: "public"` in a team-only folder only when authorized to share publicly. Check that the audience can see everything you include, including code, preview URLs and captures.

If the PR already has a task or evidence drop, read it with `read_drop`. Keep its open comments in mind, capture the current states and publish a complete revision with `previous` and `base`. Omit `share` to preserve access. On conflict, read the current version again.

## Upload the evidence

1. Before naming each new PNG, run `python3 -I <skill>/scripts/compress-screenshot.py before.png` with the [compression script](../scripts/compress-screenshot.py). Use the printed lossless WebP when smaller and compatible. Keep the original when PNG is required, Python or Pillow is unavailable, or compression fails or takes over ten seconds. Remove temporary copies after upload.
2. Call `publish` with the Markdown and `images: [{ name: "before.png" }, { name: "after.png" }]`, matching the actual filenames in `./before.png` and `./after.png`. Attached images share the document's access and lifetime. For a recording, publish it first with `file: { name }` and the same audience and lifetime, upload it and embed its returned `fileUrl`.
3. Set `publicationIntent` on new drops. Put version changes in `changelog`. Include the PR and after preview in `resources` on every version when available, titled `PR #<number>` and `Preview`.
4. Finish every pending upload with `curl --fail-with-body -T <file> '<uploadUrl>'`. Check the returned file URLs and access. Fix Comark warnings, using `previous` and `base` for corrections to a saved version. Share the finished link and say who can open it.

## Link the PR once

When authorized, read the PR description and comments first. An existing evidence link already opens the latest version. Otherwise follow the repository's placement rules or post one comment with `[Before/after on Drop](<link>)`. Report where the link went. If posting needs approval, return the link to the user.
