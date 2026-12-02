import type { QuizAnswer } from "./types"

export const QUEUE_MARK = "data-drop-queue"

export const MAX_TASK_TITLE = 200
export const MAX_TASK_OPTION = 300
export const MAX_TASK_OPTIONS = 20
export const MAX_TASK_THREAD = 2000

export interface QueueTask {
  id: string
  title: string
  options: string[]
  thread?: string
}

export const projectOf = (id: string) => /^([A-Z][A-Z0-9]{1,9})-\d+$/.exec(id)?.[1]

const HUES = 12

export function projectHues(ids: string[], handledIds: string[] = []) {
  const taken = new Set<number>()
  const hues = new Map<string, number>()
  for (const group of [ids, handledIds]) {
    const codes = group
      .map(projectOf)
      .filter((code) => code !== undefined)
      .sort()
    for (const code of codes) {
      if (hues.has(code)) continue
      let hash = 0
      for (const char of code) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
      let slot = hash % HUES
      for (let tries = 0; taken.has(slot) && tries < HUES; tries++) slot = (slot + 5) % HUES
      taken.add(slot)
      hues.set(code, slot * (360 / HUES))
    }
  }
  return hues
}

export interface HandledTask extends QueueTask {
  version: number
  handledAt: number | null
  answer: (QuizAnswer & { pickedLabel: string | null }) | null
}

export type QueueHistoryPage = { scanning: true } | { scanning: false; tasks: HandledTask[]; nextOffset: number | null }

const cssString = (text: string) => `"${text.replace(/["\\]/g, "\\$&").replace(/\n/g, "\\a ")}"`

export const taskSelector = (id: string) => `.drop-task[data-quiz-id=${cssString(id)}]`

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()

export function readTyped(text: string, options: readonly string[]): { option: string | null; comment: string } {
  const typed = text.trim()
  const number = /^(\d{1,2})(?:[.):]?(?:\s+([\s\S]*))?)$/.exec(typed)
  if (number && Number(number[1]) >= 1 && Number(number[1]) <= options.length)
    return { option: String(Number(number[1])), comment: (number[2] ?? "").trim() }
  const said = fold(typed)
  const same = said ? options.flatMap((option, index) => (fold(option) === said ? [String(index + 1)] : [])) : []
  if (same.length === 1) return { option: same[0]!, comment: "" }
  return { option: null, comment: typed }
}

export const QUEUE_NARROW = 767

export const QUEUE_CSS = `
:root.drop-queue-on, :root.drop-queue-on body { height: 100%; overflow: hidden; }
:root.drop-queue-on main { width: auto; margin: 0; padding: 0; }
:root.drop-queue-on :is(.typeset, .typeset > .cr) > :not(.drop-queue, :has(.drop-queue)), :root.drop-queue-on .cto-rail, .drop-queue > :not(.drop-task, .dq-count, .dq-end) { display: none !important; }
:root.drop-queue-wait .drop-queue { visibility: hidden; }
:root.drop-queue-on .drop-queue { --dq-side: max(1.5rem, calc((100vw - var(--drop-inset, 0px) - 46rem) / 2)); position: fixed; inset: 0; display: flex; flex-direction: column; box-sizing: border-box;
  padding: var(--drop-top, clamp(1.25rem, 6vh, 4rem)) calc(var(--dq-side) + var(--drop-inset, 0px)) calc(clamp(.75rem, 3vh, 2rem) + var(--drop-bottom, 0px)) var(--dq-side); }
:root.drop-queue-on .drop-task { display: none; flex-direction: column; flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; font-size: calc(1.0625rem * var(--dq-scale, 1)); line-height: 1.6; }
:root.drop-queue-on .drop-task[data-on] { display: flex; }
.drop-task-body a.drop-task-link { color: inherit; text-decoration: none; }
.drop-task-body a.drop-task-link:hover { text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: .15em; }
.drop-task-body a.drop-task-source { color: var(--muted-foreground); font-size: .8em; }
.dq-count { position: absolute; top: clamp(1.25rem, 6vh, 4rem); right: var(--dq-side); font: 500 .8125rem/1.25rem ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
.drop-task-body > :nth-child(1 of :not(style, script)), .drop-task-body > .cl-heading:nth-child(1 of :not(style, script)) > * { margin-top: 0; }
.drop-task-body :is(h1, h2, h3) { font-size: 1.5em; font-weight: 600; line-height: 1.25; letter-spacing: -.015em; text-wrap: balance; margin: 0 0 .65em; }
.drop-task-body :is(h4, h5, h6) { font-size: 1em; }
.drop-task :is(img, video, canvas, svg[viewBox]) { max-height: var(--dq-media, none); }
.drop-task img { border-radius: calc(var(--radius) * .75); }
.drop-task .cl-anchor { display: none; }
.drop-task-body > :last-child { margin-bottom: 0; }
.drop-task-options { list-style: none; margin: 1.25em 0 0; padding: 0; display: grid; gap: .4em; counter-reset: dq-option; }
.drop-task-options li { counter-increment: dq-option; position: relative; display: flex; align-items: baseline; gap: .75em; margin: 0; padding: .5em .8em; border: 1px solid var(--border); border-radius: calc(var(--radius) * .9); cursor: pointer; font-size: .95em; transition: border-color .12s ease-out, background-color .12s ease-out; }
.drop-task-options li > p { margin: 0; }
.drop-task-options li::before { content: counter(dq-option); flex: none; display: inline-grid; place-items: center; min-width: 1.375rem; height: 1.375rem; border-radius: .375rem; background: var(--muted); color: var(--muted-foreground); font: 600 .6875rem/1 ui-monospace, SFMono-Regular, Menlo, monospace; transform: translateY(-.1em); }
@media (hover: hover) and (pointer: fine) { .drop-task-options li:hover { border-color: var(--ring); } }
.drop-task-options li:active { border-color: var(--ring); }
.drop-task-options li[data-match] { border-color: var(--ring); background: var(--accent); }
.drop-task-options li[data-picked] { border-color: var(--foreground); background: var(--accent); }
.drop-task-options li[data-picked]::before { content: "\\2713"; background: var(--foreground); color: var(--background); }
.drop-task-context { margin: 1.25em 0 0; padding: .9em 0 0; border-top: 1px solid var(--border); color: var(--muted-foreground); font-size: .85em; }
.drop-task-context > :first-child { margin-top: 0; }
.drop-task-context > :last-child { margin-bottom: 0; }
.dq-end { display: none; }
@media (prefers-reduced-motion: reduce) { .drop-task-options li { transition: none; } }
/* A phone's queue is a carousel: one task per screen, side by side, and a swipe moves to the next or the previous one.
   The browser's own scroll and snap route each gesture by its first direction, so a long task still scrolls down. */
@media (max-width: ${QUEUE_NARROW}px) {
  :root.drop-queue-on .drop-queue { padding: 0; flex-direction: row; overflow: auto hidden; scroll-snap-type: x mandatory; overscroll-behavior: contain; scrollbar-width: none; touch-action: pan-x pan-y pinch-zoom; }
  :root.drop-queue-on :is(.drop-task, .dq-end) { display: flex; flex: 0 0 100%; min-width: 0; box-sizing: border-box; scroll-snap-align: start; scroll-snap-stop: always; padding: 1.25rem 1.25rem 1rem; }
  :root.drop-queue-on .drop-task { overflow: hidden auto; overscroll-behavior: auto contain; }
  :root.drop-queue-on .dq-end { align-items: center; justify-content: center; color: var(--muted-foreground); font-size: .9375rem; }
  :root.drop-queue-on .dq-count { position: fixed; top: .75rem; right: 1.25rem; }
  .drop-task-options li { min-height: 44px; box-sizing: border-box; touch-action: manipulation; -webkit-tap-highlight-color: transparent; -webkit-user-select: none; user-select: none; }
}
`

export const QUEUE_SCRIPT = String.raw`(() => {
  const queue = document.querySelector("[data-drop-queue]");
  if (!queue) return;
  const root = document.documentElement;
  const tasks = [...queue.querySelectorAll(":scope > article.drop-task[data-quiz-id]")];
  const origin = root.getAttribute("data-quiz-relay");
  const relayed = !!origin && window.parent !== window;
  if (!tasks.length && !relayed) return;
  root.classList.add("drop-queue-on");
  if (relayed) root.classList.add("drop-queue-wait");
  const ids = tasks.map((task) => task.dataset.quizId);
  let current = null;
  const count = document.createElement("div");
  count.className = "dq-count";
  if (!relayed) queue.append(count);
  const narrow = matchMedia("(max-width: ${QUEUE_NARROW}px)");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const end = document.createElement("div");
  end.className = "dq-end";
  end.setAttribute("aria-hidden", "true");
  end.textContent = "Summary";
  if (relayed) queue.append(end);
  const slides = relayed ? tasks.concat(end) : tasks;
  let at = -1, asked = -1;

  const words = (node) => (node ? node.textContent : "").replace(/\s+/g, " ").trim();
  const optionsOf = (task) => [...task.querySelectorAll(":scope > .drop-task-options > li[data-key]")];
  function titleOf(task) {
    const body = task.querySelector(":scope > .drop-task-body");
    return (words(body && body.querySelector("h1, h2, h3, h4, h5, h6")) || words(body) || task.dataset.quizId).slice(0, ${MAX_TASK_TITLE});
  }
  const post = (message) => window.parent.postMessage(Object.assign({ __drop: true }, message), origin);

  function fit(task) {
    const over = () => task.scrollHeight > task.clientHeight + 1;
    let scale = 1;
    task.style.setProperty("--dq-scale", "1");
    task.style.removeProperty("--dq-media");
    for (let media = 70; over() && media >= 30; media -= 5) task.style.setProperty("--dq-media", media + "vh");
    while (over() && scale > 0.9) {
      scale = Math.round((scale - 0.05) * 100) / 100;
      task.style.setProperty("--dq-scale", String(scale));
    }
  }
  const resized = new ResizeObserver(() => current && fit(current));
  document.addEventListener("load", (e) => current && current.contains(e.target) && fit(current), true);

  function slide(n, smooth) {
    const target = slides[n];
    if (!narrow.matches || !target || Math.abs(queue.scrollLeft - target.offsetLeft) < 2) return;
    queue.scrollTo({ left: target.offsetLeft, behavior: smooth && !still.matches ? "smooth" : "instant" });
  }

  function show(task, picked, match) {
    root.classList.remove("drop-queue-wait");
    for (const other of tasks) {
      other.toggleAttribute("data-on", other === task);
      other.inert = other !== task;
    }
    for (const option of task ? optionsOf(task) : []) {
      option.toggleAttribute("data-picked", option.dataset.key === picked);
      option.toggleAttribute("data-match", option.dataset.key === match && match !== picked);
    }
    const n = task ? tasks.indexOf(task) : tasks.length;
    if (n === at) return;
    slide(n, at !== -1);
    at = n;
    asked = -1;
    resized.disconnect();
    current = task;
    if (!task) return;
    task.scrollTop = 0;
    count.textContent = (n + 1) + " / " + tasks.length;
    fit(task);
    resized.observe(task);
  }

  // A swipe asks Drop for the slide it came to rest on, once the snap has finished: an answer that slides the track while it still moves fights the snap.
  let touching = false, rest = 0;
  function settled() {
    if (!narrow.matches || touching || at === -1) return;
    const width = queue.clientWidth;
    const n = width ? Math.round(queue.scrollLeft / width) : at;
    if (n === at || n === asked || !slides[n] || Math.abs(queue.scrollLeft - slides[n].offsetLeft) >= 2) return;
    asked = n;
    if (relayed) post({ type: "queue-at", id: n < tasks.length ? ids[n] : null });
    else show(tasks[n], null, null);
  }
  queue.addEventListener("touchstart", () => { touching = true; }, { passive: true });
  addEventListener("touchend", () => { touching = false; clearTimeout(rest); rest = setTimeout(settled, 150); }, { passive: true });
  addEventListener("touchcancel", () => { touching = false; }, { passive: true });
  if ("onscrollend" in window) queue.addEventListener("scrollend", settled);
  else queue.addEventListener("scroll", () => { clearTimeout(rest); rest = setTimeout(settled, 150); }, { passive: true });
  const realign = () => { if (at !== -1) slide(at, false); if (current) fit(current); };
  addEventListener("resize", realign);
  narrow.addEventListener("change", realign);

  function step(by) {
    const next = tasks[tasks.indexOf(current) + by];
    if (next) show(next, null, null);
  }

  // Caught first, before Drop's own keys (plan-runtime), which skip a key once it's used.
  addEventListener("keydown", (e) => {
    if (e.isComposing || e.defaultPrevented) return;
    // The element typed in, even inside a shadow root such as Drop's comments: their fields keep their keys.
    const target = e.composedPath()[0];
    if (target instanceof Element && target.getRootNode() !== document) return;
    const mod = e.metaKey || e.ctrlKey;
    const send = (key, extra) => { e.preventDefault(); e.stopPropagation(); if (relayed) post(Object.assign({ type: "queue-key", key }, extra)); };
    if (mod && !e.altKey && (e.key === "?" || e.key === "/")) return send("help");
    if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "z") return send("undo");
    if (mod || e.altKey) return;
    if (target instanceof Element && target.closest("a[href], button, summary, input, select, textarea, [contenteditable], [role=tab]")) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === "j" || key === "ArrowDown" || key === "ArrowRight") { if (!relayed) step(1); return send("next"); }
    if (key === "k" || key === "ArrowUp" || key === "ArrowLeft") { if (!relayed) step(-1); return send("prev"); }
    if (!relayed) return;
    if (/^[1-9]$/.test(e.key)) return send("pick", { n: Number(e.key) });
    if (e.key === "Enter") return send("focus");
    if (e.key === "Escape") return send("escape");
    if (e.key.length === 1 && e.key !== " ") return send("type", { text: e.key });
  }, true);

  queue.addEventListener("click", (e) => {
    const target = e.target;
    const option = target instanceof Element && !target.closest("a[href], button, summary, input, select, textarea, label, [role=tab]") ? target.closest(".drop-task-options > li[data-key]") : null;
    if (option && current && optionsOf(current).includes(option) && relayed) post({ type: "queue-pick", id: current.dataset.quizId, key: option.dataset.key });
  });

  if (relayed) {
    addEventListener("message", (event) => {
      const data = event.data;
      if (event.source !== window.parent || (origin !== "*" && event.origin !== origin) || !data || !data.__drop || data.type !== "queue-show") return;
      const task = tasks.find((other) => other.dataset.quizId === data.id) || null;
      show(task, typeof data.picked === "string" ? data.picked : null, typeof data.match === "string" ? data.match : null);
    });
    window.parent.postMessage({ type: "comark-quiz:ready", detail: { ids } }, origin);
    post({ type: "queue", tasks: tasks.map((task) => Object.assign({ id: task.dataset.quizId, title: titleOf(task), options: optionsOf(task).slice(0, ${MAX_TASK_OPTIONS}).map((option) => words(option).slice(0, ${MAX_TASK_OPTION})) }, task.dataset.thread ? { thread: task.dataset.thread } : {})) });
    setTimeout(() => root.classList.contains("drop-queue-wait") && show(tasks[0], null, null), 1500);
  } else show(tasks[0], null, null);
})()`
