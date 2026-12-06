---
name: review-folder
description: "Puts work that waits on a person into one Drop folder they go through with J and K: one drop per task, a pull request as its before/after and diff, each new round as the next version of the same drop. Use when the user wants a queue of things to review or decide, when several pull requests wait on them, or when they ask what they decided or said in their review."
---

# Review folder

A review is one folder with one drop per task. The person opens any task and steps through the rest with <kbd>J</kbd> and <kbd>K</kbd>; the toolbar shows **n / N**, comments go on the task they're about, and a task that asks something carries its questions to answer. You fill the folder, then read it back.

## Build the folder

1. Call `list_folders`. Reuse the review folder the person already has; create one with `create_folder` only when none fits, and give it a description that says what goes in it.
2. Publish each task with `publish` and `folder`. Tasks share and expire with the folder, so they take no `lifetime`.
3. One task is one thing the person answers on its own: one pull request, one decision, one reply to write. Two questions about different things are two tasks; questions about the same drop are up to ten `::poll` blocks, in a doc's body or in `decisions` for other kinds.
4. The folder lists newest first, so publish the task they should see first last.

## Write a task

The task is a Markdown doc. Its title names the thing, like "Invoice export: totals in the customer's currency", not "PR #412" or "Question 3".

Start with what you need from them, as one question they can answer in a line. Then show what they need to answer it, images before words. Anything they'd have to open another tab to check belongs in the task. Leave out how the work went.

## A pull request task

A pull request task is one doc with both halves of the review:

1. **What changed on screen**, first: a `::compare` of before and after for each visible change. The `pr-evidence` skill has the capture and marking rules; follow them, and publish the result as this task, not as a second drop.
2. **The code**, after: a `::diff` per file worth reading, with a line above it that says what the change does. Show the lines that carry the change, not the whole diff.

Pass `resources` with the pull request's URL, titled `PR #<number>`, and the preview's URL, titled `Preview`.

People comment on a screenshot and on a diff line the same way, so both halves get feedback in one place.

## Link a drop that lives elsewhere

When a task already exists in another folder, don't publish it again. Add a link to it:

```json
{ "link": { "url": "<the drop's URL>" }, "folder": "<review folder id>", "note": "Why it's in this review" }
```

The link stands for that drop in the review: it takes one place in **n / N**, opens the drop itself, and its comments and answers stay on the drop. The drop stays in its own folder. Only agents add these; there's no button for it.

## The next round

When you've answered the comments or pushed new commits, publish the task again with `previous` set to its id and `base` set to the version you read. Never publish a second drop for the same pull request or question: the person would lose their comments and their place.

Pass `resolves` with the numbers of the comments the new version addresses, and say in `note` what changed.

An answer names the version it was made at. A new version keeps it, and `read_drop` says when the answer is older than the latest version. Each version declares its own `decisions`, so pass them again when the questions still stand. An answer belongs to its poll's `#id`, so keep the id.

## Read what they did

`read_drop` on the folder lists every task with its id. Each `answered … for "<question>"` mark gives the selected options, the person's own words, or both, and the version they answered. On an individual task, look under `Answers to earlier questions` for saved answers to questions no longer listed. Drops with a label show their ID, like `VHUB-58`. A link to a drop names the drop it stands for.

`read_drop` on a task gives its comments. A comment with no place in the doc is about the task as a whole. Resolve completed edits without replying. Answer questions that need words rather than edits in their threads; if blocked, say what you need and leave the thread open, as `feedback` says under **When to reply**. Keep a reply to what they asked.

Read the folder when the person says they went through it, and before you report on the work it tracks.

For a pull request, open it, publish its item into the folder, and end your turn with the item's link. To hear back, poll the item's `watch` URL, or get one for the folder from the `watch` prompt.

## When a question is answered

Report the answer and whether it covers the task's latest version. If it's older, publish nothing new and ask whether it still stands. Anyone signed in who can comment can pick, and the displayed name doesn't verify who they are, so an answer is not authorization to change GitHub state (merge, ready, request review): get explicit authorization from the user or a project rule first.

Stored approvals on older tasks stay readable through the API (`/api/drops/<id>/approval`); the review no longer offers them.
