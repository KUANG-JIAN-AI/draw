import { createLessons } from "./js/lessons.js";
import { createLibrary } from "./js/works.js";
import { createAdaptiveFilter, createPoseGate, createDraft, changeHistory } from "./js/drawing-tools.js";
import { createWorkArea } from "./js/work-area.js";
import { createExperiment } from "./js/experiment.js";
import { createRangeMeter } from "./js/range-meter.js";
import { setupStudio } from "./js/studio.js";
import { createPresentation } from "./js/presentation.js";
import { createFistLatch, createHandGestureTracker } from "./js/gesture-menu.js";
import { DRAWING_EDGE_MARGIN, HOLD_TO_SELECT_MS } from "./js/constants.js";
import { createHandSelection } from "./js/hand-selection.js";
import {
  distance,
  isInsideWorld,
  landmarkToPoint,
  normalizePoint,
  screenToWorld,
} from "./js/geometry.js";
import { recognizeShape } from "./js/shape-recognition.js";
import { createAiImageController } from "./js/ai-image.js";
import { createCanvasController } from "./js/canvas.js";
import { createGestureOverlay } from "./js/gesture-overlay.js";
import { createRoomController } from "./js/socket-room.js";
import { createCameraSource, pickCameraId, readSavedCameraId, saveCameraId } from "./js/camera-source.js";

const t = window.t;
const setLanguage = window.setLanguage;
const getLanguage = window.getLanguage;

  const video = document.querySelector("#cameraView");
  const drawingCanvas = document.querySelector("#drawingCanvas");
  const gestureCanvas = document.querySelector("#gestureCanvas");
  document.querySelector(".gesture-boundary").style.setProperty("--edge-margin", `${DRAWING_EDGE_MARGIN * 100}%`);
  const swatches = [...document.querySelectorAll(".toolbar .swatch")];
  const customColor = document.querySelector("#customColor");
  const sizeOptions = [...document.querySelectorAll(".size-option")];
  const cameraButton = document.querySelector("#cameraButton");
  const eraserButton = document.querySelector("#eraserButton");
  const undoButton = document.querySelector("#undoButton");
  const clearButton = document.querySelector("#clearButton");
  const saveButton = document.querySelector("#saveButton");
  const generateButton = document.querySelector("#generateButton");
  const aiGenerateButton = document.querySelector("#aiGenerateButton");
  const aiDownloadButton = document.querySelector("#aiDownloadButton");
  // The AI studio and gesture menu share one set of options.
  function createOptions(options) {
    const select = document.createElement("select");
    for (const [value, labelKey] of options) {
      const option = document.createElement("option");
      option.value = value;
      option.dataset.labelKey = labelKey;
      option.textContent = t(labelKey);
      select.append(option);
    }
    return select;
  }
  const aiStyleSelect = createOptions([
    ["children", "style_children"], ["watercolor", "style_watercolor"],
    ["cartoon3d", "style_cartoon3d"], ["sticker", "style_sticker"], ["realistic", "style_realistic"],
  ]);
  const aiSizeSelect = createOptions([["1024x768", "1024x768"], ["1024x1024", "1024x1024"], ["768x1024", "768x1024"]]);
  const aiModelSelect = document.querySelector("#aiModelSelect");
  const aiPromptInput = document.querySelector("#idea");
  const aiStatus = document.querySelector("#aiStatus");
  const gestureAiStyleButton = document.querySelector("#gestureAiStyleButton");
  const gestureAiSizeButton = document.querySelector("#gestureAiSizeButton");
  const gestureAiModelButton = document.querySelector("#gestureAiModelButton");
  const gestureAiGenerateButton = document.querySelector("#gestureAiGenerateButton");
  const statusDot = document.querySelector("#statusDot");
  const statusText = document.querySelector("#statusText");
  const roomInput = document.getElementById("roomInput");
  const nameInput = document.getElementById("nameInput");
  const joinRoomButton = document.getElementById("joinRoomButton");
  const membersList = document.getElementById("membersList");
  const langZhBtn = document.getElementById("langZhBtn");
  const langJaBtn = document.getElementById("langJaBtn");

  let color = "#111827";
  let size = 8;
  let erasing = false;
  let filling = false;
  let precision = false;
  let filteredPoint = null;
  let rawStrokePoint = null;
  let precisionPoint = null;
  let lastSampleTime = 0;
  let camera = null;
  let hands = null;
  let lastPoint = null;
  let lastPanPoint = null;
  let pinchWasDown = false;
  let hoveredGestureTool = null;
  let hoverStartedAt = 0;
  let hoverActivated = false;
  let aiGenerating = false;
  let stroke = null;
  let twoHandZoom = null;
  let menuOpen = false;
  let pendingMenuAction = null;
  let requirePinchRelease = false;
  const fistLatch = createFistLatch();
  const handGestureTracker = createHandGestureTracker();
  const handSelection = createHandSelection();
  const gestureMenu = document.querySelector("#gestureMenu");
  const menuToggle = document.querySelector("#gestureMenuToggle");
  let toggleNeedsExit = false;
  const fistProgress = document.querySelector("#fistProgress");

  function fitGestureMenu() {
    if (!menuOpen) return;
    const available = gestureCanvas.getBoundingClientRect().height - 48;
    const scale = Math.min(1, Math.max(0.1, available / gestureMenu.scrollHeight));
    gestureMenu.style.setProperty("--menu-scale", scale);
  }

  function setMenuOpen(open) {
    menuOpen = open;
    document.querySelector(".stage").classList.toggle("gesture-menu-open", open);
    gestureMenu.hidden = !open;
    menuToggle.setAttribute("aria-expanded", String(open));
    pendingMenuAction = null;
    document.querySelector("#menuConfirmation").hidden = true;
    gestureMenu.classList.remove("confirming");
    fitGestureMenu();
    requirePinchRelease = true;
    fistProgress.hidden = true;
    resetGestureSelection();
    setStatus(open ? "menu_hint" : "menu_resume", "ready");
  }

  function selectMenuTool(tool) {
    if (!tool || tool.disabled) return;
    if (tool === menuToggle) {
      toggleNeedsExit = true;
      setMenuOpen(!menuOpen);
      return;
    }
    const action = tool.dataset.gestureAction;
    if (action === "library") { enterMode("show", true); return; }
    if (action === "new-canvas") { quickNewCanvas(); return; }
    if (action === "close") { setMenuOpen(false); return; }
    if (action === "cancel") {
      pendingMenuAction = null;
      document.querySelector("#menuConfirmation").hidden = true;
      gestureMenu.classList.remove("confirming");
      fitGestureMenu();
      setHoveredGestureTool(null);
      return;
    }
    if (action === "ai-generate" || action === "clear") {
      pendingMenuAction = tool;
      document.querySelector("#menuConfirmText").textContent = action === "clear" ? t("menu_clear_confirm") : `${t("menu_generate_confirm")} ${selectedOptionLabel(aiStyleSelect)} · ${selectedOptionLabel(aiSizeSelect)} · ${selectedOptionLabel(aiModelSelect)}`;
      document.querySelector("#menuConfirmation").hidden = false;
      gestureMenu.classList.add("confirming");
      fitGestureMenu();
      setHoveredGestureTool(null);
      return;
    }
    if (action === "confirm") {
      const pending = pendingMenuAction;
      if (!pending) return;
      setMenuOpen(false);
      activateGestureTool(pending);
      return;
    }
    activateGestureTool(tool);
    // AI settings can be cycled before confirming generation.
    if (!action.startsWith("ai-")) setMenuOpen(false);
    else fitGestureMenu();
  }
  let noticeUntil = 0;

  const socket = window.io({
    transports: ["websocket"],
    upgrade: false,
  });
  const adaptive = createAdaptiveFilter();
  const poseGate = createPoseGate();
  const smoothing = document.querySelector("#smoothingLevel");
  const actionHistory = [], redoStack = [];
  let restoring = true, creatingCanvas = false;
  const draftStatus = document.querySelector("#draftStatus");
  const draft = createDraft(actionHistory, redoStack, key => {
    if (roomController?.getCurrentRoom() || roomController?.isJoining()) return;
    draftStatus.hidden = false;
    draftStatus.dataset.i18n = key;
    draftStatus.textContent = t(key);
  });
  let roomController = null;
  const canvas = createCanvasController({
    drawingCanvas,
    gestureCanvas,
    actionHistory,
    getBrushStyle: () => ({ color, size, erasing }),
    onViewportChange: (scale) => {
      document.querySelector("#zoomReset").textContent = `${Math.round(scale * 100)}%`;
      document.querySelector("#zoomOut").disabled = scale <= 0.05;
      document.querySelector("#zoomIn").disabled = scale >= 4;
    },
  });
  const gestureOverlay = createGestureOverlay({
    gestureCanvas,
    getBrushSize: () => size,
  });
  const { viewport } = canvas;

  // --- Canvas actions ---

  function clearDrawing() {
    if (restoring || roomController.isJoining()) return;
    requirePinchRelease = true;
    const room = roomController.getCurrentRoom();
    if (room) socket.emit("clear_canvas", { room });
    else {
      actionHistory.push({ type: "clear", at: Date.now() });
      draft.changed();
      canvas.redrawHistory();
    }
    resetDrawingGestureState();
  }

  function saveDrawing() {
    const link = document.createElement("a");
    link.download = `gesture-drawing-${new Date().toISOString().slice(0, 10)}.png`;
    link.href = canvas.getFlattenedDataUrl();
    link.click();
  }

  function editHistory(forward) {
    if (restoring || roomController.isJoining()) return;
    const room = roomController.getCurrentRoom();
    if (room) socket.emit(forward ? "redo" : "undo", { room });
    else if (changeHistory(actionHistory, redoStack, forward)) {
      canvas.redrawHistory();
      draft.changed(false);
    }
    resetDrawingGestureState();
    requirePinchRelease = true;
  }

  // --- UI helpers ---

  function setStatus(messageOrKey, state = "", transient = false) {
    if (transient && performance.now() < noticeUntil) return;
    if (!transient) noticeUntil = performance.now() + 4000;
    statusText.textContent = t(messageOrKey);
    statusDot.className = "status-dot" + (state ? " " + state : "");
  }

  function setAiStatus(messageOrKey, state = "") {
    if (!aiStatus) return;
    aiStatus.textContent = t(messageOrKey);
    aiStatus.className = "ai-status" + (state ? " " + state : "");
  }

  roomController = createRoomController({
    socket,
    actionHistory,
    canvas,
    membersList,
    roomInput,
    nameInput,
    joinRoomButton,
    setStatus,
    t,
  });
  joinRoomButton.addEventListener("click", () => {
    draft.flush();
    draftStatus.hidden = true;
    resetDrawingGestureState();
  });
  roomController.bindEvents();
  draft.ready.then(data => {
    if (!data || roomController.getCurrentRoom() || roomController.isJoining()) return;
    for (const action of data.history) actionHistory.push(action);
    for (const group of data.redo) redoStack.push(group);
    canvas.redrawHistory();
    draftStatus.hidden = false;
    draftStatus.dataset.i18n = "draft_restored";
    draftStatus.textContent = t("draft_restored");
  }).catch(() => {
    draftStatus.hidden = false;
    draftStatus.dataset.i18n = "draft_error";
    draftStatus.textContent = t("draft_error");
  }).finally(() => { restoring = false; });
  const shareArLink = document.querySelector("#shareArLink");
  joinRoomButton.addEventListener("click", () => { shareArLink.hidden = true; });
  socket.on("disconnect", () => { shareArLink.hidden = true; });
  document.querySelector("#shareArButton").addEventListener("click", async () => {
    const room = roomController.getCurrentRoom();
    if (!room) {
      shareArLink.hidden = true;
      setStatus(t("ar_join_first"), "error");
      return;
    }
    const url = new URL("/ar", location.origin);
    url.searchParams.set("room", room);
    url.searchParams.set("lang", getLanguage());
    shareArLink.value = url.href;
    shareArLink.hidden = false;
    shareArLink.focus();
    shareArLink.select();
    try {
      await navigator.clipboard.writeText(url.href);
      setStatus(t("ar_copied"), "ready");
    } catch {
      setStatus(t("ar_manual_copy"), "ready");
    }
  });

  function setHoveredGestureTool(tool) {
    if (hoveredGestureTool === tool) return;

    if (hoveredGestureTool) {
      hoveredGestureTool.classList.remove("gesture-hover");
      hoveredGestureTool.style.setProperty("--hold", "0%");
    }

    hoveredGestureTool = tool;
    hoverStartedAt = performance.now();
    hoverActivated = false;

    if (hoveredGestureTool) {
      hoveredGestureTool.classList.add("gesture-hover");
    }
  }

  function resetGestureSelection() {
    setHoveredGestureTool(null);
    hoverActivated = false;
    resetDrawingGestureState();
  }

  function finishStroke() {
    draft.setDrawing(false);
    const completed = stroke;
    stroke = null;
    if (!completed?.eligible || !completed.firstAction || completed.room !== roomController.getCurrentRoom() ||
        roomController.isJoining()) return;

    const shape = recognizeShape(completed.points, viewport.scale);
    if (shape.type === "freehand") return;

    const { strokeId, color, size, room } = completed.firstAction;
    const action = { type: "shape", shapeType: shape.type, strokeId, color, size, room, erasing: false };
    if (shape.type === "line") {
      action.from = normalizePoint(shape.from);
      action.to = normalizePoint(shape.to);
    } else if (shape.type === "circle") {
      action.center = normalizePoint(shape.center);
      action.radius = shape.radius;
    } else {
      if (!shape.points.every(isInsideWorld)) return;
      action.points = shape.points.map(normalizePoint);
    }

    if (room) {
      socket.emit("finish_shape", action);
    } else {
      action.at = Date.now();
      action.trace = completed.trace;
      canvas.replaceStroke(action);
      draft.changed();
    }
  }

  function resetDrawingGestureState() {
    draft.setDrawing(false);
    poseGate.reset();
    adaptive.reset();
    stroke = null;
    pinchWasDown = false;
    lastPoint = null;
    filteredPoint = rawStrokePoint = precisionPoint = null;
    lastSampleTime = 0;
    lastPanPoint = null;
  }

  function updateHoldProgress() {
    if (!hoveredGestureTool) return false;

    const elapsed = performance.now() - hoverStartedAt;
    const progress = Math.min(1, elapsed / HOLD_TO_SELECT_MS);
    hoveredGestureTool.style.setProperty("--hold", `${Math.round(progress * 100)}%`);

    if (progress >= 1 && !hoverActivated) {
      hoverActivated = true;
      const selected = hoveredGestureTool;
      selectMenuTool(selected);
      return true;
    }

    return false;
  }

  function findGestureToolAt(point) {
    const rect = gestureCanvas.getBoundingClientRect();
    const screenX = rect.left + point.x;
    const screenY = rect.top + point.y;
    const element = document.elementFromPoint(screenX, screenY);
    if (element?.closest("button") === menuToggle) {
      return !toggleNeedsExit && !menuToggle.disabled ? menuToggle : null;
    }
    if (!menuOpen) return null;
    const tool = element?.closest?.(".gesture-tool");
    return tool && gestureMenu.contains(tool) && !tool.disabled ? tool : null;
  }

  function hasStableDrawingLandmarks(landmarks) {
    const keyPoints = [0, 4, 5, 8, 9, 12, 17, 20];
    return keyPoints.every((index) => {
      const landmark = landmarks[index];
      return (
        landmark.x > DRAWING_EDGE_MARGIN &&
        landmark.x < 1 - DRAWING_EDGE_MARGIN &&
        landmark.y > DRAWING_EDGE_MARGIN &&
        landmark.y < 1 - DRAWING_EDGE_MARGIN
      );
    });
  }

  // --- Tool state management ---

  function updateActiveColor(nextColor) {
    color = nextColor;
    erasing = false;
    eraserButton.setAttribute("aria-pressed", "false");

    document.querySelectorAll(".gesture-tool[data-gesture-action='eraser']").forEach((button) => {
      button.classList.remove("active");
    });
    swatches.forEach((button) => {
      button.classList.toggle("active", button.dataset.color === nextColor);
    });
    document.querySelectorAll(".gesture-tool[data-gesture-action='color']").forEach((button) => {
      button.classList.toggle("active", button.dataset.color === nextColor);
    });
    customColor.parentElement.classList.remove("active");
    customColor.value = nextColor;
  }

  function setFill(value) {
    filling = value;
    if (value) {
      erasing = false;
      eraserButton.setAttribute("aria-pressed", "false");
      document.querySelectorAll("[data-gesture-action='eraser']").forEach(b => b.classList.remove("active"));
    }
    document.querySelector("#fillButton").setAttribute("aria-pressed", String(value));
    document.querySelectorAll("[data-gesture-action='fill']").forEach(b => b.classList.toggle("active", value));
    resetDrawingGestureState();
    if (value) setStatus("fill_hint", "ready");
  }

  function togglePrecision() {
    precision = !precision;
    document.querySelector("#precisionButton").setAttribute("aria-pressed", String(precision));
    document.querySelectorAll("[data-gesture-action='precision']").forEach(b => b.classList.toggle("active", precision));
    resetDrawingGestureState();
    setStatus(precision ? "precision_hint" : "normal_mode", "ready");
  }

  function fillAt(point) {
    const action = { type: "fill", at: Date.now(), from: normalizePoint(point), color, strokeId: crypto.randomUUID(), room: roomController.getCurrentRoom() };
    actionHistory.push(action);
    canvas.applyAction(action);
    if (action.room) socket.emit("fill", action);
    else draft.changed();
  }

  function updateBrushSize(nextSize) {
    size = Number(nextSize);
    sizeOptions.forEach((button) => {
      button.classList.toggle("active", Number(button.dataset.size) === size);
    });
    document.querySelectorAll(".gesture-tool[data-gesture-action='size']").forEach((button) => {
      button.classList.toggle("active", Number(button.dataset.size) === size);
    });
  }

  function toggleEraser() {
    setFill(false);
    erasing = !erasing;
    eraserButton.setAttribute("aria-pressed", String(erasing));
    document.querySelectorAll(".gesture-tool[data-gesture-action='eraser']").forEach((button) => {
      button.classList.toggle("active", erasing);
    });

    if (erasing) {
      swatches.forEach((button) => button.classList.remove("active"));
      document.querySelectorAll(".gesture-tool[data-gesture-action='color']").forEach((button) => {
        button.classList.remove("active");
      });
      customColor.parentElement.classList.remove("active");
    } else {
      updateActiveColor(color);
    }
  }

  function selectedOptionLabel(select) {
    return select?.selectedOptions?.[0]?.textContent?.trim() || select?.value || "";
  }

  function cycleSelect(select) {
    if (!select?.options?.length) return "";
    select.selectedIndex = (select.selectedIndex + 1) % select.options.length;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return selectedOptionLabel(select);
  }

  function updateGestureAiControls() {
    [aiStyleSelect, aiSizeSelect].forEach(select => {
      for (const option of select.options) option.textContent = t(option.dataset.labelKey);
    });
    if (gestureAiStyleButton) gestureAiStyleButton.textContent = `${t("ai_style_label")}: ${selectedOptionLabel(aiStyleSelect)}`;
    if (gestureAiSizeButton) gestureAiSizeButton.textContent = `${t("ai_size_label")}: ${selectedOptionLabel(aiSizeSelect)}`;
    if (gestureAiModelButton) gestureAiModelButton.textContent = `${t("ai_model_label")}: ${selectedOptionLabel(aiModelSelect)}`;
    if (gestureAiGenerateButton) gestureAiGenerateButton.disabled = aiGenerating;
  }

  function activateGestureTool(tool) {
    const action = tool.dataset.gestureAction;
    if (action === "fill") { setFill(!filling); return; }
    if (action === "precision") { togglePrecision(); return; }

    if (action === "color") {
      updateActiveColor(tool.dataset.color);
      setStatus("color_selected", "ready");
    }
    if (action === "size") {
      updateBrushSize(tool.dataset.size);
      setStatus(Number(tool.dataset.size) > 10 ? "line_thick" : "line_thin", "ready");
    }
    if (action === "eraser") {
      toggleEraser();
      setStatus(erasing ? "eraser_mode" : "brush_mode", "ready");
    }
    if (action === "redo") editHistory(true);
    if (action === "undo") {
      editHistory(false);
      resetDrawingGestureState();
      setStatus("undo_done", "ready");
    }
    if (action === "clear") {
      clearDrawing();
      setStatus("canvas_cleared", "ready");
    }
    if (action === "save") {
      saveDrawing();
      resetDrawingGestureState();
      setStatus("image_saved", "ready");
    }
    if (action === "ai-style") {
      const label = cycleSelect(aiStyleSelect);
      updateGestureAiControls();
      setStatus(`AI 风格: ${label}`, "ready");
    }
    if (action === "ai-size") {
      const label = cycleSelect(aiSizeSelect);
      updateGestureAiControls();
      setStatus(`AI 尺寸: ${label}`, "ready");
    }
    if (action === "ai-model") {
      const label = cycleSelect(aiModelSelect);
      updateGestureAiControls();
      setStatus(`AI 模型: ${label}`, "ready");
    }
    if (action === "ai-generate") {
      if (aiGenerating) {
        setStatus("ai_generating", "ready");
        return;
      }
      aiImageController.generate();
    }
  }

  // --- Gesture overlay ---

  // --- Hand tracking ---

  const workArea = createWorkArea(video, resetCameraGestureState, t);
  document.querySelector("#areaButton").onclick = event => {
    event.currentTarget.closest("details").open = false;
    if (!camera || !video.videoWidth) { setStatus("area_camera", "error"); return; }
    workArea.start();
  };
  const lab = createExperiment({ video, cameraButton, t, resetCameraGestureState });
  const meter = createRangeMeter(document.querySelector("#rangeMeter"), t, lab);
  let frame, previousResult;
  function handleHandsResult(results) {
    const setTrackingStatus = (text, state) => setStatus(text, state, true);
    const detectedHands = results.multiHandLandmarks || [];
    const rect = gestureCanvas.getBoundingClientRect();
    const now = performance.now();
    if (now - previousResult > 250) {
      if (pinchWasDown) requirePinchRelease = true;
      resetGestureSelection();
      fistLatch.reset();
      handGestureTracker.reset();
      handSelection.reset();
    }
    previousResult = now;
    if (creatingCanvas || document.querySelector(".studioModal[open]")) {
      meter.update(detectedHands, frame, now);
      if (lesson.open) lessons.update(detectedHands, now);
      if (collection.open) {
        const tip = detectedHands.length === 1 ? workArea.map(detectedHands[0])[8] : null;
        library.hand(detectedHands, tip, now);
      }
      return;
    }
    if (workArea.active()) {
      meter.update(detectedHands, frame, now);
      workArea.update(detectedHands, now);
      return;
    }
    if (lab.active()) {
      meter.update(detectedHands, frame, now);
      return;
    }
    if (presentation.active()) {
      meter.update(detectedHands, frame, now);
      if (detectedHands.length !== 1) {
        handGestureTracker.reset();
        presentation.release();
        return;
      }
      const hand = detectedHands[0];
      const pose = handGestureTracker.update(hand, now);
      if (pose.pinchUncertain) return;
      const tip = hand[8];
      presentation.hand({
        x: Math.max(0.01, Math.min(0.99, (0.9 - tip.x) / 0.8)),
        y: Math.max(0.01, Math.min(0.99, (tip.y - 0.1) / 0.8)),
      }, pose.pinching);
      return;
    }
    const { primary: landmarks, zooming, span, midpoint } = handSelection.update(
      detectedHands, rect, now, !menuOpen && !requirePinchRelease,
    );

    meter.update(detectedHands, frame, now, landmarks);
    if (zooming) {
      if (!span) return; // Hold the last view during a brief drop in tracking.
      if (!twoHandZoom) {
        finishStroke();
        resetDrawingGestureState();
        fistLatch.reset();
        handGestureTracker.reset();
        fistProgress.hidden = true;
        setHoveredGestureTool(null);
        twoHandZoom = { span, scale: viewport.scale, anchor: midpoint };
      } else {
        const target = Math.max(0.05, Math.min(4, twoHandZoom.scale * span / twoHandZoom.span));
        canvas.zoomTo(viewport.scale + (target - viewport.scale) * 0.25, twoHandZoom.anchor);
      }
      gestureOverlay.drawZoom(detectedHands, {
        active: true, scale: viewport.scale,
        label: t("zoom_feedback_active"),
        hint: t("zoom_feedback_move"),
      });
      setTrackingStatus("zoom_two_hands_active", "ready");
      return;
    }
    if (twoHandZoom || detectedHands.length > 1) {
      finishStroke();
      resetDrawingGestureState();
      handGestureTracker.reset();
      fistLatch.reset();
      setHoveredGestureTool(null);
      fistProgress.hidden = true;
      if (twoHandZoom) requirePinchRelease = true;
      twoHandZoom = null;
      gestureOverlay.draw(null, null, null);
      return;
    }
    twoHandZoom = null;

    if (!landmarks) {
      if (pinchWasDown) requirePinchRelease = true;
      fistLatch.update({ missing: true, now });
      handGestureTracker.reset();
      fistProgress.hidden = true;
      resetDrawingGestureState();
      setHoveredGestureTool(null);
      gestureOverlay.draw(null, null, null);
      if (!menuOpen) setTrackingStatus("put_hand", "ready");
      return;
    }

    const mappedHand = workArea.map(landmarks);
    const indexTip = mappedHand[8];
    const indexPoint = landmarkToPoint(indexTip, rect);
    // Tracking loss or a pose change alone must not re-arm the toggle.
    if (toggleNeedsExit) {
      const bounds = menuToggle.getBoundingClientRect();
      const x = rect.left + indexPoint.x, y = rect.top + indexPoint.y;
      const margin = 6;
      if (x < bounds.left - margin || x > bounds.right + margin ||
          y < bounds.top - margin || y > bounds.bottom + margin) {
        toggleNeedsExit = false;
      }
    }
    let worldPoint = screenToWorld(indexPoint, viewport);
    const { fist, closing, pinching: isPinching, openPalm, pinchUncertain } =
      handGestureTracker.update(landmarks, now);
    if (!isPinching) finishStroke();
    else if (!menuOpen && !requirePinchRelease && !filling) draft.setDrawing(true);
    const fistState = fistLatch.update({ fist, closing, pinching: isPinching, now });
    if (fistState.triggered) setMenuOpen(!menuOpen);
    fistProgress.hidden = !fist || fistState.triggered;
    fistProgress.textContent = fistState.locked ? t("menu_release_lock")
      : `${t(menuOpen ? "menu_closing" : "menu_opening")} ${Math.floor(fistState.progress * 100)}%`;
    if (menuOpen) {
      resetDrawingGestureState();
      const menuTool = !fist && !closing && !isPinching ? findGestureToolAt(indexPoint) : null;
      setHoveredGestureTool(menuTool);
      gestureOverlay.draw(mappedHand, indexPoint, { tool: menuTool, isFist: fist && !fistState.locked });
      if (menuTool) updateHoldProgress();
      return;
    }
    if (fist || closing || requirePinchRelease) {
      resetGestureSelection();
      if (!fist && !closing && !isPinching) requirePinchRelease = false;
      gestureOverlay.draw(mappedHand, indexPoint, { isFist: fist && !fistState.locked });
      if (fist && !fistState.triggered) setTrackingStatus(fistState.locked ? "menu_release_lock" : "menu_fist_hold", "ready");
      return;
    }
    // Keep the last good sample while a curled-hand release is being confirmed.
    if (pinchUncertain) { setHoveredGestureTool(null); return; }

    const wantsToDraw = isPinching && !openPalm;
    const nearCameraEdge = wantsToDraw && !hasStableDrawingLandmarks(landmarks);
    const pose = wantsToDraw && !nearCameraEdge ? (filling ? "fill" : "draw") : openPalm ? "pan" : null;
    const confirmed = poseGate.accept(pose, now);
    const canDraw = confirmed && wantsToDraw && !restoring;
    const isPanning = confirmed && openPalm;
    const tool = isPinching || (isPanning && lastPanPoint) ? null : findGestureToolAt(indexPoint);

    // Only filter an active stroke. Hovering and menus keep absolute positioning.
    if (canDraw && !tool && !filling) {
      const raw = { ...worldPoint };
      if (!pinchWasDown || !rawStrokePoint) {
        precisionPoint = { ...raw };
        filteredPoint = { ...raw };
      } else {
        const gain = precision ? 0.5 : 1;
        precisionPoint.x += (raw.x - rawStrokePoint.x) * gain;
        precisionPoint.y += (raw.y - rawStrokePoint.y) * gain;
      }
      if (smoothing.value === "auto") {
        filteredPoint = adaptive.update({ ...precisionPoint }, now, viewport.scale);
      } else {
        const setting = Number(smoothing.value);
        const alpha = setting === 0 ? 1 : 1 - Math.pow(1 - setting, Math.min(50, now - lastSampleTime) / 33.33);
        filteredPoint.x += (precisionPoint.x - filteredPoint.x) * alpha;
        filteredPoint.y += (precisionPoint.y - filteredPoint.y) * alpha;
      }
      rawStrokePoint = raw;
      lastSampleTime = now;
      worldPoint = { ...filteredPoint };
    } else {
      adaptive.reset();
      filteredPoint = rawStrokePoint = precisionPoint = null;
    }
    const pointerPoint = canDraw && !filling ? { x: worldPoint.x * viewport.scale + viewport.x, y: worldPoint.y * viewport.scale + viewport.y } : indexPoint;
    setHoveredGestureTool(tool);
    gestureOverlay.draw(mappedHand, pointerPoint, {
      isPinching: wantsToDraw,
      nearCameraEdge,
      isPanning,
      tool,
    });

    if (tool) {
      lastPoint = null;
      lastPanPoint = null;
      pinchWasDown = false;
      if (!updateHoldProgress()) {
        setTrackingStatus(`${t("select_hover")}：${tool.textContent || tool.getAttribute("aria-label")}`, "ready");
      }
      return;
    }

    if (isPanning) {
      if (lastPanPoint) {
        viewport.x += indexPoint.x - lastPanPoint.x;
        viewport.y += indexPoint.y - lastPanPoint.y;
        canvas.applyViewport();
      }
      lastPanPoint = indexPoint;
      lastPoint = null;
      pinchWasDown = false;
      setTrackingStatus("panning_canvas", "ready");
      return;
    }

    lastPanPoint = null;

    const outsidePaper = canDraw && !isInsideWorld(worldPoint);
    if (canDraw && !roomController.isJoining() && !outsidePaper) {
      if (filling) {
        if (!pinchWasDown) {
          fillAt(worldPoint);
          requirePinchRelease = true;
        }
        pinchWasDown = true;
        lastPoint = null;
        return;
      }
      const room = roomController.getCurrentRoom();
      if (!stroke || stroke.room !== room) {
        stroke = {
          id: crypto.randomUUID(),
          room,
          points: [worldPoint],
          trace: [],
          firstAction: null,
          eligible: !erasing,
        };
      } else if (lastPoint && distance(lastPoint, worldPoint) < 80 / viewport.scale) {
        const action = {
          type: "draw_line",
          at: Date.now(),
          strokeId: stroke.id,
          from: normalizePoint(lastPoint),
          to: normalizePoint(worldPoint),
          color,
          size,
          erasing,
          room,
        };
        stroke.firstAction ??= action;
        if (erasing || color !== stroke.firstAction.color || size !== stroke.firstAction.size) {
          stroke.eligible = false;
        }
        if (stroke.eligible) {
          stroke.points.push(worldPoint);
          if (!room) stroke.trace.push(action);
        }
        canvas.drawLine(lastPoint, worldPoint, action);
        actionHistory.push(action);
        if (action.room) socket.emit("draw_line", action);
        else draft.changed();
      } else {
        stroke.eligible = false;
      }
      lastPoint = worldPoint;
      setTrackingStatus(erasing ? "erasing" : "drawing", "drawing");
    } else {
      if (stroke) stroke.eligible = false;
      lastPoint = null;
      if (nearCameraEdge) {
        setTrackingStatus("tracking_camera_edge", "ready");
      } else if (outsidePaper) {
        setTrackingStatus("tracking_outside_paper", "ready");
      } else {
        setTrackingStatus("move_to_toolbar", "ready");
      }
    }

    pinchWasDown = canDraw;
  }

  // --- Camera ---

  const cameraSelect = document.querySelector("#cameraSelect");
  const cameraSource = createCameraSource({
    video,
    onFrame: (image) => {
      frame = { width: image.videoWidth || image.width, height: image.videoHeight || image.height, start: performance.now() };
      return hands?.send({ image });
    },
  });

  async function listVideoDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    return cameraSource.listCameras();
  }

  async function refreshCameraList() {
    if (!cameraSelect) return;
    const cameras = await listVideoDevices().catch(() => []);
    // Before camera permission is granted, browsers hide labels and ids.
    const named = cameras.filter(device => device.deviceId && device.label);
    const current = cameraSource.activeDeviceId() || readSavedCameraId();
    cameraSelect.replaceChildren(new Option(t("camera_default"), ""));
    named.forEach(device => cameraSelect.append(new Option(device.label, device.deviceId)));
    cameraSelect.value = named.some(device => device.deviceId === current) ? current : "";
    cameraSelect.title = cameraSource.activeResolution();
  }

  function resetCameraGestureState() {
    presentation.release();
    twoHandZoom = null;
    resetDrawingGestureState();
    handSelection.reset();
    setMenuOpen(false);
    fistLatch.reset();
    handGestureTracker.reset();
    resetGestureSelection();
    gestureOverlay.draw(null, null, null);
  }

  // Open a camera; if a remembered camera is gone (e.g. the iPhone was
  // unplugged or is out of range), forget it and fall back to the default.
  async function openCamera(deviceId) {
    try {
      await cameraSource.start(deviceId);
    } catch (error) {
      const unavailable = ["OverconstrainedError", "NotFoundError", "NotReadableError"].includes(error?.name);
      if (!deviceId || !unavailable) throw error;
      saveCameraId("");
      await cameraSource.start("");
    }
    workArea.load(cameraSource.activeDeviceId());
  }

  async function stopCamera() {
    cameraSource.stop();
    await hands?.close();
    meter.reset();
    camera = null;
    hands = null;
    resetCameraGestureState();
    document.body.classList.remove("camera-active");
    cameraButton.textContent = t("camera_button");
    lab.cameraState(false);
    lessons.cameraState(false);
    setStatus(t("camera_stopped"));
  }

  async function startCamera() {
    if (camera) {
      await stopCamera();
      return;
    }
    if (!window.Hands) {
      setStatus("loading_gesture_lib", "error");
      return;
    }

    cameraButton.disabled = true;
    if (cameraSelect) cameraSelect.disabled = true;
    setStatus("requesting_camera", "ready");

    try {
      hands = new window.Hands({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
      });
      hands.setOptions({
        maxNumHands: 2,
        modelComplexity: 1,
        minDetectionConfidence: 0.72,
        minTrackingConfidence: 0.68,
      });
      hands.onResults(handleHandsResult);

      const savedId = readSavedCameraId();
      await openCamera(pickCameraId(await listVideoDevices(), savedId));

      // Camera labels only become visible after permission is granted, so on
      // the very first start switch to the iPhone once we can recognise it.
      if (!savedId) {
        const phoneId = pickCameraId(await listVideoDevices(), "");
        if (phoneId && phoneId !== cameraSource.activeDeviceId()) {
          await openCamera(phoneId);
          saveCameraId(phoneId);
        }
      }

      camera = cameraSource;
      cameraButton.textContent = t("camera_stop");
      document.body.classList.add("camera-active");
      lab.cameraState(false);
      setStatus("camera_ready", "ready");
    } catch (error) {
      cameraSource.stop();
      await hands?.close();
      camera = null;
      hands = null;
      console.error(error);
      cameraButton.textContent = t("camera_button");
      lab.cameraState(true);
      setStatus("camera_error", "error");
    } finally {
      cameraButton.disabled = false;
      lessons.cameraState(!camera);
      if (cameraSelect) cameraSelect.disabled = false;
      await refreshCameraList();
    }
  }

  async function switchCamera(deviceId) {
    saveCameraId(deviceId);
    if (!camera) return;
    cameraSelect.disabled = true;
    meter.reset();
    resetCameraGestureState();
    try {
      await openCamera(deviceId);
      setStatus("camera_switched", "ready");
    } catch (error) {
      console.error(error);
      await stopCamera();
      lab.cameraState(true);
      setStatus("camera_error", "error");
    } finally {
      cameraSelect.disabled = false;
      await refreshCameraList();
    }
  }

  const presentation = createPresentation({
    t, setAiStatus,
    resetDrawing() {
      finishStroke();
      resetCameraGestureState();
    },
  });
  function hasDrawing() {
    const clearedAt = actionHistory.findLastIndex(action => action.type === "clear");
    return actionHistory.slice(clearedAt + 1).some(action => ["draw_line", "fill", "shape"].includes(action.type));
  }
  const aiImageController = createAiImageController({
    presentation,
    elements: {
      generateButton,
      panelGenerateButton: aiGenerateButton,
      downloadButton: aiDownloadButton,
      styleSelect: aiStyleSelect,
      sizeSelect: aiSizeSelect,
      modelSelect: aiModelSelect,
      promptInput: aiPromptInput,
    },
    hasDrawing,
    getDrawingDataUrl: canvas.getFlattenedDataUrl,
    setStatus,
    setAiStatus,
    setGenerating: (isGenerating) => {
      aiGenerating = isGenerating;
      if (createMode.open) refreshCreation();
      updateGestureAiControls();
    },
  });

  // Editing always resumes from a released gesture after a modal session.
  // Older running Flask instances may still serve the cached toolbar template.
  document.querySelector("#studioMode")?.remove();
  const openWorksButton = document.querySelector("#openWorks");
  openWorksButton.disabled = true;
  draft.ready.catch(() => {}).finally(() => { openWorksButton.disabled = false; });
  const createMode = document.querySelector("#createMode");
  const lesson = document.querySelector("#lesson");
  const collection = document.querySelector("#collection");
  const lessons = createLessons({ t, video, cameraButton });
  const library = createLibrary({
    t,
    personal: () => !restoring && !roomController.getCurrentRoom() && !roomController.isJoining(),
    thumbnail: () => canvas.getFlattenedDataUrl(240, 180),
    snapshot: () => structuredClone({ history: actionHistory, redo: roomController.getCurrentRoom() || roomController.isJoining() ? [] : redoStack }),
    restore({ history, redo }) {
      actionHistory.length = redoStack.length = 0;
      for (const a of history) actionHistory.push(a);
      for (const group of redo) redoStack.push(group);
      canvas.redrawHistory();
      canvas.fitToView();
      draft.changed(false);
      draft.flush();
    },
  });
  [aiStyleSelect, aiSizeSelect, aiModelSelect].forEach((select, index) => {
    select.hidden = false;
    document.querySelectorAll("#aiChoices label")[index].append(select);
  });
  function refreshCreation() {
    const empty = !hasDrawing();
    document.querySelector("#createStart").disabled = empty || aiGenerating;
    document.querySelector("#createHint").textContent = t(empty ? "ai_empty_canvas" : aiGenerating ? "ai_generating" : "ai_send");
  }
  function enterMode(value, gesture = false) {
    document.querySelector("#intro")?.remove();
    presentation.open(false);
    finishStroke();
    resetCameraGestureState();
    if (value === "show") library.open(gesture);
    if (value === "learn") lessons.open();
    if (value === "ai") {
      document.querySelector("#createSketch").src = canvas.getFlattenedDataUrl(800, 600);
      refreshCreation();
      createMode.showModal();
    }
  }
  openWorksButton.onclick = () => enterMode("show");
  const aiSettings = document.createElement("button");
  aiSettings.type = "button";
  aiSettings.className = "tool-button";
  aiSettings.dataset.i18n = "mode_ai";
  aiSettings.textContent = t("mode_ai");
  document.querySelector("#areaButton").after(aiSettings);
  aiSettings.onclick = () => {
    aiSettings.closest("details").open = false;
    enterMode("ai");
  };
  async function quickNewCanvas() {
    if (creatingCanvas || restoring) return;
    if (roomController.getCurrentRoom() || roomController.isJoining()) {
      setStatus("room_hint", "ready");
      return;
    }
    const app = document.querySelector("main.app");
    creatingCanvas = app.inert = true;
    try {
      document.querySelector("#intro")?.remove();
      presentation.open(false);
      finishStroke();
      resetCameraGestureState();
      setStatus("work_busy", "ready");
      const result = await library.newCanvas();
      setStatus(result || "work_error", result ? "ready" : "error");
    } catch (error) {
      console.error(error);
      setStatus("work_error", "error");
    } finally {
      creatingCanvas = app.inert = false;
    }
  }
  const gestureLibrary = document.createElement("button");
  gestureLibrary.type = "button";
  gestureLibrary.className = "gesture-tool gesture-button";
  gestureLibrary.dataset.gestureAction = "library";
  gestureLibrary.dataset.i18n = "library";
  gestureLibrary.textContent = t("library");
  gestureLibrary.disabled = true;
  draft.ready.catch(() => {}).finally(() => { gestureLibrary.disabled = false; });
  gestureMenu.querySelector('[data-gesture-action="size"][data-size="24"]').after(gestureLibrary);
  const gestureSave = gestureMenu.querySelector('[data-gesture-action="save"]');
  for (const anchor of [openWorksButton, document.querySelector("#skipIntro"), gestureSave]) {
    const button = document.createElement("button");
    button.type = "button";
    if (anchor === gestureSave) {
      button.className = "gesture-tool gesture-button compact";
      button.dataset.gestureAction = "new-canvas";
      anchor.after(button);
    } else {
      button.className = "tool-button quick-new";
      button.onclick = quickNewCanvas;
      anchor.before(button);
    }
    button.dataset.i18n = "new_canvas";
    button.textContent = t("new_canvas");
    button.disabled = true;
    draft.ready.catch(() => {}).finally(() => { button.disabled = false; });
    joinRoomButton.addEventListener("click", () => { button.disabled = true; });
  }
  document.querySelector("#openLab").addEventListener("click", () => {
    presentation.open(false);
  }, true);
  for (const key of ["startLesson", "repeatLesson"]) {
    document.getElementById(key).onclick = () => enterMode("learn");
  }
  for (const dialog of document.querySelectorAll(".studioModal, #lab")) {
    dialog.querySelector("[data-close]")?.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => {
      if (!presentation.active()) resetCameraGestureState();
    });
  }
  document.querySelector("#compareWork").onclick = () => {
    createMode.close();
    presentation.open(true);
  };
  document.querySelector("#createStart").onclick = () => {
    createMode.close();
    aiImageController.generate();
  };
  // --- Event listeners ---

  swatches.forEach((button) => {
    button.addEventListener("click", () => updateActiveColor(button.dataset.color));
  });



  customColor.addEventListener("input", () => {
    updateActiveColor(customColor.value);
    customColor.parentElement.classList.add("active");
  });

  sizeOptions.forEach((button) => {
    button.addEventListener("click", () => updateBrushSize(button.dataset.size));
  });



  [aiStyleSelect, aiSizeSelect, aiModelSelect].forEach((select) => {
    select?.addEventListener("change", updateGestureAiControls);
  });



  document.querySelector("#precisionButton").addEventListener("click", togglePrecision);
  document.querySelector("#fillButton").addEventListener("click", () => setFill(!filling));
  document.querySelector("#smoothingLevel").addEventListener("change", resetDrawingGestureState);
  menuToggle.addEventListener("click", () => { if (!presentation.active()) setMenuOpen(!menuOpen); });
  const gestureGuideToggle = document.querySelector("#gestureGuideToggle");
  const gestureGuideContent = document.querySelector("#gestureGuideContent");
  const gestureGuideStorageKey = "gesture-guide-expanded";
  let gestureGuidePreference;
  try {
    const saved = localStorage.getItem(gestureGuideStorageKey);
    if (saved === "true" || saved === "false") gestureGuidePreference = saved === "true";
  } catch {
    // The guide still works when browser storage is disabled.
  }

  function updateGestureGuide() {
    const expanded = gestureGuidePreference ?? false;
    gestureGuideToggle.setAttribute("aria-expanded", String(expanded));
    gestureGuideContent.hidden = !expanded;
  }

  gestureGuideToggle.addEventListener("click", () => {
    gestureGuidePreference = gestureGuideContent.hidden;
    updateGestureGuide();
    try {
      localStorage.setItem(gestureGuideStorageKey, String(gestureGuidePreference));
    } catch {
      // Keep the choice for the current page.
    }
  });
  updateGestureGuide();

  gestureMenu.querySelectorAll(".gesture-tool").forEach(b => b.addEventListener("click", () => selectMenuTool(b)));
  const toolbarDisclosures = document.querySelectorAll(".toolbar-disclosure");
  document.addEventListener("click", (event) => {
    for (const disclosure of toolbarDisclosures) {
      if (!disclosure.contains(event.target)) disclosure.open = false;
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
    const disclosure = [...toolbarDisclosures].find((item) => item.open);
    if (disclosure) {
      disclosure.open = false;
      disclosure.querySelector("summary").focus();
    } else if (menuOpen) {
      setMenuOpen(false);
    }
  });
  for (const id of ["joinRoomButton", "aiToggle"]) {
    const button = document.getElementById(id);
    button.addEventListener("click", () => {
      const disclosure = button.closest(".toolbar-disclosure");
      disclosure.open = false;
      disclosure.querySelector("summary").focus();
    });
  }
  setupStudio(cameraButton);
  cameraButton.addEventListener("click", startCamera);
  cameraSelect?.addEventListener("change", () => switchCamera(cameraSelect.value));
  navigator.mediaDevices?.addEventListener?.("devicechange", () => refreshCameraList());
  refreshCameraList();
  eraserButton.addEventListener("click", toggleEraser);
  undoButton.addEventListener("click", () => editHistory(false));
  document.querySelector("#redoButton").addEventListener("click", () => editHistory(true));
  document.addEventListener("keydown", event => {
    if (creatingCanvas || !(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing ||
        event.target.closest("input,textarea,select,[contenteditable]") ||
        document.querySelector("dialog[open]") || presentation.active()) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    event.preventDefault();
    editHistory(key === "y" || event.shiftKey);
  });
  clearButton.addEventListener("click", () => clearDrawing());
  saveButton.addEventListener("click", saveDrawing);
  aiImageController.bindEvents();


  // --- Language buttons ---

  langZhBtn?.addEventListener("click", () => {
    setLanguage("zh");
    langZhBtn.style.background = "var(--accent)";
    langZhBtn.style.color = "#ffffff";
    langJaBtn.style.background = "transparent";
    langJaBtn.style.color = "inherit";
  });

  langJaBtn?.addEventListener("click", () => {
    setLanguage("ja");
    langJaBtn.style.background = "var(--accent)";
    langJaBtn.style.color = "#ffffff";
    langZhBtn.style.background = "transparent";
    langZhBtn.style.color = "inherit";
  });

  if (getLanguage() === "zh") {
    langZhBtn.style.background = "var(--accent)";
    langZhBtn.style.color = "#ffffff";
  } else {
    langJaBtn.style.background = "var(--accent)";
    langJaBtn.style.color = "#ffffff";
  }

  window.addEventListener("resize", () => { canvas.resize(gestureOverlay.context); fitGestureMenu(); });
  window.addEventListener("language-changed", () => { updateGestureAiControls(); fitGestureMenu(); });
  document.querySelector("#aiToggle").addEventListener("click", () => {
    presentation.open(!presentation.active());
  });
  window.addEventListener("language-changed", () => {
    cameraButton.textContent = t(camera ? "camera_stop" : "camera_button");
    refreshCameraList();
  });
  updateGestureAiControls();
  canvas.resize(gestureOverlay.context);
  canvas.fitToView();

  function changeZoom(scale, anchor) {
    if (presentation.active()) return;
    resetDrawingGestureState();
    canvas.zoomTo(scale, anchor);
  }
  document.querySelector("#zoomIn").addEventListener("click", () => changeZoom(viewport.scale * 1.2));
  document.querySelector("#zoomOut").addEventListener("click", () => changeZoom(viewport.scale / 1.2));
  document.querySelector("#zoomReset").addEventListener("click", () => changeZoom(1));
  document.querySelector("#zoomFit").addEventListener("click", () => {
    if (presentation.active()) return;
    resetDrawingGestureState();
    canvas.fitToView();
  });
  document.querySelector(".stage").addEventListener("wheel", (event) => {
    if (presentation.active()) return;
    // Preserve native scrolling inside panels and toolbars.
    if (event.target.closest(".toolbar, .ai-panel, .gesture-toolbar, .hud, .zoom-controls, .camera-preview, .gesture-guide")) return;
    event.preventDefault();
    const rect = gestureCanvas.getBoundingClientRect();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
    changeZoom(viewport.scale * Math.exp(-Math.max(-200, Math.min(200, delta)) * 0.002), {
      x: event.clientX - rect.left, y: event.clientY - rect.top,
    });
  }, { passive: false });
