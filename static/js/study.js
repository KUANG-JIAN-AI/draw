import { createAdaptiveFilter } from "./drawing-tools.js";
import { createHandGestureTracker } from "./gesture-menu.js";
import { header } from "./range-meter.js";

export const distances = [20,30,40,50,60,70,80,90,100];
export const poses = ["open","pinch","fist","none"];
export const plan = [
  ...[distances, [...distances].reverse(), [60,30,90,40,80,20,100,50,70]].flatMap((order,i) =>
    order.map(cm => ({ kind:"distance", cm, rep:i+1, expected:"open", seconds:30 }))),
  ...[1,2,3].flatMap(rep => poses.map(expected =>
    ({ kind:"pose", cm:40, rep, expected, seconds:5 }))),
];
export const slot = task => [task.kind, task.cm, task.rep, task.expected].join("-");
export function accepted(run) {
  return run.complete && run.study?.finished && run.stats.seconds >= run.study.seconds - .5;
}
const mean = a => a.length ? a.reduce((s,x)=>s+x,0)/a.length : null;
const fmt = x => Number.isFinite(x) ? x.toFixed(2) : "—";
function describe(values) {
  const a = values.filter(Number.isFinite), m = mean(a);
  if (!a.length) return "—";
  return fmt(m) + (a.length > 1 ? " ± " + fmt(Math.sqrt(a.reduce((s,v)=>s+(v-m)**2,0)/(a.length-1))) : "");
}
export function classify(tracker, hands, now) {
  if (hands.length !== 1) { tracker.reset(); return hands.length ? "multiple" : "none"; }
  const p = tracker.update(hands[0], now);
  return p.pinchUncertain ? "other" : p.pinching ? "pinch" : p.fist ? "fist" : p.openPalm ? "open" : "other";
}

// Apply all four filters to the same camera coordinates. Break at missing frames.
export function jitter(points) {
  return [0,.55,.3,"auto"].map(level => {
    const filter = createAdaptiveFilter();
    let last, total = 0, n = 0;
    for (const p of points) {
      if (p.x == null || p.y == null) { last = null; filter.reset(); continue; }
      const dt = p.time - last?.time;
      if (!(dt > 0 && dt <= 200)) { last = null; filter.reset(); }
      let q = p;
      if (level === "auto") q = filter.update(p,p.time,1);
      else if (last && level) {
        const alpha = 1 - (1-level)**(Math.min(50,dt)/33.33);
        q = { x:last.x+(p.x-last.x)*alpha, y:last.y+(p.y-last.y)*alpha };
      }
      if (last) { total += (q.x-last.x)**2+(q.y-last.y)**2; n++; }
      last = { time:p.time, x:q.x, y:q.y };
    }
    return n ? Math.sqrt(total/n) : null;
  });
}

export function summarize(points, expected) {
  const times = points.map(p=>p.ms).sort((a,b)=>a-b);
  const counts = {};
  let valid = 0, sum = 0, squares = 0;
  for (const p of points) {
    counts[p.pose] = (counts[p.pose] || 0) + 1;
    if (p.cm != null && p.x != null) {
      const error = p.cm - Number(p.actual);
      valid++; sum += Math.abs(error); squares += error*error;
    }
  }
  return { p95: times[Math.ceil(times.length*.95)-1], valid,
    mae: valid ? sum/valid : null, rmse: valid ? Math.sqrt(squares/valid) : null,
    jitter: jitter(points), counts, match: 100*(counts[expected] || 0)/points.length };
}

export function candidateDistances(runs) {
  return distances.filter(cm => {
    const trials = runs.filter(r=>accepted(r) && r.study.kind==="distance" && r.actual===cm);
    return new Set(trials.map(r=>r.study.rep)).size === 3 && trials.every(r =>
      r.study.valid >= .95*r.stats.n && Number.isFinite(r.study.mae) && r.study.mae <= .1*cm && r.stats.fps >= 20);
  });
}

export function studyReport(runs, t) {
  const usable = runs.filter(accepted);
  const rows = distances.map(cm => {
    const a = usable.filter(r=>r.study.kind==="distance" && r.actual===cm);
    const column = fn => describe(a.map(fn));
    return [cm,a.length,column(r=>r.stats.rate),column(r=>100*r.study.valid/r.stats.n),
      column(r=>r.study.mae),column(r=>r.study.rmse),column(r=>r.stats.fps),column(r=>r.study.p95)];
  });
  const table = (names,data) => '<table><thead><tr>'+names.map(x=>'<th>'+x+'</th>').join("")+
    '</tr></thead><tbody>'+data.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join("")+'</tr>').join("")+'</tbody></table>';
  const labels = [...poses,"other","multiple"];
  const matrix = poses.map(expected=>{
    const group = usable.filter(r=>r.study.kind==="pose" && r.study.expected===expected);
    return [expected,group.length,...labels.map(label=>group.reduce((n,r)=>n+(r.study.counts[label] || 0),0)),describe(group.map(r=>r.study.match))];
  });
  const filters = distances.map(cm => {
    const group = usable.filter(r=>r.study.kind==="distance" && r.actual===cm);
    return [cm,...[0,1,2,3].map(i=>describe(group.map(r=>r.study.jitter[i])))];
  });
  const eligible = candidateDistances(usable);
  const batch = runs[0].study.batch.replace(/[^A-Za-z0-9_-]/g,"");
  return `<!doctype html><meta charset="utf-8"><title>AirDraw · ${batch}</title>
  <style>body{max-width:1050px;margin:32px auto;padding:0 14px;font:14px/1.55 system-ui;color:#192b46}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}td,th{padding:6px;border-bottom:1px solid #d4dde9;text-align:right}th{background:#e8edf7}h2{margin:24px 0 8px}table{break-inside:avoid}</style>
  <h1>AirDraw · ${batch} · ${t("study_report")}</h1><p>${t("study_valid")} ${usable.length} / ${plan.length} · ${t("study_excluded")} ${runs.length-usable.length}</p>
  <p>${t("study_notes")}</p><h2>1 · ${t("range_title")}</h2>
  ${table(["cm","n",t("range_rate")+" %",t("lab_valid")+" %","MAE cm","RMSE cm","FPS","P95 ms"],rows)}
  <p>${t("study_criteria")} ${eligible.length ? eligible.join(", ")+" cm" : "—"}</p>
  <h2>2 · ${t("study_filter")}</h2>${table(["cm","Off","Medium","Strong","Adaptive"],filters)}
  <h2>3 · ${t("study_matrix")}</h2>${table(["Target","n",...labels,"Match %"],matrix)}
  <p>${t("study_limits")}</p>`;
}

export function trialCSV(runs) {
  const rows = ["batch,run_id,utc,kind,rep,target_cm,expected,accepted,seconds,frames,valid_single,detected_pct,fps,mean_ms,p95_ms,mae_cm,rmse_cm,match_pct,off_px,medium_px,strong_px,adaptive_px,width_px,height_px,calibration_cm,calibration_px"];
  for (const r of runs) {
    const s=r.study, a=r.stats;
    rows.push([s.batch,r.id,new Date(r.date).toISOString(),s.kind,s.rep,r.actual,s.expected,Number(accepted(r)),
      a.seconds,a.n,s.valid,a.rate,a.fps,a.ms,s.p95,s.mae,s.rmse,s.match,...(s.jitter || [null,null,null,null]),s.width,s.height,s.ref,s.pixels].join(","));
  }
  return rows.join("\r\n");
}

export function createStudy({ t, controls, runs, download, load, recording }) {
  const el = id => document.getElementById(id);
  el("labStorage").insertAdjacentHTML("beforebegin", `
          <details id="study">
            <summary data-i18n="study_title"></summary>
            <p data-i18n="study_help"></p>
            <label><span data-i18n="study_batch"></span> <input id="studyBatch" value="P01" pattern="[A-Za-z0-9][A-Za-z0-9_]{0,15}" maxlength="16" required></label>
            <select id="studyTask" data-i18n-label="study_title"></select>
            <strong id="studyHint"></strong>
            <button id="studyStart"></button>
            <div>
              <button id="studySummary" data-i18n="study_summary"></button>
              <button id="studyRaw" data-i18n="study_raw"></button>
              <button id="studyReport" data-i18n="study_report"></button>
            </div>
            <p id="studyError" role="alert"></p>
          </details>
  `);
  el("study").querySelectorAll("[data-i18n]").forEach(node => { node.textContent = t(node.dataset.i18n); });
  const task = el("studyTask"), batch = el("studyBatch"), start = el("studyStart");
  const [calibrate, record] = controls.querySelectorAll("button");
  const [,truth] = controls.querySelectorAll("input");
  const tracker = createHandGestureTracker();
  let countdown, timeout, queued, active, startTime, original;
  const group = () => [...runs.values()].filter(r=>r.study && r.study.batch===batch.value);
  function refresh() {
    const completed = new Set(group().filter(accepted).map(r=>slot(r.study)));
    task.replaceChildren(...plan.map((p,i)=>{
      const done = completed.has(slot(p));
      const text = [done?"✓":"",i+1+"/39",p.kind==="distance"?p.cm+" cm":t("study_"+p.expected), "·",p.rep+"/3"].join(" ");
      const option = new Option(text,String(i));
      option.disabled = done;
      return option;
    }));
    task.selectedIndex = plan.findIndex(p=>!completed.has(slot(p)));
    for (const key of ["studyRaw","studySummary","studyReport"]) el(key).disabled = !group().length;
    update();
  }
  function update() {
    const p = plan[task.selectedIndex];
    const locked = !!queued || !!active;
    batch.disabled = task.disabled = locked || recording();
    start.disabled = !locked && (record.disabled || recording() || !batch.checkValidity() || !p);
    start.textContent = t(locked ? "area_cancel" : "study_start");
    if (queued) {
      calibrate.disabled = record.disabled = truth.disabled = true;
    }
    el("studyHint").textContent = !batch.checkValidity() ? t("study_id") :
      !p ? t("study_done") : t("study_"+p.expected) + (p.expected==="none" ? "" : " · "+p.cm+" cm") +
      " · " + (locked ? Math.max(0,Math.ceil((startTime-performance.now())/1000)) : p.seconds) + " s" +
      (queued ? " · "+t("study_ready") : active ? " · "+t("lab_recording") : record.disabled ? " · "+t("range_setup") : "");
  }
  function cancel() {
    clearTimeout(countdown);
    clearTimeout(timeout);
    if (active) { record.click(); return; }
    if (queued) {
      queued = null;
      record.disabled = truth.disabled = false;
      update();
    }
  }
  start.onclick = () => {
    if (queued || active) return cancel();
    if (recording() || record.disabled || !batch.reportValidity()) return;
    const p = plan[task.selectedIndex];
    if (!p) return;
    queued = { ...p, batch:batch.value, finished:false };
    startTime = performance.now()+5000;
    update();
    countdown = setTimeout(()=>{
      if (!queued || document.hidden || !el("lab").open) return cancel();
      original = truth.value;
      truth.value = String(p.cm);
      record.disabled = truth.disabled = false;
      record.click();
      if (!active) { truth.value = original; cancel(); return; }
      startTime = performance.now()+p.seconds*1000;
      timeout = setTimeout(()=>{
        if (active) {
          active.finished = !document.hidden && performance.now()-startTime<1000;
          record.click();
        }
      },p.seconds*1000);
      update();
    },5000);
  };
  batch.oninput = refresh;
  task.onchange = update;
  el("studySummary").onclick = () => download(["\uFEFF",trialCSV(group())],"text/csv",batch.value+"-trials.csv");
  el("studyReport").onclick = () => download([studyReport(group(),t)],"text/html",batch.value+"-report.html");
  el("studyRaw").onclick = async () => {
    try {
      const rows = ["batch,run_id,kind,rep,expected,observed,accepted,"+header];
      const name = batch.value;
      for (const r of group()) {
        const data = await load(r.id);
        if (data.length!==r.stats.n) throw Error("Missing data");
        for (const p of data) rows.push([name,r.id,r.study.kind,r.study.rep,r.study.expected,p.pose,Number(accepted(r)),p.csv].join(","));
      }
      download(["\uFEFF",rows.join("\r\n")],"text/csv",name+"-frames.csv");
    } catch { el("studyError").textContent = t("lab_failed"); }
  };
  document.addEventListener("visibilitychange",()=>{ if (document.hidden) cancel(); });
  el("lab").addEventListener("close",cancel);
  refresh();
  return {
    refresh, update, cancel, waiting: () => !!queued,
    begin() {
      active = queued;
      queued = null;
      tracker.reset();
      return active;
    },
    observe(hands,now) { return active ? classify(tracker,hands,now) : undefined; },
    finish(points) {
      clearTimeout(timeout);
      if (active) {
        if (points.length) {
          const fields = points[0].csv.split(",");
          Object.assign(active,summarize(points,active.expected),{
            width:+fields[3],height:+fields[4],ref:+fields[8],pixels:+fields[9],
          });
        }
        truth.value = original;
        active = null;
      }
    },
  };
}
