import { test } from "node:test";
import assert from "node:assert/strict";
import { createGallery, createPinchInput, pairFiles } from "../static/js/presentation.js";
import { createAiImageController } from "../static/js/ai-image.js";

const samples = [{ original: "a", result: "A" }, { original: "b", result: "B" }];

test("live completion preserves the projected sample until explicitly selected", () => {
  const gallery = createGallery();
  gallery.start("sketch");
  gallery.replace(samples);
  gallery.move(-1);
  gallery.complete("live");
  assert.equal(gallery.current(), samples[1]);
  gallery.move(1);
  assert.equal(gallery.current(), samples[0]);
  gallery.showLive();
  assert.deepEqual(gallery.current(), { original: "sketch", result: "live" });
  gallery.move(-1);
  assert.equal(gallery.current(), samples[1]);
});

test("failure cannot erase a sample or the submitted sketch", () => {
  const gallery = createGallery();
  gallery.replace(samples);
  gallery.start("original");
  gallery.move(1);
  gallery.fail();
  gallery.replace([]);
  assert.equal(gallery.current(), samples[0]);
  gallery.showLive();
  assert.deepEqual(gallery.current(), { original: "original", failed: true });
});

test("pair by exact stem, skip missing, duplicate and unsupported files", () => {
  const files = ["a-generated.PNG", "b-drawing.png", "a-drawing.webp", "b-generated.jpg",
    "b-generated.png", "c-generated.png", "c-drawing.svg"].map(name => ({ name }));
  assert.deepEqual(pairFiles(files), [{ original: files[2], result: files[0] }]);
});

test("one pinch fires once and pointer takeover or lost tracking blocks held pinches", () => {
  const input = createPinchInput();
  assert.equal(input.update(true, true), null);
  input.update(false);
  assert.equal(input.update(true, false), "click");
  assert.equal(input.update(true, true), null);
  input.update(false);
  assert.equal(input.update(true, true), "drag");
  assert.equal(input.update(true, false), "drag");
  input.reset();
  assert.equal(input.update(true, true), null);
  input.update(false);
  assert.equal(input.update(true, false), "click");
});

test("duplicate submissions are ignored, retry reuses snapshot, save failure keeps result", async t => {
  const gallery = createGallery();
  const submissions = [];
  const states = [];
  let sketch = "first";
  t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (path.endsWith("/status")) return Response.json({ configured: true });
    if (path.includes("save-generated")) throw new Error("save failed");
    submissions.push(JSON.parse(options.body));
    return submissions.length === 1 ? Response.json({ error: "busy" }, { status: 503 })
      : Response.json({ data: [{ url: "https://example.invalid/result.png" }] });
  });
  const controller = createAiImageController({
    elements: {}, presentation: gallery, getDrawingDataUrl: () => sketch,
    setStatus: state => states.push(state), setAiStatus() {},
  });
  const first = controller.generate();
  assert.equal(gallery.current().pending, true);
  await Promise.all([first, controller.generate()]);
  assert.equal(submissions.length, 1);
  assert.equal(gallery.current().failed, true);
  sketch = "changed";
  await controller.generate(true);
  assert.deepEqual(submissions[0], submissions[1]);
  assert.equal(gallery.current().original, "first");
  assert.equal(gallery.current().result, "https://example.invalid/result.png");
  assert.equal(states.at(-1), "ai_save_failed");
});
