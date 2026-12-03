// Camera source: lets the user pick which camera feeds hand tracking
// (for example an iPhone through macOS Continuity Camera) instead of the
// browser's default webcam.

export const CAMERA_STORAGE_KEY = "cameraDeviceId";

// Labels macOS gives an iPhone/iPad used as a Continuity Camera, in any UI language.
const PHONE_CAMERA_PATTERN = /iphone|ipad|continuity|连续互通|連係カメラ/i;
// Virtual cameras pass a desktop window through and can't see hands.
const VIRTUAL_CAMERA_PATTERN = /desk view|桌上视角|デスクビュー|virtual camera/i;

export function isPhoneCamera(device) {
  return PHONE_CAMERA_PATTERN.test(device?.label || "")
    && !VIRTUAL_CAMERA_PATTERN.test(device?.label || "");
}

/**
 * Choose which camera to open: the one the user picked last time if it is
 * still connected, otherwise a phone camera if one is present, otherwise
 * the browser default ("").
 */
export function pickCameraId(devices, savedId) {
  const cameras = devices.filter(device => device.kind === "videoinput");
  if (savedId && cameras.some(device => device.deviceId === savedId)) return savedId;
  return cameras.find(isPhoneCamera)?.deviceId || "";
}

/** Scale a frame down so its width is at most maxWidth, keeping its aspect. */
export function fitProcessingSize(width, height, maxWidth) {
  if (!width || !height || width <= maxWidth) return { width, height };
  return { width: maxWidth, height: Math.round(height * maxWidth / width) };
}

export function readSavedCameraId(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(CAMERA_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function saveCameraId(deviceId, storage = globalThis.localStorage) {
  try {
    if (deviceId) storage?.setItem(CAMERA_STORAGE_KEY, deviceId);
    else storage?.removeItem(CAMERA_STORAGE_KEY);
  } catch {
    // Storage may be disabled; the choice still applies to this page.
  }
}

/**
 * Opens a camera stream into `video` and calls `onFrame(image)` once per
 * new video frame. The preview keeps the camera's full resolution; frames
 * sent to `onFrame` are scaled down to `maxProcessWidth` so a 1080p phone
 * camera doesn't slow down hand tracking.
 */
export function createCameraSource({
  video,
  onFrame,
  maxProcessWidth = 1280,
  idealWidth = 1920,
  idealHeight = 1080,
  mediaDevices = navigator.mediaDevices,
}) {
  let stream = null;
  let running = false;
  let loopToken = 0;
  const frameCanvas = document.createElement("canvas");
  const frameContext = frameCanvas.getContext("2d");

  function nextFrame(callback) {
    if (typeof video.requestVideoFrameCallback === "function") {
      video.requestVideoFrameCallback(callback);
    } else {
      requestAnimationFrame(callback);
    }
  }

  function frameImage() {
    const { width, height } = fitProcessingSize(video.videoWidth, video.videoHeight, maxProcessWidth);
    if (width === video.videoWidth) return video;
    if (frameCanvas.width !== width || frameCanvas.height !== height) {
      frameCanvas.width = width;
      frameCanvas.height = height;
    }
    frameContext.drawImage(video, 0, 0, width, height);
    return frameCanvas;
  }

  function startLoop() {
    const token = ++loopToken;
    const tick = async () => {
      if (!running || token !== loopToken) return;
      if (video.readyState >= 2 && video.videoWidth) {
        try {
          await onFrame(frameImage());
        } catch (error) {
          console.error(error);
        }
      }
      if (running && token === loopToken) nextFrame(tick);
    };
    nextFrame(tick);
  }

  function stopTracks() {
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    video.srcObject = null;
  }

  async function start(deviceId = "") {
    stop();
    const constraints = {
      audio: false,
      video: {
        width: { ideal: idealWidth },
        height: { ideal: idealHeight },
        frameRate: { ideal: 30 },
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      },
    };
    stream = await mediaDevices.getUserMedia(constraints);
    video.srcObject = stream;
    await video.play();
    running = true;
    startLoop();
    return activeDeviceId();
  }

  function stop() {
    running = false;
    loopToken += 1;
    stopTracks();
  }

  function activeDeviceId() {
    return stream?.getVideoTracks()[0]?.getSettings?.().deviceId || "";
  }

  function activeResolution() {
    const settings = stream?.getVideoTracks()[0]?.getSettings?.() || {};
    return settings.width && settings.height ? `${settings.width}×${settings.height}` : "";
  }

  async function listCameras() {
    const devices = await mediaDevices.enumerateDevices();
    return devices.filter(device => device.kind === "videoinput");
  }

  return {
    start,
    stop,
    listCameras,
    activeDeviceId,
    activeResolution,
    get running() {
      return running;
    },
  };
}
