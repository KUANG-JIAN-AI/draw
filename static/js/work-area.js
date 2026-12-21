export function validArea(area) {
  return !!area && [area.left, area.right, area.top, area.bottom].every(v => Number.isFinite(v) && v >= 0 && v <= 1)
    && area.right - area.left >= .2 && area.bottom - area.top >= .2;
}

// Landmarks are mirrored horizontally by landmarkToPoint after this transform.
export function mapHand(hand, area) {
  if (!area) return hand;
  return hand.map(p => ({ ...p, x: 1 - (1 - p.x - area.left) / (area.right - area.left),
    y: (p.y - area.top) / (area.bottom - area.top) }));
}

export function createWorkArea(video, reset, t) {
  const dialog = document.querySelector("#areaDialog");
  const preview = dialog.querySelector("video"), dot = dialog.querySelector("i");
  const box = document.createElement("div");
  box.className = "areaBox";
  preview.after(box);
  function outline(bounds) {
    box.hidden = !bounds;
    if (bounds) Object.assign(box.style, {
      left: bounds.left * 100 + "%", top: bounds.top * 100 + "%",
      width: Math.max(0, bounds.right - bounds.left) * 100 + "%",
      height: Math.max(0, bounds.bottom - bounds.top) * 100 + "%",
    });
  }
  const capture = document.querySelector("#areaCapture"), hint = dialog.querySelector("p");
  let area, first, samples = [], key, last;
  function load(device) {
    key = "airdraw.area." + device;
    area = null;
    try {
      const value = JSON.parse(localStorage.getItem(key));
      if (validArea(value)) area = value;
    } catch { /* Calibration remains available for this session. */ }
  }
  function save(value) {
    area = value;
    try {
      if (area) localStorage.setItem(key, JSON.stringify(area));
      else localStorage.removeItem(key);
    } catch { /* Session only. */ }
    dialog.close();
  }
  function start() {
    reset();
    first = null;
    samples = [];
    capture.disabled = dot.hidden = true;
    hint.textContent = t("area_first");
    preview.srcObject = video.srcObject;
    dialog.querySelector(".areaFrame").style.aspectRatio = video.videoWidth + "/" + video.videoHeight;
    dialog.querySelector(".areaFrame").style.setProperty("--ratio", video.videoWidth / video.videoHeight);
    outline(area);
    dialog.showModal();
    dialog.focus();
  }
  function update(hands, now) {
    const tip = hands.length === 1 && hands[0][8];
    if (!tip || now - last > 200) samples = [];
    last = now;
    dot.hidden = !tip;
    if (!tip) { capture.disabled = true; return; }
    const x = 1 - tip.x, y = tip.y;
    if (first) outline({ ...first, right: x, bottom: y });
    dot.style.left = x * 100 + "%";
    dot.style.top = y * 100 + "%";
    if (samples.some(p => Math.hypot(x - p.x, y - p.y) > .035)) samples = [];
    samples.push({ x, y });
    if (samples.length > 10) samples.shift();
    capture.disabled = samples.length < 6;
  }
  capture.onclick = () => {
    if (samples.length < 6 || performance.now() - last > 300) return;
    const mean = k => samples.reduce((sum, p) => sum + p[k], 0) / samples.length;
    if (!first) {
      first = { left: mean("x"), top: mean("y") };
      hint.textContent = t("area_second");
      samples = [];
      capture.disabled = true;
      dialog.focus();
    } else {
      const next = { ...first, right: mean("x"), bottom: mean("y") };
      if (validArea(next)) save(next);
      else hint.textContent = t("area_small");
    }
  };
  dialog.onkeydown = event => {
    if (event.code === "Space" && !event.repeat && !event.target.closest("button:not(#areaCapture)")) {
      event.preventDefault();
      capture.click();
    }
  };
  dialog.onclose = () => { preview.srcObject = null; reset(); };
  document.querySelector("#areaReset").onclick = () => save(null);
  document.querySelector("#areaCancel").onclick = () => dialog.close();
  return { start, load, update, active: () => dialog.open, map: hand => mapHand(hand, area) };
}
