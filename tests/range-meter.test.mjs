import { test } from "node:test";
import assert from "node:assert/strict";
import { palmPixels, estimate, createRangeMeter } from "../static/js/range-meter.js";

const hand = { 0: { x: .5, y: .75 }, 9: { x: .5, y: .5 }, 8: { x: .5, y: .25 } };

test("pixel scale uses actual frame dimensions and inclusive limits", () => {
  assert.equal(palmPixels(hand, 1280, 720), 180);
  assert.equal(palmPixels(null, 1280, 720), 0);
  const ref = { cm: 40, pixels: 180 };
  assert.equal(estimate(ref, 0), null);
  assert.equal(estimate(null, 120), null);
  for (const [pixels, cm, band] of [[360,20,"near"], [240,30,"ok"], [120,60,"ok"], [90,80,"far"]]) {
    assert.deepEqual(estimate(ref, pixels), { cm, band });
  }
});

test("records missed frames, preserves trials after camera reset and exports CSV", async () => {
  const summary = { dataset: {} }, stats = {};
  const buttons = [{}, {}, {}], [cal, record, csv] = buttons;
  const inputs = [{ reportValidity: () => true, valueAsNumber: 40 }, { reportValidity: () => true, value: "45" }];
  const root = {
    parentElement: { classList: { toggle() {} } },
    querySelector: selector => selector === "summary" ? summary : stats,
    querySelectorAll: selector => selector === "button" ? buttons : inputs,
  };
  let url;
  globalThis.window = { addEventListener() {} };
  globalThis.document = { createElement: () => ({ click() { url = this.href; } }) };
  const meter = createRangeMeter(root, key => key);
  const frame = hands => meter.update(hands, { width: 1280, height: 720, start: 100 }, 120);
  assert.ok(record.disabled);
  for (let i = 0; i < 10; i++) frame([hand]);
  assert.equal(cal.disabled, false);
  cal.onclick();
  record.onclick();
  frame([hand]);
  frame([]);
  assert.match(stats.textContent, /50.0%/);
  assert.match(summary.textContent, /missing/);
  record.onclick();
  record.onclick();
  frame([hand]);
  meter.reset();
  assert.ok(record.disabled);
  assert.equal(csv.disabled, false);
  csv.onclick();
  const lines = (await (await fetch(url)).text()).split("\r\n");
  assert.equal(lines.length, 4);
  assert.match(lines[1], /^1,.*,180.00,40,180.00,45,40.00,40.00,ok,20.00,/);
  assert.match(lines[2], /,0,0,,40,180.00,45,,,,20.00,,/);
  assert.match(lines[3], /^2,/);
});
