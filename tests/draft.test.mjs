import { test } from "node:test";
import assert from "node:assert/strict";
import { createDraft } from "../static/js/drawing-tools.js";

function fixture(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const writes = [], idle = new Map();
  const win = new EventTarget();
  const doc = new EventTarget();
  win.requestIdleCallback = callback => { idle.set(1, callback); return 1; };
  win.cancelIdleCallback = id => idle.delete(id);
  const db = { transaction: () => ({ objectStore: () => ({
    get: () => ({}), put: value => writes.push(structuredClone(value)),
  }) }) };
  const request = { result: db };
  Object.assign(globalThis, {window:win, document:doc, indexedDB:{open:()=>request}});
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.indexedDB;
  });
  const history = [], redo = [{strokeId:"old"}];
  const draft = createDraft(history,redo,()=>{});
  request.onsuccess();
  return { draft, history, redo, writes, idle, win, doc };
}

test("a continuous stroke does not schedule writes, and resuming cancels delayed and idle saves", t => {
  const {draft,history,redo,writes,idle} = fixture(t);
  draft.setDrawing(true);
  for (let i=0; i<100; i++) {
    history.push({strokeId:"a",i});
    draft.changed();
    t.mock.timers.tick(33);
  }
  assert.deepEqual(redo,[]);
  assert.equal(idle.size,0);
  assert.equal(writes.length,0);
  draft.setDrawing(false);
  t.mock.timers.tick(450);
  draft.setDrawing(true);
  t.mock.timers.tick(800);
  assert.equal(idle.size,0);
  draft.setDrawing(false);
  t.mock.timers.tick(600);
  assert.equal(idle.size,1);
  draft.setDrawing(true);
  assert.equal(idle.size,0);
  history.push({strokeId:"b"});
  draft.changed();
  draft.setDrawing(false);
  t.mock.timers.tick(600);
  idle.get(1)();
  assert.equal(writes.length,1);
  assert.equal(writes[0].history.length,101);
});

test("hidden and pagehide flush unsaved strokes once, even during drawing", t => {
  const {draft,win,doc,writes} = fixture(t);
  draft.setDrawing(true);
  draft.changed();
  doc.hidden=true;
  doc.dispatchEvent(new Event("visibilitychange"));
  win.dispatchEvent(new Event("pagehide"));
  assert.equal(writes.length,1);
  draft.changed();
  win.dispatchEvent(new Event("pagehide"));
  assert.equal(writes.length,2);
});

test("without idle callbacks non-drawing changes still save redo history", t=>{
  const {draft,win,writes} = fixture(t);
  delete win.requestIdleCallback;
  draft.changed(false);
  t.mock.timers.tick(600);
  assert.equal(writes.length,1);
  assert.deepEqual(writes[0].redo,[{strokeId:"old"}]);
});
