export const TOUR_STYLE = `
.card.tour { width: min(292px, 100dvw - 24px); padding: 10px 12px 12px; gap: 8px; overflow: auto; }
.tour header, .tour footer { display: flex; align-items: center; gap: 4px; }
.tour header, .tour small { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.tour strong { font-weight: 600; overflow-wrap: anywhere; }
.tour span, .tour .ghost { margin-right: auto; }
.tour a { color: inherit; text-underline-offset: 3px; }
.tour img { display: block; width: 100%; max-height: min(20dvh, 132px); object-fit: contain; border-radius: 6px; box-shadow: var(--shot-shadow); }
.tour .btn { padding-inline: 9px; }
.tour-ring { position: fixed; border-radius: 6px; box-shadow: 0 0 0 2px var(--mark); pointer-events: none; }
.ui .tour-pin { background: var(--mark); color: white; }
@media (pointer: coarse) { .tour :is(button, a) { min-height: 44px; min-width: 44px; align-content: center; } }
`

export const TOUR_HTML = `
<div class="tour-ring" hidden></div>
<button class="tour-pin" hidden></button>
<section class="card tour" role="dialog" aria-label="Preview tour" hidden>
  <header><span></span><a target="_blank" rel="noopener noreferrer">Before ↗</a><button class="icon" aria-label="Close tour">✕</button></header>
  <strong tabindex="-1"></strong>
  <small role="status" hidden>Element not visible on this page.</small>
  <img hidden>
  <footer><button class="btn ghost">Comment</button><button class="btn back">Back</button><button class="btn primary">Next</button></footer>
</section>`

export const TOUR = String.raw`
  const tour = $(".tour"), tourPin = $(".tour-pin"), ring = $(".tour-ring");
  const shot = $("img", tour), next = $(".primary", tour), back = $(".back", tour), comment = $(".ghost", tour);
  const tourApi = "/api/review/tour?key=" + encodeURIComponent(tourKey);
  let steps = [], step = -1, focusedTarget = null, tourRead = 0;
  function clearShot() {
    if (shot.src) URL.revokeObjectURL(shot.src);
    shot.removeAttribute("src");
    shot.hidden = true;
  }
  signal.addEventListener("abort", clearShot);
  function closeTour() {
    tourRead++;
    tour.hidden = ring.hidden = tourPin.hidden = true;
    clearShot();
    focusedTarget = null;
    step = -1;
    steps = [];
    if (hasTour && location.hash.startsWith("#drop-tour=")) history.replaceState(history.state, "", "#drop-tour=" + tourKey);
  }
  function finishTour() {
    closeTour();
    layout();
    ($("[data-action=tour]", actionsBar.shadowRoot) || moreButton).focus({ preventScroll: true });
  }
  async function startTour(resumeStep = -1) {
    if (busy || sending || !pop.hidden) return;
    try {
      await ensureToken();
      const read = ++tourRead;
      const { steps: found } = await (await checked(hostCall(tourApi, "GET"))).json();
      if (read !== tourRead || signal.aborted || !pop.hidden) return;
      if (resumeStep >= 0 && found[resumeStep]?.after !== location.origin + pageKey()) {
        pausedStep = -1;
        actions.update();
        return say("Open Start Tour to return to the first change.");
      }
      pausedStep = -1;
      actions.update();
      steps = found;
      showStep(resumeStep < 0 ? 0 : resumeStep);
    } catch (error) {
      say(error.message || "Couldn't open this tour.");
    }
  }
  function showStep(index) {
    const change = steps[index], url = new URL(change.after);
    if (url.origin !== location.origin) return;
    url.hash = "drop-tour=" + tourKey + "&step=" + index;
    if (url.pathname + url.search !== pageKey()) {
      location.assign(url.href);
      return;
    }
    history.replaceState(history.state, "", url.href);
    list.hidden = true;
    closeThread();
    step = index;
    focusedTarget = null;
    clearShot();
    tour.hidden = false;
    $("span", tour).textContent = "Change " + (step + 1) + " of " + steps.length;
    $("strong", tour).textContent = change.title;
    $("a", tour).href = change.before;
    back.disabled = !step;
    next.textContent = step === steps.length - 1 ? "Finish" : "Next";
    tourPin.textContent = String(step + 1);
    tourPin.setAttribute("aria-label", "Change " + (step + 1) + ": " + change.title);
    shot.alt = change.alt;
    layout();
    $("strong", tour).focus({ preventScroll: true });
    const read = ++tourRead;
    checked(hostCall(tourApi + "&image=" + step, "GET")).then((r) => r.blob()).then((blob) => {
      if (read === tourRead && !signal.aborted) shot.src = URL.createObjectURL(blob);
    }).catch(() => { if (read === tourRead) say("Screenshot unavailable. Open Before to see the original page."); });
  }
  shot.onload = () => { shot.hidden = false; schedule(); };
  shot.onerror = () => { if (shot.src) say("Couldn't display the before screenshot."); };
  function placeTour() {
    const change = steps[step];
    if (!change) return;
    if (change.after !== location.origin + pageKey()) return closeTour();
    const target = query(change.target);
    if (target && target !== focusedTarget && target.getClientRects().length) {
      focusedTarget = target;
      target.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    }
    const rect = target?.getBoundingClientRect();
    const visible = rect && rect.width && rect.height && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth;
    tourPin.hidden = ring.hidden = comment.disabled = !visible;
    $("small", tour).hidden = !!visible;
    if (visible) {
      place(ring, { left: rect.left - 3, top: rect.top - 3, width: rect.width + 6, height: rect.height + 6 });
      tourPin.style.left = Math.max(4, Math.min(innerWidth - 32, rect.right - 4)) + "px";
      tourPin.style.top = (rect.top >= 36 ? rect.top - 6 : rect.bottom + 34) + "px";
    }
    if (tour.hidden) return;
    const height = innerHeight - barClear - 68, width = tour.offsetWidth;
    const anchor = visible ? {
      top: rect.top >= 36 ? rect.top - 34 : rect.top,
      bottom: rect.top >= 36 ? rect.bottom : rect.bottom + 34,
      left: rect.left, right: rect.right + 24,
    } : { top: 8, bottom: 8, left: 8, right: 8 };
    const beside = anchor.right + width + 16 <= innerWidth;
    const rail = !beside && anchor.left >= width + 16 ? { left: anchor.left - width - 8, width } : undefined;
    const space = Math.max(anchor.top, height - anchor.bottom) - 16;
    tour.style.maxHeight = Math.max(100, beside || rail ? height - 16 : space) + "px";
    const pos = placeCard({ kind: "thread", anchor: { attach: "pin", rect: anchor, rail },
      size: { width, height: tour.offsetHeight }, viewport: { width: innerWidth, height } });
    tour.style.left = pos.left + "px";
    tour.style.top = pos.top + "px";
  }
  tourPin.onclick = () => {
    tour.hidden = !tour.hidden;
    placeTour();
    if (!tour.hidden) $("strong", tour).focus({ preventScroll: true });
  };
  $(".icon", tour).onclick = finishTour;
  back.onclick = () => showStep(step - 1);
  next.onclick = () => step === steps.length - 1 ? finishTour() : showStep(step + 1);
  comment.onclick = () => {
    const target = query(steps[step].target);
    if (!target || busy || sending) return;
    const rect = target.getBoundingClientRect();
    pausedStep = step;
    closeTour();
    pill.hidden = true;
    composeSelection(rect, target, null);
  };
`
