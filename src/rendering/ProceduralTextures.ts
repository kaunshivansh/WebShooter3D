// ProceduralTextures.ts — Seeded procedural PBR texture suite (Albedo + Noise, Normal, Roughness, AO)
// Generates tiled HTMLCanvas textures in browsers; returns null maps gracefully in headless Node.js tests.

import * as THREE from 'three';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
}

export type ProceduralMaterialKind =
  | 'concrete'
  | 'concreteDark'
  | 'asphalt'
  | 'sidewalk'
  | 'brickRed'
  | 'brickTan'
  | 'plaster'
  | 'metal'
  | 'corrugated'
  | 'wood'
  | 'crate'
  | 'sandbag'
  | 'fabric'
  | 'leather'
  | 'foliage'
  | 'skin'
  | 'stoneTile';

const textureCache = new Map<string, PBRTextureSet>();
let contactAOTexture: THREE.CanvasTexture | null = null;
let waterNormalTexture: THREE.CanvasTexture | null = null;

function canUseCanvas(): boolean {
  return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

// Fast deterministic integer hash returning [0, 1)
function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// Tileable 2D value noise with period P
function tileNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const x0 = ((xi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((yi % period) + period) % period;
  const y1 = (y0 + 1) % period;

  const n00 = hash2(x0, y0, seed);
  const n10 = hash2(x1, y0, seed);
  const n01 = hash2(x0, y1, seed);
  const n11 = hash2(x1, y1, seed);

  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return nx0 + (nx1 - nx0) * v;
}

// Tileable multi-octave fBM returning [0, 1]
function tileFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let val = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    val += tileNoise(u * p, v * p, p, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return val / norm;
}

// Tileable cellular/Worley noise (distance to nearest feature point)
function tileWorley(u: number, v: number, cells: number, seed: number): number {
  const px = u * cells;
  const py = v * cells;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  let minD = 9;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = (((ix + dx) % cells) + cells) % cells;
      const cy = (((iy + dy) % cells) + cells) % cells;
      const fx = ix + dx + hash2(cx, cy, seed);
      const fy = iy + dy + hash2(cx, cy, seed + 17);
      const d = Math.hypot(fx - px, fy - py);
      if (d < minD) minD = d;
    }
  }
  return Math.min(1, minD);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function configureTexture(canvas: HTMLCanvasElement, repeatX: number, repeatY: number, isColor: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildNormalFromHeight(height: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Sobel 3x3 gradient for crisp tangent-space normal maps
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function buildGrayscaleCanvas(values: Float32Array, size: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let i = 0; i < size * size; i++) {
    const v = Math.round(clamp01(values[i]) * 255);
    const idx = i * 4;
    data[idx] = v;
    data[idx + 1] = v;
    data[idx + 2] = v;
    data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function getProceduralPBR(
  kind: ProceduralMaterialKind,
  repeatX = 2,
  repeatY = 2,
  size = 256,
): PBRTextureSet | null {
  if (!canUseCanvas()) return null;

  const key = `${kind}_${repeatX}_${repeatY}_${size}`;
  const existing = textureCache.get(key);
  if (existing) return existing;

  const n = size * size;
  const height = new Float32Array(n);
  const rough = new Float32Array(n);
  const ao = new Float32Array(n);

  const [albedoCanvas, aCtx] = makeCanvas(size);
  const albedoImg = aCtx.createImageData(size, size);
  const aData = albedoImg.data;

  let normalStrength = 2.0;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;
      let shade = 1.0; // neutral multiplier so material.color tints cleanly
      let rTint = 1.0;
      let gTint = 1.0;
      let bTint = 1.0;
      let h = 0.5;
      let rgh = 0.85;
      let occ = 1.0;

      switch (kind) {
        case 'asphalt': {
          const macro = tileFbm(u, v, 4, 3, 11);
          const grit = tileFbm(u, v, 32, 2, 23);
          const micro = hash2(x, y, 37);
          const damp = clamp01((macro - 0.56) * 2.5);
          h = 0.5 + (grit - 0.5) * 0.22 + (micro - 0.5) * 0.14;
          shade = 0.76 + (macro - 0.5) * 0.20 + (grit - 0.5) * 0.14 + (micro - 0.5) * 0.08 - damp * 0.12;
          rgh = 0.90 - damp * 0.34 + (micro - 0.5) * 0.06;
          occ = 0.90 + grit * 0.10;
          normalStrength = 0.65;
          break;
        }
        case 'concrete':
        case 'concreteDark': {
          const fbm = tileFbm(u, v, 4, 4, kind === 'concrete' ? 101 : 202);
          const fine = tileFbm(u, v, 20, 2, 131);
          const pore = tileWorley(u, v, 16, 149);
          // Subtle form-work panel seams
          const seamX = Math.min(Math.abs((u * 2) % 1), 1 - Math.abs((u * 2) % 1));
          const seamY = Math.min(Math.abs((v * 2) % 1), 1 - Math.abs((v * 2) % 1));
          const seam = seamX < 0.012 || seamY < 0.012 ? 1.0 : 0.0;
          // Tie-rod pinholes near panel corners
          const pit = Math.min(pore, 1.0);
          h = fbm * 0.5 + fine * 0.3 + pit * 0.2 - seam * 0.42;
          shade = 0.76 + fbm * 0.28 + fine * 0.1 - seam * 0.24;
          rgh = 0.80 + fbm * 0.18 + seam * 0.12;
          occ = 0.82 + fbm * 0.18 - seam * 0.42;
          normalStrength = 2.1;
          break;
        }
        case 'sidewalk': {
          const tiles = 4;
          const tu = (u * tiles) % 1;
          const tv = (v * tiles) % 1;
          const tileId = Math.floor(u * tiles) + Math.floor(v * tiles) * tiles;
          const tVar = hash2(tileId, 3, 55) * 0.14 - 0.07;
          const edge = Math.min(Math.min(tu, 1 - tu), Math.min(tv, 1 - tv));
          const grout = edge < 0.025 ? 1 - edge / 0.025 : 0;
          const fbm = tileFbm(u, v, 8, 3, 59);
          h = 0.65 + fbm * 0.25 - grout * 0.55;
          shade = 0.84 + tVar + (fbm - 0.5) * 0.18 - grout * 0.32;
          rgh = 0.82 + (fbm - 0.5) * 0.16 + grout * 0.16;
          occ = 1.0 - grout * 0.55 - (1 - fbm) * 0.12;
          normalStrength = 2.5;
          break;
        }
        case 'brickRed':
        case 'brickTan': {
          const rows = 8;
          const cols = 4;
          const row = Math.floor(v * rows);
          const off = (row % 2) * 0.5;
          const bu = (u * cols + off) % 1;
          const bv = (v * rows) % 1;
          const col = Math.floor(u * cols + off) % cols;
          const bRand = hash2(col, row, kind === 'brickRed' ? 307 : 409);
          const mx = Math.min(bu, 1 - bu);
          const my = Math.min(bv, 1 - bv);
          const mortar = mx < 0.032 || my < 0.068 ? 1.0 : 0.0;
          const grit = tileFbm(u, v, 16, 3, 313);
          const bevel = clamp01(Math.min((mx - 0.032) * 14, (my - 0.068) * 10));
          if (mortar > 0.5) {
            h = 0.18 + grit * 0.14;
            shade = 0.62 + grit * 0.12;
            rTint = 0.94; gTint = 0.92; bTint = 0.88;
            rgh = 0.96;
            occ = 0.52 + grit * 0.12;
          } else {
            h = 0.55 + bevel * 0.28 + grit * 0.17;
            shade = 0.78 + bRand * 0.34 + (grit - 0.5) * 0.16;
            rTint = 0.95 + bRand * 0.12;
            gTint = 0.90 + (1 - bRand) * 0.10;
            bTint = 0.86 + bRand * 0.08;
            rgh = 0.78 + (1 - grit) * 0.18;
            occ = 0.74 + bevel * 0.26;
          }
          normalStrength = 3.4;
          break;
        }
        case 'plaster': {
          const macro = tileFbm(u, v, 4, 4, 503);
          const trowel = tileFbm(u, v, 12, 3, 521);
          // Vertical weathering streaks
          const streak = tileFbm(u, v * 0.5, 8, 2, 547);
          h = macro * 0.45 + trowel * 0.55;
          shade = 0.84 + (macro - 0.5) * 0.16 + (trowel - 0.5) * 0.08 - clamp01(streak - 0.55) * 0.22;
          rgh = 0.78 + trowel * 0.18;
          occ = 0.86 + macro * 0.14;
          normalStrength = 1.6;
          break;
        }
        case 'metal': {
          const brush = tileFbm(u * 0.5, v * 8, 8, 3, 601);
          const patch = tileFbm(u, v, 6, 3, 617);
          const scratch = tileNoise(u * 32, v * 4, 32, 631);
          const isScratch = scratch > 0.92 ? (scratch - 0.92) * 10 : 0;
          h = brush * 0.35 + patch * 0.35 + isScratch * 0.3;
          shade = 0.80 + brush * 0.18 + (patch - 0.5) * 0.16 + isScratch * 0.2;
          rgh = 0.32 + patch * 0.30 - isScratch * 0.18;
          occ = 0.84 + patch * 0.16;
          normalStrength = 1.4;
          break;
        }
        case 'corrugated': {
          const rib = Math.sin(u * Math.PI * 2 * 16) * 0.5 + 0.5;
          const sharpRib = Math.pow(rib, 0.75);
          const grit = tileFbm(u, v, 10, 3, 709);
          const rust = clamp01((tileFbm(u, v, 5, 3, 719) - 0.62) * 4.0);
          h = sharpRib * 0.78 + grit * 0.22;
          shade = 0.76 + sharpRib * 0.24 + (grit - 0.5) * 0.12;
          rTint = 1.0 + rust * 0.15;
          gTint = 1.0 - rust * 0.16;
          bTint = 1.0 - rust * 0.28;
          rgh = 0.42 + (1 - sharpRib) * 0.20 + rust * 0.40;
          occ = 0.58 + sharpRib * 0.42;
          normalStrength = 3.8;
          break;
        }
        case 'wood':
        case 'crate': {
          const planks = kind === 'crate' ? 4 : 6;
          const pv = (v * planks) % 1;
          const pid = Math.floor(v * planks);
          const pVar = hash2(pid, 7, 809) * 0.18 - 0.09;
          const grain = Math.sin((v * planks * 18 + tileFbm(u, v, 4, 3, 811) * 5.2) * Math.PI) * 0.5 + 0.5;
          const gap = Math.min(pv, 1 - pv) < 0.03 ? 1 : 0;
          h = (0.45 + grain * 0.35 + tileFbm(u, v, 16, 2, 821) * 0.2) * (1 - gap * 0.72);
          shade = 0.74 + pVar + grain * 0.24 - gap * 0.38;
          rgh = 0.68 + (1 - grain) * 0.24 + gap * 0.10;
          occ = 0.80 + grain * 0.20 - gap * 0.55;
          normalStrength = 2.4;
          break;
        }
        case 'sandbag': {
          const weave = (Math.sin(u * Math.PI * 2 * 28) * Math.sin(v * Math.PI * 2 * 28)) * 0.5 + 0.5;
          const fbm = tileFbm(u, v, 8, 3, 907);
          h = weave * 0.45 + fbm * 0.55;
          shade = 0.78 + weave * 0.18 + (fbm - 0.5) * 0.18;
          rgh = 0.90 + weave * 0.08;
          occ = 0.74 + weave * 0.26;
          normalStrength = 2.8;
          break;
        }
        case 'fabric': {
          const warp = Math.sin(u * Math.PI * 2 * 40) * 0.5 + 0.5;
          const weft = Math.sin(v * Math.PI * 2 * 40) * 0.5 + 0.5;
          const checker = (Math.floor(u * 40) + Math.floor(v * 40)) % 2 === 0;
          const weave = checker ? warp * 0.7 + weft * 0.3 : weft * 0.7 + warp * 0.3;
          const fold = tileFbm(u, v, 4, 3, 1009);
          // Ripstop grid threads (subtle tactical military fabric!)
          const rip = ((u * 12) % 1 < 0.06 || (v * 12) % 1 < 0.06) ? 1.0 : 0.0;
          h = weave * 0.5 + fold * 0.3 + rip * 0.2;
          shade = 0.82 + weave * 0.16 + (fold - 0.5) * 0.16 + rip * 0.07;
          rgh = 0.76 + (1 - weave) * 0.18 - rip * 0.08;
          occ = 0.76 + weave * 0.24;
          normalStrength = 2.4;
          break;
        }
        case 'leather': {
          const cell = tileWorley(u, v, 18, 1103);
          const fbm = tileFbm(u, v, 6, 3, 1109);
          h = (1 - cell) * 0.55 + fbm * 0.45;
          shade = 0.78 + h * 0.26;
          rgh = 0.46 + cell * 0.32;
          occ = 0.72 + (1 - cell) * 0.28;
          normalStrength = 2.2;
          break;
        }
        case 'foliage': {
          const leaf = tileWorley(u, v, 14, 1201);
          const fbm = tileFbm(u, v, 8, 3, 1213);
          h = (1 - leaf) * 0.65 + fbm * 0.35;
          shade = 0.68 + h * 0.48;
          rTint = 0.90 + fbm * 0.18;
          gTint = 1.0 + (1 - leaf) * 0.12;
          bTint = 0.82 + fbm * 0.14;
          rgh = 0.70 + leaf * 0.24;
          occ = 0.58 + (1 - leaf) * 0.42;
          normalStrength = 3.2;
          break;
        }
        case 'skin': {
          const pore = tileWorley(u, v, 24, 1301);
          const micro = tileFbm(u, v, 10, 3, 1307);
          h = pore * 0.45 + micro * 0.55;
          shade = 0.92 + (micro - 0.5) * 0.10;
          rgh = 0.54 + pore * 0.22;
          occ = 0.90 + (1 - pore) * 0.10;
          normalStrength = 0.85;
          break;
        }
        case 'stoneTile': {
          const tiles = 6;
          const tu = (u * tiles) % 1;
          const tv = (v * tiles) % 1;
          const tid = Math.floor(u * tiles) + Math.floor(v * tiles) * tiles;
          const tv2 = hash2(tid, 11, 1409) * 0.18 - 0.09;
          const edge = Math.min(Math.min(tu, 1 - tu), Math.min(tv, 1 - tv));
          const grout = edge < 0.04 ? 1 - edge / 0.04 : 0;
          const fbm = tileFbm(u, v, 8, 3, 1423);
          h = 0.68 + fbm * 0.22 - grout * 0.6;
          shade = 0.82 + tv2 + (fbm - 0.5) * 0.16 - grout * 0.38;
          rgh = 0.34 + (fbm - 0.5) * 0.18 + grout * 0.45;
          occ = 1.0 - grout * 0.58;
          normalStrength = 2.6;
          break;
        }
      }

      height[i] = clamp01(h);
      rough[i] = clamp01(rgh);
      ao[i] = clamp01(occ);

      const idx = i * 4;
      aData[idx] = Math.round(clamp01(shade * rTint) * 255);
      aData[idx + 1] = Math.round(clamp01(shade * gTint) * 255);
      aData[idx + 2] = Math.round(clamp01(shade * bTint) * 255);
      aData[idx + 3] = 255;
    }
  }

  aCtx.putImageData(albedoImg, 0, 0);
  const normalCanvas = buildNormalFromHeight(height, size, normalStrength);
  const roughCanvas = buildGrayscaleCanvas(rough, size);
  const aoCanvas = buildGrayscaleCanvas(ao, size);

  const set: PBRTextureSet = {
    map: configureTexture(albedoCanvas, repeatX, repeatY, true),
    normalMap: configureTexture(normalCanvas, repeatX, repeatY, false),
    roughnessMap: configureTexture(roughCanvas, repeatX, repeatY, false),
    aoMap: configureTexture(aoCanvas, repeatX, repeatY, false),
  };

  textureCache.set(key, set);
  return set;
}

/**
 * Applies a procedural PBR texture set onto a MeshStandardMaterial.
 * Note: Three.js multiplies material.roughness * roughnessMap.g, so roughness is set to 1.0 when mapped.
 */
export function applyProceduralPBR(
  mat: THREE.MeshStandardMaterial,
  kind: ProceduralMaterialKind,
  repeatX = 2,
  repeatY = 2,
  normalScale = 0.85,
  aoIntensity = 0.72,
): THREE.MeshStandardMaterial {
  const set = getProceduralPBR(kind, repeatX, repeatY);
  if (!set) return mat;

  mat.map = set.map;
  mat.normalMap = set.normalMap;
  mat.normalScale.set(normalScale, normalScale);
  mat.roughnessMap = set.roughnessMap;
  mat.roughness = 1.0;
  mat.aoMap = set.aoMap;
  mat.aoMapIntensity = aoIntensity;
  mat.needsUpdate = true;
  return mat;
}

/**
 * Soft radial ground contact ambient-occlusion texture for grounding props & buildings.
 */
export function getContactAOTexture(): THREE.CanvasTexture | null {
  if (!canUseCanvas()) return null;
  if (contactAOTexture) return contactAOTexture;

  const size = 128;
  const [canvas, ctx] = makeCanvas(size);
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0.0, 'rgba(8, 10, 14, 0.62)');
  grad.addColorStop(0.45, 'rgba(10, 12, 16, 0.34)');
  grad.addColorStop(0.78, 'rgba(12, 14, 18, 0.10)');
  grad.addColorStop(1.0, 'rgba(12, 14, 18, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  contactAOTexture = new THREE.CanvasTexture(canvas);
  contactAOTexture.needsUpdate = true;
  return contactAOTexture;
}

/**
 * Tileable procedural water ripple normal map for planar reflections & pools.
 */
export function getWaterNormalTexture(size = 256): THREE.CanvasTexture | null {
  if (!canUseCanvas()) return null;
  if (waterNormalTexture) return waterNormalTexture;

  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const w1 = tileFbm(u, v, 4, 4, 1601);
      const w2 = tileFbm(u + 0.3, v + 0.7, 6, 3, 1613);
      height[y * size + x] = w1 * 0.6 + w2 * 0.4;
    }
  }
  const normalCanvas = buildNormalFromHeight(height, size, 3.0);
  waterNormalTexture = configureTexture(normalCanvas, 3, 3, false);
  return waterNormalTexture;
}
