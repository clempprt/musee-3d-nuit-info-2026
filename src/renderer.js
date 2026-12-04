const vertexSource = `#version 300 es
precision highp float;
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec3 color;
layout(location = 3) in float emission;
layout(location = 4) in float materialId;
layout(location = 5) in vec2 uv;
uniform vec3 eye;
uniform vec3 right;
uniform vec3 up;
uniform vec3 forward;
uniform vec2 lens;
out vec3 worldPosition;
out vec3 surfaceNormal;
out vec3 baseColor;
out float emissive;
out vec2 surfaceUv;
flat out int surface;
out float viewDepth;

void main() {
  vec3 offset = position - eye;
  viewDepth = dot(offset, forward);
  gl_Position = vec4(dot(offset, right) / lens.x, dot(offset, up) / lens.y,
    viewDepth * 1.00083 - 0.10004, viewDepth);
  worldPosition = position;
  surfaceNormal = normal;
  baseColor = color;
  emissive = emission;
  surfaceUv = uv;
  surface = int(materialId);
}
`;

const fragmentSource = `#version 300 es
precision highp float;
uniform vec3 eye;
uniform sampler2D plaqueAtlas;
uniform sampler2D marbleMap;
uniform vec4 floorContacts[32];
uniform vec4 spots[40];
uniform int spotCount;
uniform int contactCount;
uniform vec4 localLighting;
// Effets de la salle du Futur : x lumière (1 allumée, 0 éteinte), y feu, z noir et blanc, w temps (s).
uniform vec4 effects;
in vec3 worldPosition;
in vec3 surfaceNormal;
in vec3 baseColor;
in float emissive;
in vec2 surfaceUv;
flat in int surface;
in float viewDepth;
out vec4 fragment;

const float EXPOSURE = 1.0;

vec3 filmic(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

float hash2(vec2 point) {
  vec3 seed = fract(vec3(point.xyx) * .1031);
  seed += dot(seed, seed.yzx + 33.33);
  return fract((seed.x + seed.y) * seed.z);
}

float noise2(vec2 point) {
  vec2 cell = floor(point);
  vec2 blend = fract(point);
  blend = blend * blend * (3.0 - 2.0 * blend);
  return mix(mix(hash2(cell), hash2(cell + vec2(1, 0)), blend.x),
    mix(hash2(cell + vec2(0, 1)), hash2(cell + vec2(1)), blend.x), blend.y);
}

// Vacillement des flammes, variable dans le temps et selon la position.
float fireFlicker(vec3 p) {
  float t = effects.w;
  float wave = noise2(vec2(t * 7.0 + p.x * .35, t * 5.3 + p.z * .35));
  return .55 + .45 * wave * (.65 + .35 * sin(t * 23.0 + p.x * 1.3));
}

float contactShadow(vec2 position) {
  float occlusion = 1.0;
  for (int i = 0; i < contactCount; i++) {
    vec4 contact = floorContacts[i];
    vec2 gap = max(abs(position - contact.xy) - contact.zw, 0.0);
    occlusion *= mix(.5, 1.0, smoothstep(0.0, .8, length(gap)));
  }
  return occlusion;
}

float marblePattern(vec2 coords, bool floorSurface, bool dark) {
  vec2 scale = floorSurface ? vec2(.57, .52) : vec2(.48, .37);
  vec2 slab = coords * scale;
  vec2 cell = floor(slab);
  float flip = 1.0 - 2.0 * mod(cell.x, 2.0);
  vec2 direction = vec2(flip, 1.0);
  vec2 offset = dark ? vec2(.37, .19) : vec2(0);
  if (floorSurface) {
    float variation = hash2(cell + 17.0);
    direction.y = variation > .5 ? 1.0 : -1.0;
    offset += vec2(variation, fract(variation * 7.19));
  } else {
    offset += vec2(0, .32 * floor(cell.x * .5));
  }
  vec2 uv = slab * direction + offset;
  return textureGrad(marbleMap, uv, dFdx(slab) * direction, dFdy(slab) * direction).r;
}

void main() {
  if (surface == 4) {
    vec2 uv = surfaceUv * vec2(.5, .125 * float(textureSize(plaqueAtlas, 0).x) / float(textureSize(plaqueAtlas, 0).y));
    vec4 plaque = texture(plaqueAtlas, uv);
    if (plaque.a < .35) discard;
    vec3 tone = plaque.rgb;
    // Les toiles (emissive = 1) passent en noir et blanc ; cartels et lettrages restent en couleur.
    if (emissive > .5) tone = mix(tone, vec3(dot(tone, vec3(.299, .587, .114))), effects.z);
    tone *= mix(.08, 1.0, effects.x);
    tone = mix(tone, tone * vec3(1.2, .26, .22) + vec3(.24, .0, .0) * fireFlicker(worldPosition), effects.y * .92);
    fragment = vec4(tone, 1.0);
    return;
  }
  if (surface == 7) {
    vec3 incoming = normalize(eye - worldPosition);
    float edge = pow(1.0 - abs(dot(incoming, surfaceNormal)), 2.5);
    float sheen = pow(.5 + .5 * cos(worldPosition.y * 8.0 + worldPosition.x * .8), 18.0);
    fragment = vec4(baseColor, .06 + .15 * edge + .06 * sheen);
    return;
  }
  if (emissive > .3) {
    vec3 glow = min(baseColor * (1.0 + emissive), vec3(1.0));
    // Les dalles du plafond s'éteignent une à une quand la lumière baisse.
    float tile = step(hash2(floor(worldPosition.xz * .67) + 3.0), effects.x * 1.02 - .01);
    glow *= .04 + .96 * tile;
    glow = mix(glow, vec3(1.0, .1, .05) * (.55 + .6 * fireFlicker(worldPosition)), effects.y * .92);
    fragment = vec4(glow, 1.0);
    return;
  }

  vec3 normal = normalize(surfaceNormal);
  vec3 p = worldPosition;
  vec2 plane = abs(normal.y) > .5 ? p.xz : vec2(p.x + p.z, p.y);
  vec3 albedo = baseColor;
  float softShadow = 1.0;
  bool darkMarble = surface == 5;
  bool polished = surface == 1 || darkMarble;
  bool floorSurface = polished && normal.y > .5 && p.y < .01;
  if (polished) {
    float pattern = marblePattern(plane, floorSurface, darkMarble);
    if (darkMarble) {
      float vein = smoothstep(.19, .74, 1.0 - pattern);
      albedo = baseColor * (.79 + pattern * .21) + vec3(.32, .33, .24) * vein;
    } else {
      albedo = baseColor * (.40 + .60 * pattern)
        + vec3(.066, .038, .017) * smoothstep(.13, .63, 1.0 - pattern);
    }
    if (floorSurface) {
      vec2 tile = plane * vec2(.57, .52);
      vec2 seam = min(fract(tile), 1.0 - fract(tile));
      vec2 pixel = fwidth(tile);
      float joint = min(smoothstep(.001, .004 + pixel.x, seam.x),
        smoothstep(.001, .004 + pixel.y, seam.y));
      albedo *= mix(darkMarble ? .72 : .82, .96 + .06 * hash2(floor(tile)), joint);
      softShadow = contactShadow(p.xz);
    }
  } else if (surface == 2) {
    vec2 grainScale = plane * vec2(27.0, 1.8);
    float grain = noise2(grainScale + vec2(noise2(plane * 3.0) * 1.3, 0.0));
    float filteredGrain = mix(grain, .5, smoothstep(.10, 1.0, fwidth(grainScale.x)));
    albedo *= .91 + filteredGrain * .14 + noise2(plane * vec2(9.0, .9)) * .038;
    if (normal.y > .5 && p.y < .01) {
      // Parquet à bâtons rompus : lames de 11 cm × 44 cm posées à 45°.
      // Dans le repère tourné, le motif se répète selon (1, 1) et (n, -n).
      const float plankWidth = .11;
      const float n = 4.0;
      vec2 q0 = vec2(p.x + p.z, p.z - p.x) * .70710678 / plankWidth;
      float b0 = floor((q0.x - q0.y) / (2.0 * n));
      vec3 hit = vec3(0.0);
      vec2 coord = vec2(0.0);
      for (int k = -1; k <= 1; k++) {
        vec2 q = q0 - (b0 + float(k)) * vec2(n, -n);
        float ah = floor(q.y);
        if (q.x - ah >= 0.0 && q.x - ah < n) {
          hit = vec3(ah, b0 + float(k), 0.0);
          coord = vec2(q.x - ah, q.y - ah);
          break;
        }
        float av = floor(q.x);
        if (q.y - av >= 1.0 && q.y - av < n + 1.0) {
          hit = vec3(av, b0 + float(k), 1.0);
          coord = vec2(q.y - av - 1.0, q.x - av);
          break;
        }
      }
      float seed = hash2(hit.xy * vec2(1.0, 7.0) + hit.z * 13.0);
      float detail = 1.0 - smoothstep(.02, .12, fwidth(q0.x));
      float grain = noise2(vec2(coord.x * 2.5, coord.y * 9.0 + seed * 50.0));
      float seam = min(min(coord.x, n - coord.x), min(coord.y, 1.0 - coord.y)) * plankWidth;
      float joint = smoothstep(0.0, .0025 + fwidth(seam), seam);
      albedo *= (.86 + seed * .18 + (grain - .5) * .10 * detail) * mix(.72, 1.0, mix(1.0, joint, detail));
      // Parquet patiné : zones plus claires de passage, taches et rayures.
      float wear = noise2(p.xz * .45) * .6 + noise2(p.xz * 1.7) * .4;
      albedo *= mix(.9, 1.1, wear);
      float scratch = smoothstep(.97, 1.0, noise2(vec2(coord.x * 14.0, coord.y * 3.0 + seed * 30.0)));
      albedo *= 1.0 + .25 * scratch * detail;
      float spot = smoothstep(.78, .9, noise2(p.xz * 2.3 + 7.0));
      albedo *= 1.0 - .12 * spot;
      softShadow = contactShadow(p.xz);
    }
  } else if (surface == 0) {
    // Enduit à la chaux : grandes nuances douces et grain fin, estompés au loin.
    float cloud = noise2(plane * .9) * .55 + noise2(plane * 2.3) * .45;
    float fine = noise2(plane * 18.0) * .6 + noise2(plane * 47.0) * .4;
    float fade = 1.0 - smoothstep(.04, .25, fwidth(plane.x * 18.0));
    albedo *= .955 + .06 * cloud + (fine - .5) * .05 * fade;
    // Usure : traces grises au bas des murs, coulures et taches discrètes.
    if (abs(normal.y) < .5) {
      float low = 1.0 - smoothstep(.15, 1.05, p.y);
      float grime = noise2(plane * vec2(3.0, 1.2)) * noise2(plane * 7.0 + 3.1);
      albedo *= 1.0 - low * (.035 + .08 * grime);
      float streak = smoothstep(.62, .9, noise2(vec2(plane.x * 6.0, p.y * .35)));
      albedo *= 1.0 - .025 * streak * smoothstep(1.0, 3.0, p.y);
      float stain = smoothstep(.72, .86, noise2(plane * .55 + 11.0));
      albedo *= 1.0 - .035 * stain;
    }
    if (abs(normal.y) < .5) softShadow = .76 + .24 * smoothstep(.06, .69, p.y);
  }

  float row = floor((p.z + 1.34) / 3.9) * 3.9 + .6;
  float fixtureX = localLighting.x + clamp(round((p.x - localLighting.x) / 3.2) * 3.2, -6.4, 6.4);
  vec3 toLamp = vec3(fixtureX, localLighting.y, row) - p;
  float distanceSquared = dot(toLamp, toLamp);
  vec3 lamp = toLamp * inversesqrt(max(distanceSquared, .01));
  float direct = max(dot(normal, lamp), 0.0) * (1.0 / (1.0 + distanceSquared * .085));
  float cove = exp(-abs(localLighting.w - abs(p.x - localLighting.x)) * .68) * smoothstep(1.35, 4.18, p.y);
  float key = max(dot(normal, vec3(.24, .81, .53)), 0.0);
  vec3 light = vec3(localLighting.z * vec3(1., .98, .93)) + vec3(.16, .17, .16) * key
    + vec3(.43, .37, .28) * direct + vec3(.21, .18, .12) * cove;
  vec3 linearAlbedo = pow(max(albedo, vec3(0.0)), vec3(2.2));
  // Projecteurs : un cône de lumière chaude par tableau, depuis le plafond.
  vec3 spotLight = vec3(0.0);
  for (int i = 0; i < spotCount; i++) {
    vec4 s = spots[i];
    vec2 outward = vec2(sin(s.w), cos(s.w));
    vec3 fixture = vec3(s.x + outward.x * 1.3, localLighting.y + .1, s.z + outward.y * 1.3);
    vec3 target = vec3(s.x, s.y, s.z);
    vec3 toLight = fixture - p;
    float dist = length(toLight);
    vec3 beam = normalize(target - fixture);
    float cone = smoothstep(.935, .985, dot(-toLight / dist, beam));
    float facing = max(dot(normal, toLight / dist), 0.0);
    spotLight += vec3(1.0, .86, .66) * cone * facing * 1.25 / (1.0 + dist * dist * .012);
  }
  light = light * .72 + spotLight;
  // Coupure de courant : il ne reste qu'une faible lueur.
  float power = mix(.06, 1.0, effects.x);
  light *= power;
  // Incendie : lumière rouge orangé qui vacille, plus forte près du sol.
  float low = 1.0 - smoothstep(0.0, 4.5, p.y);
  vec3 fireLight = vec3(1.0, .09, .04) * (1.5 * low + .5) * fireFlicker(p);
  light = mix(light, light * vec3(.55, .1, .08) + fireLight, effects.y);
  vec3 lit = linearAlbedo * light * softShadow * EXPOSURE;
  bool reflectiveMetal = surface == 3 || surface == 6;
  if (reflectiveMetal || polished) {
    vec3 halfVector = normalize(lamp + normalize(eye - p));
    float glint = pow(max(dot(normal, halfVector), 0.0), reflectiveMetal ? 34.0 : 23.0);
    float reflection = (reflectiveMetal ? .50 : .16) * glint * (direct + .1);
    lit += mix(vec3(1.0, .88, .68), vec3(1.0, .12, .08), effects.y) * reflection * softShadow * power;
  }

  float haze = smoothstep(14.0, 85.0, viewDepth) * .76;
  vec3 display = pow(filmic(lit), vec3(1.0 / 2.2));
  vec3 fog = mix(vec3(.93, .925, .91) * mix(.08, 1.0, effects.x), vec3(.4, .02, .02), effects.y);
  fragment = vec4(mix(display, fog, haze), 1.0);
}
`;

// Passe de post-traitement : coup de contraste (noirs écrasés, clairs brûlés, couleurs saturées).
const postVertexSource = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

const postFragmentSource = `#version 300 es
precision highp float;
uniform sampler2D frame;
uniform vec2 contrast;
in vec2 uv;
out vec4 fragment;

void main() {
  float k = contrast.x;
  vec3 c = texture(frame, uv).rgb;
  float luma = dot(c, vec3(.299, .587, .114));
  c = mix(vec3(luma), c, 1.0 + .8 * k);
  c = (c - .5) * (1.0 + 3.2 * k) + .5;
  fragment = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;

export function cameraView(camera, aspect) {
  const sinYaw = Math.sin(camera.yaw);
  const cosYaw = Math.cos(camera.yaw);
  const sinPitch = Math.sin(camera.pitch);
  const cosPitch = Math.cos(camera.pitch);
  const horizontal = Math.max(.35, Math.tan(Math.PI / 6) * aspect);
  return {
    eye: [camera.x, 1.63, camera.z],
    right: [cosYaw, 0, sinYaw],
    up: [-sinYaw * sinPitch, cosPitch, cosYaw * sinPitch],
    forward: [sinYaw * cosPitch, sinPitch, -cosYaw * cosPitch],
    lens: [horizontal, Math.min(1.05, horizontal / aspect)],
  };
}

export function viewRay(view, x = 0, y = 0) {
  const direction = view.forward.map((value, i) =>
    value + x * view.lens[0] * view.right[i] + y * view.lens[1] * view.up[i]);
  const length = Math.hypot(...direction);
  return direction.map(value => value / length);
}

function link(gl, sources) {
  const program = gl.createProgram();
  for (const [kind, source] of sources) {
    const shader = compile(gl, kind, source);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const error = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(error);
  }
  return program;
}

function compile(gl, kind, source) {
  const shader = gl.createShader(kind);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const error = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(error);
  }
  return shader;
}


const PALETTES = [
  ['#1f2a44', '#c8553d', '#f2d0a4', '#588b8b', '#ffd5c2'],
  ['#2b2d42', '#8d99ae', '#edf2f4', '#ef233c', '#d90429'],
  ['#264653', '#2a9d8f', '#e9c46a', '#f4a261', '#e76f51'],
  ['#3d2c2e', '#a26769', '#d5b9b2', '#ece2d0', '#6d2e46'],
  ['#0b132b', '#1c2541', '#3a506b', '#5bc0be', '#e0e1dd'],
  ['#e8e1d3', '#c9a66b', '#8c5e3c', '#3c2a21', '#d9c7a7'],
  ['#f1e9da', '#2e294e', '#541388', '#d90368', '#ffd400'],
  ['#5f6b5a', '#a3b18a', '#dad7cd', '#3a5a40', '#344e41'],
];

function seeded(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

// Compositions abstraites, dans un espace de 213 × 128.
function drawAbstract(pen, seed) {
  const rnd = seeded(seed);
  const pal = PALETTES[Math.floor(rnd() * PALETTES.length)];
  const pick = () => pal[Math.floor(rnd() * pal.length)];
  const style = Math.floor(rnd() * 6);
  pen.fillStyle = pal[0];
  pen.fillRect(0, 0, 213, 128);
  if (style === 0) {
    // Champs de couleur superposés.
    const bands = 2 + Math.floor(rnd() * 2);
    for (let i = 0; i < bands; i++) {
      pen.fillStyle = pal[1 + (i % 4)];
      pen.globalAlpha = .85;
      const top = 10 + i * (108 / bands), h = 108 / bands - 8;
      pen.fillRect(18 + rnd() * 6, top, 177 - rnd() * 8, h);
    }
    pen.globalAlpha = 1;
  } else if (style === 1) {
    // Grille de lignes noires et aplats primaires.
    const xs = [0, 40 + rnd() * 40, 120 + rnd() * 40, 213], ys = [0, 30 + rnd() * 30, 80 + rnd() * 20, 128];
    pen.fillStyle = '#f2efe6';
    pen.fillRect(0, 0, 213, 128);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      if (rnd() < .35) { pen.fillStyle = ['#d62828', '#f7b801', '#1d3557'][Math.floor(rnd() * 3)]; pen.fillRect(xs[i], ys[j], xs[i + 1] - xs[i], ys[j + 1] - ys[j]); }
    }
    pen.fillStyle = '#111';
    for (const x of xs) pen.fillRect(x - 2, 0, 4, 128);
    for (const y of ys) pen.fillRect(0, y - 1.5, 213, 3);
  } else if (style === 2) {
    // Cercles et traits.
    for (let i = 0; i < 9; i++) {
      pen.beginPath();
      pen.arc(20 + rnd() * 173, 15 + rnd() * 98, 5 + rnd() * 26, 0, Math.PI * 2);
      pen.fillStyle = pick(); pen.globalAlpha = .55 + rnd() * .4; pen.fill();
    }
    pen.globalAlpha = 1; pen.strokeStyle = '#111'; pen.lineWidth = 1.4;
    for (let i = 0; i < 5; i++) { pen.beginPath(); pen.moveTo(rnd() * 213, rnd() * 128); pen.lineTo(rnd() * 213, rnd() * 128); pen.stroke(); }
  } else if (style === 3) {
    // Paysage : ciel, collines, astre.
    const sky = pen.createLinearGradient(0, 0, 0, 90);
    sky.addColorStop(0, pal[4]); sky.addColorStop(1, pal[3]);
    pen.fillStyle = sky; pen.fillRect(0, 0, 213, 128);
    pen.beginPath(); pen.arc(50 + rnd() * 110, 25 + rnd() * 20, 9 + rnd() * 8, 0, Math.PI * 2); pen.fillStyle = pal[2]; pen.fill();
    for (let layer = 0; layer < 3; layer++) {
      pen.beginPath(); pen.moveTo(0, 128);
      const base = 70 + layer * 16, amp = 12 - layer * 3, f = .02 + rnd() * .03, ph = rnd() * 6;
      for (let x = 0; x <= 213; x += 4) pen.lineTo(x, base - Math.sin(x * f + ph) * amp);
      pen.lineTo(213, 128); pen.closePath(); pen.fillStyle = pal[layer % 2 ? 1 : 0]; pen.globalAlpha = .9; pen.fill();
    }
    pen.globalAlpha = 1;
  } else if (style === 4) {
    // Carrés emboîtés.
    let w = 140, h = 112, cx = 106, cy = 66;
    for (let i = 1; i < 5; i++) {
      pen.fillStyle = pal[i % pal.length];
      pen.fillRect(cx - w / 2, cy - h / 2, w, h);
      w *= .72; h *= .72; cy += 5;
    }
  } else {
    // Lignes ondulantes.
    pen.lineWidth = 2;
    for (let path = 0; path < 12; path++) {
      pen.strokeStyle = pal[1 + path % 4];
      pen.beginPath();
      const amp = 6 + rnd() * 18, f = .02 + rnd() * .05, ph = rnd() * 6;
      for (let x = 0; x <= 213; x += 3) {
        const yy = 10 + path * 9.5 + Math.sin(x * f + ph) * amp;
        if (x === 0) pen.moveTo(x, yy); else pen.lineTo(x, yy);
      }
      pen.stroke();
    }
  }
  // Grain de toile.
  for (let i = 0; i < 260; i++) {
    pen.fillStyle = rnd() < .5 ? '#ffffff' : '#000000';
    pen.globalAlpha = .04 + rnd() * .05;
    pen.fillRect(rnd() * 213, rnd() * 128, .8 + rnd() * 2.5, .6);
  }
  pen.globalAlpha = 1;
}

// Plante en pot, dessinée en mètres (1,1 m × 1,7 m), fond transparent.
function drawPlant(pen, x, y, seed) {
  const rnd = seeded('plante-' + seed);
  const W = 1.4, H = 1.7;
  pen.save();
  pen.translate(x, y);
  pen.beginPath();
  pen.rect(0, 0, 512, 128);
  pen.clip();
  pen.clearRect(0, 0, 512, 128);
  pen.scale(512 / W, 128 / H);
  const species = Math.floor(rnd() * 2);
  const baseX = W / 2, baseY = H;
  const greens = [['#1f3b1c', '#3f6b30', '#6f9a4e'], ['#1d3320', '#356039', '#5f8f55'], ['#2a3f1a', '#4c6e2a', '#86a650']];
  // Tiges.
  pen.strokeStyle = '#3b3a22';
  pen.lineWidth = .012;
  const tips = [];
  const count = species === 0 ? 12 : 14;
  for (let i = 0; i < count; i++) {
    const tx = baseX + (rnd() - .5) * 1.25;
    const ty = .08 + rnd() * (species === 0 ? .8 : .55);
    tips.push([tx, ty]);
    pen.beginPath();
    pen.moveTo(baseX + (rnd() - .5) * .06, baseY);
    pen.quadraticCurveTo(baseX + (tx - baseX) * .2, (ty + baseY) / 2, tx, ty);
    pen.stroke();
  }
  const leaf = (cx, cy, len, wid, angle, tones, back) => {
    pen.save();
    pen.translate(cx, cy);
    pen.rotate(angle);
    const g = pen.createLinearGradient(0, -wid, len * .3, wid);
    g.addColorStop(0, back ? tones[0] : tones[2]);
    g.addColorStop(.55, tones[1]);
    g.addColorStop(1, tones[0]);
    pen.fillStyle = g;
    pen.beginPath();
    pen.moveTo(0, 0);
    pen.bezierCurveTo(len * .25, -wid, len * .75, -wid * .9, len, 0);
    pen.bezierCurveTo(len * .75, wid * .9, len * .25, wid, 0, 0);
    pen.fill();
    // Nervure centrale et secondaires.
    pen.strokeStyle = back ? '#2a3a22aa' : '#a9c48a99';
    pen.lineWidth = wid * .08;
    pen.beginPath(); pen.moveTo(0, 0); pen.lineTo(len * .95, 0); pen.stroke();
    pen.lineWidth = wid * .04;
    for (let k = 1; k < 6; k++) {
      const t = k / 6 * len;
      pen.beginPath(); pen.moveTo(t, 0); pen.lineTo(t + len * .1, -wid * .6); pen.stroke();
      pen.beginPath(); pen.moveTo(t, 0); pen.lineTo(t + len * .1, wid * .6); pen.stroke();
    }
    // Reflet.
    pen.fillStyle = '#ffffff1f';
    pen.beginPath();
    pen.ellipse(len * .45, -wid * .3, len * .25, wid * .18, 0, 0, Math.PI * 2);
    pen.fill();
    pen.restore();
  };
  // Feuilles de l'arrière vers l'avant : les plus sombres d'abord.
  const leaves = species === 0 ? 110 : 120;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < leaves / 2; i++) {
      const [tx, ty] = tips[Math.floor(rnd() * tips.length)];
      const t = .25 + rnd() * .75;
      const cx = baseX + (tx - baseX) * t + (rnd() - .5) * .08;
      const cy = baseY + (ty - baseY) * t + (rnd() - .5) * .06;
      const tones = greens[Math.floor(rnd() * greens.length)];
      const angle = Math.atan2(ty - baseY, tx - baseX) + (rnd() - .5) * 1.6;
      if (species === 0) leaf(cx, cy, .17 + rnd() * .12, .075 + rnd() * .035, angle, tones, pass === 0);
      else leaf(cx, cy, .3 + rnd() * .2, .03 + rnd() * .014, angle + (rnd() - .5) * .6, tones, pass === 0);
    }
  }
  pen.restore();
}

function drawIllustration(pen, x, y, { model, accent, image, aspect, seed }, images) {
  pen.save();
  pen.translate(x, y);
  pen.beginPath();
  pen.rect(0, 0, 512, 128);
  pen.clip();
  pen.fillStyle = '#181e2a';
  pen.fillRect(0, 0, 512, 128);
  const photo = images.get(image);
  if (photo) {
    const ratio = photo.width / photo.height / aspect;
    const w = Math.min(1, ratio) * 512;
    const h = Math.min(1, 1 / ratio) * 128;
    pen.drawImage(photo, (512 - w) / 2, (128 - h) / 2, w, h);
    pen.restore();
    return;
  }
  pen.scale(2.4, 1);
  const random = i => ((i * 163 + 59) % 491) / 491;
  const oval = (cx, cy, rx, ry, tone, fill = true) => {
    pen.beginPath();
    pen.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    pen[fill ? 'fillStyle' : 'strokeStyle'] = tone;
    if (fill) pen.fill();
    else pen.stroke();
  };
  if (['blackhole', 'stars', 'planet'].includes(model)) {
    for (let i = 0; i < 70; i++) oval(random(i) * 216, random(i * i + 10) * 128, i % 4 === 0 ? 1 : .45, .55, '#bbbfcb');
    if (model === 'blackhole') {
      const aura = pen.createRadialGradient(108, 68, 11, 108, 68, 57);
      aura.addColorStop(0, '#15131b');
      aura.addColorStop(.39, '#2b171b');
      aura.addColorStop(.52, '#fff0a1');
      aura.addColorStop(.63, '#ec7041');
      aura.addColorStop(.82, '#642631');
      aura.addColorStop(1, '#181e2a00');
      oval(108, 65, 66, 63, aura);
    } else if (model === 'planet') {
      const gradient = pen.createRadialGradient(93, 52, 4, 108, 64, 48);
      gradient.addColorStop(0, '#ead4b5');
      gradient.addColorStop(.76, '#a67f67');
      gradient.addColorStop(1, '#464047');
      oval(107, 64, 44, 44, gradient);
      for (let i = 0; i < 26; i++) oval(82 + random(i) * 49, 39 + random(i * 7) * 50, 2 + i % 9, 1.5 + i % 4, '#695b5d44');
    } else {
      for (let i = 0; i < 100; i++) {
        const angle = i * .29, radius = 4 + i * .48;
        oval(105 + Math.cos(angle) * radius, 64 + Math.sin(angle) * radius * .62, 1.5 + random(i) * 2, 1, i % 3 ? '#a4add177' : accent);
      }
    }
  } else if (model === 'map') {
    pen.strokeStyle = '#9bafa255';
    for (let i = 10; i < 214; i += 13) pen.strokeRect(i, 13, .2, 102);
    for (let j = 14; j < 119; j += 13) pen.strokeRect(10, j, 194, .2);
    for (let i = 0; i < 29; i++) {
      const a = i * 1.11;
      oval(105 + Math.cos(a) * (15 + i * 1.9), 64 + Math.sin(a) * (14 + i * .9), 1.1 + i % 4, 1 + i % 3, i % 3 ? accent : '#e5c88f');
    }
  } else {
    drawAbstract(pen, seed ?? model);
  }
  pen.restore();
}

function uploadSigns(gl, signs, images) {
  const atlas = document.createElement('canvas');
  const tileRows = Math.max(1, Math.ceil(signs.length / 2));
  const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const preferred = signs.some(sign => sign.illustration?.image) ? 4 : 2;
  const scale = Math.min(preferred, Math.floor(limit / Math.max(1024, tileRows * 128)));
  atlas.width = 1024 * scale;
  atlas.height = Math.max(1, Math.ceil(signs.length / 2)) * 128 * scale;
  const pen = atlas.getContext('2d');
  pen.scale(scale, scale);
  pen.imageSmoothingQuality = 'high';
  for (const [index, { title, caption, dark, illustration }] of signs.entries()) {
    const x = index % 2 * 512;
    const y = Math.floor(index / 2) * 128;
    if (illustration) {
      drawIllustration(pen, x, y, illustration, images);
      continue;
    }
    if (dark === 'plant') {
      drawPlant(pen, x, y, title);
      continue;
    }
    const sans = '"Helvetica Neue", Inter, Arial, sans-serif';
    if (dark === 'wall') {
      // Lettrage peint sur le mur : fond transparent, texte centré.
      pen.textAlign = 'center';
      pen.fillStyle = '#6d655b';
      pen.font = '500 15px ' + sans;
      if ('letterSpacing' in pen) pen.letterSpacing = '4px';
      pen.fillText(caption.toUpperCase(), x + 256, y + 34, 470);
      if ('letterSpacing' in pen) pen.letterSpacing = '1px';
      pen.fillStyle = '#2a2621';
      pen.font = '300 50px ' + sans;
      pen.fillText(title, x + 256, y + 94, 490);
      pen.textAlign = 'left';
      if ('letterSpacing' in pen) pen.letterSpacing = '0px';
    } else {
      // Cartel : carte sombre à filet fin.
      pen.fillStyle = '#24211d';
      pen.fillRect(x, y, 512, 128);
      pen.strokeStyle = '#4c463d';
      pen.lineWidth = 2;
      pen.strokeRect(x + 1, y + 1, 510, 126);
      pen.fillStyle = '#f1eadb';
      pen.font = '500 34px ' + sans;
      pen.fillText(title, x + 30, y + 60, 452);
      pen.fillStyle = '#b3a895';
      pen.font = '400 18px ' + sans;
      if ('letterSpacing' in pen) pen.letterSpacing = '2px';
      pen.fillText(caption.toUpperCase(), x + 30, y + 96, 452);
      if ('letterSpacing' in pen) pen.letterSpacing = '0px';
    }
  }
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.generateMipmap(gl.TEXTURE_2D);
  return texture;
}

function uploadMarble(gl, program, image) {
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  if (image) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE,
      new Uint8Array([236, 236, 236, 255]));
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
  if (anisotropy) {
    gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT,
      Math.min(4, gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  }
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.uniform1i(gl.getUniformLocation(program, 'marbleMap'), 1);
  gl.activeTexture(gl.TEXTURE0);
}

export function createRenderer(canvas, marbleImage, images) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true });
  if (!gl) throw new Error('WebGL 2 indisponible');
  const program = link(gl, [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]);
  const post = link(gl, [[gl.VERTEX_SHADER, postVertexSource], [gl.FRAGMENT_SHADER, postFragmentSource]]);
  gl.useProgram(post);
  gl.uniform1i(gl.getUniformLocation(post, 'frame'), 2);
  const contrastUniform = gl.getUniformLocation(post, 'contrast');
  const emptyVao = gl.createVertexArray();
  let target = null;
  // Image intermédiaire, créée seulement pendant un coup de contraste.
  function offscreen(width, height) {
    if (target?.width === width && target?.height === height) return target;
    if (target) {
      gl.deleteFramebuffer(target.buffer);
      gl.deleteTexture(target.color);
      gl.deleteRenderbuffer(target.depth);
    }
    const color = gl.createTexture();
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, color);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
    const buffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    target = { width, height, color, depth, buffer };
    return target;
  }
  gl.useProgram(program);
  const uniforms = Object.fromEntries(['eye', 'right', 'up', 'forward', 'lens'].map(name =>
    [name, gl.getUniformLocation(program, name)]));
  uploadMarble(gl, program, marbleImage);
  const localLighting = gl.getUniformLocation(program, 'localLighting');
  const contactCount = gl.getUniformLocation(program, 'contactCount');
  const floorContacts = gl.getUniformLocation(program, 'floorContacts[0]');
  const spotUniform = gl.getUniformLocation(program, 'spots[0]');
  const spotCount = gl.getUniformLocation(program, 'spotCount');
  const effectsUniform = gl.getUniformLocation(program, 'effects');
  const meshes = new Map();
  const components = 13;
  const stride = components * Float32Array.BYTES_PER_ELEMENT;

  function upload(chunk) {
    const { vertices, signs, contacts } = chunk;
    const texture = uploadSigns(gl, signs, images);
    const buffer = gl.createBuffer();
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    for (const [index, size, offset] of [[0, 3, 0], [1, 3, 3], [2, 3, 6], [3, 1, 9], [4, 1, 10], [5, 2, 11]]) {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, size, gl.FLOAT, false, stride, offset * Float32Array.BYTES_PER_ELEMENT);
    }
    const contactData = new Float32Array(contacts.slice(0, 32).flatMap(
      ({ x, z, width, depth }) => [x, z, width / 2, depth / 2]));
    const spotData = new Float32Array((chunk.spots ?? []).slice(0, 40).flatMap(({ x, y, z, yaw }) => [x, y, z, yaw]));
    const gpu = { chunk, texture, buffer, vao, contactData, spotData };
    meshes.set(chunk.id, gpu);
    return gpu;
  }

  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(.91, .905, .88, 1);

  return {
    refreshIllustration(paths) {
      const wanted = paths instanceof Set ? paths : new Set([paths]);
      for (const gpu of meshes.values()) {
        if (!gpu.chunk.signs.some(sign => wanted.has(sign.illustration?.image))) continue;
        gl.deleteTexture(gpu.texture);
        gpu.texture = uploadSigns(gl, gpu.chunk.signs, images);
      }
    },
    draw(view, chunks, effects = { light: 1, fire: 0, gray: 0, contrast: 0, time: 0 }) {
      const { clientWidth, clientHeight } = canvas;
      if (!clientWidth || !clientHeight) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.35,
        Math.sqrt(1600000 / (clientWidth * clientHeight)));
      const width = Math.max(1, Math.round(clientWidth * ratio));
      const height = Math.max(1, Math.round(clientHeight * ratio));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      const boosted = effects.contrast > .001;
      gl.useProgram(program);
      gl.bindFramebuffer(gl.FRAMEBUFFER, boosted ? offscreen(width, height).buffer : null);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      for (const name of ['eye', 'right', 'up', 'forward']) gl.uniform3fv(uniforms[name], view[name]);
      gl.uniform2fv(uniforms.lens, view.lens);
      for (const [id, gpu] of meshes) {
        if (chunks.some(chunk => chunk === gpu.chunk)) continue;
        gl.deleteTexture(gpu.texture);
        gl.deleteBuffer(gpu.buffer);
        gl.deleteVertexArray(gpu.vao);
        meshes.delete(id);
      }
      for (const chunk of chunks) {
        const { area, light, opaqueCount } = chunk;
        const gpu = meshes.get(chunk.id) ?? upload(chunk);
        const halfWidth = (area.maxX - area.minX) / 2;
        gl.uniform4f(localLighting, area.minX + halfWidth, light.height, light.ambient, halfWidth);
        // Les effets ne touchent que la salle du Futur.
        if (chunk.id === 'futur') gl.uniform4f(effectsUniform, effects.light, effects.fire, effects.gray, effects.time);
        else gl.uniform4f(effectsUniform, 1, 0, 0, effects.time);
        gl.uniform1i(contactCount, gpu.contactData.length / 4);
        if (gpu.contactData.length) gl.uniform4fv(floorContacts, gpu.contactData);
        gl.uniform1i(spotCount, gpu.spotData.length / 4);
        if (gpu.spotData.length) gl.uniform4fv(spotUniform, gpu.spotData);
        gl.bindTexture(gl.TEXTURE_2D, gpu.texture);
        gl.bindVertexArray(gpu.vao);
        gl.drawArrays(gl.TRIANGLES, 0, opaqueCount);
      }
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      for (const chunk of chunks) {
        const glassCount = chunk.vertices.length / components - chunk.opaqueCount;
        if (!glassCount) continue;
        gl.bindVertexArray(meshes.get(chunk.id).vao);
        gl.drawArrays(gl.TRIANGLES, chunk.opaqueCount, glassCount);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      if (!boosted) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(post);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, target.color);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform2f(contrastUniform, effects.contrast, effects.time);
      gl.bindVertexArray(emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.DEPTH_TEST);
    },
  };
}
