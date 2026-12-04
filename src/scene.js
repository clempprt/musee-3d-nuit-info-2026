import { layout, roomBounds } from './gallery.js';
import { sculpture } from './sculptures.js';

const WHITE = '#e3dccd';
const TRIM = '#ece7dc';
const WOOD = '#36261a';

// Styles de cadre : couleur, matériau, largeur de baguette, épaisseur, passe-partout.
const FRAMES = [
  { color: '#8a6a35', surface: 6, border: .13, depth: .09, mat: '#efe9db', matBorder: .09 },
  { color: '#161514', surface: 0, border: .035, depth: .05, mat: '#f7f5ef', matBorder: .16 },
  { color: '#4a3324', surface: 2, border: .09, depth: .07, mat: null, matBorder: 0 },
  { color: '#b39370', surface: 2, border: .06, depth: .06, mat: '#f1ece2', matBorder: .07 },
  { color: '#bdbcb7', surface: 3, border: .03, depth: .045, mat: null, matBorder: 0 },
  { color: '#2b2622', surface: 2, border: .11, depth: .08, mat: '#e7dfcf', matBorder: .05 },
];

function hashString(text) {
  let h = 0;
  for (const c of String(text)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

const faces = [
  [[0, 0, -1], [1, 0, 0], [0, -1, 0]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[-1, 0, 0], [0, 1, 0], [0, 0, -1]],
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
];

function buildChunk(id, area, detail) {
  const vertices = [];
  const solids = [];
  const targets = [];
  const colors = new Map();
  const signs = [];
  const contacts = [];
  const spots = [];
  const plaster = 0;
  const stone = 1;
  const oak = 2;
  const metal = 3;
  const placard = 4;
  const greenMarble = 5;
  const brass = 6;
  const glass = 7;
  const glassVertices = [];
  let transform = null;

  function point([x, y, z], vector = false) {
    if (!transform) return [x, y, z];
    const { c, s, origin } = transform;
    const offset = vector ? [0, 0, 0] : origin;
    return [x * c + z * s + offset[0], y + offset[1], z * c - x * s + offset[2]];
  }

  function volume(center, half) {
    const extents = transform ? [
      Math.abs(transform.c) * half[0] + Math.abs(transform.s) * half[2], half[1],
      Math.abs(transform.s) * half[0] + Math.abs(transform.c) * half[2],
    ] : half;
    return bounds(point(center), extents);
  }

  function triangle(corners, normal, hex, surface = metal) {
    for (const corner of corners) vertices.push(...point(corner), ...point(normal, true), ...material(hex), 0, surface, 0, 0);
  }

  function material(hex) {
    if (!colors.has(hex)) {
      colors.set(hex, [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255));
    }
    return colors.get(hex);
  }
  function quad(corners, normals, hex, glow = 0, surface = plaster, uv = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    const color = material(hex);
    for (const index of [0, 1, 2, 0, 2, 3]) {
      const destination = surface === glass ? glassVertices : vertices;
      destination.push(...point(corners[index]), ...point(normals[index], true), ...color, glow, surface, ...uv[index]);
    }
  }
  function box(x, y, z, width, height, depth, hex, { solid = false, glow = 0, surface = plaster } = {}) {
    const center = [x, y, z];
    const half = [width / 2, height / 2, depth / 2];
    for (const [normal, u, v] of faces) {
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) =>
        center.map((value, i) => value + half[i] * (normal[i] + a * u[i] + b * v[i])));
      quad(corners, [normal, normal, normal, normal], hex, glow, surface);
    }
    if (solid) solids.push(volume(center, half));
  }
  function sign(x, y, z, width, height, title, caption, dark = false, illustration = null) {
    const index = signs.length;
    signs.push({ title, caption, dark, illustration });
    const left = index % 2;
    const top = Math.floor(index / 2);
    const uv = [[left + .002, top + .99], [left + .998, top + .99],
      [left + .998, top + .01], [left + .002, top + .01]];
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) =>
      [x + a * width / 2, y + b * height / 2, z]);
    const normal = [0, 0, 1];
    // emissive = 1 marque une toile, pour le passage en noir et blanc.
    quad(corners, [normal, normal, normal, normal], '#ffffff', illustration ? 1 : 0, placard, uv);
  }
  function ring(x, y, z, radius, tube, tilt, hex) {
    const radialSegments = 24;
    const tubularSegments = 8;
    const grid = [];
    for (let i = 0; i <= radialSegments; i++) {
      const a = i / radialSegments * Math.PI * 2;
      const row = [];
      for (let j = 0; j <= tubularSegments; j++) {
        const b = j / tubularSegments * Math.PI * 2;
        const reach = radius + tube * Math.cos(b);
        const rotate = (u, w) => [u * Math.cos(tilt) + w * Math.sin(tilt), -u * Math.sin(tilt) + w * Math.cos(tilt)];
        const [px, pz] = rotate(reach * Math.cos(a), tube * Math.sin(b));
        const [nx, nz] = rotate(Math.cos(b) * Math.cos(a), Math.sin(b));
        row.push({
          point: [x + px, y + reach * Math.sin(a), z + pz],
          normal: [nx, Math.cos(b) * Math.sin(a), nz],
        });
      }
      grid.push(row);
    }
    for (let i = 0; i < radialSegments; i++) {
      for (let j = 0; j < tubularSegments; j++) {
        const cell = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]];
        quad(cell.map(vertex => vertex.point), cell.map(vertex => vertex.normal), hex, 0, metal);
      }
    }
  }

  function orient(x, y, z, angle) {
    transform = { origin: [x, y, z], c: Math.cos(angle), s: Math.sin(angle) };
  }

  function skirting(x, z, width, depth) {
    box(x, .09, z, width + .05, .18, depth + .05, TRIM);
    box(x, .19, z, width + .07, .025, depth + .07, TRIM);
    box(x, .015, z, width + .065, .03, depth + .065, '#dddcd8');
  }

  function wall(x, z, width, depth, height, color, accent) {
    box(x, height / 2, z, width, height, depth, WHITE, { solid: true });
    contacts.push({ x, z, width, depth });
    skirting(x, z, width, depth);
  }

  function partition(p, room) {
    const x = room.position.x + p.x, z = room.position.z + p.z;
    const along = p.along === 'x';
    const w = along ? p.length : p.thickness, d = along ? p.thickness : p.length;
    box(x, p.height / 2, z, w, p.height, d, WHITE, { solid: true });
    contacts.unshift({ x, z, width: w, depth: d });
    box(x, p.height + .015, z, w + .02, .03, d + .02, TRIM);
    skirting(x, z, w, d);
  }

  function portal(x, z, angle, width, height, title, caption, labelSide = 1) {
    orient(x, 0, z, angle);
    for (const side of [-1, 1]) {
      box(side * (width / 2 + .14), height / 2, 0, .28, height, .46, WHITE, { solid: true });
    }
    box(0, height + .22, 0, width + .56, .44, .46, WHITE);
    if (title) sign(0, height + .95, .13, 2.6, .65, title, caption, 'wall');
    if (labelSide !== 1) orient(x, 0, z, angle + Math.PI);
    transform = null;
  }

  function floorAndCeiling() {
    const { minX, maxX, minZ, maxZ, height } = area;
    const w = maxX - minX, d = maxZ - minZ;
    const x = (minX + maxX) / 2, z = (minZ + maxZ) / 2;
    box(x, -.12, z, w, .24, d, '#4f3d2e', { surface: oak });
    // Corniche sombre le long des murs.
    const cornice = .55, drop = .5;
    box(x, height - drop / 2, minZ + cornice / 2, w, drop, cornice, '#57514b');
    box(x, height - drop / 2, maxZ - cornice / 2, w, drop, cornice, '#57514b');
    box(minX + cornice / 2, height - drop / 2, z, cornice, drop, d - 2 * cornice, '#57514b');
    box(maxX - cornice / 2, height - drop / 2, z, cornice, drop, d - 2 * cornice, '#57514b');
    for (const [cz, sign] of [[minZ, 1], [maxZ, -1]]) box(x, height - drop - .02, cz + sign * (cornice + .02), w - 2 * cornice, .04, .04, '#6a635c');
    // Plafond à caissons : grille sombre et dalles lumineuses.
    const innerW = w - 2 * cornice, innerD = d - 2 * cornice;
    const pitch = 1.5;
    const nx = Math.max(1, Math.round(innerW / pitch)), nz = Math.max(1, Math.round(innerD / pitch));
    const px = innerW / nx, pz = innerD / nz;
    box(x, height + .06, z, w, .12, d, '#35312d');
    for (let i = 0; i <= nx; i++) box(minX + cornice + i * px, height - .14, z, .14, .28, innerD, '#45403a');
    for (let j = 0; j <= nz; j++) box(x, height - .14, minZ + cornice + j * pz, innerW, .28, .14, '#45403a');
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        box(minX + cornice + (i + .5) * px, height - .02, minZ + cornice + (j + .5) * pz,
          px - .3, .02, pz - .3, '#aaa69d', { glow: .36 });
      }
    }
  }

  function bench(x, z, angle = 0) {
    orient(x, 0, z, angle);
    const length = 1.9, depth = .46, top = .45, slats = 7;
    const step = depth / slats;
    for (let i = 0; i < slats; i++) {
      const sz = -depth / 2 + step * (i + .5);
      box(0, top - .02, sz, length, .04, step * .62, WOOD, { surface: oak });
      for (const side of [-1, 1]) box(side * (length / 2 - .02), top / 2, sz, .04, top, step * .62, WOOD, { surface: oak });
    }
    solids.push(volume([0, top / 2, 0], [length / 2, top / 2, depth / 2]));
    transform = null;
    const swap = Math.abs(Math.sin(angle)) > .5;
    contacts.push({ x, z, width: swap ? depth : length, depth: swap ? length : depth });
  }

  function plant(x, z, seed = 1) {
    orient(x, 0, z, seed);
    box(0, .3, 0, .48, .6, .48, '#3b3936', { solid: true });
    box(0, .61, 0, .52, .04, .52, '#46433f');
    box(0, .6, 0, .42, .02, .42, '#2a1e14');
    transform = null;
    for (let k = 0; k < 3; k++) {
      orient(x, 0, z, seed * 1.7 + k * Math.PI / 3);
      sign(0, .6 + .85, 0, 1.4, 1.7, 'p' + seed, '', 'plant');
      transform = null;
    }
    contacts.push({ x, z, width: .6, depth: .6 });
  }

  function display(exhibit, room) {
    const { width: w, depth: d } = exhibit.dimensions;
    const { x, y, z } = exhibit.position;
    orient(room.position.x + x, y, room.position.z + z, exhibit.rotation);
    const accent = room.colors.accent;
    const title = exhibit.title;
    const caption = exhibit.year + (exhibit.importance === 4 ? ' • PIÈCE MAÎTRESSE' : '');
    if (exhibit.furniture === 'tableau') {
      const h = exhibit.dimensions.height;
      const style = FRAMES[hashString(exhibit.id) % FRAMES.length];
      const cy = .18;
      box(0, cy, 0, w, h, style.depth, style.color, { surface: style.surface, solid: true });
      const innerW = w - 2 * style.border, innerH = h - 2 * style.border;
      if (style.mat) box(0, cy, style.depth / 2 - .004, innerW, innerH, .01, style.mat);
      const artW = innerW - 2 * style.matBorder, artH = innerH - 2 * style.matBorder;
      sign(0, cy, style.depth / 2 + .003, artW, artH, title, caption, true, { model: exhibit.model, accent,
        image: exhibit.image, aspect: artW / artH, seed: exhibit.id });
      // Petit cartel discret, en bas à droite du cadre.
      box(w / 2 - .08, cy - h / 2 - .2, -.1, .15, .09, .008, '#2b2723');
      // Halo chaud du spot sur le mur, et le spot lui-même au plafond.
      spots.push({ x: room.position.x + x, y: y + cy, z: room.position.z + z, yaw: exhibit.rotation });
      const ceiling = room.dimensions.height - exhibit.position.y;
      box(0, ceiling - .2, 1.35, .025, .4, .025, '#2a2826', { surface: metal });
      box(0, ceiling - .48, 1.3, .14, .2, .2, '#2a2826', { surface: metal });
      box(0, ceiling - .5, 1.19, .1, .1, .012, '#fff6e2', { glow: .9 });
      targets.push({ exhibit, bounds: volume([0, cy, .02], [w / 2 + .035, h / 2 + .1, .16]) });
    } else {
      const suspended = exhibit.furniture === 'suspendue';
      const main = exhibit.importance === 4;
      const showcase = exhibit.furniture.startsWith('vitrine');
      const plinthDepth = suspended ? .78 : d;
      const plinthWidth = suspended ? 2.45 : w;
      const top = suspended ? .72 : main ? .79 : .94;
      const base = suspended ? -y : 0;
      const oldSolids = solids.length;
      box(0, base + .02, 0, plinthWidth - .04, .04, plinthDepth - .04, '#d9d6cf', { solid: true });
      box(0, base + top / 2, 0, plinthWidth, top, plinthDepth, WHITE);
                  sign(0, base + top - .30, plinthDepth / 2 + .006, plinthWidth * .77, .35, title, caption);
      if (showcase) {
        const h = main ? 1.02 : .76;
        // Thin planes pick up the gallery lighting from either side.
        const alphaGlass = '#a0bab3';
        const halfW = w / 2 - .09, halfD = d / 2 - .09, low = top + .053, high = top + h;
        const faceGlass = (corners, normal) =>
          quad(corners, [normal, normal, normal, normal], alphaGlass, 0, glass);
        for (const sign of [-1, 1]) {
          const gx = halfW * sign, gz = halfD * sign;
          faceGlass([[-halfW, low, gz], [halfW, low, gz], [halfW, high, gz], [-halfW, high, gz]], [0, 0, sign]);
          faceGlass([[gx, low, -halfD], [gx, low, halfD], [gx, high, halfD], [gx, high, -halfD]], [sign, 0, 0]);
        }
        faceGlass([[-halfW, high, -halfD], [halfW, high, -halfD], [halfW, high, halfD], [-halfW, high, halfD]], [0, 1, 0]);
        for (const side of [-1, 1]) {
          for (const edge of [-1, 1]) {
            box(side * (w / 2 - .08), top + h / 2, edge * (d / 2 - .085), .026, h, .026, '#d4d2cc', { surface: metal });
          }
          box(0, top + h, side * (d / 2 - .085), w - .13, .025, .025, '#d4d2cc', { surface: metal });
          box(side * (w / 2 - .08), top + h, 0, .025, .025, d - .145, '#d4d2cc', { surface: metal });
        }
      }
      const scale = main ? (exhibit.model === 'scroll' ? 1.7 : 2.15) : exhibit.importance === 3 ? 1.05 : .66;
      const objectY = suspended ? 0 : top + .22;
      sculpture({ box, ring, triangle }, exhibit.model, objectY, scale, accent, exhibit.id);
      if (suspended) {
        const cable = room.dimensions.height - y - .12;
        for (const dx of [-1.25, 1.25]) box(dx, (cable + .34) / 2, 0, .025, cable - .34, .025, '#9a9890', { surface: metal });
      }
      const minY = base + .25, maxY = suspended ? 1.34 : Math.max(1.7, objectY + scale * 1.05);
      targets.push({ exhibit, bounds: volume([0, (maxY + minY) / 2, 0],
        [w / 2 + .09, (maxY - minY) / 2, plinthDepth / 2 + .12]) });
      const contact = volume([0, 0, 0], [plinthWidth / 2, 0, plinthDepth / 2]);
      contacts.push({ x: room.position.x + x, z: room.position.z + z,
        width: contact.max[0] - contact.min[0], depth: contact.max[2] - contact.min[2] });
      for (const item of solids.slice(oldSolids)) {
        item.exhibit = exhibit;
        item.max[1] = top + (suspended ? .06 : .9);
      }
    }
    transform = null;
  }

  const { minX, maxX, minZ, maxZ, height } = area;
  const w = maxX - minX, d = maxZ - minZ, x = (minX + maxX) / 2, z = (minZ + maxZ) / 2;
  const thickness = .24;
  if (detail) {
    const { door } = detail;
    floorAndCeiling();
    const sides = {
      north: { along: 'x', at: minZ, from: minX, length: w },
      south: { along: 'x', at: maxZ, from: minX, length: w },
      west: { along: 'z', at: minX, from: minZ, length: d },
      east: { along: 'z', at: maxX, from: minZ, length: d },
    };
    const segment = (side, start, end) => {
      const mid = (start + end) / 2, len = end - start;
      if (len <= .01) return;
      if (side.along === 'x') wall(mid, side.at, len, thickness, height);
      else wall(side.at, mid, thickness, len, height);
    };
    for (const [name, side] of Object.entries(sides)) {
      if (name !== door.side) {
        segment(side, side.from, side.from + side.length);
        continue;
      }
      const a = side.from + door.center - door.width / 2;
      const b = side.from + door.center + door.width / 2;
      segment(side, side.from, a);
      segment(side, b, side.from + side.length);
      const lintel = height - door.height;
      if (side.along === 'x') box(side.from + door.center, door.height + lintel / 2, side.at, door.width + .1, lintel, thickness, WHITE);
      else box(side.at, door.height + lintel / 2, side.from + door.center, thickness, lintel, door.width + .1, WHITE);
    }
    for (const p of detail.partitions ?? []) partition(p, detail);
    for (const b of detail.benches ?? []) bench(detail.position.x + b.x, detail.position.z + b.z, b.rotation);
    for (const [i, pl] of (detail.plants ?? []).entries()) plant(detail.position.x + pl.x, detail.position.z + pl.z, i + 1);
    for (const exhibit of detail.exhibits) display(exhibit, detail);
    // Plaque de retour, au-dessus de la porte, côté salle.
    const inward = { north: 0, south: Math.PI, west: Math.PI / 2, east: -Math.PI / 2 }[door.side];
    const s = sides[door.side];
    const along = s.from + door.center;
    const inset = { north: .3, south: -.3, west: .3, east: -.3 }[door.side];
    if (s.along === 'x') orient(along, 0, s.at + inset * .43, inward);
    else orient(s.at + inset * .43, 0, along, inward);
    sign(0, door.height + .95, 0, 2.2, .55, 'Hall d’entrée', 'Retour', 'wall');
    transform = null;
  } else {
    floorAndCeiling();
    // Mur d'entrée, au sud ; les trois autres côtés sont les murs des salles.
    wall(x, maxZ, w, thickness, height);
    const doorAngle = { east: Math.PI / 2, west: -Math.PI / 2, south: 0, north: Math.PI };
    for (const [index, room] of layout.rooms.entries()) {
      const r = roomBounds(room);
      const { side, center, width: dw, height: dh } = room.door;
      const px = side === 'east' ? r.maxX : side === 'west' ? r.minX : r.minX + center;
      const pz = side === 'south' ? r.maxZ : side === 'north' ? r.minZ : r.minZ + center;
      portal(px, pz, doorAngle[side], dw, dh, room.title,
        'Salle ' + String(index + 1).padStart(2, '0') + ' · ' + room.exhibits.length + ' œuvres');
    }
    orient(x, 0, maxZ - .13, Math.PI);
    sign(0, 3.4, 0, 5.2, 1.3, 'Les réussites de l’Humanité', layout.period + ' · trois salles à explorer', 'wall');
    transform = null;
    bench(-4.2, 3);
    bench(4.2, 3);
    for (const [i, [px, pz]] of [[-8.3, 9.3], [8.3, 9.3], [-8.3, 2.6], [8.3, 2.6]].entries()) plant(px, pz, i + 7);
    orient(x, 0, maxZ - .14, Math.PI);
    transform = null;
  }
  const verticesAll = new Float32Array(vertices.length + glassVertices.length);
  verticesAll.set(vertices);
  verticesAll.set(glassVertices, vertices.length);
  return { id, area, vertices: verticesAll, opaqueCount: vertices.length / 13, solids, targets, signs, contacts, spots,
    light: detail?.lighting ?? { height: height - .65, ambient: .82 } };
}

export function createScene() {
  const hall = buildChunk('hall', layout.hall);
  const rooms = new Map();
  const roomChunk = room => {
    if (!rooms.has(room.id)) rooms.set(room.id, buildChunk(room.id, roomBounds(room), room));
    return rooms.get(room.id);
  };
  const doorOf = room => {
    const r = roomBounds(room), { side, center } = room.door;
    return side === 'east' ? [r.maxX, r.minZ + center] : side === 'west' ? [r.minX, r.minZ + center]
      : side === 'south' ? [r.minX + center, r.maxZ] : [r.minX + center, r.minZ];
  };
  return {
    // Ne garde que la salle où l'on se trouve, et ce qui est visible par une porte proche.
    nearby(x, z) {
      const inside = layout.rooms.find(room => {
        const r = roomBounds(room);
        return x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ;
      });
      if (inside) {
        const [dx, dz] = doorOf(inside);
        return Math.hypot(x - dx, z - dz) < 8 ? [roomChunk(inside), hall] : [roomChunk(inside)];
      }
      const active = [hall];
      for (const room of layout.rooms) {
        const [dx, dz] = doorOf(room);
        if (Math.hypot(x - dx, z - dz) < 12.5) active.push(roomChunk(room));
      }
      return active;
    },
  };
}

function bounds(center, half) {
  return {
    min: center.map((value, i) => value - half[i]),
    max: center.map((value, i) => value + half[i]),
  };
}

export function intersectsPlayer(x, z, solids, radius = .28) {
  return solids.some(({ min, max }) => {
    const dx = x - Math.max(min[0], Math.min(max[0], x));
    const dz = z - Math.max(min[2], Math.min(max[2], z));
    return dx * dx + dz * dz < radius * radius;
  });
}

export function rayDistance(origin, direction, { min, max }) {
  let near = 0;
  let far = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(direction[axis]) < 1e-8) {
      if (origin[axis] < min[axis] || origin[axis] > max[axis]) return Infinity;
      continue;
    }
    const a = (min[axis] - origin[axis]) / direction[axis];
    const b = (max[axis] - origin[axis]) / direction[axis];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return Infinity;
  }
  return near;
}

export function inspectRay(origin, direction, scene, reach = 4) {
  let nearest = null;
  let limit = reach;
  for (const { exhibit, bounds } of scene.targets) {
    const distance = rayDistance(origin, direction, bounds);
    if (distance < limit) {
      nearest = exhibit;
      limit = distance;
    }
  }
  if (nearest && scene.solids.some(solid => nearest !== solid.exhibit && rayDistance(origin, direction, solid) + .002 < limit)) return null;
  return nearest;
}
