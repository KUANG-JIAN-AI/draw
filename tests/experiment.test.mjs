import { test } from "node:test";
import assert from "node:assert/strict";
import { accumulator } from "../static/js/experiment-data.js";
import { results, reportHTML } from "../static/js/experiment-report.js";

test("missed frames count for rate and FPS but do not bias distance or bridge motion", () => {
  const s = accumulator();
  const points = [38, 42, null, 40].map((cm,i) => ({
    time: i * 40, ms: i + 1, cm, actual: 40, detected: cm != null,
    x: [0, 3, null, 100][i], y: [0, 4, null, 5][i],
  }));
  points.forEach(p => s.add(p));
  assert.deepEqual(s.read(), {
    n: 4, valid: 3, rate: 75, seconds: .12, fps: 25, ms: 2.5,
    cm: 40, mae: 4/3, rmse: Math.sqrt(8/3), motion: 5,
  });
  const html = reportHTML(results(points, s.read(), k => k), "Test");
  assert.equal(html.match(/<svg/g).length, 2);
  assert.match(html, /1.33 cm/);
  assert.match(html, /stroke-dasharray/);
  assert.doesNotMatch(html, /NaN|Infinity|<script/);
});

test("a single frame without a reference cannot yield FPS or errors", () => {
  const s = accumulator();
  const point = { time: 0, ms: 0, detected: true, cm: 36, actual: "" };
  s.add(point);
  for (const k of ["fps", "mae", "rmse", "motion"]) assert.equal(s.read()[k], null);
  assert.doesNotMatch(results([point], s.read(), k => k), /NaN|Infinity|stroke-dasharray/);
});

test("comparison excludes interrupted runs and distinguishes missing reference from zero error", async () => {
  const { comparison } = await import("../static/js/experiment-report.js");
  const run = { complete: true, date: 1234, actual: 40, stats: { rate: 100, fps: 25, mae: 0, rmse: 0 } };
  const partial = { ...run, complete: false, actual: 55 };
  assert.equal(comparison([run, partial], k => k), "");
  const html = comparison([run, partial, { ...run, actual: null, stats: { rate: 0 } }], k => k);
  assert.doesNotMatch(html, />55</);
  assert.match(html, />0.00</);
  assert.match(html, />—</);
});
