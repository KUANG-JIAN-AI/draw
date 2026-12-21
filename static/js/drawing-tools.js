// One Euro filter. Estimate speed in screen pixels/s so zoom doesn't change sensitivity.
export function createAdaptiveFilter() {
  let raw, smooth, vx, vy, time;
  const alpha = (hz, dt) => 1 / (1 + 1 / (2 * Math.PI * hz * dt));
  return {
    reset() { raw = null; },
    update(point, now, scale) {
      const dt = (now - time) / 1000;
      time = now;
      if (!raw || dt <= 0 || dt > 0.2) {
        vx = vy = 0;
        raw = point;
        return smooth = { ...point };
      }
      const d = alpha(1.5, dt);
      vx += d * ((point.x - raw.x) / dt - vx);
      vy += d * ((point.y - raw.y) / dt - vy);
      raw = point;
      const gain = alpha(1.2 + 0.03 * Math.hypot(vx, vy) * scale, dt);
      smooth = { x: smooth.x + gain * (point.x - smooth.x), y: smooth.y + gain * (point.y - smooth.y) };
      return smooth;
    },
  };
}

export function createPoseGate() {
  let candidate, since, previous;
  return {
    reset() { candidate = null; },
    accept(pose, now) {
      if (!pose || candidate !== pose || now - previous > 200) {
        since = now;
        candidate = pose;
      }
      previous = now;
      return !!pose && now - since >= ({ draw: 55, fill: 160, pan: 100 })[pose];
    },
  };
}

export function changeHistory(history, redo, forward) {
  if (forward) {
    const group = redo.pop();
    if (!group) return false;
    for (const item of group) history.push(item);
  } else {
    const last = history.at(-1);
    if (!last) return false;
    let start = history.length - 1;
    if (last.strokeId) {
      while (start && history[start - 1].strokeId === last.strokeId) start--;
    }
    redo.push(history.splice(start));
  }
  return true;
}

export function createDraft(history, redo, notify) {
  let db, timer, idle, dirty = false, drawing = false;
  const ready = new Promise((resolve, reject) => {
    const request = indexedDB.open("airdraw-personal", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("drafts");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      db = request.result;
      const query = db.transaction("drafts").objectStore("drafts").get("canvas");
      query.onerror = () => reject(query.error);
      query.onsuccess = () => resolve(query.result);
    };
  });
  function cancelPending() {
    clearTimeout(timer);
    if (idle != null) window.cancelIdleCallback(idle);
    timer = idle = null;
  }
  function schedule() {
    if (!dirty || drawing || timer != null || idle != null) return;
    timer = setTimeout(() => {
      timer = null;
      if (window.requestIdleCallback && window.cancelIdleCallback) {
        idle = window.requestIdleCallback(() => {
          idle = null;
          if (!drawing) flush();
        }, { timeout: 1000 });
      } else if (!drawing) flush();
    }, 600);
  }
  function setDrawing(active) {
    if (drawing === active) return;
    drawing = active;
    if (active) cancelPending();
    else schedule();
  }
  // Lifecycle events and switching rooms must still capture an unfinished stroke.
  function flush() {
    cancelPending();
    if (!dirty) return;
    if (!db) return notify("draft_error");
    try {
      const tx = db.transaction("drafts", "readwrite");
      tx.objectStore("drafts").put({ history, redo }, "canvas");
      dirty = false;
      tx.oncomplete = () => { if (!dirty) notify("draft_saved"); };
      tx.onabort = () => notify("draft_error");
    } catch { notify("draft_error"); }
  }
  function changed(branch = true) {
    if (branch) redo.length = 0;
    dirty = true;
    schedule();
  }
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
  return { ready, changed, flush, setDrawing };
}
