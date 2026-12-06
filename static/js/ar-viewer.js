import { createCanvasController } from "./canvas.js";
import { createRoomController } from "./socket-room.js";
import { WORLD_HEIGHT, WORLD_WIDTH } from "./constants.js";

const params = new URLSearchParams(location.search);
const room = params.get("room")?.trim();
const japanese = params.get("lang") === "ja";
const message = (zh, ja) => japanese ? ja : zh;
const drawingCanvas = document.querySelector("#roomCanvas");
const roomStatus = document.querySelector("#roomStatus");
const arStatus = document.querySelector("#arStatus");
const enter = document.querySelector("#enterAr");
const exit = document.querySelector("#exitAr");
const overlay = document.querySelector("#arOverlay");
const hint = document.querySelector("#placementHint");
document.documentElement.lang = japanese ? "ja" : "zh-CN";
document.title = message("手机 AR 查看", "スマホで AR 表示");
document.querySelector("#viewerTitle").textContent = document.title;
drawingCanvas.setAttribute("aria-label", message("实时画布", "ライブキャンバス"));
enter.textContent = message("进入 AR", "AR を開始");
exit.textContent = message("退出 AR", "AR を終了");

let textureDirty = true;
function connectRoom() {
  if (!room || room.length > 80) {
    roomStatus.textContent = message("请从电脑画板复制房间查看链接。", "PC の画板からルームの閲覧リンクをコピーしてください。");
    return false;
  }
  if (!window.io) {
    roomStatus.textContent = message("无法加载房间连接，请刷新重试。", "接続機能を読み込めません。再読み込みしてください。");
    return false;
  }

  const actionHistory = [];
  const canvas = createCanvasController({
    drawingCanvas,
    actionHistory,
    getBrushStyle: () => ({ color: "#111827", size: 8, erasing: false }),
  });
  const liveCanvas = {};
  for (const method of ["applyAction", "redrawHistory", "replaceStroke"]) {
    liveCanvas[method] = (...args) => {
      canvas[method](...args);
      textureDirty = true;
    };
  }
  const labels = {
    room_joined: message("正在查看房间", "閲覧中のルーム"),
    room_disconnected: message("连接中断或尚未建立，正在重试…", "接続を再試行しています…"),
    room_error: message("无法加入房间。", "ルームに参加できません。"),
    history_limit: message("已达到房间笔迹上限。", "ルームの描画履歴が上限に達しました。"),
  };
  roomStatus.textContent = message("正在连接绘画房间…", "ルームに接続しています…");
  const socket = window.io({ autoConnect: false, transports: ["websocket"] });
  const controller = createRoomController({
    socket, actionHistory, canvas: liveCanvas,
    setStatus: (text) => { roomStatus.textContent = text; },
    t: (key) => labels[key],
  });
  controller.bindEvents();
  controller.selectRoom(room, message("手机查看", "スマホ閲覧"));
  socket.connect();
  return true;
}

const deviceHelp = message(
  "请用支持 ARCore 的 Android 手机打开 Chrome，并安装或更新 Google Play AR 服务。仍可在此查看二维画布。",
  "ARCore 対応の Android 端末で Chrome を開き、Google Play 開発者サービス（AR）を更新してください。ここでは 2D 表示を利用できます。",
);
const scanHint = message("缓慢移动手机，扫描一面有纹理的墙。", "スマホをゆっくり動かして、模様のある壁を検出します。");
const tapHint = message("点按屏幕，把画布放在预览位置。", "画面をタップして、プレビューの位置に画板を置きます。");
const placedHint = message("画布已放置。移动手机可从不同角度查看。", "画板を配置しました。スマホを動かして別の角度から見られます。");

async function prepareAr() {
  if (!isSecureContext) {
    arStatus.textContent = message("AR 需要从手机打开受信任的 HTTPS 链接。", "AR にはスマホで信頼できる HTTPS リンクを開く必要があります。");
    return;
  }
  let THREE;
  try {
    if (!await navigator.xr?.isSessionSupported("immersive-ar")) {
      arStatus.textContent = deviceHelp;
      return;
    }
    THREE = await import("https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js");
  } catch {
    arStatus.textContent = deviceHelp;
    return;
  }

  enter.disabled = false;
  enter.addEventListener("click", async () => {
    enter.disabled = true;
    arStatus.textContent = "";
    let session;
    try {
      session = await navigator.xr.requestSession("immersive-ar", {
        requiredFeatures: ["hit-test"],
        optionalFeatures: ["dom-overlay"],
        domOverlay: { root: overlay },
      });
      await showBoard(THREE, session);
    } catch {
      if (session) await session.end().catch(() => {});
      arStatus.textContent = message("无法启动 AR。请检查相机权限并重试。", "AR を開始できません。カメラの許可を確認して再試行してください。") + " " + deviceHelp;
    } finally {
      enter.disabled = false;
    }
  });
}

function showBoard(THREE, session) {
  return new Promise((resolve, reject) => {
    let renderer, hitSource, referenceSpace, texture, geometry, material;
    let ended = false;
    let place = false;
    let placed = false;
    const select = () => { if (!placed) place = true; };
    const stop = () => { session.end().catch(() => {}); };
    const onExitPointer = (event) => event.preventDefault();
    function cleanup() {
      ended = true;
      renderer?.setAnimationLoop(null);
      hitSource?.cancel();
      referenceSpace?.removeEventListener("reset", stop);
      texture?.dispose();
      geometry?.dispose();
      material?.dispose();
      renderer?.dispose();
      session.removeEventListener("select", select);
      exit.removeEventListener("click", stop);
      exit.removeEventListener("beforexrselect", onExitPointer);
      overlay.hidden = true;
    }
    session.addEventListener("end", () => {
      cleanup();
      resolve();
    }, { once: true });

    async function start() {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      renderer.xr.enabled = true;
      renderer.xr.setReferenceSpaceType("local");
      await renderer.xr.setSession(session);
      if (ended) return;
      hitSource = await session.requestHitTestSource({
        space: await session.requestReferenceSpace("viewer"),
        entityTypes: ["plane"],
      });
      if (ended) {
        hitSource.cancel();
        return;
      }
      referenceSpace = renderer.xr.getReferenceSpace();
      referenceSpace.addEventListener("reset", stop);
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera();
      const pixels = document.createElement("canvas");
      pixels.width = WORLD_WIDTH;
      pixels.height = WORLD_HEIGHT;
      const ctx = pixels.getContext("2d");
      texture = new THREE.CanvasTexture(pixels);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      textureDirty = true;

      geometry = new THREE.PlaneGeometry(1, WORLD_HEIGHT / WORLD_WIDTH);
      material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, transparent: true, opacity: 0.65 });
      const board = new THREE.Mesh(geometry, material);
      board.visible = false;
      scene.add(board);
      const up = new THREE.Vector3(0, 1, 0);
      const normal = new THREE.Vector3();
      const eye = new THREE.Vector3();
      const rotation = new THREE.Quaternion();
      session.addEventListener("select", select);
      exit.addEventListener("click", stop);
      exit.addEventListener("beforexrselect", onExitPointer);
      hint.textContent = scanHint;
      overlay.hidden = !session.domOverlayState;

      renderer.setAnimationLoop((_, frame) => {
        if (!frame) return;
        if (!placed) {
          const viewer = frame.getViewerPose(referenceSpace);
          board.visible = false;
          if (viewer) {
            eye.copy(viewer.transform.position);
            for (const hit of frame.getHitTestResults(hitSource)) {
              const pose = hit.getPose(referenceSpace);
              if (!pose) continue;
              normal.copy(up).applyQuaternion(rotation.copy(pose.transform.orientation));
              if (Math.abs(normal.y) > 0.3) continue;
              board.position.copy(pose.transform.position);
              eye.sub(board.position);
              if (normal.dot(eye) < 0) normal.negate();
              board.position.addScaledVector(normal, 0.01);
              board.quaternion.setFromAxisAngle(up, Math.atan2(normal.x, normal.z));
              board.visible = true;
              if (place) {
                placed = true;
                material.opacity = 1;
              }
              break;
            }
          }
          place = false;
          const nextHint = placed ? placedHint : board.visible ? tapHint : scanHint;
          if (hint.textContent !== nextHint) hint.textContent = nextHint;
        }
        if (board.visible && textureDirty) {
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
          ctx.drawImage(drawingCanvas, 0, 0);
          texture.needsUpdate = true;
          textureDirty = false;
        }
        renderer.render(scene, camera);
      });
    }
    start().catch(reject);
  });
}

if (connectRoom()) prepareAr();
