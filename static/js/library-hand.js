import { HOLD_TO_SELECT_MS } from "./constants.js";
import { createHandGestureTracker } from "./gesture-menu.js";

// Require an actual exit after selection, even if the list re-renders under the finger.
export function createDwell() {
  let target, since, previous, fired;
  return (key, now) => {
    if (!key || target !== key || (!fired && now - previous > 250)) {
      target = key;
      since = now;
      fired = false;
    }
    previous = now;
    const progress = key ? Math.min(1, (now - since) / HOLD_TO_SELECT_MS) : 0;
    const trigger = progress === 1 && !fired;
    fired ||= trigger;
    return { progress, trigger };
  };
}

export function createLibraryHand(dialog) {
  const pointer = document.createElement("span");
  pointer.id = "libraryPointer";
  pointer.hidden = true;
  pointer.setAttribute("aria-hidden","true");
  dialog.append(pointer);
  const tracker = createHandGestureTracker();
  const dwell = createDwell();
  let hovered;
  function highlight(button) {
    if (hovered === button) return;
    hovered?.classList.remove("handTarget");
    hovered = button;
    hovered?.classList.add("handTarget");
  }
  function reset() {
    pointer.hidden = true;
    highlight(null);
    tracker.reset();
    dwell(null, 0);
  }
  dialog.addEventListener("close", reset);
  return function hand(hands, tip, now, busy) {
    if (!dialog.open || !dialog.classList.contains("handsFree")) return;
    if (hands.length !== 1 || !tip) return reset();
    const pose = tracker.update(hands[0], now);
    const rect = dialog.getBoundingClientRect();
    const axis = n => Math.min(.995, Math.max(.005, (n - .1) / .8));
    const x = rect.left + axis(1 - tip.x) * rect.width;
    const y = rect.top + axis(tip.y) * rect.height;
    pointer.hidden = false;
    pointer.style.left = x + "px";
    pointer.style.top = y + "px";
    if (busy) return;
    const hit = document.elementFromPoint(x, y)?.closest("button[data-hand]");
    const button = hit && dialog.contains(hit) && !hit.disabled &&
      !pose.pinching && !pose.closing && !pose.fist ? hit : null;
    highlight(button);
    const {progress, trigger} = dwell(button?.dataset.hand, now);
    pointer.style.setProperty("--sweep", progress * 360 + "deg");
    if (trigger) button.click();
  };
}
