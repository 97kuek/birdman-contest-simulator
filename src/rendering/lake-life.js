import { BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage,
  Euler, Float32BufferAttribute, Group, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, Quaternion,
  Sphere, SphereGeometry, Vector3 } from 'three';

// Fictional club life on the lake: sprint canoes and kayaks training on
// closed loops beside the course, and a pair of dolphins that now and then
// porpoise twice. Facility frame: +x right of the ramp, -z along the flight,
// y = 0 on the water. Everything shares one opaque and one translucent draw.
const TAU = Math.PI * 2, GRAVITY = 9.81;
const PARK_Y = -60, PARK_Z = -280;
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Stadium loops at least 40 m off the centre line, clear of every race ring,
// yet within ~20° of the nose so a narrow portrait view still frames them.
export const LOOPS = Object.freeze({
  west: Object.freeze({ x: -50, z: -255, half: 145 }),
  east: Object.freeze({ x: 64, z: -180, half: 70 }),
});
export const CREWS = Object.freeze([
  { kind: 'k2', loop: 'west', lane: 6, speed: 4.2, start: 0, hull: 0xff5a36, jersey: 0x1f4f96, skin: 0xe7b38c, phone: true },
  { kind: 'c1', loop: 'east', lane: 3, speed: 3.1, start: .35, hull: 0xffc72c, jersey: 0xe6394a, skin: 0xc98b62, phone: true },
  { kind: 'k1', loop: 'west', lane: 3, speed: 3.6, start: .52, hull: 0x16b5c8, jersey: 0xffa51f, skin: 0xf0c39e, phone: true },
  { kind: 'k1', loop: 'east', lane: 6, speed: 3.4, start: .82, hull: 0x83cf3c, jersey: 0x283f90, skin: 0xa8714f, phone: false },
  { kind: 'k1', loop: 'west', lane: 9, speed: 3.3, start: .24, hull: 0xff7aa9, jersey: 0x0e8b78, skin: 0xe2a77e, phone: false },
].map(crew => Object.freeze(crew)));
// Seat positions are hull-local z, positive towards the stern.
const HULLS = Object.freeze({
  k1: Object.freeze({ length: 5.2, beam: .5, seats: [.2] }),
  k2: Object.freeze({ length: 6.5, beam: .54, seats: [-.85, .85] }),
  c1: Object.freeze({ length: 5.2, beam: .62, seats: [.3] }),
});
// Paddle cycles per second. A kayak cycle holds a left and a right stroke.
const strokeRate = crew => crew.speed / (crew.kind === 'c1' ? 2.5 : 4.6);
const RIPPLES = 3;

// Position and unit heading on a stadium loop of the given lane radius.
export function loopAt(loop, radius, s, out) {
  const h = loop.half, straight = 2 * h, turn = Math.PI * radius, length = 2 * (straight + turn);
  s = ((s % length) + length) % length;
  if (s < straight) {
    out.x = loop.x + radius; out.z = loop.z + h - s; out.dx = 0; out.dz = -1;
  } else if ((s -= straight) < turn) {
    const a = s / radius;
    out.x = loop.x + radius * Math.cos(a); out.z = loop.z - h - radius * Math.sin(a);
    out.dx = -Math.sin(a); out.dz = -Math.cos(a);
  } else if ((s -= turn) < straight) {
    out.x = loop.x - radius; out.z = loop.z - h + s; out.dx = 0; out.dz = 1;
  } else {
    const a = (s - straight) / radius;
    out.x = loop.x - radius * Math.cos(a); out.z = loop.z + h + radius * Math.sin(a);
    out.dx = Math.sin(a); out.dz = Math.cos(a);
  }
  return out;
}

export function crewAt(crew, t, out = {}) {
  const loop = LOOPS[crew.loop];
  return loopAt(loop, crew.lane, crew.start * 2 * (2 * loop.half + Math.PI * crew.lane) + crew.speed * t, out);
}

// Dolphin pair. Each event: two ballistic arcs per animal, the second animal
// lagging and swimming a little further from the course.
const spot = (x, z, hx, hz, lat) => {
  const n = Math.hypot(hx, hz);
  return Object.freeze({ x, z, hx: hx / n, hz: hz / n, lat });
};
export const DOLPHIN_SPOTS = Object.freeze([
  spot(-28, -320, -.35, -.94, -1), spot(30, -360, .42, -.91, 1),
  spot(-26, -470, -.3, -.95, -1), spot(22, -250, .5, -.87, 1),
]);
const PERIOD = 13, FIRST = 4, LAG = .3, DURATION = 1.5, GAP = .45, SWIM = 6.6, DEPTH = -1.05;
const RISE = GRAVITY * DURATION / 2;
const CROSS = (RISE - Math.sqrt(RISE * RISE + 2 * GRAVITY * DEPTH)) / GRAVITY;
const RING_LIFE = 2.6, DROP_LIFE = 1, ACTIVE = LAG + 2 * DURATION + GAP + RING_LIFE + .2;
const hash = n => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

function trackPoint(place, i, s, out) {
  const across = i * 1.6 * place.lat, along = s - i * .7;
  out.x = place.x + place.hx * along - place.hz * across;
  out.z = place.z + place.hz * along + place.hx * across;
  return out;
}

export function makePod() {
  return { spot: -1, local: 0, pods: [0, 1].map(() =>
    ({ visible: false, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, flex: 0 })) };
}

export function dolphinsAt(t, rain = false, out = makePod()) {
  const n = Math.floor((t - FIRST) / PERIOD), local = t - FIRST - n * PERIOD;
  const skip = n < 0 || local > ACTIVE || (rain && n % 2 !== 0) || hash(n) < .2;
  out.spot = skip ? -1 : Math.floor(hash(n + 71) * DOLPHIN_SPOTS.length);
  out.local = local;
  for (let i = 0; i < 2; i++) {
    const d = out.pods[i];
    d.visible = false;
    if (out.spot < 0) continue;
    const tau = local - i * LAG;
    if (tau < 0) continue;
    const arc = Math.floor(tau / (DURATION + GAP)), age = tau - arc * (DURATION + GAP);
    if (arc > 1 || age > DURATION) continue;
    const place = DOLPHIN_SPOTS[out.spot];
    trackPoint(place, i, SWIM * tau, d);
    d.y = DEPTH + RISE * age - GRAVITY / 2 * age * age;
    d.pitch = Math.atan2(RISE - GRAVITY * age, SWIM);
    d.yaw = Math.atan2(-place.hx, -place.hz);
    d.roll = (i ? -.14 : .1) * Math.sin(Math.PI * age / DURATION);
    d.flex = .15 * Math.sin(TAU * 2.3 * age);
    d.visible = true;
  }
  return out;
}

// ---- Geometry, built once ------------------------------------------------
const tint = new Color();
function collect(target, geometry, paint) {
  const { position, normal, color } = geometry.attributes;
  const base = target.position.length / 3;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    target.position.push(x, y, z);
    target.normal.push(normal.getX(i), normal.getY(i), normal.getZ(i));
    if (paint === undefined) target.colour.push(color.getX(i), color.getY(i), color.getZ(i));
    else {
      tint.set(typeof paint === 'function' ? paint(x, y, z) : paint);
      target.colour.push(tint.r, tint.g, tint.b);
    }
  }
  if (geometry.index) for (const k of geometry.index.array) target.index.push(base + k);
  else for (let k = 0; k < position.count; k++) target.index.push(base + k);
  geometry.dispose();
}
function part(target, pieces) {
  const start = target.position.length / 3;
  for (const [geometry, paint] of pieces) collect(target, geometry, paint);
  return { start, end: target.position.length / 3, hidden: false, weights: null };
}
function grid(position, colours, rows, columns) {
  const index = [];
  for (let i = 0; i < rows; i++) for (let k = 0; k < columns; k++) {
    const a = i * (columns + 1) + k, b = a + columns + 1;
    index.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
function sheet(points, triangles) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(points.flat(), 3));
  geometry.setIndex(triangles.flat());
  geometry.computeVertexNormals();
  return geometry;
}

// Lofted sprint hull: fine raised bow, pale sheer line, dark cockpits.
function hullGeometry({ length, beam, seats }, colour, sections, around) {
  const position = [], colours = [];
  const paint = new Color(colour), bottom = new Color(colour).multiplyScalar(.72);
  const dark = new Color(0x1a2630), white = new Color(0xfafaf4);
  for (let i = 0; i <= sections; i++) {
    const u = i / sections * 2 - 1, z = u * length / 2;
    const ratio = Math.max(.012, Math.pow(1 - u * u, u < 0 ? .75 : .5));
    const width = beam / 2 * ratio;
    const gunwale = .08 + .07 * u * u * (u < 0 ? 1.4 : 1), draft = .03 + .1 * (1 - u * u);
    const open = seats.some(seat => Math.abs(z - seat) < .38);
    for (let k = 0; k <= around; k++) {
      const a = k / around * TAU, c = Math.cos(a), s = Math.sin(a);
      let y = s >= 0 ? gunwale + .05 * s * ratio : gunwale + (gunwale + draft) * s;
      let shade = s >= 0 ? paint : bottom;
      if (Math.abs(s) < .2) shade = white;
      if (s > .2 && open && Math.abs(c) < .75) { y = gunwale - .01; shade = dark; }
      position.push(c * width, y, z);
      colours.push(shade.r, shade.g, shade.b);
    }
  }
  return grid(position, colours, sections, around);
}

const SHORTS = 0x1d2733, SHAFT = 0x23282e, BLADE = 0xf6f4ec, GLASSES = 0x14181d;
// Paddler frame: origin at the hip, -z forward.
function paddlerPieces(crew, kneel, detail) {
  const pieces = [
    [new CylinderGeometry(.16, .13, .5, detail, 2).scale(1, 1, .72).translate(0, .3, 0), (x, y) => y < .1 ? SHORTS : crew.jersey],
    [new CylinderGeometry(.045, .05, .09, 6).translate(0, .59, 0), crew.skin],
    [new SphereGeometry(.105, detail + 2, detail).translate(0, .72, -.01), crew.skin],
    [new SphereGeometry(.113, detail + 2, 4, 0, TAU, 0, Math.PI * .42).translate(0, .73, -.01), crew.hull],
    [new BoxGeometry(.13, .012, .09).translate(0, .755, -.13), crew.hull],
    [new BoxGeometry(.15, .028, .02).translate(0, .715, -.105), GLASSES],
  ];
  if (kneel) pieces.push([new BoxGeometry(.3, .16, .46).translate(0, -.08, -.12), SHORTS]);
  return pieces;
}
// Unit tube along +y, stretched between shoulder, elbow and hand each frame.
const armGeometry = () => new CylinderGeometry(1, 1, 1, 5, 1, true).translate(0, .5, 0);
// Double blade along x; the right blade tip sits at +1.24.
const doublePaddle = (colour, detail) => [
  [new CylinderGeometry(.016, .016, 2.2, 5).rotateZ(Math.PI / 2), SHAFT],
  [new SphereGeometry(1, detail, 4).scale(.24, .09, .02).translate(-1, 0, 0), x => x < -1.12 ? colour : BLADE],
  [new SphereGeometry(1, detail, 4).scale(.24, .09, .02).translate(1, 0, 0), x => x > 1.12 ? colour : BLADE],
];
// Single blade: T-grip at the origin, tip at y = -1.47.
const singlePaddle = (colour, detail) => [
  [new CylinderGeometry(.017, .017, 1.3, 5).translate(0, -.65, 0), SHAFT],
  [new BoxGeometry(.13, .035, .04), SHAFT],
  [new SphereGeometry(1, detail, 4).scale(.1, .26, .02).translate(0, -1.21, 0), (x, y) => y < -1.33 ? colour : BLADE],
];

// Radius over length from beak to tail stock: beak, melon, deep chest, slim peduncle.
const PROFILE = [[0, .006], [.04, .017], [.09, .025], [.13, .045], [.2, .075], [.3, .098], [.42, .105],
  [.55, .094], [.68, .07], [.8, .045], [.9, .028], [1, .018]];
function radiusAt(u) {
  for (let i = 1; i < PROFILE.length; i++) {
    if (u <= PROFILE[i][0]) {
      const [u0, r0] = PROFILE[i - 1], [u1, r1] = PROFILE[i];
      return r0 + (r1 - r0) * (u - u0) / (u1 - u0);
    }
  }
  return PROFILE.at(-1)[1];
}
const BACK = 0x3a8fd0, BELLY = 0xfdf3e4, FIN = 0x2d74b4, EYE = 0x13202c;
function dolphinPieces(sections, around) {
  const L = 2.6, position = [], colours = [];
  const back = new Color(BACK), belly = new Color(BELLY), eye = new Color(EYE), shade = new Color();
  const eyeRow = Math.round(.15 * sections);
  for (let i = 0; i <= sections; i++) {
    const u = i / sections, r = radiusAt(u) * L, z = -L / 2 + u * L;
    const centre = L * (.012 * Math.sin(Math.PI * u) - (u < .1 ? .014 * (1 - u / .1) : 0));
    for (let k = 0; k <= around; k++) {
      const a = k / around * TAU, c = Math.cos(a), s = Math.sin(a);
      position.push(.9 * r * c, centre + r * s, z);
      shade.lerpColors(belly, back, smooth(-.55, -.05, s));
      if (i === eyeRow && s > .15 && s < .6 && Math.abs(c) > .75) shade.copy(eye);
      colours.push(shade.r, shade.g, shade.b);
    }
  }
  const pieces = [[grid(position, colours, sections, around)]];
  pieces.push([sheet([[0, .27, -.12], [0, .47, .14], [0, .2, .4], [0, .57, .42]], [[0, 1, 2], [1, 3, 2]]), FIN]);
  for (const s of [-1, 1]) {
    pieces.push([sheet([[s * .2, -.12, -.6], [s * .17, -.12, -.42], [s * .5, -.3, -.3]], [[0, 1, 2]]), FIN]);
    pieces.push([sheet([[0, 0, 1.18], [s * .18, 0, 1.24], [s * .42, -.02, 1.52], [0, 0, 1.42]],
      [[0, 1, 2], [0, 2, 3]]), FIN]);
  }
  return pieces;
}

// Preset droplet directions, reused by every splash.
const DROPS = Array.from({ length: 12 }, (_, j) => {
  const a = j * 2.39996, r = .5 + (j % 4) * .35;
  return Object.freeze({ x: Math.cos(a) * r, z: Math.sin(a) * r, up: 2.2 + (j % 5) * .55, size: .05 + (j % 3) * .02 });
});

export function lakeLife(mobile = false) {
  const crews = mobile ? CREWS.filter(crew => crew.phone) : CREWS;
  const detail = mobile ? 6 : 8;
  const solid = { position: [], normal: [], colour: [], index: [] };
  const paddles = [];
  const rigs = crews.map((crew, n) => {
    const shape = HULLS[crew.kind], single = crew.kind === 'c1';
    const hull = part(solid, [[hullGeometry(shape, crew.hull, mobile ? 12 : 18, mobile ? 8 : 10)]]);
    const seats = shape.seats.map((z, s) => {
      const tips = (single ? [1] : [-1, 1]).map(side => ({ crew: CREWS.indexOf(crew), seat: s, side, tip: 0 }));
      paddles.push(...tips);
      return {
        z, tips,
        body: part(solid, paddlerPieces(crew, single, detail)),
        paddle: part(solid, single ? singlePaddle(crew.hull, detail) : doublePaddle(crew.hull, detail)),
        arms: [0, 1, 2, 3].map(i => part(solid, [[armGeometry(), i % 2 ? crew.skin : crew.jersey]])),
      };
    });
    return { crew, shape, canoe: single, hull, seats, rate: strokeRate(crew), phase: n * 1.7, seed: n * 2.3 };
  });
  const dolphins = [0, 1].map(() => {
    const body = part(solid, dolphinPieces(mobile ? 14 : 22, mobile ? 10 : 14));
    body.weights = new Float32Array(body.end - body.start);
    return body;
  });

  const rest = new Float32Array(solid.position), restNormal = new Float32Array(solid.normal);
  for (const body of dolphins) {
    for (let v = body.start; v < body.end; v++) {
      const t = Math.min(1, Math.max(0, (rest[v * 3 + 2] - .1) / 1.4));
      body.weights[v - body.start] = t * t;
    }
  }
  const bounds = () => new Sphere(new Vector3(4, 0, PARK_Z), 280);
  const solidShape = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array(rest), 3).setUsage(DynamicDrawUsage);
  const normal = new BufferAttribute(new Float32Array(restNormal), 3).setUsage(DynamicDrawUsage);
  solidShape.setAttribute('position', position);
  solidShape.setAttribute('normal', normal);
  solidShape.setAttribute('color', new Float32BufferAttribute(solid.colour, 3));
  solidShape.setIndex(solid.index);
  solidShape.boundingSphere = bounds();
  const solidMesh = new Mesh(solidShape,
    new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, emissive: 0x15191c }));
  solidMesh.name = '湖上の艇とイルカ';
  solidMesh.layers.enable(1);

  // Translucent water marks: bow waves, paddle and dolphin rings, droplets.
  const sides = mobile ? 12 : 20, dropsPerSplash = mobile ? 5 : 9;
  const ringCount = rigs.length * RIPPLES + 8, dropCount = 8 * dropsPerSplash;
  const wakeBase = 0, ringBase = rigs.length * 16, dropBase = ringBase + ringCount * 3 * sides;
  const vertexCount = dropBase + dropCount * 6;
  const waterIndex = [];
  for (let w = 0; w < rigs.length * 2; w++) {
    const v = wakeBase + w * 8;
    for (let s = 0; s < 3; s++) {
      const a = v + s * 2;
      waterIndex.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  for (let r = 0; r < ringCount; r++) {
    const v = ringBase + r * 3 * sides;
    for (let k = 0; k < sides; k++) {
      const a = v + k * 3, b = v + ((k + 1) % sides) * 3;
      for (let band = 0; band < 2; band++) waterIndex.push(a + band, b + band, a + band + 1, a + band + 1, b + band, b + band + 1);
    }
  }
  for (let d = 0; d < dropCount; d++) {
    const v = dropBase + d * 6;
    for (const [a, b, c] of [[2, 0, 4], [2, 4, 1], [2, 1, 5], [2, 5, 0], [3, 4, 0], [3, 1, 4], [3, 5, 1], [3, 0, 5]])
      waterIndex.push(v + a, v + b, v + c);
  }
  const wpos = new Float32Array(vertexCount * 3), wcol = new Float32Array(vertexCount * 4);
  tint.set(0xf2fbff);
  for (let v = 0; v < vertexCount; v++) {
    wcol[v * 4] = tint.r; wcol[v * 4 + 1] = tint.g; wcol[v * 4 + 2] = tint.b;
    wpos[v * 3 + 1] = PARK_Y; wpos[v * 3 + 2] = PARK_Z;
  }
  const waterShape = new BufferGeometry();
  const waterPosition = new BufferAttribute(wpos, 3).setUsage(DynamicDrawUsage);
  const waterColour = new BufferAttribute(wcol, 4).setUsage(DynamicDrawUsage);
  waterShape.setAttribute('position', waterPosition);
  waterShape.setAttribute('color', waterColour);
  waterShape.setIndex(waterIndex);
  waterShape.boundingSphere = bounds();
  const waterMesh = new Mesh(waterShape, new MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide }));
  waterMesh.name = '湖上の波紋としぶき';
  waterMesh.renderOrder = 1;
  const ringLive = new Uint8Array(ringCount), dropLive = new Uint8Array(dropCount);
  const cosT = new Float32Array(sides), sinT = new Float32Array(sides);
  for (let k = 0; k < sides; k++) { cosT[k] = Math.cos(k / sides * TAU); sinT[k] = Math.sin(k / sides * TAU); }

  // ---- Per-frame helpers, no allocation ----------------------------------
  const out = position.array, outNormal = normal.array;
  function place(body, m, flex = 0) {
    const e = m.elements, w = body.weights;
    const ia = 1 / Math.hypot(e[0], e[1], e[2]), ib = 1 / Math.hypot(e[4], e[5], e[6]), ic = 1 / Math.hypot(e[8], e[9], e[10]);
    for (let v = body.start, i = v * 3; v < body.end; v++, i += 3) {
      const x = rest[i], y = rest[i + 1] + (w ? w[v - body.start] * flex : 0), z = rest[i + 2];
      out[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
      out[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      out[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      const nx = restNormal[i] * ia, ny = restNormal[i + 1] * ib, nz = restNormal[i + 2] * ic;
      outNormal[i] = e[0] * nx + e[4] * ny + e[8] * nz;
      outNormal[i + 1] = e[1] * nx + e[5] * ny + e[9] * nz;
      outNormal[i + 2] = e[2] * nx + e[6] * ny + e[10] * nz;
    }
    body.hidden = false;
  }
  function hide(body) {
    if (body.hidden) return;
    for (let i = body.start * 3; i < body.end * 3; i += 3) { out[i] = 0; out[i + 1] = PARK_Y; out[i + 2] = PARK_Z; }
    body.hidden = true;
  }
  const tipY = (m, x, y, z) => { const e = m.elements; return e[1] * x + e[5] * y + e[9] * z + e[13]; };
  function mark(v, x, y, z, alpha) {
    const i = v * 3;
    wpos[i] = x; wpos[i + 1] = y; wpos[i + 2] = z;
    wcol[v * 4 + 3] = alpha;
  }
  function ring(slot, x, z, radius, width, alpha) {
    const inner = Math.max(0, radius - width), outer = radius + .7 * width;
    for (let k = 0, v = ringBase + slot * 3 * sides; k < sides; k++, v += 3) {
      const c = cosT[k], s = sinT[k];
      mark(v, x + c * inner, .05, z + s * inner, 0);
      mark(v + 1, x + c * radius, .05, z + s * radius, alpha);
      mark(v + 2, x + c * outer, .05, z + s * outer, 0);
    }
    ringLive[slot] = 1;
  }
  function clearRing(slot) {
    if (!ringLive[slot]) return;
    for (let v = ringBase + slot * 3 * sides, end = v + 3 * sides; v < end; v++) mark(v, 0, PARK_Y, PARK_Z, 0);
    ringLive[slot] = 0;
  }
  function drop(slot, x, y, z, size, alpha) {
    const v = dropBase + slot * 6, tall = 1.7 * size;
    mark(v, x + size, y, z, alpha); mark(v + 1, x - size, y, z, alpha);
    mark(v + 2, x, y + tall, z, alpha); mark(v + 3, x, y - tall, z, alpha);
    mark(v + 4, x, y, z + size, alpha); mark(v + 5, x, y, z - size, alpha);
    dropLive[slot] = 1;
  }
  function clearDrop(slot) {
    if (!dropLive[slot]) return;
    for (let v = dropBase + slot * 6; v < dropBase + slot * 6 + 6; v++) mark(v, 0, PARK_Y, PARK_Z, 0);
    dropLive[slot] = 0;
  }

  const pose = { x: 0, z: 0, dx: 0, dz: -1 }, past = { x: 0, z: 0, dx: 0, dz: -1 }, point = { x: 0, z: 0 };
  const boat = new Matrix4(), local = new Matrix4(), world = new Matrix4(), segment = new Matrix4();
  const euler = new Euler(), turn = new Quaternion(), unit = new Vector3(1, 1, 1), at = new Vector3();
  const shoulderL = new Vector3(), shoulderR = new Vector3(), handL = new Vector3(), handR = new Vector3();
  const centre = new Vector3(), axisX = new Vector3(), axisY = new Vector3(), axisZ = new Vector3();
  const elbow = new Vector3(), sx = new Vector3(), sy = new Vector3(), sz = new Vector3(), up = new Vector3(0, 1, 0);
  const pod = makePod();

  function frame(x, y, z, origin) {
    local.makeBasis(x, y, z).setPosition(origin);
    world.multiplyMatrices(boat, local);
  }
  function limb(body, a, b, radius) {
    sy.subVectors(b, a);
    sx.crossVectors(sy, up);
    if (sx.lengthSq() < 1e-9) sx.set(1, 0, 0);
    sx.normalize();
    sz.crossVectors(sx, sy).normalize().multiplyScalar(radius);
    sx.multiplyScalar(radius);
    segment.makeBasis(sx, sy, sz).setPosition(a);
    world.multiplyMatrices(boat, segment);
    place(body, world);
  }
  function arm(arms, i, shoulder, hand, side) {
    elbow.addVectors(shoulder, hand).multiplyScalar(.5);
    elbow.x += side * .11;
    elbow.y -= .05;
    limb(arms[i], shoulder, elbow, .047);
    limb(arms[i + 1], elbow, hand, .039);
  }
  function seatPaddler(seat, hip, pitch, yaw, roll) {
    euler.set(pitch, yaw, roll, 'YXZ');
    local.compose(at.set(0, hip, seat.z), turn.setFromEuler(euler), unit);
    shoulderL.set(-.19, .5, 0).applyMatrix4(local);
    shoulderR.set(.19, .5, 0).applyMatrix4(local);
    world.multiplyMatrices(boat, local);
    place(seat.body, world);
  }
  // Double blade: the shaft sweeps (psi) and tilts (rho) so the blades
  // alternate, entering near the feet and leaving beside the hip.
  function kayak(seat, phi) {
    const psi = .45 * Math.cos(phi), rho = .9 * Math.sin(phi), s = Math.sin(phi);
    seatPaddler(seat, .04, -.2 - .05 * Math.abs(s), -.55 * psi, .07 * s);
    const c = Math.cos(rho);
    axisX.set(c * Math.cos(psi), Math.sin(rho), c * Math.sin(psi));
    axisZ.set(0, 0, 1).addScaledVector(axisX, -axisX.z).normalize();
    axisY.crossVectors(axisZ, axisX);
    centre.set(0, .52, seat.z - .36);
    frame(axisX, axisY, axisZ, centre);
    place(seat.paddle, world);
    seat.tips[0].tip = tipY(world, -1.24, 0, 0);
    seat.tips[1].tip = tipY(world, 1.24, 0, 0);
    handL.copy(centre).addScaledVector(axisX, -.4);
    handR.copy(centre).addScaledVector(axisX, .4);
    arm(seat.arms, 0, shoulderL, handL, -1);
    arm(seat.arms, 2, shoulderR, handR, 1);
  }
  // Single blade on the right: catch forward, pull to the hip, lift and return.
  function canoe(seat, phi) {
    const c = Math.cos(phi), theta = .55 * c, lift = .6 * Math.max(0, -Math.sin(phi));
    seatPaddler(seat, .32, -(.3 + .14 * c), .22 * c, -.05);
    centre.set(.1, 1 + lift, seat.z - .3 + .12 * c);
    axisY.set(-.22, Math.cos(theta), Math.sin(theta)).normalize();
    axisZ.set(0, 0, 1).addScaledVector(axisY, -axisY.z).normalize();
    axisX.crossVectors(axisY, axisZ);
    frame(axisX, axisY, axisZ, centre);
    place(seat.paddle, world);
    seat.tips[0].tip = tipY(world, 0, -1.47, 0);
    handR.copy(centre).addScaledVector(axisY, -.62);
    arm(seat.arms, 0, shoulderL, centre, -1);
    arm(seat.arms, 2, shoulderR, handR, 1);
  }

  function crewFrame(rig, r, t, rain) {
    const { crew, shape } = rig;
    crewAt(crew, t, pose);
    const phi = TAU * rig.rate * t + rig.phase, s = Math.sin(phi);
    const surge = rig.canoe ? Math.cos(phi) : Math.cos(2 * phi);
    euler.set(.012 * Math.sin(1.9 * t + rig.seed) + .006 * surge, Math.atan2(-pose.dx, -pose.dz),
      rig.canoe ? -.035 + .015 * s : .03 * s, 'YXZ');
    boat.compose(at.set(pose.x, .02 * Math.sin(1.6 * t + rig.seed), pose.z), turn.setFromEuler(euler), unit);
    place(rig.hull, boat);
    for (let i = 0; i < rig.seats.length; i++) (rig.canoe ? canoe : kayak)(rig.seats[i], phi);

    // Bow waves fan out at a shallow angle and fade behind the stern.
    const fx = pose.dx, fz = pose.dz, length = shape.length + 6;
    const bx = pose.x + fx * shape.length * .48, bz = pose.z + fz * shape.length * .48;
    const strength = rain ? .22 : .38;
    for (let side = -1, w = r * 2; side <= 1; side += 2, w++) {
      for (let k = 0; k < 4; k++) {
        const f = k / 3, along = f * length, lateral = side * (.16 + f * length * .27), width = .1 + .45 * f;
        const alpha = strength * Math.pow(1 - f, 1.3) * Math.min(1, .3 + 6 * f);
        const cx = bx - fx * along, cz = bz - fz * along, v = wakeBase + w * 8 + k * 2;
        mark(v, cx - fz * (lateral - side * width / 2), .05, cz + fx * (lateral - side * width / 2), alpha);
        mark(v + 1, cx - fz * (lateral + side * width / 2), .05, cz + fx * (lateral + side * width / 2), 0);
      }
    }
    // Rings left where the last blades pulled, fixed to the water.
    const step = rig.canoe ? TAU : Math.PI, speed = TAU * rig.rate, life = RIPPLES * step / speed;
    const last = Math.floor((phi - Math.PI / 2) / step), seatZ = shape.seats[0] - .1;
    for (let j = 0; j < RIPPLES; j++) {
      const k = last - j, age = (phi - Math.PI / 2 - k * step) / speed, f = age / life;
      crewAt(crew, t - age, past);
      const side = rig.canoe ? .5 : (k & 1 ? 1 : -1);
      ring(r * RIPPLES + j, past.x - past.dz * side - past.dx * seatZ, past.z + past.dx * side - past.dz * seatZ,
        .25 + 1.5 * Math.sqrt(age), .18 + .1 * f, (rain ? .3 : .5) * (1 - f) * (1 - f) * Math.min(1, 8 * age));
    }
  }

  function dolphinFrame(rain) {
    for (let i = 0; i < 2; i++) {
      const d = pod.pods[i];
      if (!d.visible) { hide(dolphins[i]); continue; }
      euler.set(d.pitch, d.yaw, d.roll, 'YXZ');
      world.compose(at.set(d.x, d.y, d.z), turn.setFromEuler(euler), unit);
      place(dolphins[i], world, d.flex);
    }
    const first = rigs.length * RIPPLES;
    for (let e = 0; e < 8; e++) {
      const i = e >> 2, arc = (e >> 1) & 1, entry = e & 1;
      const time = i * LAG + arc * (DURATION + GAP) + (entry ? DURATION - CROSS : CROSS);
      const age = pod.local - time;
      const active = pod.spot >= 0 && age >= 0;
      if (active) trackPoint(DOLPHIN_SPOTS[pod.spot], i, SWIM * (time - i * LAG), point);
      if (active && age < RING_LIFE) {
        const f = age / RING_LIFE;
        ring(first + e, point.x, point.z, .45 + 1.7 * Math.sqrt(age), .22 + .12 * f, (rain ? .4 : .62) * (1 - f) * (1 - f));
      } else clearRing(first + e);
      const heading = DOLPHIN_SPOTS[Math.max(0, pod.spot)], carry = entry ? .8 : 1.8;
      for (let j = 0; j < dropsPerSplash; j++) {
        const slot = e * dropsPerSplash + j, p = DROPS[j];
        const y = p.up * age - GRAVITY / 2 * age * age;
        if (!active || age >= DROP_LIFE || y <= 0) { clearDrop(slot); continue; }
        drop(slot, point.x + (p.x + heading.hx * carry) * age, y, point.z + (p.z + heading.hz * carry) * age,
          p.size * (1 + .6 * age), (rain ? .6 : .85) * (1 - age / DROP_LIFE));
      }
    }
  }

  const group = new Group();
  group.name = '湖上のカヌーとイルカ';
  group.add(solidMesh, waterMesh);
  function update(t, weather) {
    const night = weather?.period === 'night';
    group.visible = !night;
    if (night) return;
    const rain = !!weather?.rain;
    for (let r = 0; r < rigs.length; r++) crewFrame(rigs[r], r, t, rain);
    dolphinsAt(t, rain, pod);
    dolphinFrame(rain);
    position.needsUpdate = true;
    normal.needsUpdate = true;
    waterPosition.needsUpdate = true;
    waterColour.needsUpdate = true;
  }
  group.userData.update = update;
  group.userData.paddles = paddles;
  group.userData.dolphins = pod;
  group.userData.dispose = () => {
    for (const mesh of [solidMesh, waterMesh]) { mesh.geometry.dispose(); mesh.material.dispose(); }
  };
  update(0, { period: 'day' });
  return group;
}
