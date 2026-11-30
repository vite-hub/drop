export const QUEUE_MARK = "data-drop-queue"

export const QUEUE_CSS = `
:root.drop-queue-on, :root.drop-queue-on body { height: 100%; overflow: hidden; }
:root.drop-queue-on main { width: auto; margin: 0; padding: 0; }
:root.drop-queue-on .typeset > :not(.drop-queue), :root.drop-queue-on .cto-rail, .drop-queue > :not(.drop-task, .dq-bar, .dq-count, .dq-empty) { display: none !important; }
:root.drop-queue-wait .drop-queue { visibility: hidden; }
.drop-queue { position: fixed; inset: 0; display: flex; flex-direction: column; box-sizing: border-box;
  padding: clamp(1.25rem, 6vh, 4rem) max(1.5rem, calc((100vw - 46rem) / 2)) calc(clamp(1rem, 4vh, 2.5rem) + var(--drop-bottom, 0px)); }
.drop-task { display: none; flex-direction: column; flex: 1; min-height: 0; overflow: hidden; font-size: calc(1.25rem * var(--dq-scale, 1)); line-height: 1.55; }
.drop-task[data-on] { display: flex; }
.drop-task[data-clipped] { mask-image: linear-gradient(#000 calc(100% - 3rem), transparent); }
.drop-task-head { flex: none; margin: 0 0 1.25rem; font: 500 .8125rem/1.25rem ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: .01em; }
.drop-task-id { color: var(--muted-foreground); text-decoration: none; }
a.drop-task-id:hover { color: var(--foreground); text-decoration: underline; text-underline-offset: 3px; }
.dq-count { position: absolute; top: clamp(1.25rem, 6vh, 4rem); right: max(1.5rem, calc((100vw - 46rem) / 2)); font: 500 .8125rem/1.25rem ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
.drop-task-body > :first-child, .drop-task-body > .cl-heading:first-child > * { margin-top: 0; }
.drop-task-body :is(h1, h2, h3) { font-size: 1.6em; line-height: 1.2; letter-spacing: -.015em; text-wrap: balance; margin: 0 0 .6em; }
.drop-task-body :is(h4, h5, h6) { font-size: 1em; }
.drop-task .cl-anchor { display: none; }
.drop-task-body > :last-child { margin-bottom: 0; }
.drop-task-options { list-style: none; margin: 1.25em 0 0; padding: 0; display: grid; gap: .5em; counter-reset: dq-option; }
.drop-task-options li { counter-increment: dq-option; display: flex; align-items: baseline; gap: .75em; margin: 0; padding: .55em .8em; border: 1px solid var(--border); border-radius: calc(var(--radius) * .9); cursor: pointer; transition: border-color .12s ease-out, background-color .12s ease-out; }
.drop-task-options li > p { margin: 0; }
.drop-task-options li::before { content: counter(dq-option); flex: none; display: inline-grid; place-items: center; min-width: 1.5rem; height: 1.5rem; border-radius: .375rem; background: var(--muted); color: var(--muted-foreground); font: 600 .75rem/1 ui-monospace, SFMono-Regular, Menlo, monospace; transform: translateY(-.1em); }
.drop-task-options li:hover { border-color: var(--ring); }
.drop-task-options li[data-match] { border-color: var(--foreground); background: var(--accent); }
.drop-task-options li[data-match]::before { background: var(--foreground); color: var(--background); }
.drop-task-context { margin: 1.25em 0 0; padding: .9em 0 0; border-top: 1px solid var(--border); color: var(--muted-foreground); font-size: .85em; }
.drop-task-context > :first-child { margin-top: 0; }
.drop-task-context > :last-child { margin-bottom: 0; }
.dq-bar { flex: none; margin-top: 1.25rem; }
.dq-field { display: block; box-sizing: border-box; width: 100%; min-height: 3.25rem; max-height: 9rem; margin: 0; padding: .8rem 1rem; resize: none; field-sizing: content; overflow-y: auto;
  border: 1px solid var(--input, var(--border)); border-radius: var(--radius); background: var(--background); color: var(--foreground); font: inherit; font-size: 1.0625rem; line-height: 1.5;
  transition: border-color .12s ease-out, box-shadow .12s ease-out; }
.dq-field::placeholder { color: var(--muted-foreground); opacity: 1; }
.dq-field:focus { outline: none; border-color: var(--ring); box-shadow: 0 0 0 3px color-mix(in oklab, var(--ring) 30%, transparent); }
.dq-keys { display: flex; justify-content: space-between; gap: 1rem; min-height: 1.25rem; margin-top: .55rem; color: var(--muted-foreground); font-size: .75rem; line-height: 1.25rem; }
.dq-keys > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dq-keys [data-flash] { color: var(--foreground); }
.dq-keys kbd { display: inline-block; min-width: 1.1em; padding: 0 .3em; border: 1px solid var(--border); border-bottom-width: 2px; border-radius: .3rem; background: var(--muted); color: var(--foreground); font: 500 .6875rem/1.1rem ui-monospace, SFMono-Regular, Menlo, monospace; text-align: center; }
.dq-empty { display: none; flex: 1; flex-direction: column; align-items: center; justify-content: center; gap: .5rem; text-align: center; }
.drop-queue[data-empty] .dq-empty { display: flex; }
.drop-queue[data-empty] :is(.dq-bar .dq-field, .dq-count) { display: none; }
.dq-empty strong { font-size: 2rem; line-height: 1.2; letter-spacing: -.015em; }
.dq-empty span { color: var(--muted-foreground); }
@media (prefers-reduced-motion: reduce) { .drop-task-options li, .dq-field { transition: none; } }
`

export const QUEUE_SCRIPT = String.raw`(() => {
  const queue = document.querySelector("[data-drop-queue]");
  if (!queue) return;
  const root = document.documentElement;
  const tasks = [...queue.querySelectorAll(":scope > article.drop-task[data-quiz-id]")];
  if (!tasks.length) return;
  const origin = root.getAttribute("data-quiz-relay");
  const relayed = !!origin && window.parent !== window;
  root.classList.add("drop-queue-on");
  if (relayed) root.classList.add("drop-queue-wait");
  const ids = tasks.map((task) => task.dataset.quizId);
  const decided = new Set();
  const drafts = new Map();
  const history = [];
  let current = null;
  let closed = "";
  let flashed = 0;
  let moving = false;
  const undoKey = /Mac|iPhone|iPad/.test(navigator.platform) ? "\u2318Z" : "Ctrl+Z";

  const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text) node.textContent = text; return node; };
  const count = el("div", "dq-count");
  const empty = el("div", "dq-empty");
  empty.append(el("strong", "", "All done"), el("span", "", undoKey + " brings back the last one."));
  const bar = el("form", "dq-bar");
  const field = el("textarea", "dq-field");
  field.rows = 1;
  field.setAttribute("aria-label", "Your decision");
  field.setAttribute("autocomplete", "off");
  field.spellcheck = true;
  const keys = el("div", "dq-keys");
  const left = el("span");
  const right = el("span");
  left.setAttribute("aria-live", "polite");
  keys.append(left, right);
  bar.append(field, keys);
  queue.append(count, empty, bar);

  const fold = (text) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const optionsOf = (task) => [...task.querySelectorAll(".drop-task-options > li[data-key]")];
  // What Enter would do with the field's text: an option's number, alone or before a note, or the text of exactly one
  // option (all of it, or its start once there are 3 letters). Anything else is a note on "done".
  function reading(task, text) {
    const options = optionsOf(task);
    const typed = text.trim();
    if (options.length) {
      const number = /^(\d{1,2})(?:[.):]?(?:\s+([\s\S]*))?)$/.exec(typed);
      const picked = number && options[Number(number[1]) - 1];
      if (picked) return { option: picked, note: (number[2] || "").trim() };
      const said = fold(typed);
      if (said.length >= 2) {
        const same = options.filter((option) => fold(option.textContent) === said);
        const start = said.length >= 3 ? options.filter((option) => fold(option.textContent).startsWith(said)) : [];
        const inside = said.length >= 4 ? options.filter((option) => fold(option.textContent).includes(said)) : [];
        const hit = same.length === 1 ? same[0] : start.length === 1 ? start[0] : inside.length === 1 ? inside[0] : null;
        if (hit) return { option: hit, note: "" };
      }
    }
    return { option: null, note: typed };
  }

  const open = () => tasks.filter((task) => !decided.has(task.dataset.quizId));
  const kbd = (text) => "<kbd>" + text + "</kbd>";

  function hints() {
    if (Date.now() < flashed) return;
    const task = current;
    let say = "";
    if (task && document.activeElement === field) {
      const { option, note } = reading(task, field.value);
      say = option
        ? kbd("Enter") + " picks " + option.dataset.key + (note ? ", with your note" : "")
        : kbd("Enter") + (note ? " marks it done, with your note" : " marks it done");
    } else if (task) say = kbd("J") + " " + kbd("K") + " move · type to decide";
    if (closed) left.textContent = closed;
    else left.innerHTML = say;
    left.removeAttribute("data-flash");
    right.innerHTML = document.activeElement === field
      ? kbd("↑") + " " + kbd("↓") + " move · " + kbd("Esc") + " then " + kbd("J") + " " + kbd("K") + " · " + kbd(undoKey) + " undo"
      : kbd(undoKey) + " undo";
    for (const option of task ? optionsOf(task) : []) option.toggleAttribute("data-match", option === reading(task, field.value).option);
  }

  function flash(text) {
    flashed = Date.now() + 2600;
    left.textContent = text;
    left.setAttribute("data-flash", "");
    setTimeout(hints, 2700);
  }

  function fit(task) {
    let scale = 1;
    task.style.setProperty("--dq-scale", "1");
    while (task.scrollHeight > task.clientHeight + 1 && scale > 0.62) {
      scale = Math.round((scale - 0.06) * 100) / 100;
      task.style.setProperty("--dq-scale", String(scale));
    }
    task.toggleAttribute("data-clipped", task.scrollHeight > task.clientHeight + 1);
  }
  const resized = new ResizeObserver(() => current && fit(current));

  // Drop's state arrives while you type, and shows the same task again: only a different task swaps the field's text.
  function show(task) {
    const same = Boolean(task) && task === current;
    if (current && !same) drafts.set(current.dataset.quizId, field.value);
    for (const other of tasks) other.toggleAttribute("data-on", other === task);
    resized.disconnect();
    current = task;
    queue.toggleAttribute("data-empty", !task);
    const remaining = open();
    if (task) {
      if (!same) field.value = drafts.get(task.dataset.quizId) || "";
      count.textContent = (remaining.indexOf(task) + 1) + " / " + remaining.length + (decided.size ? " · " + decided.size + " done" : "");
      fit(task);
      resized.observe(task);
    }
    hints();
  }

  // The next open task after this one in the doc's order, else the first open one: deciding the last task wraps back
  // to any left before it.
  function after(task) {
    const remaining = open();
    const from = task ? tasks.indexOf(task) : -1;
    return remaining.find((other) => tasks.indexOf(other) > from) || remaining[0] || null;
  }

  function move(step) {
    const remaining = open();
    const at = remaining.indexOf(current);
    const next = remaining[at + step];
    if (!next) return flash(step > 0 ? "That's the last one." : "That's the first one.");
    show(next);
  }

  const post = (id, choice, note) => {
    if (relayed) window.parent.postMessage({ type: "comark-quiz:answer", detail: { id, kind: "task", choice, correct: null, note } }, origin);
  };

  function decide() {
    const task = current;
    if (!task) return;
    const id = task.dataset.quizId;
    const { option, note } = reading(task, field.value);
    const choice = [option ? option.dataset.key : "done"];
    history.push({ id, text: field.value });
    decided.add(id);
    drafts.delete(id);
    field.value = "";
    post(id, choice, note);
    current = null;
    show(after(task));
    flash((option ? "Picked " + option.dataset.key + " on " : "Done: ") + id + ". " + undoKey + " brings it back.");
  }

  function undo() {
    const last = history.pop();
    if (!last) return flash("Nothing to undo.");
    const task = tasks.find((other) => other.dataset.quizId === last.id);
    decided.delete(last.id);
    drafts.set(last.id, last.text);
    post(last.id, [], "");
    if (task) show(task);
    moving = false;
    field.focus();
    flash("Back: " + last.id + ".");
  }

  function type(text) {
    moving = false;
    field.focus();
    field.setRangeText(text, field.selectionStart, field.selectionEnd, "end");
    hints();
  }

  // Caught first, before Drop's own keys (plan-runtime), which skip a key once it's used.
  addEventListener("keydown", (e) => {
    if (e.isComposing || e.defaultPrevented) return;
    const inField = document.activeElement === field;
    const mod = e.metaKey || e.ctrlKey;
    const use = () => { e.preventDefault(); e.stopPropagation(); };
    if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "z") {
      if (inField && field.value) return;
      use();
      return undo();
    }
    if (!current) return;
    if (inField) {
      if (e.key === "Enter" && !e.shiftKey && !mod && !e.altKey) { use(); return decide(); }
      if (e.key === "Escape") { use(); moving = true; field.blur(); return hints(); }
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !mod && !e.altKey && !e.shiftKey && !field.value.includes("\n")) {
        use();
        return move(e.key === "ArrowDown" ? 1 : -1);
      }
      return;
    }
    if (mod || e.altKey) return;
    const target = e.target;
    if (target instanceof Element && target.closest("a[href], button, input, select, textarea, [contenteditable]")) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === "j" || key === "ArrowDown") { use(); return move(1); }
    if (key === "k" || key === "ArrowUp") { use(); return move(-1); }
    if (key === "Enter") { use(); moving = false; field.focus(); return hints(); }
    if (e.key.length === 1 && e.key !== " ") { use(); return type(e.key); }
  }, true);

  bar.addEventListener("submit", (e) => { e.preventDefault(); decide(); });
  // A sandboxed frame can't take focus by itself (focus-without-user-activation), so the field gets it once the viewer
  // focuses the frame, unless Esc left the field to move with J and K.
  addEventListener("focus", () => { if (!moving && current) field.focus(); });
  field.addEventListener("pointerdown", () => { moving = false; });
  // Typing ends a "Done: ..." message early: the hint line then says what Enter will do with the text.
  field.addEventListener("input", () => {
    flashed = 0;
    hints();
  });
  field.addEventListener("focus", hints);
  field.addEventListener("blur", hints);
  queue.addEventListener("click", (e) => {
    const option = e.target instanceof Element && !e.target.closest("a[href]") ? e.target.closest(".drop-task-options > li[data-key]") : null;
    if (!option) return;
    field.value = option.dataset.key;
    field.focus();
    hints();
  });

  // Drop's state: a task with a decision (any choice) is out of the queue; one without, or undone, is back.
  function restore(state) {
    const answers = state && typeof state.answers === "object" && state.answers ? state.answers : {};
    for (const id of ids) {
      const answer = answers[id];
      if (answer && Array.isArray(answer.choice) && answer.choice.length) decided.add(id);
      else if (answer) decided.delete(id);
    }
    const voting = state && state.voting;
    closed = voting && voting.open === false ? "Sign in to keep your decisions." : "";
    const waited = root.classList.contains("drop-queue-wait");
    root.classList.remove("drop-queue-wait");
    show(current && !decided.has(current.dataset.quizId) ? current : after(current));
    if (waited) field.focus();
  }

  if (relayed) {
    addEventListener("message", (event) => {
      if (event.source !== window.parent || (origin !== "*" && event.origin !== origin)) return;
      const data = event.data;
      if (data && data.type === "comark-quiz:state") restore(data.detail);
    });
    window.parent.postMessage({ type: "comark-quiz:ready", detail: { ids } }, origin);
    setTimeout(() => root.classList.contains("drop-queue-wait") && restore(null), 1500);
  }
  show(tasks[0]);
  if (!relayed) field.focus();
})()`
