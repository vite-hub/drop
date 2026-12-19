import { COMMENT_ICON_FILLED_SVG } from "./comment-icon"

export const TOUR_STYLE = `
.tour { position: fixed; display: flex; flex-direction: column; width: min(328px, 100dvw - 24px); }
.tour .card { position: static; padding: 12px; gap: 10px; overflow: auto; }
.tour header, .tour footer, .tour nav { display: flex; align-items: center; gap: 6px; }
.tour header, .tour footer { justify-content: space-between; }
.tour footer, .tour small { color: var(--muted); font-size: 12px; }
.tour strong { outline-offset: 3px; font-weight: 600; overflow-wrap: anywhere; }
.tour a { color: inherit; text-underline-offset: 3px; }
.tour .preview { display: grid; grid-template-rows: minmax(0, 1fr); min-height: 64px; max-height: min(26dvh, 174px); padding: 0; border: 0; border-radius: 6px; background: none; box-shadow: var(--shot-shadow); cursor: zoom-in; }
.tour img { display: block; width: 100%; height: 100%; object-fit: contain; border-radius: inherit; }
.tour nav { gap: 2px; padding: 2px 4px; background: var(--bg); color: var(--fg); border: 1px solid var(--border); border-radius: 999px; font-size: 13px; font-variant-numeric: tabular-nums; }
.tour nav .icon { width: 26px; height: 26px; color: inherit; background: transparent; }
.tour nav .icon:enabled:hover { background: color-mix(in srgb, currentColor 8%, transparent); }
.tour nav svg { stroke-width: 2; }
.tour-ring { position: fixed; border-radius: 6px; box-shadow: 0 0 0 2px var(--mark); pointer-events: none; }
.ui .tour-pin { z-index: 1; background: var(--mark); color: white; }
@media (pointer: coarse) { .tour :is(button, a) { min-height: 44px; min-width: 44px; align-content: center; } }
`

export const TOUR_HTML = `
<div class="tour-ring" hidden></div>
<button class="tour-pin" hidden></button>
<section class="tour" role="dialog" aria-label="Preview tour" hidden>
  <nav aria-label="Tour steps">
    <button class="icon back" aria-label="Back"><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg></button>
    <span aria-live="polite"></span>
    <button class="icon next" aria-label="Next"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button>
  </nav>
  <div class="card">
    <header><strong tabindex="-1"></strong><button class="icon" aria-label="Close tour">✕</button></header>
    <small role="status" hidden>Element not visible on this page.</small>
    <button class="preview" aria-label="Zoom in on before screenshot" hidden><img></button>
    <footer><a target="_blank" rel="noopener noreferrer">Before</a><button class="btn ghost">${COMMENT_ICON_FILLED_SVG}Comment</button></footer>
  </div>
</section>`

export const TOUR = String.raw`
  const tour = $(".tour"), tourPin = $(".tour-pin"), ring = $(".tour-ring");
  const preview = $(".preview", tour), shot = $("img", preview);
  const nav = $("nav", tour), next = $(".next", tour), back = $(".back", tour), comment = $(".ghost", tour);
  const tourApi = () => "/api/review/tour?key=" + encodeURIComponent(tourKey);
  const tourRoute = (url) => url.pathname.replace(/\/$/, "");
  let steps = [], scrolled = false, tourPath = "", tourRead = 0;
  function clearShot() {
    if (shot.src) URL.revokeObjectURL(shot.src);
    shot.removeAttribute("src");
    preview.hidden = true;
  }
  signal.addEventListener("abort", clearShot);
  function pauseTour() {
    if (step < 0) { tourRead++; return; }
    pausedStep = step;
    closeTour();
  }
  function closeTour() {
    tourRead++;
    tour.hidden = ring.hidden = tourPin.hidden = true;
    if (zoomedFrom === shot) void zoomOut();
    clearShot();
    step = -1;
    steps = [];
    if (hasTour) actions.update();
    if (hasTour && location.hash.startsWith("#drop-tour=")) history.replaceState(history.state, "", location.origin + pageKey() + "#drop-tour=" + tourKey);
  }
  function finishTour() {
    closeTour();
    layout();
    ($("[data-action=tour]", actionsBar.shadowRoot) || moreButton).focus({ preventScroll: true });
  }
  // A preview opened without a tour link learns from Drop whether a doc has a tour for it.
  async function findTour() {
    const { key } = await checked(hostCall("/api/review/tour", "GET")).then((r) => r.json(), () => ({}));
    if (!key || signal.aborted) return;
    tourKey = key;
    hasTour = true;
    actions.update();
  }
  async function startTour(resumeStep = -1, landed = false) {
    function canStart() {
      if (busy || sending || !pop.hidden || !paint.hidden || !draw.hidden) return;
      if (trustedOnly && !session) return say("Open this preview with an existing Drop review to start the tour.");
      if (!thread.hidden && (replyBox.note.value || replyBox.files().length)) return say("Finish your reply before starting the tour.");
      return true;
    }
    if (!canStart()) return;
    const read = ++tourRead;
    try {
      await ensureToken();
      if (read !== tourRead || signal.aborted) return;
      const { steps: found } = await (await checked(hostCall(tourApi(), "GET"))).json();
      if (read !== tourRead || signal.aborted || !canStart()) return;
      pausedStep = -1;
      steps = found;
      if (resumeStep >= 0 && !found[resumeStep]) {
        closeTour();
        return say("This step is unavailable. Start the tour again.");
      }
      showStep(Math.max(0, resumeStep), { landed, resume: resumeStep >= 0 });
    } catch (error) {
      if (read === tourRead || !session) say(error.message || "Couldn't open this tour.");
    }
  }
  function showStep(index, { landed = false, resume = false } = {}) {
    const change = steps[index], url = new URL(change.after);
    if (url.origin !== location.origin) return;
    const hash = "#drop-tour=" + tourKey + "&step=" + index;
    const samePath = tourRoute(url) === tourRoute(location);
    if (landed && !samePath) {
      closeTour();
      return say("This preview redirected to a different page.");
    }
    const previous = steps[step] ?? steps.find(({ after }) => {
      const page = new URL(after);
      return tourRoute(page) === tourRoute(location) && page.search === location.search;
    });
    const keepFilters = resume || (previous ? new URL(previous.after).search : "") === url.search;
    if (!samePath || (!keepFilters && url.search !== location.search)) {
      url.hash = hash;
      location.assign(url.href);
      return;
    }
    history.replaceState(history.state, "", location.origin + pageKey() + hash);
    tourPath = tourRoute(location);
    if (!gauge.hidden) measure(false);
    closeFolderList();
    list.hidden = true;
    closeThread();
    step = index;
    actions.update();
    scrolled = false;
    clearShot();
    tour.hidden = false;
    $("span", tour).textContent = (step + 1) + " of " + steps.length;
    $("strong", tour).textContent = change.title;
    $("a", tour).href = change.before;
    back.hidden = step === 0;
    next.hidden = step === steps.length - 1;
    tourPin.textContent = String(step + 1);
    tourPin.setAttribute("aria-label", "Change " + (step + 1) + ": " + change.title);
    shot.alt = change.alt;
    layout();
    $("strong", tour).focus({ preventScroll: true });
    const read = ++tourRead;
    checked(hostCall(tourApi() + "&image=" + step, "GET")).then((r) => r.blob()).then((blob) => {
      if (read === tourRead && !signal.aborted) shot.src = URL.createObjectURL(blob);
    }).catch(() => { if (read === tourRead) say("Screenshot unavailable. Open Before to see the original page."); });
  }
  preview.onclick = () => zoomIn(shot, shot.alt);
  shot.onload = () => { preview.hidden = false; schedule(); };
  shot.onerror = () => { if (shot.src) say("Couldn't display the before screenshot."); };
  function placeTour() {
    const change = steps[step];
    if (!change) return;
    if (tourRoute(location) !== tourPath) return pauseTour();
    const target = query(change.target);
    if (!scrolled && target?.getClientRects().length) {
      scrolled = true;
      target.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    }
    const rect = target?.getBoundingClientRect();
    const visible = rect && rect.width && rect.height && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth;
    tourPin.hidden = ring.hidden = comment.disabled = !visible;
    $("small", tour).hidden = !!visible;
    const height = innerHeight - barClear - 68;
    if (visible) {
      place(ring, { left: rect.left - 3, top: rect.top - 3, width: rect.width + 6, height: rect.height + 6 });
      tourPin.style.left = Math.max(4, Math.min(innerWidth - 32, rect.right - 4)) + "px";
      const pinBottom = rect.top >= 36 ? rect.top - 6 : rect.bottom + 34;
      tourPin.style.top = Math.max(32, Math.min(height - 4, pinBottom)) + "px";
    }
    if (!visible) tour.hidden = false;
    tourPin.setAttribute("aria-expanded", String(!tour.hidden));
    if (tour.hidden) return;
    const width = tour.offsetWidth;
    const anchor = visible ? {
      top: rect.top >= 36 ? rect.top - 34 : rect.top,
      bottom: rect.top >= 36 ? rect.bottom : rect.bottom + 34,
      left: rect.left, right: rect.right + 24,
    } : { top: 8, bottom: 8, left: 8, right: 8 };
    const beside = anchor.right + width + 16 <= innerWidth;
    const rail = !beside && anchor.left >= width + 16 ? { left: anchor.left - width - 8, width } : undefined;
    nav.style.alignSelf = rail ? "flex-end" : "flex-start";
    const space = Math.max(anchor.top, height - anchor.bottom) - 16;
    const overlay = !beside && !rail && space < 240;
    tour.style.maxHeight = Math.max(100, beside || rail || overlay ? height - 16 : space) + "px";
    const pos = placeCard({ kind: "thread", anchor: { attach: "pin", rect: anchor, rail },
      size: { width, height: tour.offsetHeight }, viewport: { width: innerWidth, height } });
    tour.style.left = pos.left + "px";
    tour.style.top = pos.top + "px";
    if (visible && overlay) {
      tourPin.style.left = (pos.left + width - 32) + "px";
      tourPin.style.top = (pos.top + 30) + "px";
    }
  }
  tourPin.onclick = () => {
    tour.hidden = !tour.hidden;
    placeTour();
    if (!tour.hidden) $("strong", tour).focus({ preventScroll: true });
  };
  $("header .icon", tour).onclick = finishTour;
  back.onclick = () => showStep(step - 1);
  next.onclick = () => showStep(step + 1);
  comment.onclick = () => {
    const target = query(steps[step].target);
    if (!target || busy || sending) return;
    const rect = target.getBoundingClientRect();
    pauseTour();
    pill.hidden = true;
    composeSelection(rect, target, null);
  };
`
