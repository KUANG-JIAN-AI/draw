import { createStudy } from "./study.js";
import { accumulator, openArchive } from "./experiment-data.js";
import { comparison, results, reportHTML } from "./experiment-report.js";
import { header } from "./range-meter.js";

function download(data, type, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(data, { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function createExperiment({ video, cameraButton, t, resetCameraGestureState }) {
  const el = id => document.getElementById(id);
  const dialog = el("lab"), history = el("labHistory"), output = el("labResults");
  const preview = dialog.querySelector("video"), camera = el("labCamera");
  const meter = el("rangeMeter"), controls = meter.querySelector("section");
  const record = controls.querySelectorAll("button")[1];
  const l = k => t("lab_" + k);
  const runs = new Map(), fallback = new Map();
  let current, selected, points = [], live = [], stats, saved, timer;
  let pending = 0, failed = false, cameraError = false, loading = false;

  const study = createStudy({ t, controls, runs, download, recording: () => !!current,
    load: async id => fallback.get(id) || (await archive).load(id) });

  function status() {
    el("labStorage").textContent = (failed ? l("failed") : pending ? l("saving") :
      runs.size ? l("saved") : "") + " " + l("privacy");
    el("labStorage").classList.toggle("error", failed);
  }
  function options() {
    if (!current) study.refresh();
    const list = [...runs.values()].sort((a,b) => b.date - a.date);
    history.replaceChildren(new Option(current ? "● " + l("recording") : l("live"), ""));
    for (const r of list) {
      const title = new Date(r.date).toLocaleString() + " · " + (r.actual || "—") + " cm";
      history.add(new Option(title + (r.complete ? "" : " · " + l("interrupted")), r.id));
    }
    history.value = selected?.id || "";
    history.disabled = !!current;
    el("labComparison").innerHTML = comparison(runs.values(), t);
  }
  let database;
  const archive = openArchive().catch(() => null);
  archive.then(async db => {
    database = db;
    try {
      for (const r of await db.list()) if (!runs.has(r.id)) runs.set(r.id, r);
      options();
    } catch { failed = true; }
    status();
  });

  function flush(complete = false) {
    if (!current || !points.length || (!complete && saved === points.length)) return;
    const offset = saved, batch = points.slice(saved);
    saved = points.length;
    const run = { ...current, complete, stats: stats.read() };
    pending++;
    status();
    const write = db => db.save(run, offset, batch);
    const transaction = database ? write(database) : archive.then(write);
    transaction.then(() => {
      if (complete && !failed) fallback.delete(run.id);
    }).catch(() => {
      failed = true;
    }).finally(() => {
      pending--;
      status();
    });
  }

  function begin(trial) {
    selected = null;
    loading = false;
    current = { id: Date.now() + "-" + Math.random().toString(36).slice(2),
      study: study.begin(), date: Date.now(), actual: Number(trial.actual) || null };
    saved = 0;
    stats = accumulator();
    points = [];
    options();
    paint();
  }

  function stop() {
    if (!current) return;
    study.finish(points);
    flush(true);
    if (points.length) {
      selected = { ...current, complete: true, stats: stats.read() };
      runs.set(selected.id, selected);
      const id = selected.id;
      fallback.set(id, points);
    }
    current = null;
    options();
    paint();
  }

  function sample(p) {
    if (current) {
      stats.add(p);
      points.push(p);
      if (points.length === 1 || points.length - saved >= 30 || p.time - points[saved - 1].time >= 1000) flush();
    } else if (dialog.open) {
      live.push(p);
      while (live.length && p.time - live[0].time > 5000) live.shift();
    }
  }

  history.onchange = async () => {
    const run = runs.get(history.value);
    selected = run;
    points = [];
    loading = !!run;
    paint();
    if (!run) return;
    try {
      const data = fallback.get(run.id) || await (await archive).load(run.id);
      if (selected !== run) return;
      if (data.length !== run.stats.n) throw Error("Incomplete archive");
      points = data;
    } catch { failed = true; status(); }
    if (selected === run) { loading = false; paint(); }
  };

  function paint(refresh = true) {
    if (!dialog.open) return;
    study.update();
    if (preview.srcObject !== video.srcObject) preview.srcObject = video.srcObject;
    camera.textContent = cameraButton.textContent;
    camera.disabled = cameraButton.disabled;
    el("labReading").textContent = cameraError ? l("error") : meter.querySelector("summary").textContent;
    if (!refresh) return;
    const run = current || selected;
    if (!run) {
      const cutoff = performance.now() - 5000;
      while (live.length && live[0].time < cutoff) live.shift();
    }
    const data = run ? points : live;
    el("labCsv").disabled = el("labReport").disabled = !run || !data.length;
    if (loading) { output.textContent = "…"; return; }
    let summary = selected?.stats || current && stats.read();
    if (!summary) {
      const recent = accumulator();
      live.forEach(p => recent.add(p));
      summary = recent.read();
    }
    output.innerHTML = results(data, summary, t, run);
  }

  el("labCsv").onclick = () => download(["\uFEFF", header, ...points.map(p => "\r\n" + p.csv)],
    "text/csv;charset=utf-8", "AirDraw-" + (current || selected).id + ".csv");
  el("labReport").onclick = () => {
    paint();
    download([reportHTML(output.innerHTML, l("heading"))], "text/html;charset=utf-8",
      "AirDraw-" + (current || selected).id + ".html");
  };
  camera.onclick = () => {
    study.cancel();
    cameraError = false;
    live = [];
    cameraButton.click();
    paint();
  };
  el("openLab").onclick = () => {
    document.getElementById("intro")?.remove();
    resetCameraGestureState();
    meter.open = false;
    el("labControls").append(controls);
    dialog.showModal();
    options();
    status();
    paint();
    timer = setInterval(() => paint(!selected), 300);
  };
  el("labExit").onclick = () => dialog.close();
  dialog.onclose = () => {
    clearInterval(timer);
    if (current) record.click();
    preview.srcObject = null;
    live = [];
    meter.append(controls);
    resetCameraGestureState();
  };
  window.addEventListener("pagehide", () => flush());
  document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
  window.addEventListener("language-changed", () => { options(); status(); paint(); });
  return { begin, stop, sample, observe:study.observe, waiting:study.waiting, active: () => dialog.open, cameraState(error) {
    cameraError = error;
    if (!video.srcObject) live = [];
    paint();
  } };
}
