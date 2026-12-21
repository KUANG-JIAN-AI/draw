import { test } from "node:test";
import assert from "node:assert/strict";
import { createAdaptiveFilter, createPoseGate, changeHistory } from "../static/js/drawing-tools.js";
import { mapHand, validArea } from "../static/js/work-area.js";
import { landmarkToPoint } from "../static/js/geometry.js";

test("adaptive filter damps jitter, follows fast motion and never joins separate strokes", () => {
  const filter = createAdaptiveFilter();
  const origin = { x: 0, y: 0 };
  filter.update(origin, 0, 1);
  const slow = filter.update({ x: 1, y: 0 }, 33, 1);
  assert.ok(slow.x < .3);
  filter.reset();
  filter.update(origin, 0, 1);
  const fast = filter.update({ x: 50, y: 0 }, 33, 1);
  assert.ok(fast.x > 35);
  assert.deepEqual(filter.update(origin, 400, 1), origin);
  filter.reset();
  assert.deepEqual(filter.update(fast, 410, 1), fast);
});

test("brief gestures, changed pose and frame gaps restart the confirmation window", () => {
  const gate = createPoseGate();
  assert.equal(gate.accept("draw", 0), false);
  assert.equal(gate.accept("draw", 60), true);
  assert.equal(gate.accept("pan", 70), false);
  assert.equal(gate.accept("pan", 170), true);
  assert.equal(gate.accept("fill", 180), false);
  assert.equal(gate.accept("fill", 300), false);
  assert.equal(gate.accept("fill", 350), true);
  assert.equal(gate.accept("fill", 600), false);
  gate.reset();
  assert.equal(gate.accept("fill", 620), false);
});

test("calibrated mirrored corners map to screen without modifying measurement landmarks", () => {
  const area = { left: .25, right: .75, top: .25, bottom: .75 };
  const hand = [{ x: .75, y: .25 }, { x: .25, y: .75 }];
  assert.ok(validArea(area));
  assert.equal(validArea({ ...area, right: .3 }), false);
  const rect = { width: 900, height: 600 };
  assert.deepEqual(mapHand(hand, area).map(p => landmarkToPoint(p, rect)), [{x:0,y:0},{x:900,y:600}]);
  assert.equal(hand[0].x, .75);
  assert.equal(mapHand(hand, null), hand);
});

test("undo and redo group complete strokes, shapes, fills and clear in order", () => {
  const history = [{strokeId:"a"}, {strokeId:"a"}, {type:"shape", strokeId:"b"},
    {type:"fill", strokeId:"c"}, {type:"clear"}];
  const expected = history.slice(), stack = [];
  for (let i=0; i<4; i++) assert.ok(changeHistory(history, stack, false));
  assert.equal(history.length, 0);
  assert.equal(stack.at(-1).length, 2);
  for (let i=0; i<4; i++) assert.ok(changeHistory(history, stack, true));
  assert.deepEqual(history, expected);
  assert.equal(changeHistory(history, stack, true), false);
});
