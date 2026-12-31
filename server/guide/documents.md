# Writing files for Drop

Create the finished file a human should read or an agent should execute. The file extension already identifies the format. Apply the general writing rules and the relevant format rules below, then upload the final file once.

Check the audience before publishing. Anyone with the link can read a new top-level drop by default on personal and team hosts. For internal documents on a team host, use `share: "team"` outside public folders. Use `share: "private"` outside shared folders for sensitive documents. Omit `share` on revisions to keep the current audience.

## Write for the reader

Lead with the outcome, recommendation, or instruction. Keep only context that changes what the reader decides or does.

- Write for the person using the document, not for the agent that produced it.
- Treat a conversational request as input, not as the document outline.
- Resolve obvious shorthand from the named project.
- Verify proposed fixes as hypotheses. Lead with evidence that changes the premise.
- Preserve reasons, constraints, evidence, and meaningful trade-offs.
- Remove research chronology, repeated summaries, generic setup, and work invented to make a proposed solution look necessary.
- Leave optional titles, labels, captions, and notes out unless they tell the reader something the block doesn't already show.
- Prefer short sections with concrete names.
- Aim for one screen of prose. Write more only when omitted evidence could change the decision.
- Use a table for repeated comparisons and a diagram when relationships are harder to understand in prose.
- End with an unresolved decision or next action only when one exists.

## A next version

A next version is the whole document as it stands now, for a reader who never saw the last one. Drop keeps the history: the `changelog` you publish with, at most 200 characters, says what changed, and people read it in Activity beside a diff against the version before. Every publish needs one, the first version too, where it says what the document is.

Keep these out of the document:

- An opening or section on what you changed or which comments you answered.
- Quotes of the parts you rewrote.
- Words that only make sense next to the last version, such as "now", "no longer" or "updated".
- The version number in the title.

Write what changed into the document only when the person asks for it there, or when the document is one, such as a changelog or release notes.

## Agent prompts

A prompt is an executable contract. Spend words only on context and decisions the target agent cannot infer.

Classify its lifespan first:

- A task prompt carries current state toward one result.
- Persistent instructions contain rules that stay useful across requests. Keep temporary state in the task prompt.

When the project is available, inspect its applicable instructions and a representative prompt. Preserve exact project terms, targets, skill names, and authority. Expose assumptions that would change execution.

Keep only the parts that change the work:

- outcome and target
- necessary context and source of truth
- required skills, tools, or capabilities that are actually available
- authority to read, change, publish, or leave something untouched
- observable proof of completion and a stopping condition

Write a task prompt in execution order: outcome and target, current evidence, required capabilities, authority and constraints, then verification and the stopping condition.

Order persistent instructions by identity and audience, evidence and source routing, capabilities, authority, then the answer contract.

Let each named skill own its process. State only the task-specific reason or limit that the skill cannot know. Remove role theatre, copied skill instructions, generic quality requests, duplicated meaning, speculative implementation detail, and empty headings.

The final prompt should be short enough to scan and complete enough to execute without reconstructing the author's intent.

## Skill files

Keep a skill responsible for one job and one trigger family.

- Use `SKILL.md` for purpose, routing, shared constraints, and the instructions every run needs.
- Put conditional procedures, schemas, and substantial examples in references linked from the branch that needs them.
- Write the description in third person. State the capability first, then `Use when` with concrete product, action, and file-type triggers.
- Keep automatic invocation when the trigger is narrow and the skill is useful whenever it appears.
- Set `disable-model-invocation: true` for explicit workflows, expensive work, mutation boundaries, or actions the agent should not infer.
- Refer to another skill only when the target environment guarantees it is available.
- Add a script when deterministic execution prevents agents from rewriting the same logic on each run.
- Preserve one source of truth for each rule. Remove stale examples, duplicated instructions, and generic advice that does not change behavior.

Before publishing, check YAML frontmatter, local links, trigger wording, reference routing, authority limits, and observable stopping conditions.

## HTML documents

Write HTML as a document, not as a landing page.

- Keep the file self-contained and under 512 KB.
- Prefer dense, scannable content over decorative framing or marketing copy.
- Use responsive semantic HTML, inline CSS, and inline SVG.
- Keep the document useful before its scripts run. Scripts work, but in a sandbox with no access to Drop or the reader's session.
- Embed styles, fonts, and images. External links are fine.
- Keep secrets, private URLs, and local filesystem paths out of published content.
- For UI variants, render the actual styled options, label them `A`, `B`, and `C`, and place them together for comparison.

Drop renders HTML in a browser sandbox. Inline and HTTPS scripts, styles, fonts, and images work, and `fetch` can reach HTTPS APIs. Requests to Drop itself are blocked. Drops with a separate content domain give each page a real origin, so `localStorage`, cookies, and `history.pushState` work. Elsewhere storage lasts only until the page reloads, and URL changes are ignored.

Keep one local path while drafting. Publish each finished revision with `previous`, so reviewers see the history. For a small change to a large document, pass `edits` with `previous` instead of the whole text. Open the document in a browser when the user asks to inspect it.

## Markdown

Drop renders a fixed set of Markdown and Comark syntax. Write a Markdown doc with [the Markdown reference](markdown.md): alerts, Mermaid, footnotes, code, annotated screenshots, front matter, what Drop doesn't render, and [blocks](blocks.md) such as steps, tabs, diffs, metrics, data tables, and charts.

## Remove machine writing

Make the document sound like a person wrote it for this reader.

- State a clear opinion when the work calls for judgment. Use first person when it fits.
- Be specific. Name the mechanism, measurement, person, or source behind a claim.
- Vary sentence length. Split sentences that require rereading.
- Prefer active voice, plain words, and concrete verbs.
- Replace an adverb propping up a weak verb with a stronger verb or a measured fact.
- Cut puffery, promotional language, generic conclusions, and formulaic success stories.
- Name the source of a claim. Remove vague phrases such as "experts believe" when no source exists.
- Remove filler such as "in order to," "it is important to note," and "due to the fact that."
- Replace abstract technical metaphors with the actual mechanism.
- Use one term for one concept instead of cycling through synonyms.
- Use a real scale for a range. Otherwise name the items directly.
- State the point directly instead of using "not just X, but Y."
- Use sentence-case headings, straight quotes, and bold text only when it helps scanning.
- Use colons for lists or examples, not to splice two sentences together.
- Avoid em dashes. End the sentence or rewrite it.
- Remove decorative emoji, forced groups of three, chatbot pleasantries, canned disclaimers, and praise aimed at the user.
- Name uncertainty once and precisely. Several stacked hedges hide the actual claim.

Read the finished file once and ask what makes it look machine-generated. Rewrite those parts. Do not polish away personality, useful tension, or honest complexity.

## Publish once

Check the final source for secrets, private links, local paths, broken references, placeholder text, and duplicated sections. Upload it once. Do not retry a successful upload because another request creates another permanent URL.
