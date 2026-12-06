import assert from "node:assert/strict";
import { test } from "node:test";

test("unsupported XR keeps a read-only room canvas in sync through reconnect", async () => {
  const operations = [];
  const ctx = {
    clearRect: () => operations.push("clear"),
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() { operations.push(this.globalCompositeOperation); },
  };
  const elements = new Map();
  const events = new Map();
  const joins = [];
  const line = {
    type: "draw_line", strokeId: "first", color: "#111827", size: 8,
    from: {x: 0.1, y: 0.2}, to: {x: 0.2, y: 0.4},
  };
  let snapshot = [line];
  const socket = {
    on: (key, fn) => events.set(key, fn),
    connect() {
      this.connected = true;
      events.get("connect")();
    },
    emit(event, data, ack) {
      assert.equal(event, "join_room");
      joins.push(data.room);
      events.get("action_history")({room: data.room, history: snapshot});
      ack({ok: true, room: data.room});
    },
  };
  globalThis.location = new URL("https://example.test/ar?room=studio");
  globalThis.isSecureContext = true;
  globalThis.window = {io: () => socket};
  globalThis.document = {
    documentElement: {},
    querySelector(id) {
      if (!elements.has(id)) {
        elements.set(id, {disabled: true, setAttribute() {}, getContext: () => ctx});
      }
      return elements.get(id);
    },
  };

  await import("../static/js/ar-viewer.js");
  assert.equal(elements.get("#enterAr").disabled, true);
  assert.match(elements.get("#arStatus").textContent, /ARCore/);
  assert.deepEqual(operations, ["clear", "source-over"]);
  events.get("draw_line")({room: "studio", action: {...line, erasing: true}});
  assert.equal(operations.at(-1), "destination-out");

  socket.connected = false;
  events.get("disconnect")();
  assert.match(elements.get("#roomStatus").textContent, /重试/);
  assert.equal(operations.length, 3);
  snapshot = [{type: "clear"}];
  socket.connect();
  assert.deepEqual(joins, ["studio", "studio"]);
  assert.deepEqual(operations.slice(-2), ["clear", "clear"]);
  assert.match(elements.get("#roomStatus").textContent, /studio/);
});
