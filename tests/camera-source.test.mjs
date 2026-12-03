import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitProcessingSize, isPhoneCamera, pickCameraId, readSavedCameraId, saveCameraId } from '../static/js/camera-source.js';

const cam = (deviceId, label) => ({ kind: 'videoinput', deviceId, label });
const builtIn = cam('mac', 'FaceTime HD Camera');
const iphone = cam('phone', '文龙的iPhone 相机');
const deskView = cam('desk', 'iPhone Desk View Camera');
const mic = { kind: 'audioinput', deviceId: 'mic', label: 'iPhone Microphone' };

test('recognises Continuity Camera but not Desk View', () => {
  assert.equal(isPhoneCamera(iphone), true);
  assert.equal(isPhoneCamera(cam('x', '連係カメラ')), true);
  assert.equal(isPhoneCamera(deskView), false);
  assert.equal(isPhoneCamera(builtIn), false);
});

test('prefers the remembered camera when still connected', () => {
  assert.equal(pickCameraId([builtIn, iphone], 'mac'), 'mac');
});

test('falls back to the iPhone, then to the browser default', () => {
  assert.equal(pickCameraId([mic, builtIn, deskView, iphone], 'gone'), 'phone');
  assert.equal(pickCameraId([builtIn], ''), '');
});

test('scales frames down for hand tracking', () => {
  assert.deepEqual(fitProcessingSize(1920, 1080, 1280), { width: 1280, height: 720 });
  assert.deepEqual(fitProcessingSize(1280, 720, 1280), { width: 1280, height: 720 });
});

test('remembers the chosen camera and tolerates broken storage', () => {
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  saveCameraId('phone', storage);
  assert.equal(readSavedCameraId(storage), 'phone');
  saveCameraId('', storage);
  assert.equal(readSavedCameraId(storage), '');
  const broken = { getItem() { throw new Error('denied'); } };
  assert.equal(readSavedCameraId(broken), '');
});
