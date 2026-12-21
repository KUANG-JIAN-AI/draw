import { test } from "node:test";
import assert from "node:assert/strict";
import { createPractice } from "../static/js/lessons.js";
import { timeline, replaySteps } from "../static/js/works.js";

test("draw exercise requires a moving pinch and release", () => {
  const p = createPractice();
  const sample = (time, x, pinching) => p.update(0, [{pinching}], [{x, y:.5}], time);
  assert.equal(sample(0, .2, true), 0);
  assert.equal(sample(180, .4, true), .9);
  assert.equal(sample(200, .4, false), 1);
  p.reset();
  sample(250, .4, true);
  assert.equal(sample(300, .4, false), 0);
});

test("pan, zoom and fist verify actual displacement, spacing and hold time", () => {
  const p = createPractice();
  const pan = x => [{ x, y:.5 }];
  assert.equal(p.update(1,[{openPalm:true}],pan(.2),0),0);
  assert.equal(p.update(1,[{openPalm:true}],pan(.4),160),1);
  p.reset();
  const zoom = (x,time) => p.update(2,[{pinching:true},{pinching:true}],[...pan(.2),...pan(x)],time);
  assert.equal(zoom(.45,0),0);
  assert.equal(zoom(.45,160),0);
  assert.equal(zoom(.72,220),1);
  p.reset();
  const fist = time => p.update(3,[{fist:true}],pan(.2),time);
  assert.equal(fist(0),0);
  assert.equal(fist(400),0);
  assert.equal(fist(600),.4);
  assert.equal(fist(800),.8);
  assert.equal(fist(900),1);
});

test("timeline compresses idle time and supplies fallback timing for older strokes", () => {
  assert.deepEqual(timeline([]), []);
  assert.deepEqual(timeline([{at:50},{at:80},{at:6000},{strokeId:"x"},{strokeId:"x"}]),
    [320,350,1350,1670,1704]);
});

test("replay uses the actual path before snapping without modifying editable history", () => {
  const line = {type:"draw_line", at:500, strokeId:"a"};
  const shape = {type:"shape", at:750, trace:[line]};
  const history = [shape, {type:"clear"}, {type:"fill"}];
  const steps = replaySteps(history);
  assert.equal(steps.length, 4);
  assert.equal(steps[0].preview, true);
  assert.equal(steps[1], shape);
  assert.equal(line.preview, undefined);
  assert.equal(history.length, 3);
  assert.deepEqual(steps.slice(2), history.slice(1));
});

test("library hover fires only once per visit, resets on movement and tracking gaps", async () => {
  const { createDwell } = await import("../static/js/library-hand.js");
  const dwell = createDwell();
  for(let now=0; now<800; now+=100) assert.equal(dwell("play",now).trigger,false);
  assert.equal(dwell("play",800).trigger,true);
  assert.equal(dwell("play",980).trigger,false);
  assert.equal(dwell("play",1400).trigger,false);
  assert.equal(dwell("edit",1500).progress,0);
  assert.equal(dwell("edit",1900).progress,0);
  assert.equal(dwell(null,2000).trigger,false);
  assert.equal(dwell("edit",2100).progress,0);
});
