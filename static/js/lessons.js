import { createHandGestureTracker } from "./gesture-menu.js";

export function createPractice() {
  let start, origin, last, moved;
  function reset() { start = origin = last = null; moved = false; }
  reset();
  return {
    reset,
    update(step, poses, tips, now) {
      if (last != null && now - last > 250) reset();
      last = now;
      const single = poses.length === 1 && poses[0];
      const valid = [single?.pinching, single?.openPalm,
        poses.length === 2 && poses.every(p => p.pinching), single?.fist][step];
      if (step === 0 && moved && single && !single.pinching && !single.fist && !single.closing) return 1;
      if (!valid || poses.some(p => p.pinchUncertain)) { reset(); return 0; }
      start ??= now;
      if (step === 3) return Math.min(1, (now - start) / 500);
      const span = step === 2 ? Math.hypot(tips[0].x - tips[1].x, tips[0].y - tips[1].y) : 0;
      origin ??= { ...tips[0], span };
      const distance = step === 2 ? Math.abs(span - origin.span)
        : Math.hypot(tips[0].x - origin.x, tips[0].y - origin.y);
      const progress = Math.min(1, distance / .1, (now - start) / 150);
      moved ||= progress === 1;
      return step === 0 ? (moved ? .9 : .9 * progress) : progress;
    },
  };
}

export function createLessons({ t, video, cameraButton }) {
  const id = key => document.getElementById(key);
  const dialog = id("lesson"), preview = dialog.querySelector("video");
  const trackers = [createHandGestureTracker(), createHandGestureTracker()];
  const steps = ["draw", "pan", "zoom", "tools"];
  const practice = createPractice();
  let step = 0, done, error;
  function sync() {
    if (!dialog.open) return;
    if (preview.srcObject !== video.srcObject) preview.srcObject = video.srcObject;
    id("lessonCamera").disabled = cameraButton.disabled;
    id("lessonCamera").textContent = cameraButton.textContent;
    id("lessonStatus").textContent = t(done ? "success" : error ? "lab_error" : video.srcObject ? "practice" : "camera_practice");
    id("lessonNext").textContent = t(step === 3 ? "done_step" : done ? "next_step" : "skip_step");
  }
  function go(n) {
    step = n;
    done = false;
    trackers.forEach(tracker => tracker.reset());
    practice.reset();
    id("lessonProgress").value = 0;
    id("lessonIcon").textContent = ["🤏", "✋", "🤏 ↔ 🤏", "👊"][step];
    id("lessonStep").textContent = (step + 1) + " / 4  ·  " + t("guide_" + steps[step]);
    id("lessonHint").textContent = t("try_" + (step === 3 ? "fist" : steps[step]));
    id("lessonPrev").disabled = !step;
    sync();
  }
  id("lessonPrev").onclick = () => go(step - 1);
  id("lessonNext").onclick = () => step === 3 ? dialog.close() : go(step + 1);
  id("lessonCamera").onclick = () => {
    error = false;
    cameraButton.click();
    sync();
  };
  dialog.addEventListener("close", () => { preview.srcObject = null; });
  return {
    open() { dialog.showModal(); error = false; go(0); },
    cameraState(failed) { error = failed; sync(); },
    update(hands, now) {
      if (done) return;
      if (preview.srcObject !== video.srcObject) sync();
      const poses = hands.map((h,i) => trackers[i].update(h, now));
      const progress = practice.update(step, poses, hands.map(h => h[8]), now);
      id("lessonProgress").value = progress;
      if (progress === 1) { done = true; sync(); }
    },
  };
}
