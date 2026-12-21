import { createLibraryHand } from "./library-hand.js";
import { createCanvasController } from "./canvas.js";

// A saved version is immutable. Only its catalogue entry changes on rename.
export function openWorks() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("airdraw-works", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("cards", { keyPath: "id" });
      request.result.createObjectStore("drawings");
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      function transaction(names, mode, run) {
        return new Promise((done, fail) => {
          const tx = db.transaction(names, mode);
          tx.onabort = () => fail(tx.error);
          try {
            const query = run(name => tx.objectStore(name));
            tx.oncomplete = () => done(query?.result);
          } catch (error) { tx.abort(); fail(error); }
        });
      }
      resolve({
        list: () => transaction(["cards"], "readonly", store => store("cards").getAll()),
        read: id => transaction(["drawings"], "readonly", store => store("drawings").get(id)),
        save: (card, drawing) => transaction(["cards", "drawings"], "readwrite", store => {
          store("cards").add(card);
          store("drawings").add(drawing, card.id);
        }),
        rename: (id, name) => transaction(["cards"], "readwrite", store => {
          const query = store("cards").get(id);
          query.onsuccess = () => {
            if (!query.result) return query.transaction.abort();
            store("cards").put({ ...query.result, name });
          };
        }),
        remove: id => transaction(["cards", "drawings"], "readwrite", store => {
          store("cards").delete(id);
          store("drawings").delete(id);
        }),
      });
    };
  });
}

// Bound idle gaps. Older drawings have no clock, so use a stroke-aware cadence.
export function timeline(actions) {
  let time = 0;
  return actions.map((a, i) => {
    const prev = actions[i - 1];
    const dt = a.at - prev?.at;
    const fallback = a.strokeId && a.strokeId === prev?.strokeId ? 34 : 320;
    time += Number.isFinite(dt) && dt > 0 ? Math.min(1000, dt) : fallback;
    return time;
  });
}

export function replaySteps(actions) {
  return actions.flatMap(action => action.type === "shape" && action.trace?.length
    ? action.trace.map(segment => ({ ...segment, preview: true })).concat(action)
    : [action]);
}

export function createPlayer(surface, t) {
  const id = key => document.getElementById(key);
  const seek = id("seekWork"), speed = id("speedWork"), play = id("playWork");
  const renderer = createCanvasController({ drawingCanvas: surface, gestureCanvas: surface,
    actionHistory: [], getBrushStyle: () => ({ size: 8, color: "#111827" }) });
  let steps = [], times = [], position = 0, cursor = 0, handle = null, last;
  // Temporarily show the original freehand path before its snapped shape.
  const beforeSnap = document.createElement("canvas");
  const ctx = surface.getContext("2d");
  let tracing = false;
  function drawStep(action) {
    if (action.preview && !tracing) {
      beforeSnap.width = surface.width;
      beforeSnap.height = surface.height;
      beforeSnap.getContext("2d").drawImage(surface, 0, 0);
      tracing = true;
    } else if (!action.preview && tracing) {
      renderer.clear();
      ctx.drawImage(beforeSnap, 0, 0);
      tracing = false;
    }
    renderer.applyAction(action);
  }
  const duration = () => times.at(-1) || 0;
  function pause() {
    cancelAnimationFrame(handle);
    handle = null;
    play.textContent = t("play_work");
  }
  function show(ms) {
    if (ms < position) { cursor = 0; tracing = false; renderer.clear(); }
    position = Math.min(duration(), Math.max(0, ms));
    while (cursor < steps.length && times[cursor] <= position) {
      const step = steps[cursor++];
      if (!step.preview || position < duration()) drawStep(step);
    }
    seek.value = position;
    id("replayTime").textContent = (position / 1000).toFixed(1) + " / " + (duration() / 1000).toFixed(1) + " s";
  }
  function tick(now) {
    show(position + Math.max(0, now - last) * Number(speed.value));
    last = now;
    if (position >= duration()) pause();
    else handle = requestAnimationFrame(tick);
  }
  function start() {
    if (!steps.length) return;
    if (position >= duration()) show(0);
    play.textContent = t("pause_work");
    last = performance.now();
    handle = requestAnimationFrame(tick);
  }
  play.onclick = () => handle === null ? start() : pause();
  seek.oninput = () => { pause(); show(+seek.value); };
  id("restartWork").onclick = () => { pause(); show(0); start(); };
  const screen = id("replayScreen");
  id("fullWork").hidden = !document.fullscreenEnabled;
  id("fullWork").onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else screen.requestFullscreen().catch(() => {});
  };
  document.addEventListener("fullscreenchange", () => {
    id("fullWork").textContent = t(document.fullscreenElement === screen ? "shrink_view" : "expand_view");
  });
  return {
    pause,
    load(actions) {
      pause();
      renderer.clear();
      cursor = position = 0;
      tracing = false;
      steps = replaySteps(actions);
      times = timeline(steps);
      seek.max = duration();
      seek.disabled = play.disabled = id("restartWork").disabled = !steps.length;
      show(duration());
    },
    exportPNG(name) {
      pause();
      show(duration());
      const link = document.createElement("a");
      link.href = renderer.getFlattenedDataUrl();
      link.download = name + ".png";
      link.click();
    },
  };
}

export function createLibrary({ t, snapshot, restore, personal, thumbnail }) {
  const id = key => document.getElementById(key);
  const dialog = id("collection"), notice = id("workNotice"), search = id("findWork");
  const player = createPlayer(id("replayCanvas"), t);
  const hand = createLibraryHand(dialog);
  let handsFree = false, page = 0;
  const pageSize = 3;
  const nav = document.createElement("div");
  nav.id = "workPages";
  const previous = document.createElement("button"), next = document.createElement("button");
  const pageNumber = document.createElement("span");
  previous.dataset.i18n = "works_prev";
  next.dataset.i18n = "works_next";
  previous.dataset.hand = "previous";
  next.dataset.hand = "next";
  previous.onclick = () => { page--; render(); };
  next.onclick = () => { page++; render(); };
  nav.append(previous, pageNumber, next);
  id("workList").after(nav);
  dialog.querySelector("[data-close]").dataset.hand = "return";
  for (const key of ["storeWork", "playWork", "restartWork", "editWork"]) id(key).dataset.hand = key;
  let db, cards = [], current, selected, drawing, busy = false;
  const label = card => card?.name ?? t("board_now");
  function controls() {
    id("renameWork").disabled = id("removeWork").disabled = !selected;
    id("editWork").disabled = !personal() || !selected;
    id("newWork").disabled = !personal();
    id("storeWork").disabled = !current.history.length;
    id("exportWork").disabled = !drawing.history.length;
  }
  function render() {
    const list = id("workList");
    list.replaceChildren();
    const all = [null, ...cards];
    const pageCount = Math.ceil(all.length / pageSize);
    page = Math.max(0, Math.min(page, pageCount - 1));
    previous.disabled = page === 0;
    next.disabled = page === pageCount - 1;
    pageNumber.textContent = (page + 1) + " / " + pageCount;
    const visible = handsFree ? all.slice(page * pageSize, (page + 1) * pageSize) : all;
    for (const [index, card] of visible.entries()) {
      if (card && !card.name.toLowerCase().includes(search.value.trim().toLowerCase())) continue;
      const button = document.createElement("button");
      button.setAttribute("aria-pressed", String(card === selected));
      button.dataset.hand = "card-" + index;
      const img = new Image();
      img.alt = "";
      img.src = card?.image ?? current.image;
      const text = document.createElement("span");
      text.textContent = label(card);
      if (card) {
        const date = document.createElement("small");
        date.textContent = new Date(card.date).toLocaleString();
        text.append(date);
      }
      button.append(img, text);
      button.onclick = () => perform(() => select(card));
      list.append(button);
    }
    id("workTitle").textContent = label(selected);
    controls();
  }
  async function select(card) {
    const content = card ? await db.read(card.id) : current;
    if (!content) throw Error("Missing drawing");
    selected = card;
    drawing = content;
    player.load(drawing.history);
    render();
  }
  async function perform(task) {
    if (busy) return;
    busy = true;
    dialog.querySelector(".libraryLayout").inert = true;
    player.pause();
    notice.textContent = t("work_busy");
    try {
      const message = await task();
      const hint = handsFree ? "works_gesture_hint" : "work_hint";
      notice.textContent = t(message || (personal() ? hint : "room_hint"));
    } catch (error) {
      console.error(error);
      notice.textContent = t("work_error");
    } finally { busy = false; dialog.querySelector(".libraryLayout").inert = false; }
  }
  async function store(name, source = current) {
    const card = { name, date: Date.now(), image: source.image, id: crypto.randomUUID() };
    db ??= await openWorks();
    await db.save(card, { history: source.history, redo: source.redo });
    cards.unshift(card);
    return card;
  }
  async function replace(next) {
    if (!personal()) return;
    if (current.history.length || current.redo.length) {
      if (!handsFree && !confirm(t("backup_confirm"))) return;
      await store(t("backup") + " " + new Date().toLocaleString());
    }
    if (!dialog.open || !personal()) return;
    restore(next);
    dialog.close();
  }
  search.oninput = render;
  id("storeWork").onclick = () => perform(async () => {
    const name = handsFree ? t("untitled") + " " + new Date().toLocaleString()
      : prompt(t("work_name"), t("untitled") + " " + (cards.length + 1))?.trim();
    if (!name) return;
    search.value = "";
    page = 0;
    await select(await store(name.slice(0, 100)));
    return "work_saved";
  });
  id("newWork").onclick = () => perform(() => replace({ history: [], redo: [] }));
  id("editWork").onclick = () => perform(() => replace(drawing));
  id("renameWork").onclick = () => perform(async () => {
    const name = prompt(t("work_name"), selected.name)?.trim().slice(0, 100);
    if (!name) return;
    await db.rename(selected.id, name);
    selected.name = name;
    search.value = "";
    render();
  });
  id("removeWork").onclick = () => perform(async () => {
    if (!confirm(t("delete_confirm") + " " + selected.name)) return;
    await db.remove(selected.id);
    cards = cards.filter(c => c !== selected);
    await select(null);
  });
  id("exportWork").onclick = () => player.exportPNG(label(selected));
  dialog.addEventListener("close", player.pause);
  function open(gesture = false) {
    if (busy) return;
    handsFree = gesture;
    page = 0;
    dialog.classList.toggle("handsFree", gesture);
    previous.textContent = t("works_prev");
    next.textContent = t("works_next");
    current = { ...snapshot(), image: thumbnail() };
    search.value = "";
    cards = [];
    select(null);
    dialog.showModal();
    perform(async () => {
      db ??= await openWorks();
      cards = (await db.list()).sort((a, b) => b.date - a.date);
      render();
    });
  }
  async function newCanvas() {
    if (busy || !personal()) return;
    const source = snapshot();
    const backup = source.history.length > 0 || source.redo.length > 0;
    if (backup) {
      source.image = thumbnail();
      await store(t("backup") + " " + new Date().toLocaleString(), source);
    }
    if (!personal()) return;
    restore({ history: [], redo: [] });
    return backup ? "canvas_backed_up" : "canvas_created";
  }
  return { open, newCanvas,
    hand: (hands, tip, now) => hand(hands, tip, now, busy),
  };
}
