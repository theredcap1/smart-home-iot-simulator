// ============================================================================
// Procedural PBR textures, generated locally on canvases (no image files, no
// network). Every material gets a near-white albedo map (the hex colour passed
// by the caller stays as the tint), a normal map computed from a height field,
// and a roughness map. Maps are baked once per kind and shared between
// materials. Box UVs are rescaled in world units by builders.js using
// material.userData.tileSize (metres per tile), so the texel density is the
// same on a 10 m floor and on a 6 cm table leg.
// ============================================================================
import * as THREE from 'three';

// ---------------- tileable noise ----------------
function hash(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const fade = t => t * t * (3 - 2 * t);
const mod = (a, n) => ((a % n) + n) % n;
const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => fade(clamp01((x - a) / (b - a)));

/** Value noise in 0..1 that repeats every px (x) / py (y) lattice cells. */
function noise(x, y, px, py, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = fade(x - ix), fy = fade(y - iy);
  const x0 = mod(ix, px), x1 = mod(ix + 1, px), y0 = mod(iy, py), y1 = mod(iy + 1, py);
  const a = hash(x0, y0, seed), b = hash(x1, y0, seed), c = hash(x0, y1, seed), d = hash(x1, y1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Fractal noise over the unit tile: base frequency fx/fy (cells per tile), `oct` octaves. */
function fbm(u, v, fx, fy, oct, seed) {
  let sum = 0, amp = 1, norm = 0;
  for (let o = 0; o < oct; o++) {
    const kx = fx * (1 << o), ky = fy * (1 << o);
    sum += amp * noise(u * kx, v * ky, kx, ky, seed + o * 17);
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

// ---------------- baking ----------------
/**
 * Bake albedo, normal and roughness canvases. `pixel(u, v, x, y, o)` fills
 * o.r/o.g/o.b (sRGB 0..1), o.h (height 0..1) and o.rough (0..1).
 */
function bake(size, strength, pixel) {
  const albedo = new Uint8ClampedArray(size * size * 4);
  const rough = new Uint8ClampedArray(size * size * 4);
  const normal = new Uint8ClampedArray(size * size * 4);
  const height = new Float32Array(size * size);
  const o = { r: 1, g: 1, b: 1, h: 0.5, rough: 0.8 };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      pixel(x / size, y / size, x, y, o);
      const i = y * size + x, k = i * 4;
      height[i] = o.h;
      albedo[k] = clamp01(o.r) * 255; albedo[k + 1] = clamp01(o.g) * 255; albedo[k + 2] = clamp01(o.b) * 255; albedo[k + 3] = 255;
      const r = clamp01(o.rough) * 255;
      rough[k] = rough[k + 1] = rough[k + 2] = r; rough[k + 3] = 255;
    }
  }
  // Normal map from the height field (wraps around, so it stays tileable).
  // Canvas y points down and texture v points up, hence the sign of ny.
  for (let y = 0; y < size; y++) {
    const ym = mod(y - 1, size) * size, y0 = y * size, yp = mod(y + 1, size) * size;
    for (let x = 0; x < size; x++) {
      const xm = mod(x - 1, size), xp = mod(x + 1, size);
      const dx = (height[y0 + xp] - height[y0 + xm]) * strength;
      const dy = (height[yp + x] - height[ym + x]) * strength;
      const len = Math.hypot(dx, dy, 1), k = (y0 + x) * 4;
      normal[k] = (-dx / len * 0.5 + 0.5) * 255;
      normal[k + 1] = (dy / len * 0.5 + 0.5) * 255;
      normal[k + 2] = (1 / len * 0.5 + 0.5) * 255;
      normal[k + 3] = 255;
    }
  }
  const tex = (data, srgb) => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    c.getContext('2d').putImageData(new ImageData(data, size, size), 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: tex(albedo, true), normalMap: tex(normal, false), roughnessMap: tex(rough, false) };
}

// ---------------- generators (one per surface kind) ----------------
function woodPixel({ planks, tile, gap }) {
  const lenM = tile;                                   // plank length = one tile
  return (u, v, x, y, o) => {
    const col = Math.floor(u * planks), lu = u * planks - col;
    const offs = hash(col, 0, 3);
    const vv = (v + offs) % 1;
    const dx = Math.min(lu, 1 - lu) / planks * tile;   // metres to the plank's side edge
    const dy = Math.min(vv, 1 - vv) * lenM;            // metres to the end joint
    const edge = Math.min(dx, dy);
    const g = noise(u * planks * 5, v * 3 + offs * 7, planks * 5, 3, 11) * 0.55
            + noise(u * planks * 17, v * 5 + offs * 3, planks * 17, 5, 29) * 0.30
            + noise(u * planks * 2, v * 1, planks * 2, 1, 41) * 0.15;
    const tone = (hash(col, 1, 7) - 0.5) * 0.16;
    let l = 0.80 + 0.20 * g + tone;
    o.rough = 0.55 + 0.25 * g;
    o.h = 0.55 + (g - 0.5) * 0.12;
    if (edge < gap) { l *= 0.30; o.h = 0; o.rough = 0.95; }
    else if (edge < gap * 4) o.h *= 0.4 + 0.6 * (edge - gap) / (gap * 3);
    o.r = l * 1.0; o.g = l * 0.97; o.b = l * 0.93;
  };
}

function roofPixel(u, v, x, y, o) {
  const R = 6, C = 4;
  const row = Math.floor(v * R), lv = v * R - row;
  const cu = u * C + (row % 2) * 0.5;
  const col = Math.floor(cu), lu = cu - col;
  const tone = hash(mod(col, C), row, 5);
  const n = fbm(u, v, 14, 14, 3, 19);
  let l = 0.74 + tone * 0.18 + (n - 0.5) * 0.14;
  const bump = Math.sin(Math.min(1, Math.max(0, lu)) * Math.PI);
  // `v` here runs down the canvas, i.e. opposite to the texture's v: the eave side of a tile row is lv -> 1.
  o.h = 0.25 + 0.45 * Math.sqrt(bump) * (0.6 + 0.4 * lv);
  o.rough = 0.78 + 0.15 * n;
  if (lu < 0.035 || lu > 0.965) { l *= 0.35; o.h = 0.05; }                 // vertical joint
  if (lv < 0.20) { const s = smooth(0.20, 0.0, lv); l *= 1 - 0.5 * s; o.h *= 1 - 0.55 * s; } // shadow under the row above
  if (lv > 0.94) l *= 1.08;                                                 // lit thick edge
  o.r = l; o.g = l * 0.97; o.b = l * 0.95;
}

function grassPixel(u, v, x, y, o) {
  const patch = fbm(u, v, 5, 5, 3, 23);
  const blade = noise(u * 160, v * 160, 160, 160, 31) * 0.5 + noise(u * 64, v * 64, 64, 64, 37) * 0.5;
  const l = 0.62 + 0.38 * (patch * 0.55 + blade * 0.45);
  o.r = l * (0.88 + 0.20 * patch); o.g = l; o.b = l * 0.72;
  o.h = blade;
  o.rough = 0.93;
}

function soilPixel(u, v, x, y, o) {
  const n = fbm(u, v, 24, 24, 4, 43);
  const peb = noise(u * 70, v * 70, 70, 70, 47);
  const stone = peb > 0.80 ? (peb - 0.80) * 5 : 0;
  const l = 0.70 + 0.30 * n + stone * 0.18 - hash(x, y, 49) * 0.06;
  o.r = l; o.g = l * 0.97; o.b = l * 0.94;
  o.h = n * 0.6 + stone * 0.7;
  o.rough = 0.95;
}

function concretePixel(u, v, x, y, o) {
  const n = fbm(u, v, 9, 9, 4, 53);
  const speck = hash(x, y, 55);
  let l = 0.80 + 0.14 * n + (speck - 0.5) * 0.08;
  if (speck > 0.985) l *= 0.55;                              // pits
  o.h = n * 0.5 + speck * 0.2;
  o.rough = 0.82 + 0.12 * n;
  if (u < 0.006 || v < 0.006) { l *= 0.55; o.h = 0; }        // expansion joint at the tile edge
  o.r = l; o.g = l; o.b = l * 1.01;
}

function plasterPixel(u, v, x, y, o) {
  const n = fbm(u, v, 20, 20, 4, 61);
  const grain = hash(x, y, 63);
  const l = 0.90 + (n - 0.5) * 0.10 + (grain - 0.5) * 0.04;
  o.r = l; o.g = l; o.b = l;
  o.h = n * 0.6 + grain * 0.4;
  o.rough = 0.90;
}

function weavePixel(threads, relief) {
  return (u, v, x, y, o) => {
    const tu = u * threads, tv = v * threads;
    const iu = Math.floor(tu), iv = Math.floor(tv);
    const over = (iu + iv) & 1;
    const pu = tu - iu, pv = tv - iv;
    const thread = over ? Math.sin(pu * Math.PI) : Math.sin(pv * Math.PI);
    const slub = fbm(u, v, 7, 7, 3, 71);
    const fibre = hash(x, y, 73);
    const l = 0.74 + 0.16 * thread * relief + 0.10 * slub + (fibre - 0.5) * 0.06 + (hash(iu, iv, 75) - 0.5) * 0.08;
    o.r = o.g = o.b = l;
    o.h = thread * 0.7 + fibre * 0.15;
    o.rough = 0.92;
  };
}

function brushedPixel(u, v, x, y, o) {
  const s = noise(u * 4, v * 160, 4, 160, 81) * 0.55 + noise(u * 8, v * 96, 8, 96, 83) * 0.45;
  const l = 0.78 + 0.22 * s;
  o.r = l; o.g = l; o.b = l * 1.02;
  o.h = s * 0.3;
  o.rough = 0.30 + 0.28 * s;
}

function peelPixel(u, v, x, y, o) {
  const n = fbm(u, v, 40, 40, 2, 91);
  o.r = o.g = o.b = 0.97 + (n - 0.5) * 0.04;
  o.h = n;
  o.rough = 0.30 + 0.06 * n;
}

// kind -> { size, normal strength, metres per tile, generator }
const KINDS = {
  woodFloor: { size: 512, strength: 3.0, tile: 1.2, gen: woodPixel({ planks: 8, tile: 1.2, gap: 0.0025 }) },
  woodDark:  { size: 256, strength: 3.0, tile: 0.6, gen: woodPixel({ planks: 4, tile: 0.6, gap: 0.0012 }) },
  roofTiles: { size: 512, strength: 4.0, tile: 1.2, gen: roofPixel },
  grass:     { size: 512, strength: 2.0, tile: 10,  gen: grassPixel },
  soil:      { size: 256, strength: 3.0, tile: 2,   gen: soilPixel },
  concrete:  { size: 256, strength: 2.0, tile: 2,   gen: concretePixel },
  plaster:   { size: 256, strength: 1.5, tile: 1.5, gen: plasterPixel },
  fabric:    { size: 256, strength: 3.0, tile: 0.5, gen: weavePixel(64, 1) },
  rug:       { size: 256, strength: 3.0, tile: 0.5, gen: weavePixel(24, 1) },
  brushed:   { size: 256, strength: 1.0, tile: 1.0, gen: brushedPixel },
  peel:      { size: 128, strength: 1.2, tile: 0.5, gen: peelPixel },
};

const baked = {};
function maps(kind) {
  if (!baked[kind]) {
    const k = KINDS[kind];
    baked[kind] = bake(k.size, k.strength, k.gen);
  }
  return baked[kind];
}

// ---------------- environment (reflections that make the maps readable) ----------------
const registry = [];
let envMap = null, daylight = 1;

function applyEnv(m) {
  m.envMap = envMap;
  m.envMapIntensity = (m.userData.envBase ?? 0.3) * daylight;
}

/** Called once by setup.js with a PMREM environment texture. */
export function setEnvironment(texture) {
  envMap = texture;
  registry.forEach(m => { applyEnv(m); m.needsUpdate = true; });
}

/** 0 (night) .. 1 (full day): scales how much reflected environment light the textured materials get. */
export function setDaylight(k) {
  daylight = k;
  registry.forEach(m => { m.envMapIntensity = (m.userData.envBase ?? 0.3) * k; });
}

// ---------------- material factories ----------------
function make(kind, color, { metalness = 0, env = 0.3, normal = 1, physical = false, ...extra } = {}) {
  const t = maps(kind);
  const Ctor = physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const m = new Ctor({
    color,
    map: t.map,
    normalMap: t.normalMap,
    normalScale: new THREE.Vector2(normal, normal),
    roughnessMap: t.roughnessMap,
    roughness: 1,
    metalness,
    ...extra,
  });
  m.userData.tileSize = KINDS[kind].tile;
  m.userData.envBase = env;
  applyEnv(m);
  registry.push(m);
  return m;
}

export const woodFloor = c => make('woodFloor', c, { env: 0.35 });
export const woodDark  = c => make('woodDark', c, { env: 0.30 });
export const roofTiles = c => make('roofTiles', c, { env: 0.25, normal: 1.2 });
export const grass     = c => make('grass', c, { env: 0.15, normal: 0.8 });
export const soil      = c => make('soil', c, { env: 0.10 });
export const concrete  = c => make('concrete', c, { env: 0.20 });
export const plaster   = c => make('plaster', c, { env: 0.20, normal: 0.8 });
export const fabric    = c => make('fabric', c, { env: 0.10 });
export const rug       = c => make('rug', c, { env: 0.08 });
export const brushedMetal = (c, metalness = 0.85) => make('brushed', c, { metalness, env: 0.9, side: THREE.DoubleSide });
export const carPaint  = c => make('peel', c, { metalness: 0.35, env: 1.0, physical: true, clearcoat: 1, clearcoatRoughness: 0.06 });

// ---------------- UV helpers ----------------
/** Rescale a BoxGeometry's per-face UVs so one tile spans `tile` metres (random offset hides repetition). */
export function tileBoxUV(geo, w, h, d, tile) {
  const uv = geo.attributes.uv;
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z (4 vertices each)
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  const ou = Math.random(), ov = Math.random();
  for (let f = 0; f < 6; f++) {
    const [fu, fv] = dims[f];
    for (let i = f * 4; i < f * 4 + 4; i++) {
      uv.setXY(i, uv.getX(i) * fu / tile + ou, uv.getY(i) * fv / tile + ov);
    }
  }
  uv.needsUpdate = true;
}

/** Same for a flat PlaneGeometry of size w x h. */
export function tilePlaneUV(geo, w, h, tile) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / tile, uv.getY(i) * h / tile);
  uv.needsUpdate = true;
}

/** Mirror the v direction (used for the back roof slope so the tile overlap points down-slope). */
export function flipV(geo) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, -uv.getY(i));
  uv.needsUpdate = true;
}
