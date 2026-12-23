import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.164.1/build/three.module.js';
import { VoxelWorld, BLOCK_SIZE, MICRO_VOXEL_SIZE, MICRO_VOXELS_PER_BLOCK } from './world.js';

const $ = (id) => document.getElementById(id);
const mount = $('game');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#aebdb0');
scene.fog = new THREE.Fog('#aebdb0', 48, 118);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.45));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = false;
mount.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(76, window.innerWidth / window.innerHeight, 0.05, 180);
const player = {
  x: 0, y: 0, z: 0,
  yaw: 0, pitch: 0,
  verticalVelocity: 0,
  onGround: true,
  speed: 3.4,
  posture: 0,
  torsoTurn: 0
};
const cameraPivot = new THREE.Group();
scene.add(cameraPivot);
cameraPivot.add(camera);
camera.position.set(0, 0, 0);

scene.add(new THREE.HemisphereLight(0xe3ecdf, 0x6d604b, 1.75));
const sun = new THREE.DirectionalLight(0xffedcf, 2.05);
sun.position.set(-32, 58, 22);
scene.add(sun);

const voxelWorld = new VoxelWorld(scene, 20261218);
const rayDirection = new THREE.Vector3();
const rayOrigin = new THREE.Vector3();
const lookDirection = new THREE.Vector3();
const keys = new Set();
const joystick = { x: 0, y: 0 };
let lookPointer = null;
let pointerLocked = false;
let started = false;
let paused = true;
let jumpHeld = false;
let postureInput = { x: 0, y: 0 };
let postureDisplay = 'ĐỨNG';
let toastTimeout = 0;
let lastTime = performance.now();
let lastInspectAt = 0;

const POSTURE_POINTS = [
  { value: -2, label: 'NẰM NGỬA', eye: 0.32, speed: 0.35 },
  { value: -1, label: 'NGỒI', eye: 0.78, speed: 0.65 },
  { value: 0, label: 'ĐỨNG', eye: 1.62, speed: 1.0 },
  { value: 0.6, label: 'KHOM', eye: 1.22, speed: 0.72 },
  { value: 1.3, label: 'QUỲ', eye: 0.79, speed: 0.48 },
  { value: 2, label: 'NẰM SẤP', eye: 0.34, speed: 0.24 }
];

function showToast(message) {
  const element = $('toast');
  element.textContent = message;
  element.classList.add('show');
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => element.classList.remove('show'), 2300);
}

function interpolatePosture(value) {
  for (let i = 0; i < POSTURE_POINTS.length - 1; i++) {
    const a = POSTURE_POINTS[i];
    const b = POSTURE_POINTS[i + 1];
    if (value >= a.value && value <= b.value) {
      const t = (value - a.value) / (b.value - a.value);
      return {
        eye: THREE.MathUtils.lerp(a.eye, b.eye, t),
        speed: THREE.MathUtils.lerp(a.speed, b.speed, t),
        label: t < 0.5 ? a.label : b.label
      };
    }
  }
  const point = value < POSTURE_POINTS[0].value ? POSTURE_POINTS[0] : POSTURE_POINTS[POSTURE_POINTS.length - 1];
  return { eye: point.eye, speed: point.speed, label: point.label };
}

function getBiomeTitle(biome) {
  return ({ plains: 'ĐỒNG BẰNG', forest: 'RỪNG', desert: 'SA MẠC' })[biome] || biome.toUpperCase();
}

function updateWorldAppearance() {
  const biome = voxelWorld.getBiomeAt(player.x, player.z);
  const palette = {
    plains: { sky: '#aebdb0', fog: '#aebdb0' },
    forest: { sky: '#91a89a', fog: '#91a89a' },
    desert: { sky: '#d4c09a', fog: '#d4c09a' }
  }[biome];
  scene.background.set(palette.sky);
  scene.fog.color.set(palette.fog);
  $('biome-name').textContent = getBiomeTitle(biome);
}

function updateHud() {
  $('coordinates').textContent = 'X ' + player.x.toFixed(1) + ' · Z ' + player.z.toFixed(1);
  $('seed-label').textContent = String(voxelWorld.seed);
  const stats = voxelWorld.getStats();
  $('chunk-stats').textContent = stats.loadedChunks + ' CHUNKS · ' + stats.visibleFaces.toLocaleString('vi-VN') + ' MẶT' + (stats.queuedChunks > 0 ? ' · ĐANG TẢI ' + stats.queuedChunks : ' · SẴN SÀNG');
  const posture = interpolatePosture(player.posture);
  postureDisplay = posture.label;
  const torsoAngle = Math.round(player.torsoTurn * 60);
  $('posture-label').textContent = 'TƯ THẾ · ' + postureDisplay + ' · THÂN ' + (torsoAngle > 0 ? '+' : '') + torsoAngle + '°';
}

function cameraHeight() {
  return interpolatePosture(player.posture).eye;
}

function canJump() {
  return player.posture < 0.92;
}

function doJump() {
  if (player.onGround && canJump()) {
    player.verticalVelocity = 5.1;
    player.onGround = false;
  }
}

function setCameraRotation() {
  cameraPivot.position.set(player.x, player.y, player.z);
  cameraPivot.rotation.order = 'YXZ';
  cameraPivot.rotation.y = player.yaw;
  cameraPivot.rotation.x = player.pitch;
  camera.position.set(0, cameraHeight(), 0);
  camera.rotation.set(0, 0, 0);
}

function resetWorld(seedValue) {
  let seed = Number.parseInt(String(seedValue).trim(), 10);
  if (!Number.isFinite(seed)) seed = 20261218;
  seed = Math.abs(seed) % 2147483647;
  if (seed === 0) seed = 1;

  voxelWorld.reset(seed);
  player.x = 0;
  player.z = 0;
  player.verticalVelocity = 0;
  player.posture = 0;
  player.yaw = 0;
  player.pitch = 0;
  player.y = voxelWorld.getSurfaceY(0, 0);
  player.onGround = true;
  voxelWorld.requestAround(player.x, player.z);
  updateWorldAppearance();
  updateHud();
  $('seed-input').value = String(seed);
  showToast('Đã tạo thế giới từ seed ' + seed + '.');
}

function setPaused(value) {
  paused = value;
  $('pause-panel').classList.toggle('hidden', !value);
  if (value && document.pointerLockElement) document.exitPointerLock();
  if (!value && matchMedia('(pointer:fine)').matches) {
    renderer.domElement.requestPointerLock?.();
  }
}

function getBlockDescription(type) {
  const details = {
    grass: ['Lớp mặt đất', 'Lớp bề mặt của địa hình đồng bằng hoặc rừng.'],
    soil: ['Đất', 'Lớp đất nằm dưới bề mặt. Độ ẩm và trạng thái cơ học chưa mô phỏng ở lát cắt này.'],
    sand: ['Cát', 'Vật liệu hạt rời dùng cho vùng sa mạc thử nghiệm. Mô phỏng hạt và độ ổn định chưa bật.'],
    stone: ['Đá', 'Lớp vật liệu địa chất nằm sâu hơn trong địa hình thử nghiệm.'],
    wood: ['Gỗ', 'Khối thân cây hiển thị trong cảnh thử nghiệm; hình học cây chưa phải hệ thực vật chính thức.'],
    leaf: ['Lá', 'Khối tán lá hiển thị trong cảnh thử nghiệm; chưa có sinh trưởng hoặc sinh thái.']
  };
  return details[type] || ['Chưa xác định', 'Chưa có mô tả cho vật liệu này.'];
}

function findBlockInView() {
  camera.getWorldDirection(lookDirection);
  camera.getWorldPosition(rayOrigin);
  for (let distance = 0.35; distance <= 5.0; distance += 0.08) {
    const sample = rayOrigin.clone().addScaledVector(lookDirection, distance);
    const gx = Math.floor(sample.x / BLOCK_SIZE);
    const gy = Math.floor(sample.y / BLOCK_SIZE);
    const gz = Math.floor(sample.z / BLOCK_SIZE);
    const type = voxelWorld.getBlockAt(gx, gy, gz);
    if (type) return { type, distance, gx, gy, gz };
  }
  return null;
}

function inspectWorld() {
  const hit = findBlockInView();
  if (!hit) {
    showToast('Chưa có khối vật liệu trong tầm quan sát.');
    return;
  }
  const detail = getBlockDescription(hit.type);
  $('inspect-title').textContent = detail[0];
  $('inspect-description').textContent = detail[1];
  $('inspect-state').textContent = 'Nguyên khối';
  $('inspect-panel').classList.remove('hidden');
  showToast('Đang quan sát vật liệu ở khoảng cách ' + hit.distance.toFixed(1) + ' m.');
  lastInspectAt = performance.now();
}

function applyPostureControl(dt) {
  const rate = 1.4;
  if (postureInput.y < -0.2) player.posture = Math.min(2, player.posture + rate * dt);
  if (postureInput.y > 0.2) player.posture = Math.max(-2, player.posture - rate * dt);

  if (Math.abs(postureInput.x) > 0.2) {
    player.torsoTurn = THREE.MathUtils.clamp(player.torsoTurn + postureInput.x * dt * 1.2, -1, 1);
  } else {
    player.torsoTurn = THREE.MathUtils.damp(player.torsoTurn, 0, 2.8, dt);
  }
}

function desktopPosture() {
  if (keys.has('KeyC')) {
    keys.delete('KeyC');
    player.posture = player.posture < 0.5 ? 1.0 : 0;
  }
  if (keys.has('KeyV')) {
    keys.delete('KeyV');
    player.posture = player.posture > -0.5 ? -1.0 : 0;
  }
}

function updateMovement(dt) {
  applyPostureControl(dt);
  desktopPosture();

  let forward = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - joystick.y;
  let side = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + joystick.x;
  const magnitude = Math.hypot(forward, side);
  if (magnitude > 1) { forward /= magnitude; side /= magnitude; }

  const posture = interpolatePosture(player.posture);
  const running = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const speed = posture.speed * (running && player.posture < 0.65 ? 1.45 : 1) * player.speed;
  const dx = (-Math.sin(player.yaw) * forward + Math.cos(player.yaw) * side) * speed * dt;
  const dz = (-Math.cos(player.yaw) * forward - Math.sin(player.yaw) * side) * speed * dt;
  player.x += dx;
  player.z += dz;

  const ground = voxelWorld.getSurfaceY(player.x, player.z);
  player.verticalVelocity -= 14.5 * dt;
  player.y += player.verticalVelocity * dt;

  if (player.y <= ground) {
    player.y = ground;
    player.verticalVelocity = 0;
    player.onGround = true;
  } else {
    player.onGround = false;
  }

  if (jumpHeld && player.onGround) doJump();

  voxelWorld.requestAround(player.x, player.z);
  setCameraRotation();
  updateWorldAppearance();
}

function handleLook(dx, dy, sensitivity) {
  player.yaw -= dx * sensitivity;
  player.pitch = THREE.MathUtils.clamp(player.pitch - dy * sensitivity, -1.34, 1.34);
}

function onPointerLockChange() {
  pointerLocked = document.pointerLockElement === renderer.domElement;
}
document.addEventListener('pointerlockchange', onPointerLockChange);

renderer.domElement.addEventListener('click', () => {
  if (started && !paused && matchMedia('(pointer:fine)').matches && !pointerLocked) {
    renderer.domElement.requestPointerLock?.();
  }
});

document.addEventListener('mousemove', (event) => {
  if (pointerLocked && !paused) handleLook(event.movementX, event.movementY, 0.0021);
});

document.addEventListener('keydown', (event) => {
  if (event.code === 'Escape') {
    if (started) setPaused(true);
    return;
  }
  if (event.code === 'Space' && started && !paused && !event.repeat) {
    event.preventDefault();
    doJump();
  }
  keys.add(event.code);
  if (event.code === 'KeyE' && started && !paused) inspectWorld();
});
document.addEventListener('keyup', (event) => keys.delete(event.code));

const moveStick = $('move-stick');
const moveKnob = $('move-knob');
let movePointer = null;

function updateStick(event) {
  const rect = moveStick.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const dx = event.clientX - centerX;
  const dy = event.clientY - centerY;
  const length = Math.hypot(dx, dy);
  const radius = rect.width * 0.30;
  const ratio = Math.min(1, radius / Math.max(1, length));
  joystick.x = dx * ratio / radius;
  joystick.y = dy * ratio / radius;
  moveKnob.style.transform = 'translate(' + (joystick.x * radius) + 'px,' + (joystick.y * radius) + 'px)';
}

moveStick.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  movePointer = event.pointerId;
  moveStick.setPointerCapture(event.pointerId);
  updateStick(event);
});
moveStick.addEventListener('pointermove', (event) => {
  if (event.pointerId === movePointer) updateStick(event);
});
function resetStick(event) {
  if (event && event.pointerId !== movePointer) return;
  movePointer = null;
  joystick.x = 0;
  joystick.y = 0;
  moveKnob.style.transform = 'translate(0,0)';
}
moveStick.addEventListener('pointerup', resetStick);
moveStick.addEventListener('pointercancel', resetStick);

const lookZone = $('look-zone');
lookZone.addEventListener('pointerdown', (event) => {
  if (!started || paused) return;
  if (event.pointerType === 'mouse') return;
  lookPointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  lookZone.setPointerCapture(event.pointerId);
});
lookZone.addEventListener('pointermove', (event) => {
  if (!lookPointer || event.pointerId !== lookPointer.id) return;
  const dx = event.clientX - lookPointer.x;
  const dy = event.clientY - lookPointer.y;
  handleLook(dx, dy, 0.0048);
  lookPointer.x = event.clientX;
  lookPointer.y = event.clientY;
});
function endLook(event) {
  if (lookPointer && (!event || event.pointerId === lookPointer.id)) lookPointer = null;
}
lookZone.addEventListener('pointerup', endLook);
lookZone.addEventListener('pointercancel', endLook);

document.querySelectorAll('.posture-direction').forEach((button) => {
  const direction = button.dataset.posture;
  const start = (event) => {
    event.preventDefault();
    button.classList.add('active');
    if (direction === 'up') postureInput.y = -1;
    if (direction === 'down') postureInput.y = 1;
    if (direction === 'left') postureInput.x = -1;
    if (direction === 'right') postureInput.x = 1;
  };
  const stop = () => {
    button.classList.remove('active');
    if (direction === 'up' || direction === 'down') postureInput.y = 0;
    if (direction === 'left' || direction === 'right') postureInput.x = 0;
  };
  button.addEventListener('pointerdown', start);
  button.addEventListener('pointerup', stop);
  button.addEventListener('pointerleave', stop);
  button.addEventListener('pointercancel', stop);
});

const jumpButton = $('jump-hold');
jumpButton.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  jumpHeld = true;
  jumpButton.classList.add('active');
  if (!canJump()) showToast('Tư thế hiện tại không thể nhảy.');
});
function stopJump() {
  jumpHeld = false;
  jumpButton.classList.remove('active');
}
jumpButton.addEventListener('pointerup', stopJump);
jumpButton.addEventListener('pointerleave', stopJump);
jumpButton.addEventListener('pointercancel', stopJump);

$('start-button').addEventListener('click', () => {
  if (!started) {
    resetWorld($('seed-input').value);
    started = true;
  }
  setPaused(false);
});
$('generate-button').addEventListener('click', () => {
  resetWorld($('seed-input').value);
  started = true;
  setPaused(false);
  showToast('Thế giới đã được tạo. Đang tải các vùng xung quanh...');
});
$('pause-button').addEventListener('click', () => {
  if (started) setPaused(true);
});
$('inspect-button').addEventListener('click', () => {
  if (started && !paused) inspectWorld();
});
$('mobile-inspect').addEventListener('click', () => {
  if (started && !paused) inspectWorld();
});
$('close-inspect').addEventListener('click', () => $('inspect-panel').classList.add('hidden'));

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastTime) / 1000, 0.04);
  lastTime = now;

  if (!paused && started) {
    updateMovement(dt);
    voxelWorld.processQueue(matchMedia('(pointer:coarse)').matches ? 1 : 2);
    updateHud();
  } else if (!paused) {
    voxelWorld.processQueue(2);
    setCameraRotation();
  }

  renderer.render(scene, camera);
  if (now - lastInspectAt > 3000 && !$('inspect-panel').classList.contains('hidden')) {
    $('inspect-panel').classList.add('hidden');
  }
}
requestAnimationFrame(animate);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.45));
  renderer.setSize(window.innerWidth, window.innerHeight);
});

resetWorld(20261218);
setCameraRotation();
updateHud();
showToast('Seed 20261218 · Thế giới thử nghiệm đã sẵn sàng.');
