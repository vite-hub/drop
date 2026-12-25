export const QUESTION_CONTEXT_SCRIPT = String.raw`(() => {
  // The part of the doc a question asks about, marked while the question is open in the viewer's questions pill. A
  // poll in the middle of the doc asks about what comes before it: back to the heading that opens its section, or to
  // the questions before it. A poll at the end asks about the whole drop: its part is the heading it sits under when
  // that heading holds nothing but the questions and a line of intro, and the top of the doc otherwise.
  // comark wraps a section's heading with its # link in .cl-heading.
  const HEADING = "h1, h2, h3, h4, h5, h6, .cl-heading";
  const article = () => document.querySelector("article.typeset");
  const shown = (el) => !el.matches("style, script, template, hr, .cto-rail") && el.getClientRects().length > 0;
  function isIntro(block) {
    if (!block.matches("p") || !block.textContent.trim() || block.querySelector("img, svg, picture, video, audio, iframe")) return false;
    const lineHeight = parseFloat(getComputedStyle(block).lineHeight);
    return block.getBoundingClientRect().height <= lineHeight + 1;
  }
  function partBefore(el, inclusive) {
    const found = [];
    for (let at = el, first = inclusive; at && at !== article(); at = at.parentElement, first = false) {
      for (let prev = first ? at : at.previousElementSibling; prev; prev = prev.previousElementSibling) {
        if (prev.matches(".drop-questions, hr")) return found;
        if (!shown(prev)) continue;
        found.unshift(prev);
        if (prev.matches(HEADING)) return found;
      }
    }
    return found;
  }
  function partOf(id) {
    const root = article();
    if (!root) return null;
    const button = [...root.querySelectorAll(".drop-questions [data-question]")].find((b) => b.dataset.question === id);
    if (button) {
      const nav = button.closest(".drop-questions");
      const blocks = partBefore(nav, false);
      return { blocks: [...blocks, nav], button };
    }
    const last = [...root.querySelectorAll("h1, h2, h3, h4, h5, h6")].at(-1);
    const host = (last?.closest(".cl-heading") ?? last)?.parentElement ?? root;
    const blocks = host.lastElementChild ? partBefore(host.lastElementChild, true) : [];
    const [heading, intro] = blocks;
    const ownHeading = heading?.matches(HEADING) && (blocks.length === 1 || (blocks.length === 2 && isIntro(intro)));
    return { blocks: ownHeading ? blocks : [] };
  }
  let active = null;
  let state;
  const rows = () => document.querySelectorAll(".drop-questions button[data-question]");
  const panelOf = button => button?.hasAttribute("aria-controls") ? button.nextElementSibling : null;
  function show(id, inline, scroll) {
    const part = id && partOf(id);
    const panel = inline && panelOf(part?.button);
    if (inline && id && !panel) {
      // Trailing and multi-select questions use the viewer's full controls.
      parent.postMessage({ __drop: true, type: "question", id }, "*");
      return;
    }
    active = id;
    const root = article();
    if (!root) return;
    root.querySelectorAll("[data-question-part]").forEach(el => el.removeAttribute("data-question-part"));
    for (const el of part?.blocks || []) el.setAttribute("data-question-part", "");
    // A question at the end asks about the whole drop, so nothing dims for it.
    root.toggleAttribute("data-spotlight", Boolean(part?.button));
    for (const button of rows()) {
      button.toggleAttribute("data-current", button === part?.button);
      const body = panelOf(button);
      if (!body) continue;
      const expanded = body === panel;
      if (expanded === !body.inert) continue;
      if (!expanded && body.contains(document.activeElement)) button.focus({preventScroll:true});
      // Finish the previous fold before measuring the next paragraph.
      if (scroll || !expanded && button.getBoundingClientRect().top < 0) body.style.transition = "none";
      body.inert = !expanded;
      button.setAttribute("aria-expanded", String(expanded));
      if (body.style.transition) {
        body.getBoundingClientRect();
        body.style.removeProperty("transition");
      }
    }
    const html = document.documentElement;
    if (!id) html.style.removeProperty("--drop-question-room");
    if (!scroll || !part) return;
    const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
    if (!part.blocks.length) return scrollTo({top:0, behavior});
    const first = part.blocks[0].getBoundingClientRect();
    const last = (panel ? part.button : part.blocks.at(-1)).getBoundingClientRect();
    if (panel) part.button.focus({preventScroll:true});
    if (first.top >= 0 && last.bottom <= innerHeight * .5) return;
    // Keep the question visible even if the preceding section is longer than the viewport.
    const cue = part.button?.getBoundingClientRect();
    const top = Math.max(0, scrollY + Math.max(first.top - 36, (cue?.bottom ?? last.bottom) - innerHeight * .58));
    const extra = parseFloat(html.style.getPropertyValue("--drop-question-room")) || 0;
    html.style.setProperty("--drop-question-room", Math.max(0, Math.ceil(extra + top + innerHeight - html.scrollHeight)) + "px");
    scrollTo({top, behavior});
  }

  function sync() {
    const answers = new Map(state.items.map(item => [item.id, item]));
    for (const button of rows()) {
      const item = answers.get(button.dataset.question);
      button.toggleAttribute("data-answered", Boolean(item?.answered));
      const body = panelOf(button);
      if (!body) continue;
      const disabled = !item || !state.writable;
      const field = body.querySelector("textarea");
      const saved = item?.choice == null ? item?.summary || "" : "";
      if (document.activeElement !== field || disabled) field.value = item?.draft || saved;
      field.dataset.saved = saved;
      field.readOnly = disabled;
      body.querySelector("button").disabled = disabled || !field.value.trim() || field.value.trim() === saved;
      body.nextElementSibling.textContent = item?.summary || "";
      body.querySelectorAll(".cqz-input").forEach((input, i) => {
        input.disabled = disabled;
        input.checked = i === item?.choice;
        input.closest(".cqz-option").dataset.state = input.checked ? "selected" : "idle";
      });
    }
  }
  function input(body, action, value) {
    if (!state?.writable || body.inert) return;
    parent.postMessage({ __drop:true, type:"question-input", id:body.previousElementSibling.dataset.question,
      version:state.version, action, value }, "*");
  }
  document.addEventListener("click", event => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest(".drop-questions [data-question]");
    if (button) {
      const inline = Boolean(panelOf(button));
      const close = inline && button.getAttribute("aria-expanded") === "true";
      parent.postMessage({ __drop:true, type:"question", id:button.dataset.question, inline, close }, "*");
      return;
    }
    const body = event.target.closest(".drop-options");
    if (!body && active && panelOf(partOf(active)?.button)?.inert === false) partOf(active).button.click();
    if (body && event.target.closest("button")) input(body, "answer", body.querySelector("textarea").value.trim());
  });
  document.addEventListener("change", event => {
    const body = event.target.closest(".drop-options");
    if (body && event.target.matches(".cqz-input")) input(body, "answer", [...body.querySelectorAll(".cqz-input")].indexOf(event.target));
  });
  document.addEventListener("input", event => {
    const body = event.target.closest(".drop-options");
    if (!body || !event.target.matches("textarea")) return;
    body.querySelector("button").disabled = !event.target.value.trim() || event.target.value.trim() === event.target.dataset.saved;
    input(body, "draft", event.target.value);
  });
  document.addEventListener("keydown", event => {
    if (!(event.target instanceof Element)) return;
    const body = event.target.closest(".drop-options");
    if (event.key === "Escape" && active && panelOf(partOf(active)?.button)?.inert === false) {
      partOf(active).button.click();
    } else if (body && event.target.matches("textarea") && event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      body.querySelector("button").click();
    }
  });
  addEventListener("message", event => {
    const m = event.data;
    if (!m?.__drop || event.source !== parent) return;
    if (m.type === "question-state") {
      state = m;
      sync();
    }
    if (m.type === "question-context") show(m.id, m.inline, m.scroll);
  });
  document.addEventListener("drop:morphed", () => {
    if (state) sync();
    if (active) show(active, Boolean(document.querySelector(".drop-questions [aria-expanded=true]")), false);
  });
})()`

export const QUESTION_CSS = `
.typeset .drop-questions { display:flex; flex-direction:column; gap:0; margin:1.75rem 0 2rem; }
.drop-questions [data-question] {
  --ink:#814800; --paper:#fff0ac;
  display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:6px; width:100%;
  min-height:44px; margin:0; padding:0; border:none; background:none; color:inherit; font:inherit; text-align:left; cursor:pointer;
}
.dark .drop-questions [data-question] { --ink:#ffda83; --paper:#554114; }
.drop-questions [data-question][data-answered] { --ink:#087654; --paper:var(--ink); }
.dark .drop-questions [data-question][data-answered] { --ink:#66dfb0; }
.drop-questions [data-question]:not(:first-child) { margin-top:1.5rem; }
.drop-question-n { display:flex; align-items:center; gap:6px; font:650 .875rem/1.35 var(--font-sans); color:var(--ink); }
.drop-question-text { grid-column:1/-1; font:600 1.125rem/1.45 var(--font-sans); text-wrap:pretty; overflow-wrap:anywhere; }
.drop-question-go, .drop-question-n::before { display:grid; place-items:center; width:20px; height:20px; background:var(--paper); color:var(--ink); border-radius:50%; }
.drop-question-go { grid-area:1/2; margin-inline:12px; }
.drop-question-n::before { content:"?" / ""; }
[data-answered] .drop-question-n::before { content:"✓" / ""; }
[data-answered] .drop-question-go { color:var(--background); }
[data-answered] .drop-question-n::before { color:var(--background); }
[aria-expanded=true] .drop-question-go svg { transform:rotate(180deg); }
.drop-questions button:focus-visible { outline:2px solid var(--ring); outline-offset:2px; }
.drop-options { display:grid; grid-template-rows:1fr; }
.drop-options[inert] { grid-template-rows:0fr; opacity:0; }
.drop-options .cqz { min-height:0; overflow:hidden; padding:0; margin:0; border:0; background:none; box-shadow:none; }
.drop-options .cqz-choice { cursor:pointer; }
.drop-options .cqz-textarea { margin:.75rem 0; width:100%; min-height:4rem; font-size:1rem; }
.drop-options .cqz-button { min-height:40px; margin-bottom:4px; }
.drop-options .cqz-button:disabled { opacity:.55; }
.drop-recap { color:var(--muted-foreground); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.drop-options:not([inert]) + .drop-recap { display:none; }
@media screen {
  .typeset[data-spotlight] > :not([data-question-part],.cto-rail):not(:has([data-question-part])) { opacity:.3; }
}
@media (prefers-reduced-motion:no-preference) {
  .drop-question-go svg { transition:transform .24s ease-out; }
  .drop-options { transition:grid-template-rows .3s cubic-bezier(.22,1,.36,1), opacity .2s ease-out; }
  .typeset:has(.drop-questions) > :is(p,.cl-heading,.drop-questions) { transition:opacity .24s ease-out; }
}
@media print { .drop-options { display:none; } }
`
