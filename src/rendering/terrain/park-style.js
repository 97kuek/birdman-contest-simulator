import { Color, SRGBColorSpace } from 'three';

// One bright summer palette for the photographed ground, tree crowns and
// buildings. Hex values are sRGB. Shaders receive linear copies.
export const park = {
  grass: 0x86b64a, forest: 0x3f7c3e, earth: 0xad8f5f, paved: 0x8e928d,
  wall: 0xeee3cb, shadowLift: 0x1d2f4a,
  canopy: {
    broad: ['#2c5638', '#3f7444', '#5f9a48', '#8dc254', '#c3e27a'],
    pine: ['#22493a', '#2f5e48', '#477d52', '#6d9e5a', '#a3c672'],
  },
  walls: [0xefe6d3, 0xe6d6b8, 0xd8dccb, 0xcfd8de, 0xe9cfb6, 0xf4efe4],
  roofs: [0x6f7c8a, 0x7a8590, 0x6d88a3, 0x66737f, 0xb8735a, 0x5e9592, 0x94705b, 0x6c8774],
  flatRoof: 0xb9bbb3,
  awnings: [0x2f8f83, 0xcf5f3e, 0x2f6fa8, 0xdca43a],
  panes: [0x4a6f82, 0x35596e, 0x5a7d8c, 0x41616f, 0x2f4f63],
  trim: { slate: 0x3d4b5c, lead: 0x5b6b7a, fascia: 0xdcd2c2, sash: 0x6b5444, stone: 0xefe6d2 },
};

export function linear(hex) {
  const c = new Color().setHex(hex, SRGBColorSpace);
  return [c.r, c.g, c.b];
}

export const luma = ([r, g, b]) => .3*r + .55*g + .15*b;
export const glsl = hex => `vec3(${linear(hex).map(v => v.toFixed(4)).join(',')})`;

// Integer-metre hash, stable for negative and fractional survey coordinates.
export function parkTone(x, z, list) {
  let h = Math.imul(Math.round(x) | 0, 73856093) ^ Math.imul(Math.round(z) | 0, 19349663);
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return list[((h ^ h >>> 16) >>> 0) % list.length];
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t*t*(3 - 2*t);
};
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const plane = (tint, l) => tint.map(v => v * Math.min(1.15, Math.max(.55, Math.sqrt(l / luma(tint)))));

// Reference for the shader below. Photographed greens, bare soil and pale
// paving become flat colour fields with a compressed share of photo detail.
export function gradeGround(c, amount, woods = 0) {
  const [r, g, b] = c;
  const l = luma(c) + 1e-4;
  const hi = Math.max(r, g, b), sat = (hi - Math.min(r, g, b)) / (hi + .001);
  // The offset keeps near-black photo shadow out of the green class.
  const leaf = smooth(.02, .12, (g - Math.max(r, b)) / (hi + .02));
  const pale = (1 - leaf) * smooth(.14, .42, l) * (1 - smooth(.12, .3, sat));
  const bare = (1 - leaf) * (1 - pale) * smooth(.06, .2, sat) * smooth(0, .04, r - b);
  const lift = linear(park.shadowLift), dark = 1 - smooth(0, .09, l);
  let out = c.map((v, i) => v / (1 + 1.4 * Math.max(0, l - .28)) + lift[i] * dark);
  out = mix(out, plane(mix(linear(park.grass), linear(park.forest), woods), l), leaf);
  out = mix(out, plane(linear(park.earth), l), bare);
  out = mix(out, plane(linear(park.paved), l), pale);
  return mix(c, out, amount);
}

export const parkGroundChunk = `
#ifndef PARK_GROUND
#define PARK_GROUND
float parkLuma(vec3 c) { return dot(c, vec3(.3,.55,.15)); }
vec3 parkPlane(vec3 tint, float l) { return tint * clamp(sqrt(l / parkLuma(tint)), .55, 1.15); }
vec3 parkGround(vec3 c, float amount, float woods) {
  float l = parkLuma(c) + .0001;
  float hi = max(c.r, max(c.g, c.b));
  float sat = (hi - min(c.r, min(c.g, c.b))) / (hi + .001);
  float leaf = smoothstep(.02, .12, (c.g - max(c.r, c.b)) / (hi + .02));
  float pale = (1. - leaf) * smoothstep(.14, .42, l) * (1. - smoothstep(.12, .3, sat));
  float bare = (1. - leaf) * (1. - pale) * smoothstep(.06, .2, sat) * smoothstep(0., .04, c.r - c.b);
  vec3 tone = c / (1. + 1.4 * max(0., l - .28)) + ${glsl(park.shadowLift)} * (1. - smoothstep(0., .09, l));
  tone = mix(tone, parkPlane(mix(${glsl(park.grass)}, ${glsl(park.forest)}, woods), l), leaf);
  tone = mix(tone, parkPlane(${glsl(park.earth)}, l), bare);
  tone = mix(tone, parkPlane(${glsl(park.paved)}, l), pale);
  return mix(c, tone, amount);
}
#endif`;

// Survey facades: soften the photographic contrast and paint pale walls cream.
export const parkFacadeChunk = parkGroundChunk + `
#ifndef PARK_FACADE
#define PARK_FACADE
vec3 parkFacade(vec3 c) {
  float l = parkLuma(c) + .0001;
  float hi = max(c.r, max(c.g, c.b));
  float sat = (hi - min(c.r, min(c.g, c.b))) / (hi + .001);
  float pale = smoothstep(.16, .45, l) * (1. - smoothstep(.15, .35, sat));
  vec3 tone = c / (1. + 1.2 * max(0., l - .3));
  return mix(tone, parkPlane(${glsl(park.wall)}, l), .75 * pale);
}
#endif`;

// Grade a photographed material once, ahead of any later colour passes.
export function gradePhoto(material, amount) {
  const previous = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|parkPhoto';
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + parkGroundChunk)
      .replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb = parkGround(diffuseColor.rgb, ${amount.toFixed(2)}, 0.);`);
  };
  material.needsUpdate = true;
}

export function paintFacades(material) {
  const previous = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|parkFacade';
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + parkFacadeChunk)
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = parkFacade(diffuseColor.rgb);');
  };
  material.needsUpdate = true;
}

// Stylised crowns: overlapping lobes, each painted as a dark rim, a body
// and a western highlight. Few large strokes stay stable when mipmapped.
export function crownStrokes(random) {
  const strokes = [];
  for (let type = 0; type < 4; type++) {
    const pine = type === 2;
    const shades = pine ? park.canopy.pine : park.canopy.broad;
    const lobes = [];
    if (pine) {
      for (let t = 0; t < 5; t++) {
        const y = 98 - t*15, w = 40 - t*7.5;
        for (const side of [-1, 0, 1]) lobes.push([side*w*.52 + (random() - .5)*4, y - Math.abs(side)*3, w*(side ? .46 : .58)]);
      }
      lobes.push([0, 24, 8]);
    } else {
      const sx = type === 3 ? .76 : 1, sy = type === 3 ? 1.1 : 1;
      lobes.push([0, 64, 29*sx]);
      for (let k = 0; k < 9; k++) {
        const a = k / 9 * Math.PI*2 + random()*.4;
        const x = Math.cos(a)*25*sx, y = 64 + Math.sin(a)*24*sy;
        if (type === 1 && (x < -14 && y < 50 || x > 14 && y > 78)) continue;
        lobes.push([x, y, (14 + random()*5)*Math.min(sx, 1)]);
      }
    }
    // Back lobes first. The lower front lobes overlap them with a rim.
    lobes.sort((a, b) => a[1] - b[1]);
    for (const [x, y, r] of lobes) {
      const sun = .5 - .45*x/42 - .55*(y - 62)/42;
      const body = sun > .62 ? 2 : 1;
      strokes.push({ type, x, y, r, color: shades[0] });
      strokes.push({ type, x: x - r*.12, y: y - r*.14, r: r*.84, color: shades[body] });
      strokes.push({ type, x: x - r*.26, y: y - r*.3, r: r*.5, color: shades[body + 1] });
      if (sun > .78) strokes.push({ type, x: x - r*.38, y: y - r*.42, r: r*.22, color: shades[4] });
    }
  }
  return strokes;
}
