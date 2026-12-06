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
  // Off-screen option state powers the toolbar's cycle buttons.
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
  const aiPromptInput = null;
  const aiResultImage = document.querySelector("#aiResultImage");
  const aiResultWrap = document.querySelector(".ai-result-wrap");
  const aiResultLoading = document.querySelector("#aiResultLoading");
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
    document.querySelector("#gestureMenuToggle").setAttribute("aria-expanded", String(open));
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
    const action = tool.dataset.gestureAction;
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
  const actionHistory = [];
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
    if (roomController.isJoining()) return;
    const room = roomController.getCurrentRoom();
    if (room) socket.emit("clear_canvas", { room });
    else {
      actionHistory.push({ type: "clear" });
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

  function undoDrawing() {
    if (roomController.isJoining()) return;
    const room = roomController.getCurrentRoom();
    if (room) socket.emit("undo", { room });
    else {
      const last = actionHistory.at(-1);
      if (last?.type === "clear") actionHistory.pop();
      else if (last) {
        for (let i = actionHistory.length - 1; i >= 0; i--) {
          if (actionHistory[i].strokeId === last.strokeId) actionHistory.splice(i, 1);
        }
      }
      canvas.redrawHistory();
    }
    resetDrawingGestureState();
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
  roomController.bindEvents();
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
      canvas.replaceStroke(action);
    }
  }

  function resetDrawingGestureState() {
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
    const tool = element?.closest?.(".gesture-tool");
    return menuOpen && tool && gestureMenu.contains(tool) && !tool.disabled ? tool : null;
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
    const action = { type: "fill", from: normalizePoint(point), color, strokeId: crypto.randomUUID(), room: roomController.getCurrentRoom() };
    actionHistory.push(action);
    canvas.applyAction(action);
    if (action.room) socket.emit("fill", action);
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
    if (action === "undo") {
      undoDrawing();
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

  function handleHandsResult(results) {
    const setTrackingStatus = (text, state) => setStatus(text, state, true);
    const detectedHands = results.multiHandLandmarks || [];
    const rect = gestureCanvas.getBoundingClientRect();
    const now = performance.now();
    const { primary: landmarks, zooming, span, midpoint } = handSelection.update(
      detectedHands, rect, now, !menuOpen && !requirePinchRelease,
    );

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
    if (twoHandZoom) resetDrawingGestureState();
    twoHandZoom = null;

    if (!landmarks) {
      fistLatch.reset();
      handGestureTracker.reset();
      fistProgress.hidden = true;
      resetDrawingGestureState();
      setHoveredGestureTool(null);
      gestureOverlay.draw(null, null, null);
      if (!menuOpen) setTrackingStatus("put_hand", "ready");
      return;
    }

    const indexTip = landmarks[8];
    const indexPoint = landmarkToPoint(indexTip, rect);
    let worldPoint = screenToWorld(indexPoint, viewport);
    const { fist, closing, pinching: isPinching, openPalm, pinchUncertain } =
      handGestureTracker.update(landmarks, now);
    if (!isPinching) finishStroke();
    const fistState = fistLatch.update({ fist, closing, pinching: isPinching, now });
    if (fistState.triggered) setMenuOpen(!menuOpen);
    fistProgress.hidden = fistState.progress === 0 || fistState.triggered;
    fistProgress.textContent = `${t(menuOpen ? "menu_closing" : "menu_opening")} ${Math.round(fistState.progress * 100)}%`;
    if (menuOpen) {
      resetDrawingGestureState();
      const menuTool = !fist && !closing && !isPinching ? findGestureToolAt(indexPoint) : null;
      setHoveredGestureTool(menuTool);
      gestureOverlay.draw(landmarks, indexPoint, { tool: menuTool, isFist: fist });
      if (menuTool) updateHoldProgress();
      return;
    }
    if (fist || closing || requirePinchRelease) {
      resetDrawingGestureState();
      if (!fist && !closing && !isPinching) requirePinchRelease = false;
      gestureOverlay.draw(landmarks, indexPoint, { isFist: fist });
      if (fist && !fistState.triggered) setTrackingStatus(fistState.progress > 0 ? "menu_fist_hold" : "menu_fist_release", "ready");
      return;
    }
    // Keep the last good sample while a curled-hand release is being confirmed.
    if (pinchUncertain) return;

    const wantsToDraw = isPinching && !openPalm;
    const nearCameraEdge = wantsToDraw && !hasStableDrawingLandmarks(landmarks);
    const canDraw = wantsToDraw && !nearCameraEdge;
    const isPanning = openPalm;
    const tool = isPinching && !openPalm ? null : findGestureToolAt(indexPoint);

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
        const setting = Number(document.querySelector("#smoothingLevel").value);
        const alpha = setting === 0 ? 1 : 1 - Math.pow(1 - setting, Math.min(50, now - lastSampleTime) / 33.33);
        filteredPoint.x += (precisionPoint.x - filteredPoint.x) * alpha;
        filteredPoint.y += (precisionPoint.y - filteredPoint.y) * alpha;
      }
      rawStrokePoint = raw;
      lastSampleTime = now;
      worldPoint = { ...filteredPoint };
    } else {
      filteredPoint = rawStrokePoint = precisionPoint = null;
    }
    const pointerPoint = canDraw && !filling ? { x: worldPoint.x * viewport.scale + viewport.x, y: worldPoint.y * viewport.scale + viewport.y } : indexPoint;
    setHoveredGestureTool(tool);
    gestureOverlay.draw(landmarks, pointerPoint, {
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

    if (aiGenerating) {
      stroke = null;
      lastPoint = null;
      pinchWasDown = isPinching;
      setTrackingStatus("ai_generating", "ready");
      return;
    }

    const outsidePaper = canDraw && !isInsideWorld(worldPoint);
    if (canDraw && !roomController.isJoining() && !outsidePaper) {
      if (filling) {
        if (!pinchWasDown) fillAt(worldPoint);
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
          firstAction: null,
          eligible: !erasing,
        };
      } else if (lastPoint && distance(lastPoint, worldPoint) < 80 / viewport.scale) {
        const action = {
          type: "draw_line",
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
        if (stroke.eligible) stroke.points.push(worldPoint);
        canvas.drawLine(lastPoint, worldPoint, action);
        actionHistory.push(action);
        if (action.room) socket.emit("draw_line", action);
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
    onFrame: (image) => hands?.send({ image }),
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
  }

  async function stopCamera() {
    cameraSource.stop();
    await hands?.close();
    camera = null;
    hands = null;
    resetCameraGestureState();
    document.body.classList.remove("camera-active");
    cameraButton.textContent = t("camera_button");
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
      setStatus("camera_ready", "ready");
    } catch (error) {
      cameraSource.stop();
      await hands?.close();
      camera = null;
      hands = null;
      console.error(error);
      cameraButton.textContent = t("camera_button");
      setStatus("camera_error", "error");
    } finally {
      cameraButton.disabled = false;
      if (cameraSelect) cameraSelect.disabled = false;
      await refreshCameraList();
    }
  }

  async function switchCamera(deviceId) {
    saveCameraId(deviceId);
    if (!camera) return;
    cameraSelect.disabled = true;
    resetCameraGestureState();
    try {
      await openCamera(deviceId);
      setStatus("camera_switched", "ready");
    } catch (error) {
      console.error(error);
      await stopCamera();
      setStatus("camera_error", "error");
    } finally {
      cameraSelect.disabled = false;
      await refreshCameraList();
    }
  }

  const aiImageController = createAiImageController({
    elements: {
      generateButton,
      panelGenerateButton: aiGenerateButton,
      downloadButton: aiDownloadButton,
      styleSelect: aiStyleSelect,
      sizeSelect: aiSizeSelect,
      modelSelect: aiModelSelect,
      promptInput: aiPromptInput,
      resultImage: aiResultImage,
      originalImage: document.querySelector("#aiOriginalImage"),
    },
    hasDrawing: () => {
      const clearedAt = actionHistory.findLastIndex(action => action.type === "clear");
      return actionHistory.slice(clearedAt + 1).some(action => ["draw_line", "fill"].includes(action.type));
    },
    getDrawingDataUrl: canvas.getFlattenedDataUrl,
    setStatus,
    setAiStatus,
    setGenerating: (isGenerating) => {
      aiGenerating = isGenerating;
      if (isGenerating) {
        document.querySelector(".ai-panel").hidden = false;
        document.querySelector("#aiToggle").setAttribute("aria-expanded", "true");
      }
      aiResultWrap?.classList.toggle("is-loading", isGenerating);
      aiResultLoading?.setAttribute("aria-hidden", String(!isGenerating));
      if (isGenerating) {
        lastPoint = null;
        pinchWasDown = false;
      }
      updateGestureAiControls();
    },
  });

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
  document.querySelector("#gestureMenuToggle").addEventListener("click", () => setMenuOpen(!menuOpen));
  const gestureGuideToggle = document.querySelector("#gestureGuideToggle");
  const gestureGuideContent = document.querySelector("#gestureGuideContent");
  const narrowGuideViewport = window.matchMedia("(max-width: 860px)");
  const gestureGuideStorageKey = "gesture-guide-expanded";
  let gestureGuidePreference;
  try {
    const saved = localStorage.getItem(gestureGuideStorageKey);
    if (saved === "true" || saved === "false") gestureGuidePreference = saved === "true";
  } catch {
    // The guide still works when browser storage is disabled.
  }

  function updateGestureGuide() {
    const expanded = gestureGuidePreference ?? !narrowGuideViewport.matches;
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
  narrowGuideViewport.addEventListener("change", updateGestureGuide);
  updateGestureGuide();

  gestureMenu.querySelectorAll(".gesture-tool").forEach(b => b.addEventListener("click", () => selectMenuTool(b)));
  const toolbarDisclosures = document.querySelectorAll(".toolbar-disclosure");
  document.addEventListener("click", (event) => {
    for (const disclosure of toolbarDisclosures) {
      if (!disclosure.contains(event.target)) disclosure.open = false;
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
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
  cameraButton.addEventListener("click", startCamera);
  cameraSelect?.addEventListener("change", () => switchCamera(cameraSelect.value));
  navigator.mediaDevices?.addEventListener?.("devicechange", () => refreshCameraList());
  refreshCameraList();
  eraserButton.addEventListener("click", toggleEraser);
  undoButton.addEventListener("click", undoDrawing);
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
    const panel = document.querySelector(".ai-panel");
    panel.hidden = !panel.hidden;
    document.querySelector("#aiToggle").setAttribute("aria-expanded", String(!panel.hidden));
  });
  window.addEventListener("language-changed", () => {
    cameraButton.textContent = t(camera ? "camera_stop" : "camera_button");
    refreshCameraList();
  });
  updateGestureAiControls();
  canvas.resize(gestureOverlay.context);
  canvas.fitToView();

  function changeZoom(scale, anchor) {
    resetDrawingGestureState();
    canvas.zoomTo(scale, anchor);
  }
  document.querySelector("#zoomIn").addEventListener("click", () => changeZoom(viewport.scale * 1.2));
  document.querySelector("#zoomOut").addEventListener("click", () => changeZoom(viewport.scale / 1.2));
  document.querySelector("#zoomReset").addEventListener("click", () => changeZoom(1));
  document.querySelector("#zoomFit").addEventListener("click", () => {
    resetDrawingGestureState();
    canvas.fitToView();
  });
  document.querySelector(".stage").addEventListener("wheel", (event) => {
    // Preserve native scrolling inside panels and toolbars.
    if (event.target.closest(".toolbar, .ai-panel, .gesture-toolbar, .hud, .zoom-controls, .camera-preview, .gesture-guide")) return;
    event.preventDefault();
    const rect = gestureCanvas.getBoundingClientRect();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
    changeZoom(viewport.scale * Math.exp(-Math.max(-200, Math.min(200, delta)) * 0.002), {
      x: event.clientX - rect.left, y: event.clientY - rect.top,
    });
  }, { passive: false });
