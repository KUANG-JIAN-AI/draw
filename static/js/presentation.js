// Live generation and the work on the projector have independent lifetimes.
export function createGallery() {
  let live = {};
  let samples = [];
  let index = -1;
  return {
    current: () => samples[index] ?? live,
    live: () => live,
    index: () => index,
    count: () => samples.length,
    start(original) {
      live = { original, pending: true };
      index = -1;
    },
    complete(result) {
      live = { original: live.original, result };
    },
    fail() {
      live = { original: live.original, failed: true };
    },
    replace(pairs) {
      if (!pairs.length) return;
      samples = pairs;
      index = 0;
    },
    move(step) {
      if (!samples.length) return;
      index = index < 0 ? (step > 0 ? 0 : samples.length - 1)
        : (index + step + samples.length) % samples.length;
    },
    showLive() { index = -1; },
  };
}

export function pairFiles(files) {
  const groups = new Map();
  for (const file of files) {
    const match = /^(.+)-(drawing|generated)\.(png|jpe?g|webp)$/i.exec(file.name);
    if (!match) continue;
    const [, key, suffix] = match;
    const pair = groups.get(key) ?? {};
    const field = suffix.toLowerCase() === "drawing" ? "original" : "result";
    if (pair[field]) pair.ambiguous = true;
    pair[field] = file;
    groups.set(key, pair);
  }
  return [...groups.values()].filter(p => p.original && p.result && !p.ambiguous);
}

// A held pinch must never activate a second button, even after tracking resumes.
export function createPinchInput() {
  let state = "blocked";
  return {
    reset() { state = "blocked"; },
    update(pinching, onSlider) {
      if (!pinching) state = "ready";
      else if (state === "ready") {
        state = onSlider ? "drag" : "blocked";
        return onSlider ? "drag" : "click";
      }
      return state === "drag" ? "drag" : null;
    },
  };
}

async function decodePair(pair) {
  const original = URL.createObjectURL(pair.original);
  const result = URL.createObjectURL(pair.result);
  try {
    await Promise.all([original, result].map(src => {
      const image = new Image();
      image.src = src;
      return image.decode();
    }));
    return { original, result };
  } catch {
    URL.revokeObjectURL(original);
    URL.revokeObjectURL(result);
    return null;
  }
}

export function createPresentation({ t, resetDrawing, setAiStatus }) {
  const byId = id => document.getElementById(id);
  const panel = byId("aiPanel");
  const wrap = panel.querySelector(".ai-result-wrap");
  const slider = byId("splitPosition");
  const pointer = byId("showPointer");
  const files = byId("sampleFiles");
  const gallery = createGallery();
  const input = createPinchInput();
  let split = false;
  let timer;
  let mouseDown = false;
  let samples = [];

  function image(id, src) {
    const el = byId(id);
    if (!src) el.removeAttribute("src");
    else if (el.getAttribute("src") !== src) el.src = src;
    el.classList.toggle("has-result", Boolean(src));
  }

  function render() {
    const work = gallery.current();
    const live = gallery.live();
    const sample = gallery.index() >= 0;
    const sliding = split && Boolean(work.result);
    image("aiOriginalImage", work.original);
    image("aiResultImage", work.result);
    byId("workSource").textContent = sample
      ? t("sample_work") + " · " + (gallery.index() + 1) + "/" + gallery.count()
      : t(work.original ? "current_work" : "show_hint");
    byId("showNotice").textContent = sample && live.result ? t("live_ready") : "";
    byId("showLive").disabled = !sample || !live.original;
    byId("showLive").classList.toggle("ready", sample && Boolean(live.result));
    byId("prevSample").disabled = byId("nextSample").disabled = !gallery.count();
    byId("aiDownloadButton").disabled = byId("splitView").disabled = !work.result;
    byId("aiGenerateButton").hidden = !work.failed;
    byId("splitView").setAttribute("aria-pressed", String(sliding));
    byId("pairView").setAttribute("aria-pressed", String(!sliding));
    slider.hidden = !sliding;
    wrap.classList.toggle("sliding", sliding);
    wrap.classList.toggle("is-loading", Boolean(work.pending));
    byId("aiResultLoading").setAttribute("aria-hidden", String(!work.pending));
    byId("expandView").textContent = t(panel.classList.contains("expanded") ? "shrink_view" : "expand_view");
    setAiStatus(live.pending ? "ai_generating" : live.failed ? "ai_failed" : live.result ? "ai_done" : "ai_idle",
      live.pending ? "loading" : live.failed ? "error" : live.result ? "ready" : "");
  }

  function release() {
    input.reset();
    pointer.hidden = true;
  }

  function expand(value) {
    panel.classList.toggle("expanded", value);
    panel.scrollTop = 0;
    release();
    render();
  }

  function open(value) {
    if (value === !panel.hidden) return;
    resetDrawing();
    release();
    if (!value) {
      if (document.fullscreenElement === panel) document.exitFullscreen().catch(() => {});
      expand(false);
    }
    panel.hidden = !value;
    byId("aiToggle").setAttribute("aria-expanded", String(value));
    render();
  }

  byId("expandView").onclick = async () => {
    if (panel.classList.contains("expanded")) {
      if (document.fullscreenElement === panel) await document.exitFullscreen().catch(() => {});
      expand(false);
    } else {
      expand(true);
      // Synthetic hand clicks lack browser user activation. Keep the in-page view.
      try { await panel.requestFullscreen(); } catch { /* page fills the viewport */ }
    }
  };
  document.addEventListener("fullscreenchange", () => expand(document.fullscreenElement === panel));
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || panel.hidden || document.fullscreenElement) return;
    if (panel.classList.contains("expanded")) expand(false);
    else open(false);
  });
  byId("closeShow").onclick = () => open(false);
  byId("pairView").onclick = () => { split = false; render(); };
  byId("splitView").onclick = () => { split = true; render(); };
  byId("showLive").onclick = () => { gallery.showLive(); render(); };
  byId("prevSample").onclick = () => { gallery.move(-1); render(); };
  byId("nextSample").onclick = () => { gallery.move(1); render(); };
  slider.oninput = () => wrap.style.setProperty("--split", slider.value + "%");
  byId("importSamples").onclick = () => files.click();
  files.onchange = async () => {
    const selected = [...files.files];
    files.value = "";
    if (!selected.length) return;
    byId("importSamples").disabled = true;
    const valid = [];
    for (const pair of pairFiles(selected)) {
      const urls = await decodePair(pair);
      if (urls) valid.push(urls);
    }
    byId("sampleMessage").hidden = valid.length * 2 === selected.length;
    if (valid.length) {
      gallery.replace(valid);
      render();
      for (const old of samples) {
        URL.revokeObjectURL(old.original);
        URL.revokeObjectURL(old.result);
      }
      samples = valid;
    }
    byId("importSamples").disabled = false;
  };
  window.addEventListener("language-changed", render);
  panel.addEventListener("pointermove", event => {
    if (event.movementX || event.movementY) release();
  });
  panel.addEventListener("pointerdown", () => { mouseDown = true; release(); });
  for (const event of ["pointerup", "pointercancel", "blur"]) {
    window.addEventListener(event, () => { mouseDown = false; release(); });
  }

  function hand(point, pinching) {
    if (!point || mouseDown) return release();
    const rect = panel.getBoundingClientRect();
    const x = rect.left + point.x * rect.width;
    const y = rect.top + point.y * rect.height;
    pointer.hidden = false;
    pointer.style.left = (x - rect.left + panel.scrollLeft) + "px";
    pointer.style.top = (y - rect.top + panel.scrollTop) + "px";
    const target = document.elementFromPoint(x, y);
    const action = input.update(pinching, target === slider);
    if (action === "drag" && !slider.hidden) {
      const bounds = slider.getBoundingClientRect();
      slider.value = String((x - bounds.left) * 100 / bounds.width);
      slider.oninput();
    } else if (action === "click" && target && panel.contains(target)) {
      const button = target.closest("button");
      // File pickers and paid retries require a deliberate native action.
      if (button && !["importSamples", "aiGenerateButton"].includes(button.id)) button.click();
    }
  }

  function stopTimer() {
    clearInterval(timer);
    byId("elapsed").textContent = "";
  }
  render();
  return {
    open, hand, release, current: gallery.current,
    active: () => !panel.hidden,
    start(original) {
      gallery.start(original);
      open(true);
      render();
      const start = performance.now();
      byId("elapsed").textContent = "0 s";
      timer = setInterval(() => {
        byId("elapsed").textContent = Math.floor((performance.now() - start) / 1000) + " s";
      }, 1000);
    },
    complete(result) { stopTimer(); gallery.complete(result); render(); },
    fail() { stopTimer(); gallery.fail(); render(); },
  };
}
