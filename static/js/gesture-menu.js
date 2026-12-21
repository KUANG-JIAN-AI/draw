import { PINCH_RELEASE_RATIO, PINCH_START_RATIO } from "./constants.js";
import { normalizedDistance, isOpenPalm } from './geometry.js';

function jointCosine(a, joint, b) {
  const u = [a.x - joint.x, a.y - joint.y, (a.z || 0) - (joint.z || 0)];
  const v = [b.x - joint.x, b.y - joint.y, (b.z || 0) - (joint.z || 0)];
  const length = Math.hypot(...u) * Math.hypot(...v);
  return length > 1e-8 ? u.reduce((sum, value, i) => sum + value * v[i], 0) / length : -1;
}

function curledFingers(hand) {
  const palm = normalizedDistance(hand[0], hand[9]);
  if (palm < 0.025) return [false, false, false, false];
  return [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]].map(([base, pip, tip]) =>
    jointCosine(hand[base], hand[pip], hand[tip]) > -0.25 &&
    normalizedDistance(hand[tip], hand[0]) < normalizedDistance(hand[pip], hand[0]) - palm * 0.08);
}

export function isFist(hand) {
  const curled = curledFingers(hand);
  // Require the index and at least two other fingers. A partly occluded little
  // finger should not prevent an otherwise clear fist from being recognized.
  return curled[0] && curled.filter(Boolean).length >= 3;
}

// A wider release threshold keeps small landmark fluctuations from lifting the pen.
export function createPinchTracker() {
  let active = false;
  return {
    reset() { active = false; },
    update(hand, preserveOnRelease = false) {
      const palm = normalizedDistance(hand[0], hand[9]);
      if (palm < 0.025) { active = false; return false; }
      const ratio = normalizedDistance(hand[4], hand[8]) / palm;
      const held = ratio < (active ? PINCH_RELEASE_RATIO : PINCH_START_RATIO);
      if (held || !preserveOnRelease) active = held;
      return held;
    },
  };
}

export function createHandGestureTracker() {
  const pinch = createPinchTracker();
  const ambiguousReleaseMs = 70;
  let wasPinching = false;
  let releaseStarted = null;

  return {
    reset() {
      pinch.reset();
      wasPinching = false;
      releaseStarted = null;
    },
    update(hand, now = performance.now()) {
      const curled = curledFingers(hand);
      const fist = curled[0] && curled.filter(Boolean).length >= 3;
      const closing = !fist && curled[0] && curled.filter(Boolean).length >= 2;

      if (wasPinching || (!fist && !closing)) {
        if (pinch.update(hand, wasPinching && (fist || closing))) {
          wasPinching = true;
          releaseStarted = null;
          return { fist: false, closing: false, pinching: true, openPalm: false };
        }
        if (wasPinching && (fist || closing)) {
          releaseStarted ??= now;
          if (now - releaseStarted < ambiguousReleaseMs) {
            return { fist: false, closing: false, pinching: true, openPalm: false, pinchUncertain: true };
          }
        }
      }

      pinch.reset();
      wasPinching = false;
      releaseStarted = null;
      return { fist, closing, pinching: false, openPalm: !fist && !closing && isOpenPalm(hand) };
    },
  };
}

export function createFistLatch(holdMs = 500, releaseMs = 180) {
  let started, released, pinched, interrupted, lastFist;
  let armed = false, locked = false;
  const graceMs = 130;
  function clearHold() {
    started = interrupted = lastFist = null;
  }
  function reset() {
    clearHold();
    released = pinched = null;
    armed = locked = false;
  }
  reset();
  return {
    reset,
    update({ fist, pinching, closing = false, missing = false, now }) {
      if (!fist) {
        if (started != null) {
          interrupted ??= now;
          if (now - interrupted >= graceMs) clearHold();
        }
        if (closing || missing) {
          pinched = released = null;
          if (missing && started == null) armed = false;
        } else if (pinching) {
          released = null;
          pinched ??= now;
          if (now - pinched >= 250) armed = false;
        } else {
          pinched = null;
          released ??= now;
          if (now - released >= releaseMs) {
            armed = true;
            locked = false;
          }
        }
        return { progress: 0, triggered: false };
      }
      released = pinched = null;
      if (locked) return { progress: 0, triggered: false, locked: true };
      // Don't count ambiguous or untracked time as a held fist.
      if (interrupted != null) {
        if (now - interrupted >= graceMs) clearHold();
        else started += now - lastFist;
        interrupted = null;
      }
      if (!armed && lastFist != null && now - lastFist > 250) clearHold();
      started ??= now;
      lastFist = now;
      // A direct fist (e.g. right after drawing) needs a longer deliberate hold.
      const progress = Math.min(1, (now - started) / (armed ? holdMs : holdMs + 300));
      if (progress === 1) {
        clearHold();
        armed = false;
        locked = true;
        return { progress, triggered: true };
      }
      return { progress, triggered: false };
    },
  };
}
