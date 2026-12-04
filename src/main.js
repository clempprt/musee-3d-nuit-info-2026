import { entrance, locationAt, roomEntrance, rooms } from './gallery.js';
import { setupPlan } from './plan.js';
import { createScene, inspectRay, intersectsPlayer } from './scene.js';
import { cameraView, createRenderer, viewRay } from './renderer.js';
import { textureMarbre } from './marbre.js';
import { createHud } from './hud.js';
import { createEffects } from './effets.js';

const canvas = document.querySelector('#gallery');
const visit = document.querySelector('#visit');
const room = document.querySelector('#room');
const inspect = document.querySelector('#inspect');
const status = document.querySelector('#graphics-status');
const controls = document.querySelector('#controls');
const dialog = document.querySelector('#cartel');
const camera = { ...entrance };
const scene = createScene();
const source = document.querySelector('#cartel-source');
const viewport = document.querySelector('.viewport');
const futur = rooms.find(room => room.id === 'futur');
const effectButtons = document.querySelectorAll('[data-effet]');
const effectsStatus = document.querySelector('#effets-etat');
const calmPreferred = matchMedia('(prefers-reduced-motion: reduce)').matches;
const futurText = document.querySelector('#futur-texte');
const effects = createEffects(() => {
  syncEffectButtons();
  requestDraw();
}, {
  // Flash blanc : on relance l'animation CSS à chaque fois.
  flash() {
    viewport.classList.remove('is-flash');
    void viewport.offsetWidth;
    viewport.classList.add('is-flash');
  },
  text(show) { futurText.hidden = !show; },
});
let effectsClock = 0;
let activeChunks = [];
const hud = createHud({ sidebar: document.querySelector('#sidebar'), progress: document.querySelector('#progress'), travel: position => travel(position) });
const loadedImages = new Map();
const requestedImages = new Set();
const pendingImages = new Set();
let refreshTimer = null;

function loadIllustrations(chunks) {
  for (const chunk of chunks) {
    for (const { illustration } of chunk.signs) {
      const path = illustration?.image;
      if (!path || requestedImages.has(path)) continue;
      requestedImages.add(path);
      const image = new Image();
      image.src = new URL('../' + path, import.meta.url);
      image.decode().then(() => {
        loadedImages.set(path, image);
        // Les peintures arrivent par dizaines : on regroupe les mises à jour de texture.
        pendingImages.add(path);
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
          renderer?.refreshIllustration(new Set(pendingImages));
          pendingImages.clear();
          requestDraw();
        }, 150);
      }).catch(() => {});
    }
  }
}
let interaction = { solids: [], targets: [] };

function updateChunks() {
  const next = scene.nearby(camera.x, camera.z);
  if (next.length === activeChunks.length && next.every((chunk, index) => chunk === activeChunks[index])) return;
  activeChunks = next;
  loadIllustrations(next);
  interaction = {
    solids: next.flatMap(chunk => chunk.solids),
    targets: next.flatMap(chunk => chunk.targets),
  };
}
updateChunks();
const movement = new Map();
const keys = new Map([
  ['w', 'forward'], ['z', 'forward'], ['ArrowUp', 'forward'],
  ['s', 'back'], ['ArrowDown', 'back'],
  ['a', 'left'], ['q', 'left'], ['d', 'right'],
  ['ArrowLeft', 'turnLeft'], ['ArrowRight', 'turnRight'],
]);
let renderer;
let marbleImage;
let frame = null;
let lastFrame = 0;
let previousRoom;
let targeted = null;
let drag = null;

const touchInput = matchMedia('(any-pointer: coarse)');
function describeControls() {
  controls.textContent = touchInput.matches
    ? 'Maintenir une flèche pour marcher · Glisser pour regarder · Toucher une œuvre pour lire'
    : 'ZQSD, WASD ou ↑ ↓ pour marcher · Glisser ou ← → pour regarder · E pour lire · N pour l’œuvre suivante';
}
touchInput.addEventListener('change', describeControls);
describeControls();

function showCartel(exhibit) {
  if (!exhibit || dialog.open) return;
  movement.clear();
  hud.markSeen(exhibit);
  document.querySelector('#cartel-title').textContent = exhibit.title;
  document.querySelector('#cartel-date').textContent = exhibit.year;
  document.querySelector('#cartel-text').textContent = exhibit.text;
  document.querySelector('#cartel-credit').textContent = exhibit.credit;
  document.querySelector('#cartel-medium').textContent =
    [exhibit.medium, exhibit.assetCredit, exhibit.license].filter(Boolean).join(' · ');
  document.querySelector('#cartel-legacy').textContent = exhibit.legacy;
  source.hidden = !exhibit.source;
  if (exhibit.source) source.href = exhibit.source;
  else source.removeAttribute('href');
  dialog.showModal();
}

function view() {
  return cameraView(camera, Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight));
}

function requestDraw() {
  if (frame === null && renderer && !document.hidden) frame = requestAnimationFrame(draw);
}

function movePlayer(forward, side, distance) {
  if (!forward && !side) return;
  const scale = distance / Math.hypot(forward, side);
  const dx = (Math.sin(camera.yaw) * forward + Math.cos(camera.yaw) * side) * scale;
  const dz = (-Math.cos(camera.yaw) * forward + Math.sin(camera.yaw) * side) * scale;
  if (!intersectsPlayer(camera.x + dx, camera.z, interaction.solids)) camera.x += dx;
  if (!intersectsPlayer(camera.x, camera.z + dz, interaction.solids)) camera.z += dz;
}

function step(action) {
  if (action === 'turnLeft' || action === 'turnRight') {
    camera.yaw += action === 'turnRight' ? .06 : -.06;
    return;
  }
  const side = Number(action === 'right') - Number(action === 'left');
  const forward = Number(action === 'forward') - Number(action === 'back');
  movePlayer(forward, side, .10);
}

function draw(time) {
  frame = null;
  if (!renderer) return;
  const elapsed = lastFrame ? Math.min((time - lastFrame) / 1000, .05) : 0;
  const held = new Set(movement.values());
  const turn = Number(held.has('turnRight')) - Number(held.has('turnLeft'));
  camera.yaw += turn * elapsed * 1.6;
  const forward = Number(held.has('forward')) - Number(held.has('back'));
  const side = Number(held.has('right')) - Number(held.has('left'));
  if (forward || side) movePlayer(forward, side, elapsed * 3);
  updateChunks();
  const currentRoom = locationAt(camera.x, camera.z);
  const inFutur = currentRoom === futur;
  if (currentRoom && currentRoom !== previousRoom) {
    room.textContent = currentRoom.title;
    previousRoom = currentRoom;
    effectsStatus.textContent = inFutur
      ? 'Vous êtes dans la salle du Futur : les effets sont visibles.'
      : 'Les effets se voient dans la salle du Futur.';
    // À chaque entrée dans la salle du Futur, la séquence d'anomalies recommence ;
    // en sortant, tout s'arrête.
    if (inFutur && !calmPreferred) effects.startScenario();
    else if (!inFutur) effects.stopAll();
  }
  const now = performance.now();
  effects.update(effectsClock ? Math.min((now - effectsClock) / 1000, .1) : 0);
  effectsClock = now;
  const effectValues = effects.values();
  viewport.style.setProperty('--feu', inFutur ? effectValues.fire.toFixed(3) : '0');
  const futurVisible = activeChunks.some(chunk => chunk.id === 'futur');

  const currentView = view();
  const hit = inspectRay(currentView.eye, currentView.forward, interaction);
  if (hit !== targeted) {
    targeted = hit;
    inspect.hidden = !hit;
    if (hit) inspect.textContent = `Lire le cartel · ${hit.title}`;
  }
  renderer.draw(currentView, activeChunks, { ...effectValues, contrast: inFutur ? effectValues.contrast : 0,
    time: now / 1000 % 1000 });
  hud.update(camera);
  lastFrame = held.size ? time : 0;
  if (held.size || (futurVisible && effects.busy())) requestDraw();
}

canvas.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey || dialog.open) return;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (key === 'n') {
    event.preventDefault();
    document.querySelector('#side-next').click();
    return;
  }
  if (key === 'e' || key === 'Enter') {
    event.preventDefault();
    showCartel(targeted);
  }
  const action = keys.get(key);
  if (!action) return;
  event.preventDefault();
  if (!event.repeat) step(action);
  movement.set(event.code || key, action);
  requestDraw();
});
window.addEventListener('keyup', event => movement.delete(event.code || event.key.toLowerCase()));
canvas.addEventListener('blur', () => {
  for (const key of movement.keys()) {
    if (typeof key === 'string') movement.delete(key);
  }
});
window.addEventListener('blur', () => {
  movement.clear();
  drag = null;
});

canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0 || drag) return;
  canvas.focus({ preventScroll: true });
  canvas.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0 };
});
canvas.addEventListener('pointermove', event => {
  if (drag?.id !== event.pointerId) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  drag.distance += Math.hypot(dx, dy);
  drag.x = event.clientX;
  drag.y = event.clientY;
  if (drag.distance <= 5) return;
  camera.yaw += dx * .005;
  camera.pitch = Math.max(-1.15, Math.min(1.15, camera.pitch - dy * .005));
  requestDraw();
});
canvas.addEventListener('pointerup', event => {
  if (drag?.id !== event.pointerId) return;
  const click = drag.distance <= 5;
  drag = null;
  if (!click) return;
  const rect = canvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width * 2 - 1;
  const y = 1 - (event.clientY - rect.top) / rect.height * 2;
  const currentView = view();
  showCartel(inspectRay(currentView.eye, viewRay(currentView, x, y), interaction));
});
canvas.addEventListener('lostpointercapture', event => {
  if (drag?.id === event.pointerId) drag = null;
});

for (const button of document.querySelectorAll('[data-move]')) {
  button.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    button.setPointerCapture(event.pointerId);
    step(button.dataset.move);
    movement.set(event.pointerId, button.dataset.move);
    requestDraw();
  });
  button.addEventListener('lostpointercapture', event => movement.delete(event.pointerId));
  button.addEventListener('click', event => {
    if (event.detail !== 0) return;
    step(button.dataset.move);
    requestDraw();
  });
}

inspect.addEventListener('click', () => showCartel(targeted));
function travel(cameraPosition) {
  movement.clear();
  Object.assign(camera, cameraPosition);
  updateChunks();
  canvas.focus({ preventScroll: true });
  requestDraw();
}
document.querySelector('#reset').addEventListener('click', () => travel(entrance));

const effectActions = {
  aller: () => travel(roomEntrance(futur)),
  scenario: () => effects.state().scenario ? effects.stopAll() : effects.startScenario(),
  auto: () => effects.state().auto ? effects.stopAll() : effects.auto(),
  lumiere: effects.toggleLight,
  panne: effects.blackout,
  contraste: effects.contrast,
  'rafales-contraste': effects.cycleContrast,
  feu: effects.toggleFire,
  'alternance-feu': effects.cycleFire,
  nb: effects.toggleGray,
  'alternance-nb': effects.cycleGray,
  stop: effects.stopAll,
};
function syncEffectButtons() {
  const state = effects.state();
  const pressed = { scenario: state.scenario, auto: state.auto, lumiere: state.lightOff, panne: state.blackout, feu: state.fire,
    'alternance-feu': state.fireCycle, nb: state.gray, 'alternance-nb': state.grayCycle,
    'rafales-contraste': state.contrastBursts };
  for (const button of effectButtons) {
    const name = button.dataset.effet;
    if (name in pressed) button.setAttribute('aria-pressed', String(pressed[name]));
  }
  document.querySelector('[data-effet="lumiere"]').textContent =
    state.lightOff ? 'Rallumer les lumières' : 'Éteindre les lumières';
}
for (const button of effectButtons) {
  button.addEventListener('click', () => {
    const name = button.dataset.effet;
    if (name !== 'aller' && name !== 'scenario') effects.stopScenario();
    effectActions[name]();
  });
}
syncEffectButtons();
setupPlan(room => travel(roomEntrance(room)), () => movement.clear());
document.addEventListener('visibilitychange', () => {
  movement.clear();
  lastFrame = 0;
  if (document.hidden && frame !== null) {
    cancelAnimationFrame(frame);
    frame = null;
  }
  requestDraw();
});
new ResizeObserver(requestDraw).observe(canvas);
window.addEventListener('resize', requestDraw);

function showFallback(message) {
  renderer = null;
  movement.clear();
  lastFrame = 0;
  visit.hidden = true;
  status.textContent = message;
  status.hidden = false;
}

function initialize() {
  try {
    renderer = createRenderer(canvas, marbleImage, loadedImages);
    status.hidden = true;
    visit.hidden = false;
    requestDraw();
  } catch (error) {
    console.warn('Initialisation du musée 3D', error);
    showFallback('La visite 3D nécessite WebGL 2. Les cartels restent disponibles dans le catalogue.');
  }
}
canvas.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  showFallback('La 3D est interrompue. Vous pouvez continuer la visite dans le catalogue.');
});
canvas.addEventListener('webglcontextrestored', initialize);

marbleImage = textureMarbre();
initialize();
