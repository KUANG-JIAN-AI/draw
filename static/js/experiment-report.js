const fmt = n => Number.isFinite(n) ? n.toFixed(2) : "—";

export function plot(points, key, target, unit) {
  const start = points[0].time;
  const duration = points.at(-1).time - start;
  let max = target || 0;
  for (const p of points) max = Math.max(max, p[key] ?? 0);
  max = Math.max(1, Math.ceil(max * 1.1));
  const y = v => (112 - 98 * v / max).toFixed(1);
  let path = "", move = true;
  // Bound the SVG size while leaving gaps for missing samples.
  const stride = Math.ceil(points.length / 800);
  points.forEach((p, i) => {
    if (p[key] == null) { move = true; return; }
    if (i % stride && i !== points.length - 1) return;
    const x = 58 + 510 * (p.time - start) / (duration || 1);
    path += (move ? "M" : "L") + x.toFixed(1) + " " + y(p[key]) + (move ? "h0.1" : "");
    move = false;
  });
  return `<svg viewBox="0 0 600 140" role="img" aria-label="${key}">
    ${[0, max / 2, max].map(v => `<path d="M58 ${y(v)}H568" stroke="#8493aa" opacity=".3"/>
      <text x="50" y="${+y(v)+4}" text-anchor="end">${v}</text>`).join("")}
    <text x="58" y="134">0 s</text><text x="568" y="134" text-anchor="end">${fmt(duration / 1000)} s</text>
    <text x="576" y="18">${unit}</text>
    ${target ? `<path d="M58 ${y(target)}H568" stroke="#e09131" stroke-dasharray="6 4" stroke-width="2"/>` : ""}
    <path d="${path}" fill="none" stroke="#538cff" stroke-width="2.5" stroke-linecap="round"/></svg>`;
}

export function results(points, s, t, run) {
  const l = key => t("lab_" + key);
  if (!points.length) return `<p>${l("empty")}</p>`;
  const first = points[0], actual = Number(first.actual);
  const cards = [
    ["FPS", fmt(s.fps)], [t("range_rate"), fmt(s.rate) + "%"], [l("latency"), fmt(s.ms) + " ms"],
    [l("mean"), fmt(s.cm) + " cm"], [l("mae"), fmt(s.mae) + " cm"], ["RMSE", fmt(s.rmse) + " cm"],
    [l("motion"), fmt(s.motion) + " px"], [l("valid"), s.valid + " / " + s.n], [l("duration"), fmt(s.seconds) + " s"],
  ];
  const fields = first.csv?.split(",");
  return (run ? `<p>${new Date(run.date).toLocaleString()} · ${l("size")} ${+fields[3]} × ${+fields[4]} · ${t("range_ref")} ${+fields[8]} cm · ${t("range_truth")} ${actual || "—"} cm</p>` : "") +
    `<div class="metrics">${cards.map(([name,value]) => `<div>${name}<b>${value}</b></div>`).join("")}</div>
    <h3>${l("distance")}</h3>${plot(points, "cm", actual, "cm")}<p>${l("legend")}</p>
    <h3>${l("latency")}</h3>${plot(points, "ms", 0, "ms")}<p>${l("method")}</p>`;
}

export function reportHTML(body, title) {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
  <style>body{max-width:800px;margin:3% auto;padding:0 18px;color:#22324a;font:14px/1.5 system-ui}
  .metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.metrics div{border:1px solid #bac6d7;padding:6px}
  b{display:block;font-size:18px}svg{width:100%;max-height:180px;fill:currentColor}h3{margin-bottom:0}
  @media print{body{font-size:12px;margin:0}svg{max-height:150px}}</style>
  <h1>AirDraw · ${title}</h1>${body}`;
}

// Compare completed runs separately, without mixing their samples into a single average.
export function comparison(runs, t) {
  const list = [...runs].filter(r => r.complete).sort((a, b) => b.date - a.date);
  if (list.length < 2) return "";
  const columns = [t("lab_history"), "cm", t("range_rate"), "FPS", "MAE (cm)", "RMSE (cm)"];
  return `<h3>${t("lab_compare")}</h3><div class="labTable"><table>
    <thead><tr>${columns.map(c => `<th>${c}</th>`).join("")}</tr></thead>
    <tbody>${list.map(({ date, actual, stats: s }) =>
      `<tr><td>${new Date(date).toLocaleString()}</td><td>${Number(actual) || "—"}</td>
      <td>${fmt(s.rate)}%</td><td>${fmt(s.fps)}</td><td>${fmt(s.mae)}</td><td>${fmt(s.rmse)}</td></tr>`).join("")}</tbody>
    </table></div>`;
}
