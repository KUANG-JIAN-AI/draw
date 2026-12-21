export function palmPixels(hand, width, height) {
  if (!hand) return 0;
  const a = hand[0], b = hand[9];
  if ([a, b].some(p => !p || !(p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1))) return 0;
  const length = Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  return length >= 5 ? length : 0;
}

export function estimate(reference, pixels) {
  if (!reference || !pixels) return null;
  const cm = reference.cm * reference.pixels / pixels;
  return { cm, band: cm < 30 ? "near" : cm > 60 ? "far" : "ok" };
}

function median(values) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

export const header = "trial,utc,elapsed_ms,width_px,height_px,hands,detected,palm_px,calibration_cm,calibration_px,actual_cm,raw_cm,filtered_cm,band,processing_ms,index_x_px,index_y_px";
const fixed = value => value?.toFixed(2) ?? "";

export function createRangeMeter(root, t, lab) {
  const summary = root.querySelector("summary");
  const stats = root.querySelector(".rangeStats");
  const [ref, truth] = root.querySelectorAll("input");
  const [calibrate, record, download] = root.querySelectorAll("button");
  const label = key => t("range_" + key);
  const rows = [];
  let reference, reading, trial, size, lastTime;
  let samples = [], trialId = 0, message = "off";

  function stable() {
    return samples.length >= 10 && Math.max(...samples) <= Math.min(...samples) * 1.12;
  }

  function render() {
    const value = reading ? "≈" + reading.cm.toFixed(1) + " cm · " + label(reading.band) : label(message);
    const title = (trial ? "● " : "") + value;
    if (summary.textContent !== title) summary.textContent = title;
    summary.dataset.band = reading?.band || "";
    record.textContent = label(trial ? "stop" : "start");
    const waiting = !!lab?.waiting?.();
    record.disabled = !reference || waiting;
    ref.disabled = truth.disabled = Boolean(trial) || waiting;
    calibrate.disabled = Boolean(trial) || waiting || !stable();
    download.disabled = !rows.length;
    root.parentElement.classList.toggle("has-records", rows.length > 0);
    const count = trial ? rows.length - trial.offset : rows.length;
    stats.textContent = count + " " + label("frames") +
      (trial && count ? " · " + label("rate") + " " + (100 * trial.hits / count).toFixed(1) + "%" : "") +
      (!trial && message !== "off" && !stable() ? " · " + label("steady") : "");
  }

  function reset() {
    if (trial) lab?.stop();
    reference = reading = trial = size = lastTime = null;
    samples = [];
    message = "off";
    render();
  }

  calibrate.onclick = () => {
    if (!ref.reportValidity() || !stable()) return;
    reference = { cm: ref.valueAsNumber, pixels: median(samples) };
    reading = estimate(reference, reference.pixels);
    render();
  };
  record.onclick = () => {
    if (trial) { trial = null; lab?.stop(); }
    else if (truth.reportValidity()) {
      trial = { id: ++trialId, start: performance.now(), offset: rows.length, hits: 0, actual: truth.value };
      lab?.begin(trial);
    }
    render();
  };
  download.onclick = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob(["\uFEFF", [header, ...rows].join("\r\n")], { type: "text/csv;charset=utf-8" }));
    link.download = "hand-distance-" + Date.now() + ".csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  function update(hands, { width, height, start }, now, hand = hands[0]) {
    const dimensions = width + "x" + height;
    if (size && size !== dimensions) reset();
    size = dimensions;
    const pixels = palmPixels(hand, width, height);
    if (!pixels || hands.length !== 1 || now - lastTime > 500) samples = [];
    lastTime = now;
    if (pixels && hands.length === 1) {
      samples.push(pixels);
      if (samples.length > 15) samples.shift();
    }
    reading = estimate(reference, samples.length ? median(samples.slice(-5)) : pixels);
    message = !pixels ? "missing" : "setup";
    const point = {
      time: now, ms: now - start, detected: hands.length > 0, cm: reading?.cm, actual: trial?.actual,
      x: hand && hands.length === 1 ? hand[8].x * width : null,
      y: hand && hands.length === 1 ? hand[8].y * height : null,
    };
    if (trial) {
      point.pose = lab?.observe?.(hands,now);
      point.time -= trial.start;
      if (hands.length) trial.hits++;
      point.csv = [trial.id, new Date().toISOString(), fixed(now - trial.start), width, height,
        hands.length, Number(Boolean(hands.length)), pixels ? fixed(pixels) : "",
        reference.cm, fixed(reference.pixels), trial.actual, fixed(estimate(reference, pixels)?.cm),
        fixed(reading?.cm), reading?.band || "", fixed(now - start),
        hand ? fixed(hand[8].x * width) : "", hand ? fixed(hand[8].y * height) : ""].join(",");
      rows.push(point.csv);
    }
    lab?.sample(point);
    render();
  }
  window.addEventListener("language-changed", render);
  reset();
  return { update, reset };
}
