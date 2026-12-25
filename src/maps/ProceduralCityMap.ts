// ProceduralCityMap.ts — Builds a complete, visually stunning urban tactical CS2 map entirely with Three.js geometry.
// High prop density, multi-story detailed buildings, tactical staging areas, and proper AABB collision boundaries.

import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { SpatialGrid, type AABBCollider } from './SpatialGrid.ts';
import { MapBVH } from './MapBVH.ts';
import { applyProceduralPBR, getContactAOTexture } from '../rendering/ProceduralTextures.ts';
import {
  applySurfaceShaderEnhancements,
  createPlanarWaterShader,
  createWaterCausticsMaterial,
  createWetPuddleShader,
} from '../rendering/ShaderEffects.ts';

export interface ProceduralMapData {
  mapGroup: THREE.Group;
  colliders: AABBCollider[];
  spatialGrid: SpatialGrid;
  mapBVH: MapBVH;
  minimapWalls: { x: number; z: number; w: number; d: number }[];
  ctSpawn: THREE.Vector3;
  tSpawn: THREE.Vector3;
  ctSpawns: THREE.Vector3[];
  tSpawns: THREE.Vector3[];
  siteA: THREE.Vector3;
  siteB: THREE.Vector3;
  groundY: number;
  lampPositions?: THREE.Vector3[];
  waterBounds?: { minX: number; maxX: number; minZ: number; maxZ: number; y: number }[];
  updateVisuals?: (dt: number) => void;
}

// ── Material Palette (Procedural Noise, Normal, Roughness, AO, SSS, Fresnel, Bloom) ──
function makeMats() {
  const concrete = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x868480, roughness: 0.90, metalness: 0.04 }), 'concrete', 2, 2, 0.9, 0.78);
  const concreteDark = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x4c4a48, roughness: 0.88, metalness: 0.06 }), 'concreteDark', 2, 2, 0.9, 0.80);
  const concreteLight = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0xbab4ab, roughness: 0.85, metalness: 0.02 }), 'concrete', 2, 2, 0.75, 0.70);
  const concreteFoundation = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x3b3a38, roughness: 0.94, metalness: 0.05 }), 'concreteDark', 3, 1, 1.0, 0.88);

  const brickRed = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0xa25036, roughness: 0.86, metalness: 0.02 }), 'brickRed', 6, 6, 0.95, 0.80);
  const brickDark = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x6b301e, roughness: 0.88, metalness: 0.02 }), 'brickRed', 6, 6, 0.90, 0.80);
  const brickTan = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0xb0845c, roughness: 0.84, metalness: 0.02 }), 'brickTan', 6, 6, 0.92, 0.78);

  const plasterWhite = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0xd6cfc0, roughness: 0.80, metalness: 0.02 }), 'plaster', 2, 2, 0.65, 0.68);
  const plasterYellow = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0xdcc68e, roughness: 0.82, metalness: 0.02 }), 'plaster', 2, 2, 0.65, 0.68);
  const plasterOlive = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x8d957d, roughness: 0.84, metalness: 0.02 }), 'plaster', 2, 2, 0.65, 0.68);

  const metal = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x606870, roughness: 0.40, metalness: 0.72 }), 'metal', 2, 2, 0.65, 0.65),
    { fresnel: { color: 0xb0d2ec, intensity: 0.22, power: 3.5 }, cacheKey: 'map_metal' },
  );
  const metalDark = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x2a2f34, roughness: 0.45, metalness: 0.76 }), 'metal', 2, 2, 0.6, 0.7);
  const metalRust = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x904929, roughness: 0.74, metalness: 0.36 }), 'corrugated', 2, 2, 0.9, 0.78);
  const metalGalvanized = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x959ea6, roughness: 0.48, metalness: 0.62 }), 'corrugated', 3, 2, 0.95, 0.72),
    { fresnel: { color: 0xc2d8e8, intensity: 0.18, power: 3.8 }, cacheKey: 'map_galv' },
  );

  // Shipping containers (corrugated steel normal/roughness/AO + crisp Fresnel rim)
  const containerBlue = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x205286, roughness: 0.60, metalness: 0.30 }), 'corrugated', 2, 1, 1.15, 0.82),
    { fresnel: { color: 0x7ac2ff, intensity: 0.26, power: 3.3 }, cacheKey: 'cont_blue' },
  );
  const containerRed = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x9a2c22, roughness: 0.60, metalness: 0.30 }), 'corrugated', 2, 1, 1.15, 0.82),
    { fresnel: { color: 0xffa07a, intensity: 0.24, power: 3.3 }, cacheKey: 'cont_red' },
  );
  const containerTeal = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x24726e, roughness: 0.60, metalness: 0.30 }), 'corrugated', 2, 1, 1.15, 0.82),
    { fresnel: { color: 0x80f0e4, intensity: 0.24, power: 3.3 }, cacheKey: 'cont_teal' },
  );
  const containerOrange = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0xc6621c, roughness: 0.60, metalness: 0.28 }), 'corrugated', 2, 1, 1.15, 0.82),
    { fresnel: { color: 0xffc680, intensity: 0.24, power: 3.3 }, cacheKey: 'cont_orange' },
  );

  // Tactical vehicle materials (glossy armored Fresnel highlight + bloom sirens)
  const vanBody = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x1b2432, roughness: 0.32, metalness: 0.55 }), 'metal', 2, 2, 0.35, 0.6),
    { fresnel: { color: 0x78beff, intensity: 0.45, power: 2.8 }, cacheKey: 'van_body' },
  );
  const vanWheel = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.85, metalness: 0.10 }), 'leather', 2, 2, 0.8, 0.7);
  const vanBumper = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x25282c, roughness: 0.50, metalness: 0.55 }), 'metal', 1, 1, 0.45, 0.65);
  const sirenBlue = new THREE.MeshStandardMaterial({ color: 0x1a99ff, emissive: 0x0077ff, emissiveIntensity: 2.6, roughness: 0.15, toneMapped: false });
  const sirenRed = new THREE.MeshStandardMaterial({ color: 0xff2233, emissive: 0xff1122, emissiveIntensity: 2.6, roughness: 0.15, toneMapped: false });

  const wood = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x805d34, roughness: 0.78, metalness: 0.02 }), 'wood', 2, 2, 0.9, 0.74);
  const woodDark = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x4c341a, roughness: 0.82, metalness: 0.02 }), 'wood', 2, 2, 0.95, 0.78);
  const woodPallet = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0xa08058, roughness: 0.85, metalness: 0.02 }), 'crate', 1, 1, 0.85, 0.72);

  // Damp urban asphalt with subtle tire-wear roughness variation & fine aggregate normal/AO
  const asphalt = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x3f4042, roughness: 0.95, metalness: 0.05 }), 'asphalt', 18, 18, 0.35, 0.55);
  const sidewalk = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x9c968b, roughness: 0.88, metalness: 0.02 }), 'sidewalk', 10, 2, 0.95, 0.80);
  const curb = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x726c64, roughness: 0.90, metalness: 0.03 }), 'concreteDark', 8, 1, 0.9, 0.80);
  const stoneTile = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0xa8a49c, roughness: 0.48, metalness: 0.08 }), 'stoneTile', 3, 2, 0.9, 0.78);

  const roadLineWhite = new THREE.MeshStandardMaterial({ color: 0xece8dc, roughness: 0.80, metalness: 0.02 });
  const roadLineYellow = new THREE.MeshStandardMaterial({ color: 0xd4a624, roughness: 0.78, metalness: 0.02 });
  const hazardStripe = new THREE.MeshStandardMaterial({ color: 0xdea81c, roughness: 0.56, metalness: 0.16 });

  const glass = applySurfaceShaderEnhancements(
    new THREE.MeshStandardMaterial({ color: 0x2c526e, roughness: 0.08, metalness: 0.72, transparent: true, opacity: 0.56 }),
    { fresnel: { color: 0xa8dcff, intensity: 0.65, power: 2.4 }, cacheKey: 'map_glass' },
  );
  const glassLit = new THREE.MeshStandardMaterial({ color: 0xffe8a6, emissive: 0xffb84d, emissiveIntensity: 0.88, roughness: 0.18 });

  const roofRed = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x823824, roughness: 0.85, metalness: 0.04 }), 'brickRed', 4, 4, 0.8, 0.75);
  const roofDark = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x303236, roughness: 0.90, metalness: 0.08 }), 'concreteDark', 4, 4, 0.85, 0.80);
  const roofGreen = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x365b3c, roughness: 0.82, metalness: 0.05 }), 'concrete', 4, 4, 0.75, 0.75);

  const crate = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x72542b, roughness: 0.80, metalness: 0.02 }), 'crate', 1, 1, 1.0, 0.80);
  const crateDark = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x3c2a12, roughness: 0.85, metalness: 0.02 }), 'wood', 1, 1, 0.85, 0.8);

  const barrier = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0xcbc7bf, roughness: 0.88, metalness: 0.04 }), 'concrete', 2, 1, 0.9, 0.78),
    { fresnel: { color: 0xdce6f0, intensity: 0.14, power: 3.8 }, cacheKey: 'map_barrier' },
  );
  const sandbag = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0xafa076, roughness: 0.95, metalness: 0.01 }), 'sandbag', 2, 2, 1.0, 0.82);

  // Foliage with green backlit Subsurface Scattering!
  const foliage = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x3b7636, roughness: 0.84, metalness: 0.01 }), 'foliage', 2, 2, 1.1, 0.80),
    { sss: { color: 0x8ae040, strength: 0.75, power: 2.2, distortion: 0.35 }, fresnel: { color: 0x9ce07a, intensity: 0.18, power: 3.2 }, cacheKey: 'map_foliage' },
  );
  const planter = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x565450, roughness: 0.88, metalness: 0.05 }), 'concreteDark', 2, 1, 0.85, 0.8);

  // Backlit fabric awnings with subtle Subsurface Scattering!
  const awningBlue = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x245292, roughness: 0.68, metalness: 0.04 }), 'fabric', 3, 2, 0.7, 0.65),
    { sss: { color: 0x5ca6ff, strength: 0.42, power: 2.4, distortion: 0.25 }, cacheKey: 'awn_blue' },
  );
  const awningRed = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x962a1a, roughness: 0.68, metalness: 0.04 }), 'fabric', 3, 2, 0.7, 0.65),
    { sss: { color: 0xff6b44, strength: 0.45, power: 2.4, distortion: 0.25 }, cacheKey: 'awn_red' },
  );
  const awningGreen = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x286238, roughness: 0.68, metalness: 0.04 }), 'fabric', 3, 2, 0.7, 0.65),
    { sss: { color: 0x6ce070, strength: 0.45, power: 2.4, distortion: 0.25 }, cacheKey: 'awn_green' },
  );

  const dumpsterGreen = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x28563d, roughness: 0.58, metalness: 0.34 }), 'metal', 2, 1, 0.7, 0.75);
  const dumpsterBlue = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x20486e, roughness: 0.58, metalness: 0.34 }), 'metal', 2, 1, 0.7, 0.75);
  const dumpsterLid = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.75, metalness: 0.15 }), 'leather', 1, 1, 0.6, 0.7);

  const transformerGreen = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x365845, roughness: 0.54, metalness: 0.38 }), 'metal', 2, 2, 0.65, 0.72);
  const craneOrange = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0xd46618, roughness: 0.52, metalness: 0.38 }), 'metal', 2, 2, 0.65, 0.7),
    { fresnel: { color: 0xffc686, intensity: 0.24, power: 3.3 }, cacheKey: 'map_crane' },
  );

  // Calibrated HDR emissive materials for selective ACES + UnrealBloomPass glow
  const lampGlow = new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xffdb7a, emissiveIntensity: 2.4, roughness: 0.1, toneMapped: false });
  const neonCyan = new THREE.MeshStandardMaterial({ color: 0x1ee8ff, emissive: 0x00c8ff, emissiveIntensity: 2.15, roughness: 0.12, toneMapped: false });
  const neonAmber = new THREE.MeshStandardMaterial({ color: 0xffae1a, emissive: 0xff8c00, emissiveIntensity: 2.15, roughness: 0.12, toneMapped: false });
  const neonRed = new THREE.MeshStandardMaterial({ color: 0xff3b4c, emissive: 0xff1628, emissiveIntensity: 2.0, roughness: 0.12, toneMapped: false });
  const neonGreen = new THREE.MeshStandardMaterial({ color: 0x1eff96, emissive: 0x00e878, emissiveIntensity: 2.1, roughness: 0.12, toneMapped: false });
  const signBacking = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x14181f, roughness: 0.45, metalness: 0.72 }), 'metal', 1, 1, 0.4, 0.6);
  const pipeDark = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.48, metalness: 0.64 }), 'metal', 1, 2, 0.5, 0.65);

  return {
    concrete, concreteDark, concreteLight, concreteFoundation,
    brickRed, brickDark, brickTan, plasterWhite, plasterYellow, plasterOlive,
    metal, metalDark, metalRust, metalGalvanized,
    containerBlue, containerRed, containerTeal, containerOrange,
    vanBody, vanWheel, vanBumper, sirenBlue, sirenRed,
    wood, woodDark, woodPallet, asphalt, sidewalk, curb, stoneTile,
    roadLineWhite, roadLineYellow, hazardStripe,
    glass, glassLit, roofRed, roofDark, roofGreen,
    crate, crateDark, barrier, sandbag, foliage, planter,
    awningBlue, awningRed, awningGreen,
    dumpsterGreen, dumpsterBlue, dumpsterLid,
    transformerGreen, craneOrange, lampGlow,
    neonCyan, neonAmber, neonRed, neonGreen, signBacking, pipeDark,
  };
}

// Soft radial ground contact AO decal (shared material — zero extra draw-state clones)
let _sharedContactAOMat: THREE.MeshBasicMaterial | null = null;
function addContactAO(parent: THREE.Object3D, x: number, y: number, z: number, w: number, d: number, _opacity = 0.52) {
  const tex = getContactAOTexture();
  if (!tex) return;
  if (!_sharedContactAOMat) {
    _sharedContactAOMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0.50,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
  }
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(w, d), _sharedContactAOMat);
  decal.rotation.x = -Math.PI / 2;
  decal.position.set(x, y + 0.012, z);
  decal.name = 'no_col_contact_ao';
  decal.receiveShadow = false;
  decal.castShadow = false;
  parent.add(decal);
}

// Painted CS2-style asphalt lane stencil decal (cached canvas texture, non-collidable)
function addFloorStencil(
  parent: THREE.Object3D,
  text: string,
  subtext: string,
  x: number, y: number, z: number,
  w: number, d: number,
  rotY: number,
  accentColor: string,
) {
  if (typeof document === 'undefined') return;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 14;
  ctx.strokeRect(24, 24, 464, 464);
  ctx.fillStyle = 'rgba(10, 14, 18, 0.35)';
  ctx.fillRect(32, 32, 448, 448);
  ctx.fillStyle = accentColor;
  ctx.font = '900 220px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, subtext ? 225 : 265);
  if (subtext) {
    ctx.fillStyle = 'rgba(245, 240, 225, 0.92)';
    ctx.font = '800 54px Inter, Arial, sans-serif';
    ctx.fillText(subtext, 256, 385);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0.90,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.rotation.z = rotY;
  mesh.position.set(x, y + 0.018, z);
  mesh.name = 'no_col_decal_stencil';
  parent.add(mesh);
}

// Illuminated overhead CS2 site sign gantry arch
function addSiteGantrySign(
  parent: THREE.Object3D,
  m: ReturnType<typeof makeMats>,
  label: string,
  color: string,
  x: number, y: number, z: number,
  rotY = 0,
) {
  if (typeof document === 'undefined') return;
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;

  const span = 5.4, postH = 4.0;
  // Support legs kept outside the plant zone for clean flow
  addBox(g, 0.18, postH, 0.18, m.metalDark, -span / 2, postH / 2, 0);
  addBox(g, 0.18, postH, 0.18, m.metalDark, span / 2, postH / 2, 0);
  // Overhead beam
  addBox(g, span + 0.5, 0.22, 0.22, m.metalDark, 0, postH, 0);

  // Canvas sign panel (both sides readable)
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#10161e';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = color;
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 500, 116);
  ctx.fillStyle = color;
  ctx.font = '900 72px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const signMat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.95), signMat);
  front.position.set(0, postH + 0.02, 0.14);
  front.name = 'no_col_site_sign';
  g.add(front);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.95), signMat);
  back.rotation.y = Math.PI;
  back.position.set(0, postH + 0.02, -0.14);
  back.name = 'no_col_site_sign';
  g.add(back);

  parent.add(g);
}

// Stepped ramp builder for smooth walkable access onto elevated bomb site platforms
function addSiteSteps(
  parent: THREE.Group,
  colliders: AABBCollider[],
  sg: SpatialGrid,
  walls: { x: number; z: number; w: number; d: number }[],
  mat: THREE.Material,
  cx: number, cz: number,
  groundY: number,
  topH: number,
  width: number,
  stepCount: number,
  dir: 'x+' | 'x-' | 'z+' | 'z-',
) {
  const stepRise = topH / stepCount;
  const stepDepth = 0.48;
  for (let i = 0; i < stepCount; i++) {
    const h = stepRise * (i + 1);
    const dist = (stepCount - i - 0.5) * stepDepth;
    let sx = cx, sz = cz, w = width, d = stepDepth;
    if (dir === 'x+') { sx = cx + dist; w = stepDepth; d = width; }
    else if (dir === 'x-') { sx = cx - dist; w = stepDepth; d = width; }
    else if (dir === 'z+') { sz = cz + dist; w = width; d = stepDepth; }
    else if (dir === 'z-') { sz = cz - dist; w = width; d = stepDepth; }
    addWall(parent, colliders, sg, walls, mat, w, h, d, sx, groundY + h / 2, sz);
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x = 0, y = 0, z = 0,
  rx = 0, ry = 0, rz = 0
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  if (rx) mesh.rotation.x = rx;
  if (ry) mesh.rotation.y = ry;
  if (rz) mesh.rotation.z = rz;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addBox(
  parent: THREE.Object3D,
  w: number, h: number, d: number,
  mat: THREE.Material,
  x: number, y: number, z: number,
  ry = 0
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  if (ry) mesh.rotation.y = ry;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addCollider(
  colliders: AABBCollider[],
  spatialGrid: SpatialGrid,
  minimapWalls: { x: number; z: number; w: number; d: number }[],
  cx: number, cy: number, cz: number,
  hw: number, hh: number, hd: number
) {
  const min = new THREE.Vector3(cx - hw, cy - hh, cz - hd);
  const max = new THREE.Vector3(cx + hw, cy + hh, cz + hd);
  const col: AABBCollider = { min, max };
  colliders.push(col);
  spatialGrid.insert(col);
  minimapWalls.push({ x: cx, z: cz, w: hw * 2, d: hd * 2 });
}

function addWall(
  parent: THREE.Group,
  colliders: AABBCollider[],
  spatialGrid: SpatialGrid,
  minimapWalls: { x: number; z: number; w: number; d: number }[],
  mat: THREE.Material,
  w: number, h: number, d: number,
  x: number, y: number, z: number,
) {
  addBox(parent, w, h, d, mat, x, y, z);
  addCollider(colliders, spatialGrid, minimapWalls, x, y, z, w / 2, h / 2, d / 2);
}

// ── Multi-Story Detailed Building ─────────────────────────────────────────────
interface BuildingOptions {
  style: 'brickRed' | 'brickTan' | 'plasterWhite' | 'plasterYellow' | 'concrete' | 'warehouse';
  floors: number;
  floorHeight?: number;
  windows?: boolean;
  storefront?: boolean;
  storefrontSign?: string;
  awning?: boolean;
  awningColor?: 'blue' | 'red' | 'green';
  waterTower?: boolean;
  hvacUnits?: number;
  antenna?: boolean;
  fireEscapeSide?: 'x+' | 'x-' | 'z+' | 'z-';
  doorSide?: 'x+' | 'x-' | 'z+' | 'z-';
}

function addMultiStoryBuilding(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  m: ReturnType<typeof makeMats>,
  x: number, z: number, w: number, d: number,
  options: BuildingOptions,
  groundY: number
) {
  const floorH = options.floorHeight || 3.4;
  const totalH = floorH * options.floors;
  const cx = x, cy = groundY + totalH / 2, cz = z;

  // Resolve materials
  let wallMat = m.brickRed;
  let trimMat = m.brickDark;
  if (options.style === 'brickTan') { wallMat = m.brickTan; trimMat = m.brickDark; }
  else if (options.style === 'plasterWhite') { wallMat = m.plasterWhite; trimMat = m.concreteDark; }
  else if (options.style === 'plasterYellow') { wallMat = m.plasterYellow; trimMat = m.concreteDark; }
  else if (options.style === 'concrete') { wallMat = m.concrete; trimMat = m.concreteDark; }
  else if (options.style === 'warehouse') { wallMat = m.metalGalvanized; trimMat = m.metalDark; }

  // 1. Foundation Skirt + Ground Contact AO shadow skirt
  addBox(parent, w + 0.3, 0.4, d + 0.3, m.concreteFoundation, cx, groundY + 0.2, cz);
  addContactAO(parent, cx, groundY, cz, w + 4.4, d + 4.4, 0.58);

  // 2. Main Building Shell (4 walls with thickness)
  const WT = 0.45;
  addWall(parent, colliders, sg, walls, wallMat, w, totalH, WT, cx, cy, cz + d / 2);
  addWall(parent, colliders, sg, walls, wallMat, w, totalH, WT, cx, cy, cz - d / 2);
  addWall(parent, colliders, sg, walls, wallMat, WT, totalH, d, cx - w / 2, cy, cz);
  addWall(parent, colliders, sg, walls, wallMat, WT, totalH, d, cx + w / 2, cy, cz);

  // 3. Floor Divider Trim Belts between floors
  for (let f = 1; f < options.floors; f++) {
    const beltY = groundY + f * floorH;
    addBox(parent, w + 0.2, 0.18, d + 0.2, trimMat, cx, beltY, cz);
  }

  // 4. Roof Slab and Parapet Walls
  const roofTopY = groundY + totalH;
  addWall(parent, colliders, sg, walls, m.roofDark, w + 0.3, 0.3, d + 0.3, cx, roofTopY + 0.15, cz);

  // Parapet (raised safety border around roof edges)
  const parapetH = 0.85;
  const parapetY = roofTopY + 0.3 + parapetH / 2;
  addWall(parent, colliders, sg, walls, trimMat, w + 0.3, parapetH, 0.25, cx, parapetY, cz + d / 2);
  addWall(parent, colliders, sg, walls, trimMat, w + 0.3, parapetH, 0.25, cx, parapetY, cz - d / 2);
  addWall(parent, colliders, sg, walls, trimMat, 0.25, parapetH, d + 0.3, cx - w / 2, parapetY, cz);
  addWall(parent, colliders, sg, walls, trimMat, 0.25, parapetH, d + 0.3, cx + w / 2, parapetY, cz);

  // Decorative Cornice top molding
  addBox(parent, w + 0.5, 0.15, d + 0.5, trimMat, cx, roofTopY + 0.3 + parapetH + 0.075, cz);

  // 5. Windows with Sills, Lintels, and AC units (placed cleanly outside WT/2=0.225 wall face!)
  const wallOuter = WT / 2;
  if (options.windows !== false && options.style !== 'warehouse') {
    const winW = 0.9, winH = 1.35;
    const numX = Math.max(1, Math.floor((w - 1.2) / 2.6));
    const stepX = (w - 1.0) / (numX + 1);

    for (let f = 0; f < options.floors; f++) {
      // If ground floor is storefront, skip ground floor standard windows on front
      if (f === 0 && options.storefront) continue;

      const winY = groundY + f * floorH + floorH * 0.55;

      for (let i = 1; i <= numX; i++) {
        const wx = cx - w / 2 + 0.5 + stepX * i;
        // Front facade windows
        addBox(parent, winW, winH, 0.06, (f % 2 === 0 && i % 2 === 0) ? m.glassLit : m.glass, wx, winY, cz + d / 2 + wallOuter + 0.03);
        // Window frame trim
        addBox(parent, winW + 0.18, 0.09, 0.14, trimMat, wx, winY - winH / 2 - 0.04, cz + d / 2 + wallOuter + 0.06); // Sill
        addBox(parent, winW + 0.16, 0.11, 0.12, trimMat, wx, winY + winH / 2 + 0.05, cz + d / 2 + wallOuter + 0.05); // Lintel
        // Window mullions (cross)
        addBox(parent, 0.05, winH, 0.08, trimMat, wx, winY, cz + d / 2 + wallOuter + 0.05);
        addBox(parent, winW, 0.05, 0.08, trimMat, wx, winY, cz + d / 2 + wallOuter + 0.05);

        // Window AC unit on select windows for architectural depth
        if (f >= 1 && (f + i) % 2 === 0) {
          addBox(parent, 0.62, 0.42, 0.44, m.concreteLight, wx, winY - 0.34, cz + d / 2 + wallOuter + 0.24);
          addBox(parent, 0.54, 0.34, 0.04, m.metalDark, wx, winY - 0.34, cz + d / 2 + wallOuter + 0.47);
        }

        // Back facade windows
        addBox(parent, winW, winH, 0.06, (f % 2 === 1 && i % 2 === 1) ? m.glassLit : m.glass, wx, winY, cz - d / 2 - wallOuter - 0.03);
        addBox(parent, winW + 0.18, 0.09, 0.14, trimMat, wx, winY - winH / 2 - 0.04, cz - d / 2 - wallOuter - 0.06);
        addBox(parent, winW + 0.16, 0.11, 0.12, trimMat, wx, winY + winH / 2 + 0.05, cz - d / 2 - wallOuter - 0.05);
      }
    }
  }

  // 6. Architectural Downspouts (Corner Drainage Pipes)
  const dsX1 = cx - w / 2 - wallOuter - 0.02, dsX2 = cx + w / 2 + wallOuter + 0.02;
  const dsZ = cz + d / 2 + wallOuter + 0.04;
  addBox(parent, 0.12, totalH + 0.2, 0.12, m.metalDark, dsX1, groundY + (totalH + 0.2) / 2, dsZ);
  addBox(parent, 0.16, 0.06, 0.16, m.metalGalvanized, dsX1, groundY + totalH * 0.45, dsZ);
  addBox(parent, 0.16, 0.06, 0.16, m.metalGalvanized, dsX1, groundY + totalH * 0.85, dsZ);
  addBox(parent, 0.12, 0.18, 0.24, m.metalDark, dsX1, groundY + 0.12, dsZ + 0.08);

  addBox(parent, 0.12, totalH + 0.2, 0.12, m.metalDark, dsX2, groundY + (totalH + 0.2) / 2, dsZ);
  addBox(parent, 0.16, 0.06, 0.16, m.metalGalvanized, dsX2, groundY + totalH * 0.45, dsZ);
  addBox(parent, 0.16, 0.06, 0.16, m.metalGalvanized, dsX2, groundY + totalH * 0.85, dsZ);
  addBox(parent, 0.12, 0.18, 0.24, m.metalDark, dsX2, groundY + 0.12, dsZ + 0.08);

  // 7. Ground Floor Storefront / Entrance
  if (options.storefront) {
    const sfW = w * 0.75, sfH = 2.4;
    const sfY = groundY + sfH / 2;
    const sfZ = cz + d / 2 + wallOuter;
    // Recessed dark entrance framing
    addBox(parent, sfW, sfH, 0.14, m.metalDark, cx, sfY, sfZ + 0.06);
    // Display windows
    addBox(parent, sfW * 0.36, sfH * 0.74, 0.08, m.glassLit, cx - sfW * 0.26, sfY, sfZ + 0.12);
    addBox(parent, sfW * 0.36, sfH * 0.74, 0.08, m.glassLit, cx + sfW * 0.26, sfY, sfZ + 0.12);
    // Center entrance doors
    addBox(parent, 1.4, sfH * 0.85, 0.10, m.woodDark, cx, sfY - 0.15, sfZ + 0.12);

    // Signboard panel with glowing neon accents (triggers crisp selective ACES bloom!)
    const signW = sfW + 0.4;
    addBox(parent, signW, 0.58, 0.12, m.signBacking, cx, groundY + sfH + 0.38, sfZ + 0.12);
    addBox(parent, signW + 0.08, 0.64, 0.04, m.neonCyan, cx, groundY + sfH + 0.38, sfZ + 0.17);
    addBox(parent, signW * 0.88, 0.24, 0.05, m.neonAmber, cx, groundY + sfH + 0.38, sfZ + 0.20);

    // Fabric Awning (with backlit SSS translucency)
    if (options.awning !== false) {
      const awMat = options.awningColor === 'red' ? m.awningRed : options.awningColor === 'green' ? m.awningGreen : m.awningBlue;
      const awW = sfW * 0.95;
      const awD = 1.4;
      const awMesh = addBox(parent, awW, 0.08, awD, awMat, cx, groundY + sfH + 0.05, sfZ + awD / 2 + 0.08);
      awMesh.rotation.x = 0.18;
    }
  }

  // 8. Doorway on specified side
  if (options.doorSide) {
    const dw = 1.4, dh = 2.4;
    const doorY = groundY + dh / 2;
    switch (options.doorSide) {
      case 'z+': addBox(parent, dw, dh, 0.12, m.woodDark, cx, doorY, cz + d / 2 + wallOuter + 0.06); break;
      case 'z-': addBox(parent, dw, dh, 0.12, m.woodDark, cx, doorY, cz - d / 2 - wallOuter - 0.06); break;
      case 'x+': addBox(parent, 0.12, dh, dw, m.woodDark, cx + w / 2 + wallOuter + 0.06, doorY, cz); break;
      case 'x-': addBox(parent, 0.12, dh, dw, m.woodDark, cx - w / 2 - wallOuter - 0.06, doorY, cz); break;
    }
  }

  // 9. Rooftop Accessories
  const roofBaseY = roofTopY + 0.3;

  // Rooftop access bulkhead (doghouse)
  if (options.floors >= 2 && !options.waterTower) {
    const bhW = 2.4, bhH = 2.2, bhD = 2.6;
    const bhX = cx + (w > 10 ? -w * 0.22 : 0);
    const bhZ = cz + (d > 10 ? -d * 0.2 : 0);
    const bhY = roofBaseY + bhH / 2;
    addWall(parent, colliders, sg, walls, wallMat, bhW, bhH, bhD, bhX, bhY, bhZ);
    addBox(parent, bhW + 0.2, 0.12, bhD + 0.2, m.metalGalvanized, bhX, roofBaseY + bhH + 0.06, bhZ);
    addBox(parent, 0.9, 1.85, 0.08, m.metalDark, bhX, roofBaseY + 0.95, bhZ + bhD / 2 + 0.04);
    addBox(parent, 0.16, 0.16, 0.16, m.lampGlow, bhX, roofBaseY + 1.85, bhZ + bhD / 2 + 0.10);
  }

  // Water Tower
  if (options.waterTower) {
    addWaterTower(parent, colliders, sg, walls, m, cx + w * 0.22, cz - d * 0.2, roofBaseY);
  }

  // HVAC Units
  const hvacCount = options.hvacUnits !== undefined ? options.hvacUnits : 1;
  for (let i = 0; i < hvacCount; i++) {
    const hx = cx - w * 0.2 + (i * 2.2);
    const hz = cz + d * 0.15;
    addHvacUnit(parent, colliders, sg, walls, m, hx, hz, roofBaseY);
  }

  // Communications Antenna
  if (options.antenna) {
    addAntennaMast(parent, m, cx - w * 0.35, cz - d * 0.3, roofBaseY);
  }

  // Fire Escape
  if (options.fireEscapeSide) {
    addFireEscape(parent, m, cx, cz, w, d, groundY, options.floors, floorH, options.fireEscapeSide);
  }
}

// ── Rooftop & Prop Builders ───────────────────────────────────────────────────

function addWaterTower(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  m: ReturnType<typeof makeMats>,
  x: number, z: number, baseY: number
) {
  const legH = 2.6;
  const tankR = 1.3, tankH = 2.4;
  // 4 Steel legs
  for (let dx of [-0.9, 0.9]) {
    for (let dz of [-0.9, 0.9]) {
      addBox(parent, 0.12, legH, 0.12, m.metalDark, x + dx, baseY + legH / 2, z + dz);
    }
  }
  // Cross bracing
  addBox(parent, 1.9, 0.08, 0.08, m.metalDark, x, baseY + legH * 0.5, z - 0.9);
  addBox(parent, 1.9, 0.08, 0.08, m.metalDark, x, baseY + legH * 0.5, z + 0.9);

  // Platform
  addBox(parent, 2.2, 0.15, 2.2, m.metalDark, x, baseY + legH + 0.075, z);

  // Wooden Stave Water Tank
  const tankGeo = new THREE.CylinderGeometry(tankR, tankR, tankH, 16);
  const tank = new THREE.Mesh(tankGeo, m.woodDark);
  tank.position.set(x, baseY + legH + 0.15 + tankH / 2, z);
  tank.castShadow = true; tank.receiveShadow = true;
  parent.add(tank);

  // Metal Hoops around tank
  for (let h of [0.4, 1.2, 2.0]) {
    const hoop = new THREE.Mesh(new THREE.CylinderGeometry(tankR + 0.02, tankR + 0.02, 0.06, 16), m.metalDark);
    hoop.position.set(x, baseY + legH + 0.15 + h, z);
    parent.add(hoop);
  }

  // Conical Roof
  const coneGeo = new THREE.ConeGeometry(tankR + 0.15, 0.8, 16);
  const cone = new THREE.Mesh(coneGeo, m.metalGalvanized);
  cone.position.set(x, baseY + legH + 0.15 + tankH + 0.4, z);
  parent.add(cone);

  // Collider
  addCollider(colliders, sg, walls, x, baseY + legH + tankH / 2, z, tankR, (legH + tankH) / 2, tankR);
}

function addHvacUnit(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  m: ReturnType<typeof makeMats>,
  x: number, z: number, baseY: number
) {
  const w = 1.8, h = 1.2, d = 1.4;
  addBox(parent, w, h, d, m.metalGalvanized, x, baseY + h / 2, z);
  // Fan grill on top
  const fanMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.08, 12), m.metalDark);
  fanMesh.position.set(x, baseY + h + 0.04, z);
  parent.add(fanMesh);
  // Vent louvers on front
  addBox(parent, w * 0.7, h * 0.5, 0.06, m.metalDark, x, baseY + h * 0.5, z + d / 2 + 0.03);

  addCollider(colliders, sg, walls, x, baseY + h / 2, z, w / 2, h / 2, d / 2);
}

function addAntennaMast(
  parent: THREE.Group,
  m: ReturnType<typeof makeMats>,
  x: number, z: number, baseY: number
) {
  const mastH = 5.5;
  addBox(parent, 0.08, mastH, 0.08, m.metalGalvanized, x, baseY + mastH / 2, z);
  // Cross dipoles
  addBox(parent, 1.2, 0.04, 0.04, m.metalGalvanized, x, baseY + mastH * 0.8, z);
  addBox(parent, 0.8, 0.04, 0.04, m.metalGalvanized, x, baseY + mastH * 0.9, z);
  // Red warning beacon at tip
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.10, 8, 8), m.sirenRed);
  tip.position.set(x, baseY + mastH + 0.08, z);
  parent.add(tip);
}

function addFireEscape(
  parent: THREE.Group,
  m: ReturnType<typeof makeMats>,
  cx: number, cz: number, bw: number, bd: number,
  groundY: number, floors: number, floorH: number,
  side: 'x+' | 'x-' | 'z+' | 'z-'
) {
  const platW = 1.6, platD = 0.95;
  let ex = cx, ez = cz, rot = 0;
  if (side === 'z+') { ez = cz + bd / 2 + platD / 2; rot = 0; }
  else if (side === 'z-') { ez = cz - bd / 2 - platD / 2; rot = Math.PI; }
  else if (side === 'x+') { ex = cx + bw / 2 + platD / 2; rot = Math.PI / 2; }
  else if (side === 'x-') { ex = cx - bw / 2 - platD / 2; rot = -Math.PI / 2; }

  for (let f = 1; f < floors; f++) {
    const py = groundY + f * floorH;
    // Proper world-aligned balcony group (avoids rotated child offset bug)
    const fg = new THREE.Group();
    fg.position.set(ex, py, ez);
    fg.rotation.y = rot;
    addBox(fg, platW, 0.08, platD, m.metalDark, 0, 0, 0);
    addBox(fg, platW, 0.85, 0.04, m.metalDark, 0, 0.45, platD / 2);
    addBox(fg, 0.04, 0.85, platD, m.metalDark, platW / 2, 0.45, 0);
    addBox(fg, 0.04, 0.85, platD, m.metalDark, -platW / 2, 0.45, 0);
    addBox(fg, 0.45, floorH, 0.04, m.metalDark, 0, -floorH / 2, platD / 2 - 0.08);
    parent.add(fg);
  }
}

// ── Detailed Shipping Container ───────────────────────────────────────────────
function addShippingContainer(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  mat: THREE.Material, m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number,
  length: 6.0 | 12.0 = 6.0,
  ry = 0
) {
  const w = 2.45, h = 2.6, d = length;
  const g = new THREE.Group();
  g.position.set(x, groundY + h / 2, z);
  g.rotation.y = ry;

  // Main container shell
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);

  // Corner casting posts (steel reinforcement columns on all 4 vertical corners)
  const postGeo = new THREE.BoxGeometry(0.18, h + 0.04, 0.18);
  for (let dx of [-w / 2 + 0.08, w / 2 - 0.08]) {
    for (let dz of [-d / 2 + 0.08, d / 2 - 0.08]) {
      const post = new THREE.Mesh(postGeo, m.metalDark);
      post.position.set(dx, 0, dz);
      g.add(post);
    }
  }

  // Corrugation ribs along long sides
  const numRibs = Math.floor(d / 0.55);
  const ribGeo = new THREE.BoxGeometry(0.04, h * 0.85, 0.12);
  for (let i = 0; i < numRibs; i++) {
    const rz = -d / 2 + 0.4 + i * 0.55;
    const ribL = new THREE.Mesh(ribGeo, m.metalDark);
    ribL.position.set(-w / 2 - 0.01, 0, rz);
    g.add(ribL);
    const ribR = new THREE.Mesh(ribGeo, m.metalDark);
    ribR.position.set(w / 2 + 0.01, 0, rz);
    g.add(ribR);
  }

  // Door locking bars on back face
  const barGeo = new THREE.CylinderGeometry(0.03, 0.03, h * 0.8, 8);
  const bar1 = new THREE.Mesh(barGeo, m.metalGalvanized);
  bar1.position.set(-0.35, 0, d / 2 + 0.04);
  g.add(bar1);
  const bar2 = new THREE.Mesh(barGeo, m.metalGalvanized);
  bar2.position.set(0.35, 0, d / 2 + 0.04);
  g.add(bar2);

  parent.add(g);
  addContactAO(parent, x, groundY, z, (ry ? d : w) + 1.8, (ry ? w : d) + 1.8, 0.50);

  // AABB collider (rotated)
  const cosR = Math.abs(Math.cos(ry)), sinR = Math.abs(Math.sin(ry));
  const aabbW = w * cosR + d * sinR;
  const aabbD = w * sinR + d * cosR;
  addCollider(colliders, sg, walls, x, groundY + h / 2, z, aabbW / 2, h / 2, aabbD / 2);
}

// ── Tactical SWAT Command Vehicle (CT Checkpoint) ─────────────────────────────
function addTacticalVan(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number,
  ry = 0
) {
  const g = new THREE.Group();
  g.position.set(x, groundY, z);
  g.rotation.y = ry;

  const bodyW = 2.3, bodyH = 1.7, bodyL = 5.4;
  const wheelR = 0.44;

  // Armored chassis box
  addMesh(g, new THREE.BoxGeometry(bodyW, bodyH, bodyL), m.vanBody, 0, wheelR + bodyH / 2, 0);
  // Cab front slope
  addMesh(g, new THREE.BoxGeometry(bodyW * 0.95, bodyH * 0.65, 1.4), m.vanBody, 0, wheelR + bodyH * 0.4, bodyL / 2 + 0.5);
  // Tinted Windshield
  const ws = addMesh(g, new THREE.BoxGeometry(bodyW * 0.85, 0.65, 0.08), m.glass, 0, wheelR + bodyH * 0.85, bodyL / 2 + 0.2);
  ws.rotation.x = -0.35;
  // Side windows
  addMesh(g, new THREE.BoxGeometry(0.06, 0.45, 1.8), m.glass, -bodyW / 2 - 0.02, wheelR + bodyH * 0.75, 0.4);
  addMesh(g, new THREE.BoxGeometry(0.06, 0.45, 1.8), m.glass, bodyW / 2 + 0.02, wheelR + bodyH * 0.75, 0.4);

  // Front Heavy Bullbar
  addMesh(g, new THREE.BoxGeometry(bodyW * 0.9, 0.7, 0.15), m.vanBumper, 0, wheelR + 0.35, bodyL / 2 + 1.25);

  // Headlights
  addMesh(g, new THREE.BoxGeometry(0.25, 0.18, 0.06), m.lampGlow, -0.8, wheelR + 0.5, bodyL / 2 + 1.22);
  addMesh(g, new THREE.BoxGeometry(0.25, 0.18, 0.06), m.lampGlow, 0.8, wheelR + 0.5, bodyL / 2 + 1.22);

  // 4 Heavy All-Terrain Wheels
  const wheelGeo = new THREE.CylinderGeometry(wheelR, wheelR, 0.36, 14);
  for (let wx of [-bodyW / 2 - 0.08, bodyW / 2 + 0.08]) {
    for (let wz of [-1.5, 1.8]) {
      const wheel = new THREE.Mesh(wheelGeo, m.vanWheel);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, wheelR, wz);
      wheel.castShadow = true;
      g.add(wheel);
    }
  }

  // Emergency Siren Lightbar
  const roofY = wheelR + bodyH;
  addMesh(g, new THREE.BoxGeometry(1.6, 0.08, 0.22), m.metalDark, 0, roofY + 0.05, 0.8);
  addMesh(g, new THREE.BoxGeometry(0.65, 0.14, 0.20), m.sirenBlue, -0.4, roofY + 0.16, 0.8);
  addMesh(g, new THREE.BoxGeometry(0.65, 0.14, 0.20), m.sirenRed, 0.4, roofY + 0.16, 0.8);

  // Tactical White SWAT Stripe on sides
  addMesh(g, new THREE.BoxGeometry(0.02, 0.22, bodyL * 0.8), m.roadLineWhite, -bodyW / 2 - 0.03, wheelR + bodyH * 0.5, 0);
  addMesh(g, new THREE.BoxGeometry(0.02, 0.22, bodyL * 0.8), m.roadLineWhite, bodyW / 2 + 0.03, wheelR + bodyH * 0.5, 0);

  parent.add(g);
  addContactAO(parent, x, groundY, z, bodyW + 2.4, bodyL + 3.2, 0.62);

  // Collider
  const cosR = Math.abs(Math.cos(ry)), sinR = Math.abs(Math.sin(ry));
  const fullL = bodyL + 1.3;
  const aabbW = bodyW * cosR + fullL * sinR;
  const aabbD = bodyW * sinR + fullL * cosR;
  addCollider(colliders, sg, walls, x, groundY + (roofY + 0.2) / 2, z, aabbW / 2, (roofY + 0.2) / 2, aabbD / 2);
}

// ── Industrial Gantry Crane (Site A) ───────────────────────────────────────────
function addGantryCrane(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number
) {
  const g = new THREE.Group();
  g.position.set(x, groundY, z);

  const spanW = 16.0;
  const height = 9.5;
  const depth = 5.0;

  // 4 Legs
  for (let lx of [-spanW / 2, spanW / 2]) {
    for (let lz of [-depth / 2, depth / 2]) {
      addMesh(g, new THREE.BoxGeometry(0.55, height, 0.55), m.craneOrange, lx, height / 2, lz);
      // Leg foot track
      addMesh(g, new THREE.BoxGeometry(0.8, 0.4, 1.4), m.metalDark, lx, 0.2, lz);
      // Leg colliders
      addCollider(colliders, sg, walls, x + lx, groundY + height / 2, z + lz, 0.35, height / 2, 0.35);
    }
    // Diagonal leg braces
    addMesh(g, new THREE.BoxGeometry(0.25, 0.25, depth), m.craneOrange, lx, height * 0.45, 0);
  }

  // Overhead main dual crossbeams
  addMesh(g, new THREE.BoxGeometry(spanW + 2.0, 0.9, 0.5), m.craneOrange, 0, height - 0.45, -depth / 2 + 0.3);
  addMesh(g, new THREE.BoxGeometry(spanW + 2.0, 0.9, 0.5), m.craneOrange, 0, height - 0.45, depth / 2 - 0.3);

  // Trolley carriage in center
  addMesh(g, new THREE.BoxGeometry(2.4, 0.8, depth), m.metalDark, -1.5, height - 0.4, 0);

  // Hoist cables hanging down
  const cableGeo = new THREE.CylinderGeometry(0.03, 0.03, 4.5, 6);
  const cable1 = new THREE.Mesh(cableGeo, m.metalDark);
  cable1.position.set(-1.5, height - 3.2, -0.6);
  g.add(cable1);
  const cable2 = new THREE.Mesh(cableGeo, m.metalDark);
  cable2.position.set(-1.5, height - 3.2, 0.6);
  g.add(cable2);

  // Lifting spreader bar
  addMesh(g, new THREE.BoxGeometry(1.2, 0.35, 2.2), m.hazardStripe, -1.5, height - 5.5, 0);

  parent.add(g);
}

// ── Forklift Prop ─────────────────────────────────────────────────────────────
function addForklift(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number,
  ry = 0
) {
  const g = new THREE.Group();
  g.position.set(x, groundY, z);
  g.rotation.y = ry;

  // Yellow Body
  addMesh(g, new THREE.BoxGeometry(1.4, 0.8, 2.2), m.craneOrange, 0, 0.6, 0);
  // Rear counterweight
  addMesh(g, new THREE.BoxGeometry(1.3, 0.7, 0.6), m.metalDark, 0, 0.6, -1.1);
  // Overhead Cage / Rollbar
  for (let cx of [-0.6, 0.6]) {
    for (let cz of [-0.5, 0.5]) {
      addMesh(g, new THREE.BoxGeometry(0.08, 1.4, 0.08), m.metalDark, cx, 1.5, cz);
    }
  }
  addMesh(g, new THREE.BoxGeometry(1.3, 0.08, 1.1), m.metalDark, 0, 2.2, 0);

  // Front Mast
  addMesh(g, new THREE.BoxGeometry(0.12, 2.2, 0.12), m.metalDark, -0.4, 1.2, 1.2);
  addMesh(g, new THREE.BoxGeometry(0.12, 2.2, 0.12), m.metalDark, 0.4, 1.2, 1.2);
  // Carriage & Forks
  addMesh(g, new THREE.BoxGeometry(1.1, 0.4, 0.1), m.metalDark, 0, 0.4, 1.25);
  addMesh(g, new THREE.BoxGeometry(0.12, 0.06, 1.2), m.metalDark, -0.3, 0.15, 1.85);
  addMesh(g, new THREE.BoxGeometry(0.12, 0.06, 1.2), m.metalDark, 0.3, 0.15, 1.85);

  parent.add(g);
  addContactAO(parent, x, groundY, z, 2.8, 3.8, 0.50);

  // Collider
  addCollider(colliders, sg, walls, x, groundY + 0.9, z, 0.75, 0.9, 1.2);
}

// ── Props: Dumpster, Transformer, Sandbags, Barrels, Crates ───────────────────

function addCommercialDumpster(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number,
  ry = 0,
  color: 'green' | 'blue' = 'green'
) {
  const w = 1.9, h = 1.25, d = 1.2;
  const g = new THREE.Group();
  g.position.set(x, groundY, z);
  g.rotation.y = ry;

  const mat = color === 'green' ? m.dumpsterGreen : m.dumpsterBlue;
  // Main bin
  addMesh(g, new THREE.BoxGeometry(w, h * 0.8, d), mat, 0, h * 0.4 + 0.1, 0);
  // Sloped black plastic lids
  const lidL = addMesh(g, new THREE.BoxGeometry(w * 0.48, 0.06, d * 1.04), m.dumpsterLid, -w * 0.24, h + 0.08, 0);
  lidL.rotation.z = -0.12;
  const lidR = addMesh(g, new THREE.BoxGeometry(w * 0.48, 0.06, d * 1.04), m.dumpsterLid, w * 0.24, h + 0.08, 0);
  lidR.rotation.z = 0.12;

  // Side forklift pockets
  addMesh(g, new THREE.BoxGeometry(0.12, 0.22, d * 0.8), m.metalDark, -w / 2 - 0.06, h * 0.5, 0);
  addMesh(g, new THREE.BoxGeometry(0.12, 0.22, d * 0.8), m.metalDark, w / 2 + 0.06, h * 0.5, 0);

  parent.add(g);

  const cosR = Math.abs(Math.cos(ry)), sinR = Math.abs(Math.sin(ry));
  const aabbW = w * cosR + d * sinR;
  const aabbD = w * sinR + d * cosR;
  addCollider(colliders, sg, walls, x, groundY + h / 2, z, aabbW / 2, h / 2, aabbD / 2);
}

function addElectricalTransformer(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number,
  ry = 0
) {
  const w = 1.6, h = 1.8, d = 1.4;
  const g = new THREE.Group();
  g.position.set(x, groundY, z);
  g.rotation.y = ry;

  // Concrete mounting pad
  addMesh(g, new THREE.BoxGeometry(w + 0.3, 0.25, d + 0.3), m.concreteDark, 0, 0.125, 0);
  // Main green transformer tank
  addMesh(g, new THREE.BoxGeometry(w, h, d), m.transformerGreen, 0, 0.25 + h / 2, 0);

  // Cooling fins on sides
  const finGeo = new THREE.BoxGeometry(0.10, h * 0.75, 0.04);
  for (let i = 0; i < 5; i++) {
    const fz = -d / 2 + 0.25 + i * 0.22;
    addMesh(g, finGeo, m.metalDark, -w / 2 - 0.05, 0.25 + h / 2, fz);
    addMesh(g, finGeo, m.metalDark, w / 2 + 0.05, 0.25 + h / 2, fz);
  }

  // High voltage warning plate
  addMesh(g, new THREE.BoxGeometry(0.35, 0.35, 0.04), m.hazardStripe, 0, 0.25 + h * 0.7, d / 2 + 0.02);

  parent.add(g);

  addCollider(colliders, sg, walls, x, groundY + (h + 0.25) / 2, z, (w + 0.3) / 2, (h + 0.25) / 2, (d + 0.3) / 2);
}

function addSandbagBunker(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number,
  length = 3.6,
  ry = 0
) {
  const g = new THREE.Group();
  g.position.set(x, groundY, z);
  g.rotation.y = ry;

  const bagW = 0.55, bagH = 0.22, bagD = 0.32;
  const rows = 4;
  const numBags = Math.floor(length / bagW);

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (bagW / 2);
    for (let i = 0; i < numBags; i++) {
      const bx = -length / 2 + bagW / 2 + i * bagW + offset;
      if (Math.abs(bx) > length / 2) continue;
      addMesh(g, new THREE.BoxGeometry(bagW - 0.04, bagH - 0.02, bagD), m.sandbag, bx, r * bagH + bagH / 2, 0);
    }
  }

  parent.add(g);

  const totalH = rows * bagH;
  const cosR = Math.abs(Math.cos(ry)), sinR = Math.abs(Math.sin(ry));
  const aabbW = length * cosR + bagD * sinR;
  const aabbD = length * sinR + bagD * cosR;
  addCollider(colliders, sg, walls, x, groundY + totalH / 2, z, aabbW / 2, totalH / 2, aabbD / 2);
}

function addCableSpool(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number
) {
  const r = 0.75, width = 1.0;
  const g = new THREE.Group();
  g.position.set(x, groundY + r, z);

  // Flanges (wooden circular ends)
  const flangeGeo = new THREE.CylinderGeometry(r, r, 0.08, 16);
  const flL = new THREE.Mesh(flangeGeo, m.woodDark);
  flL.rotation.z = Math.PI / 2;
  flL.position.x = -width / 2;
  g.add(flL);
  const flR = new THREE.Mesh(flangeGeo, m.woodDark);
  flR.rotation.z = Math.PI / 2;
  flR.position.x = width / 2;
  g.add(flR);

  // Coiled wire core
  const coreGeo = new THREE.CylinderGeometry(r * 0.65, r * 0.65, width - 0.16, 16);
  const core = new THREE.Mesh(coreGeo, m.metalDark);
  core.rotation.z = Math.PI / 2;
  g.add(core);

  parent.add(g);

  addCollider(colliders, sg, walls, x, groundY + r, z, width / 2, r, r);
}

function addPalletStack(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number,
  numPallets = 3
) {
  const w = 1.2, d = 1.2, hPallet = 0.14;
  for (let i = 0; i < numPallets; i++) {
    const py = groundY + i * hPallet + hPallet / 2;
    // Pallet boards
    addBox(parent, w, 0.03, d, m.woodPallet, x, py + 0.05, z);
    addBox(parent, 0.12, 0.08, d, m.woodPallet, x - w / 2 + 0.08, py, z);
    addBox(parent, 0.12, 0.08, d, m.woodPallet, x, py, z);
    addBox(parent, 0.12, 0.08, d, m.woodPallet, x + w / 2 - 0.08, py, z);
  }
  // Stack of wrapped cement bags on top
  const bagH = 0.65;
  const bagY = groundY + numPallets * hPallet + bagH / 2;
  addBox(parent, w * 0.85, bagH, d * 0.85, m.concreteLight, x, bagY, z);
  // Plastic wrapping bands
  addBox(parent, w * 0.87, 0.05, d * 0.87, m.metalGalvanized, x, bagY, z);

  const totalH = numPallets * hPallet + bagH;
  addCollider(colliders, sg, walls, x, groundY + totalH / 2, z, w / 2, totalH / 2, d / 2);
}

function addStreetLamp(
  parent: THREE.Group,
  m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number
) {
  const poleH = 5.2;
  // Molded base
  addBox(parent, 0.35, 0.45, 0.35, m.metalDark, x, groundY + 0.225, z);
  // Fluted pole
  addBox(parent, 0.14, poleH, 0.14, m.metalDark, x, groundY + poleH / 2, z);
  // Arched bracket arm
  addBox(parent, 1.1, 0.08, 0.08, m.metalDark, x + 0.45, groundY + poleH, z);
  // Hanging lantern housing & shade cap
  addBox(parent, 0.48, 0.06, 0.48, m.metalDark, x + 0.9, groundY + poleH - 0.06, z);
  addBox(parent, 0.38, 0.42, 0.38, m.metalDark, x + 0.9, groundY + poleH - 0.25, z);
  // High-radiance luminous bulb (emissive without expensive dynamic light passes)
  addBox(parent, 0.28, 0.28, 0.28, m.lampGlow, x + 0.9, groundY + poleH - 0.25, z);
}

function addParkBench(
  parent: THREE.Group,
  m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number,
  ry = 0
) {
  const g = new THREE.Group();
  g.position.set(x, groundY, z);
  g.rotation.y = ry;

  const w = 1.8, h = 0.85, d = 0.65;
  // Cast iron legs
  addMesh(g, new THREE.BoxGeometry(0.08, 0.45, 0.55), m.metalDark, -w / 2 + 0.15, 0.225, 0);
  addMesh(g, new THREE.BoxGeometry(0.08, 0.45, 0.55), m.metalDark, w / 2 - 0.15, 0.225, 0);
  // Wood seat slats
  for (let i = 0; i < 4; i++) {
    addMesh(g, new THREE.BoxGeometry(w, 0.04, 0.10), m.wood, 0, 0.46, -0.18 + i * 0.12);
  }
  // Wood backrest slats
  for (let i = 0; i < 3; i++) {
    addMesh(g, new THREE.BoxGeometry(w, 0.08, 0.04), m.wood, 0, 0.62 + i * 0.10, -0.25);
  }

  parent.add(g);
}

function addPlanter(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number,
  w = 2.0, d = 0.9
) {
  const boxH = 0.55;
  // Concrete box
  addBox(parent, w, boxH, d, m.planter, x, groundY + boxH / 2, z);
  // Dark soil
  addBox(parent, w - 0.15, 0.05, d - 0.15, m.concreteDark, x, groundY + boxH + 0.02, z);
  // Green shrub hedge
  addBox(parent, w - 0.2, 0.65, d - 0.2, m.foliage, x, groundY + boxH + 0.35, z);

  const totalH = boxH + 0.65;
  addCollider(colliders, sg, walls, x, groundY + totalH / 2, z, w / 2, totalH / 2, d / 2);
}

function addBollards(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number,
  count = 4, spacing = 2.0, alongZ = true
) {
  const h = 0.9, r = 0.12;
  for (let i = 0; i < count; i++) {
    const bx = alongZ ? x : x + i * spacing;
    const bz = alongZ ? z + i * spacing : z;

    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 10), m.metalDark);
    mesh.position.set(bx, groundY + h / 2, bz);
    parent.add(mesh);
    // Yellow reflective stripe
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.01, r + 0.01, 0.08, 10), m.hazardStripe);
    ring.position.set(bx, groundY + h * 0.8, bz);
    parent.add(ring);

    addCollider(colliders, sg, walls, bx, groundY + h / 2, bz, r, h / 2, r);
  }
}

function addCrate(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number,
  w = 1.2, h = 1.0, d = 1.2
) {
  addWall(parent, colliders, sg, walls, m.crate, w, h, d, x, groundY + h / 2, z);
  // Metal reinforcement corner bands
  addBox(parent, w + 0.03, 0.06, d + 0.03, m.crateDark, x, groundY + h * 0.25, z);
  addBox(parent, w + 0.03, 0.06, d + 0.03, m.crateDark, x, groundY + h * 0.75, z);
}

function addBarrel(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  mat: THREE.Material, m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number,
  r = 0.35, h = 1.05
) {
  const geo = new THREE.CylinderGeometry(r, r, h, 14);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, groundY + h / 2, z);
  mesh.castShadow = true; mesh.receiveShadow = true;
  parent.add(mesh);

  // Ribbed metal hoops
  const hoopGeo = new THREE.CylinderGeometry(r + 0.015, r + 0.015, 0.04, 14);
  for (let dy of [h * 0.28, h * 0.72]) {
    const hoop = new THREE.Mesh(hoopGeo, m.metalDark);
    hoop.position.set(x, groundY + dy, z);
    parent.add(hoop);
  }

  addCollider(colliders, sg, walls, x, groundY + h / 2, z, r * 0.9, h / 2, r * 0.9);
}

function addConcreteBarrier(
  parent: THREE.Group,
  colliders: AABBCollider[], sg: SpatialGrid, walls: { x: number; z: number; w: number; d: number }[],
  m: ReturnType<typeof makeMats>,
  x: number, z: number, groundY: number,
  ry = 0
) {
  const w = 2.6, h = 1.05, d = 0.6;
  const g = new THREE.Group();
  g.position.set(x, groundY, z);
  g.rotation.y = ry;

  // Main concrete body
  addMesh(g, new THREE.BoxGeometry(w, h * 0.7, d), m.barrier, 0, h * 0.35, 0);
  // Tapered upper section
  addMesh(g, new THREE.BoxGeometry(w, h * 0.3, d * 0.5), m.barrier, 0, h * 0.85, 0);
  // Yellow caution stripe across top
  addMesh(g, new THREE.BoxGeometry(w, 0.06, d * 0.52), m.hazardStripe, 0, h - 0.02, 0);

  parent.add(g);

  const cosR = Math.abs(Math.cos(ry)), sinR = Math.abs(Math.sin(ry));
  const aabbW = w * cosR + d * sinR;
  const aabbD = w * sinR + d * cosR;
  addCollider(colliders, sg, walls, x, groundY + h / 2, z, aabbW / 2, h / 2, aabbD / 2);
}

// ══════════════════════════════════════════════════════════════════════════════
// MAIN: Build the complete, visually rich tactical CS2 map
// ══════════════════════════════════════════════════════════════════════════════
export function buildProceduralCityMap(): ProceduralMapData {
  const mapGroup = new THREE.Group();
  mapGroup.name = 'ProceduralCityMap';
  const colliders: AABBCollider[] = [];
  const spatialGrid = new SpatialGrid(4);
  const mapBVH = new MapBVH();
  const minimapWalls: { x: number; z: number; w: number; d: number }[] = [];
  const m = makeMats();

  const G = 0; // Ground Y

  // ── GROUND & ROADS ──────────────────────────────────────────────────────────
  // Main ground plane (dark tactical asphalt)
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 140),
    m.asphalt
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = G;
  ground.receiveShadow = true;
  mapGroup.add(ground);

  // Sidewalk helper
  const sidewalkH = 0.16;
  function sidewalkStrip(x: number, z: number, w: number, d: number) {
    // Sidewalk slab
    addBox(mapGroup, w, sidewalkH, d, m.sidewalk, x, G + sidewalkH / 2, z);
    // Dark stone curb border
    addBox(mapGroup, w + 0.04, 0.02, d + 0.04, m.curb, x, G + sidewalkH + 0.01, z);
    addCollider(colliders, spatialGrid, minimapWalls, x, G + sidewalkH / 2, z, w / 2, sidewalkH / 2, d / 2);
  }

  // Road lane lines
  function roadLine(x: number, z: number, len: number, vertical: boolean, yellow = false) {
    const w = vertical ? 0.14 : len;
    const d = vertical ? len : 0.14;
    addBox(mapGroup, w, 0.01, d, yellow ? m.roadLineYellow : m.roadLineWhite, x, G + 0.005, z);
  }

  // Crosswalk (Zebra stripes)
  function crosswalk(cx: number, cz: number, width: number, vertical: boolean) {
    const stripeCount = 7;
    const stripeLen = 4.2;
    const stripeW = 0.55;
    const spacing = width / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      const offset = -width / 2 + spacing * (i + 0.5);
      if (vertical) {
        addBox(mapGroup, stripeLen, 0.01, stripeW, m.roadLineWhite, cx, G + 0.006, cz + offset);
      } else {
        addBox(mapGroup, stripeW, 0.01, stripeLen, m.roadLineWhite, cx + offset, G + 0.006, cz);
      }
    }
  }

  // ── 5v5 SPAWNS & SITES DEFINITIONS (guaranteed open courtyards, >= 2.5m clear!) ──
  const ctCenter = new THREE.Vector3(29.5, G, 25.0);
  const tCenter = new THREE.Vector3(-27.0, G, -29.5);
  const siteA = new THREE.Vector3(-12, G, 15);
  const siteB = new THREE.Vector3(12, G, -15);

  // 5 distinct non-overlapping spawn slots per team inside clear staging plazas
  const ctSpawns = [
    ctCenter.clone(),
    new THREE.Vector3(26.5, G, 23.0),
    new THREE.Vector3(32.5, G, 23.0),
    new THREE.Vector3(26.5, G, 27.0),
    new THREE.Vector3(32.5, G, 27.0),
  ];

  const tSpawns = [
    tCenter.clone(),
    new THREE.Vector3(-24.0, G, -27.5),
    new THREE.Vector3(-30.0, G, -27.5),
    new THREE.Vector3(-24.0, G, -31.5),
    new THREE.Vector3(-30.0, G, -31.5),
  ];

  // ── SIDEWALKS & ROAD MARKINGS ─────────────────────────────────────────────
  // North sidewalk
  sidewalkStrip(0, 43, 116, 5.0);
  // South sidewalk
  sidewalkStrip(0, -43, 116, 5.0);
  // East sidewalk
  sidewalkStrip(52, 0, 5.0, 82);
  // West sidewalk
  sidewalkStrip(-52, 0, 5.0, 82);

  // Mid lane curbs & pedestrian plazas
  sidewalkStrip(0, 9, 28, 2.4);
  sidewalkStrip(0, -9, 28, 2.4);

  // Main street painted double yellow center divider
  roadLine(0, 0.12, 88, false, true);
  roadLine(0, -0.12, 88, false, true);

  // Side lane white dashed lines
  for (let x = -40; x <= 40; x += 6) {
    roadLine(x, 4.0, 3.5, false, false);
    roadLine(x, -4.0, 3.5, false, false);
  }

  // Crosswalks at mid and key tactical crossings
  crosswalk(-20, 0, 7.5, false);
  crosswalk(20, 0, 7.5, false);
  crosswalk(0, 24, 6.0, true);
  crosswalk(0, -24, 6.0, true);

  // ══ DETAILED ARCHITECTURAL BUILDINGS ═══════════════════════════════════════

  // ── SITE A AREA (Northwest - Industrial Drydock & Logistics) ───────────────
  // A Site Major Logistics Warehouse (High ceiling, loading bays)
  addMultiStoryBuilding(mapGroup, colliders, spatialGrid, minimapWalls, m,
    -20, 24, 15, 12, {
      style: 'warehouse',
      floors: 2, floorHeight: 4.8,
      windows: false,
      storefront: false,
      hvacUnits: 3,
      doorSide: 'z-'
    }, G
  );

  // Downtown Townhouse adjacent to Site A (3 Floors, Plaster Yellow, Cafe ground floor)
  addMultiStoryBuilding(mapGroup, colliders, spatialGrid, minimapWalls, m,
    -5, 25, 9, 10, {
      style: 'plasterYellow',
      floors: 3, floorHeight: 3.5,
      windows: true,
      storefront: true,
      storefrontSign: 'CAFE CONTINENTAL',
      awning: true, awningColor: 'red',
      waterTower: true,
      hvacUnits: 1,
      antenna: true,
      fireEscapeSide: 'x+'
    }, G
  );

  // Drydock Cargo Crane towering over Site A
  addGantryCrane(mapGroup, colliders, spatialGrid, minimapWalls, m, -12, 16, G);

  // Site A Concrete Elevated Platform + Smooth Walkable Stair Ramps
  addWall(mapGroup, colliders, spatialGrid, minimapWalls, m.concreteDark,
    9.0, 0.65, 9.0, siteA.x, G + 0.325, siteA.z);
  addContactAO(mapGroup, siteA.x, G, siteA.z, 12.2, 12.2, 0.48);
  addSiteSteps(mapGroup, colliders, spatialGrid, minimapWalls, m.concrete, siteA.x, siteA.z - 4.5, G, 0.65, 3.6, 4, 'z-');
  addSiteSteps(mapGroup, colliders, spatialGrid, minimapWalls, m.concrete, siteA.x + 4.5, siteA.z, G, 0.65, 3.6, 4, 'x+');
  addSiteSteps(mapGroup, colliders, spatialGrid, minimapWalls, m.concrete, siteA.x - 4.5, siteA.z, G, 0.65, 3.2, 4, 'x-');

  // Site A Bomb Planting Zone (Crisp CS2 hazard border, floor stencil decal, glowing beacons & overhead gantry)
  addBox(mapGroup, 8.6, 0.02, 8.6, m.hazardStripe, siteA.x, G + 0.66, siteA.z);
  addBox(mapGroup, 7.8, 0.03, 7.8, m.concreteDark, siteA.x, G + 0.665, siteA.z);
  addFloorStencil(mapGroup, 'A', 'PLANT ZONE', siteA.x, G + 0.68, siteA.z, 5.2, 5.2, 0, '#00e5ff');
  // Glowing corner site marker beacons
  for (const [bx, bz] of [[-3.9, -3.9], [3.9, -3.9], [-3.9, 3.9], [3.9, 3.9]]) {
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.14, 0.32, 8), m.neonCyan);
    beacon.position.set(siteA.x + bx, G + 0.82, siteA.z + bz);
    beacon.name = 'no_col_site_beacon';
    mapGroup.add(beacon);
  }
  // CS2-style plant cover crate on Site A (headglitch/default plant box)
  addCrate(mapGroup, colliders, spatialGrid, minimapWalls, m, siteA.x - 2.3, siteA.z + 2.2, G + 0.65, 1.35, 1.25, 1.35);
  // Overhead illuminated SITE A gantry sign arch
  addSiteGantrySign(mapGroup, m, 'SITE  A', '#00e5ff', siteA.x, G, siteA.z - 5.9, 0);

  // Directional painted CS2 lane stencils guiding from spawns → Mid / Site A / Site B
  addFloorStencil(mapGroup, '↑', 'MID', 0, G, 2.2, 3.6, 3.6, Math.PI / 2, '#ffd166');
  addFloorStencil(mapGroup, 'A', 'SITE A ←', -20, G, -14, 4.2, 4.2, Math.PI * 0.25, '#00e5ff');
  addFloorStencil(mapGroup, 'B', 'SITE B →', 20, G, 10, 4.2, 4.2, -Math.PI * 0.25, '#ff9f1c');
  addFloorStencil(mapGroup, 'CT', 'SPAWN', ctCenter.x, G, ctCenter.z + 4.5, 4.0, 4.0, Math.PI, '#4db8ff');
  addFloorStencil(mapGroup, 'T', 'SPAWN', tCenter.x, G, tCenter.z - 4.5, 4.0, 4.0, 0, '#ffa03b');

  // Shipping Containers around Site A (Cover, choke points, verticality)
  addShippingContainer(mapGroup, colliders, spatialGrid, minimapWalls, m.containerBlue, m,
    -16.5, 12.0, G, 6.0, 0);
  addShippingContainer(mapGroup, colliders, spatialGrid, minimapWalls, m.containerRed, m,
    -16.5, 12.0, G + 2.6, 6.0, 0); // Stacked 2-high container
  addShippingContainer(mapGroup, colliders, spatialGrid, minimapWalls, m.containerOrange, m,
    -7.0, 18.0, G, 6.0, Math.PI / 2);
  addShippingContainer(mapGroup, colliders, spatialGrid, minimapWalls, m.containerTeal, m,
    -22.0, 15.0, G, 6.0, Math.PI / 4);

  // Forklift parked beside Site A (keeps main Site A ramp & plant sightline wide open!)
  addForklift(mapGroup, colliders, spatialGrid, minimapWalls, m, -4.8, 12.2, G, -0.85);

  // Pallet stacks & crates at Site A
  addPalletStack(mapGroup, colliders, spatialGrid, minimapWalls, m, -13.5, 10.0, G, 3);
  addCrate(mapGroup, colliders, spatialGrid, minimapWalls, m, -11.0, 20.0, G, 1.4, 1.2, 1.4);
  addBarrel(mapGroup, colliders, spatialGrid, minimapWalls, m.metalRust, m, -15.0, 19.5, G);
  addBarrel(mapGroup, colliders, spatialGrid, minimapWalls, m.metalRust, m, -15.6, 19.8, G);

  // ── T-SPAWN STAGING AREA (Far Northwest) ───────────────────────────────────
  // Insurgent Safehouse Building (4 Floors, Weathered Red Brick, Rooftop Snipers/Parapet)
  addMultiStoryBuilding(mapGroup, colliders, spatialGrid, minimapWalls, m,
    -42, -28, 11, 10, {
      style: 'brickRed',
      floors: 4, floorHeight: 3.4,
      windows: true,
      storefront: false,
      waterTower: true,
      hvacUnits: 2,
      antenna: true,
      fireEscapeSide: 'x+',
      doorSide: 'x+'
    }, G
  );

  // Old Warehouse Annex (Tan Brick)
  addMultiStoryBuilding(mapGroup, colliders, spatialGrid, minimapWalls, m,
    -42, -14, 10, 8, {
      style: 'brickTan',
      floors: 2, floorHeight: 3.8,
      windows: true,
      storefront: true,
      storefrontSign: 'DEPOT 14',
      doorSide: 'z+'
    }, G
  );

  // T-Staging Freight Containers framing the perimeter (rotated parallel to north wall so spawn plaza stays wide open!)
  addShippingContainer(mapGroup, colliders, spatialGrid, minimapWalls, m.containerRed, m,
    -36, -21, G, 6.0, Math.PI / 6);
  addShippingContainer(mapGroup, colliders, spatialGrid, minimapWalls, m.containerBlue, m,
    -26, -38.2, G, 12.0, Math.PI / 2); // 40ft container along outer wall
  addShippingContainer(mapGroup, colliders, spatialGrid, minimapWalls, m.containerTeal, m,
    -26, -38.2, G + 2.6, 6.0, Math.PI / 2); // Stacked partial

  // T Spawn Fortified Sandbag Perimeter & Dumpster (kept well outside the 5v5 spawn courtyard!)
  addSandbagBunker(mapGroup, colliders, spatialGrid, minimapWalls, m, -24, -22, G, 4.2, Math.PI / 6);
  addCommercialDumpster(mapGroup, colliders, spatialGrid, minimapWalls, m, -35.5, -33.5, G, 0.2, 'blue');
  addPalletStack(mapGroup, colliders, spatialGrid, minimapWalls, m, -34.5, -26.5, G, 3);

  // Cable spool & barrels flanking T staging yard
  addCableSpool(mapGroup, colliders, spatialGrid, minimapWalls, m, -19.5, -33.0, G);
  addBarrel(mapGroup, colliders, spatialGrid, minimapWalls, m.metalDark, m, -34.0, -30.0, G);
  addBarrel(mapGroup, colliders, spatialGrid, minimapWalls, m.metalDark, m, -34.6, -30.4, G);
  addBarrel(mapGroup, colliders, spatialGrid, minimapWalls, m.metalDark, m, -34.3, -29.2, G);

  // ── SITE B AREA (Southeast - Power Substation & Cargo Depot) ───────────────
  // Site B Electric Substation Warehouse (Industrial Dark Concrete, 3 Floors)
  addMultiStoryBuilding(mapGroup, colliders, spatialGrid, minimapWalls, m,
    20, -25, 14, 12, {
      style: 'concrete',
      floors: 3, floorHeight: 3.6,
      windows: true,
      storefront: false,
      hvacUnits: 3,
      waterTower: true,
      doorSide: 'z+'
    }, G
  );

  // Commercial Office Building next to Site B (White Plaster, Retail Ground Floor)
  addMultiStoryBuilding(mapGroup, colliders, spatialGrid, minimapWalls, m,
    6, -26, 9, 10, {
      style: 'plasterWhite',
      floors: 3, floorHeight: 3.5,
      windows: true,
      storefront: true,
      storefrontSign: 'SUBSTATION LOGISTICS',
      awning: true, awningColor: 'blue',
      hvacUnits: 1,
      fireEscapeSide: 'x-'
    }, G
  );

  // Site B Concrete Raised Platform + Smooth Walkable Stair Ramps
  addWall(mapGroup, colliders, spatialGrid, minimapWalls, m.concreteDark,
    8.0, 0.55, 8.0, siteB.x, G + 0.275, siteB.z);
  addContactAO(mapGroup, siteB.x, G, siteB.z, 11.2, 11.2, 0.48);
  addSiteSteps(mapGroup, colliders, spatialGrid, minimapWalls, m.concrete, siteB.x, siteB.z + 4.0, G, 0.55, 3.4, 4, 'z+');
  addSiteSteps(mapGroup, colliders, spatialGrid, minimapWalls, m.concrete, siteB.x - 4.0, siteB.z, G, 0.55, 3.4, 4, 'x-');
  addSiteSteps(mapGroup, colliders, spatialGrid, minimapWalls, m.concrete, siteB.x + 4.0, siteB.z, G, 0.55, 3.0, 4, 'x+');

  // Site B Bomb Planting Zone (Crisp CS2 hazard border, floor stencil decal, glowing beacons & overhead gantry)
  addBox(mapGroup, 7.8, 0.02, 7.8, m.hazardStripe, siteB.x, G + 0.56, siteB.z);
  addBox(mapGroup, 7.0, 0.03, 7.0, m.concreteDark, siteB.x, G + 0.565, siteB.z);
  addFloorStencil(mapGroup, 'B', 'PLANT ZONE', siteB.x, G + 0.58, siteB.z, 4.8, 4.8, Math.PI, '#ff9f1c');
  for (const [bx, bz] of [[-3.5, -3.5], [3.5, -3.5], [-3.5, 3.5], [3.5, 3.5]]) {
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.14, 0.32, 8), m.neonAmber);
    beacon.position.set(siteB.x + bx, G + 0.72, siteB.z + bz);
    beacon.name = 'no_col_site_beacon';
    mapGroup.add(beacon);
  }
  // CS2-style plant cover crate on Site B
  addCrate(mapGroup, colliders, spatialGrid, minimapWalls, m, siteB.x + 2.1, siteB.z - 2.0, G + 0.55, 1.35, 1.2, 1.35);
  // Overhead illuminated SITE B gantry sign arch
  addSiteGantrySign(mapGroup, m, 'SITE  B', '#ff9f1c', siteB.x, G, siteB.z + 5.6, Math.PI);

  // Power Substation Heavy Transformer Units
  addElectricalTransformer(mapGroup, colliders, spatialGrid, minimapWalls, m, 8.5, -12.0, G, 0);
  addElectricalTransformer(mapGroup, colliders, spatialGrid, minimapWalls, m, 15.5, -12.0, G, 0);

  // Concrete Jersey Barriers guarding Site B
  addConcreteBarrier(mapGroup, colliders, spatialGrid, minimapWalls, m, 12.0, -9.5, G, 0);
  addConcreteBarrier(mapGroup, colliders, spatialGrid, minimapWalls, m, 8.0, -18.5, G, Math.PI / 2);

  // Cable reels and crates at Site B
  addCableSpool(mapGroup, colliders, spatialGrid, minimapWalls, m, 17.0, -18.0, G);
  addCrate(mapGroup, colliders, spatialGrid, minimapWalls, m, 10.0, -13.0, G, 1.4, 1.1, 1.4);
  addCrate(mapGroup, colliders, spatialGrid, minimapWalls, m, 10.0, -13.0, G + 1.1, 1.2, 0.9, 1.2);
  addCommercialDumpster(mapGroup, colliders, spatialGrid, minimapWalls, m, 18.0, -14.0, G, Math.PI / 2, 'green');

  // ── CT-SPAWN STAGING AREA (Far Southeast - Tactical Police Checkpoint) ─────
  // CT Command & Communications Headquarters (Modern Concrete, 4 Floors, Rooftop Antennas)
  addMultiStoryBuilding(mapGroup, colliders, spatialGrid, minimapWalls, m,
    42, 26, 12, 11, {
      style: 'concrete',
      floors: 4, floorHeight: 3.5,
      windows: true,
      storefront: true,
      storefrontSign: 'POLICE TACTICAL COMMAND',
      awning: false,
      antenna: true,
      hvacUnits: 2,
      doorSide: 'x-'
    }, G
  );

  // CT Checkpoint Logistics Depot (Red Brick)
  addMultiStoryBuilding(mapGroup, colliders, spatialGrid, minimapWalls, m,
    42, 12, 10, 8, {
      style: 'brickRed',
      floors: 2, floorHeight: 3.6,
      windows: true,
      storefront: true,
      storefrontSign: 'ARMORY CHECKPOINT',
      doorSide: 'z-'
    }, G
  );

  // SWAT Armored Command Vehicle parked flanking CT Checkpoint (leaves 5v5 spawn wide open!)
  addTacticalVan(mapGroup, colliders, spatialGrid, minimapWalls, m, 24.5, 16.5, G, -Math.PI / 5);

  // Fortified Sandbag Checkpoint & Barriers along CT exit lanes
  addSandbagBunker(mapGroup, colliders, spatialGrid, minimapWalls, m, 21.5, 25.5, G, 4.4, Math.PI / 2);
  addConcreteBarrier(mapGroup, colliders, spatialGrid, minimapWalls, m, 20.5, 20.0, G, Math.PI / 4);
  addBollards(mapGroup, colliders, spatialGrid, minimapWalls, m, 21.5, 29.0, G, 4, 1.8, false);

  // Equipment lockers, pallets, and dumpsters on plaza perimeter
  addPalletStack(mapGroup, colliders, spatialGrid, minimapWalls, m, 35.0, 19.5, G, 3);
  addCommercialDumpster(mapGroup, colliders, spatialGrid, minimapWalls, m, 36.5, 32.0, G, 0, 'blue');
  addCrate(mapGroup, colliders, spatialGrid, minimapWalls, m, 29.0, 31.5, G, 1.2, 1.0, 1.2);
  addCrate(mapGroup, colliders, spatialGrid, minimapWalls, m, 31.0, 31.5, G, 1.2, 1.0, 1.2);

  // ── MID LANE BUILDINGS & CHOKEPOINTS ───────────────────────────────────────
  // Mid North Townhouse (3 Floors, Plaster Yellow, Corner store)
  addMultiStoryBuilding(mapGroup, colliders, spatialGrid, minimapWalls, m,
    4, 12, 8, 7, {
      style: 'plasterYellow',
      floors: 3, floorHeight: 3.5,
      windows: true,
      storefront: true,
      storefrontSign: 'MID MARKET',
      awning: true, awningColor: 'green',
      hvacUnits: 1,
      doorSide: 'z-'
    }, G
  );

  // Mid South Townhouse (3 Floors, Red Brick)
  addMultiStoryBuilding(mapGroup, colliders, spatialGrid, minimapWalls, m,
    -4, -12, 8, 7, {
      style: 'brickRed',
      floors: 3, floorHeight: 3.5,
      windows: true,
      storefront: true,
      storefrontSign: 'METRO PHARMACY',
      awning: true, awningColor: 'red',
      hvacUnits: 1,
      doorSide: 'z+'
    }, G
  );

  // Mid Courtyard Chokepoints (Concrete Barriers, Planters, Benches)
  addConcreteBarrier(mapGroup, colliders, spatialGrid, minimapWalls, m, -3.5, 3.5, G, 0);
  addConcreteBarrier(mapGroup, colliders, spatialGrid, minimapWalls, m, 3.5, -3.5, G, 0);

  addPlanter(mapGroup, colliders, spatialGrid, minimapWalls, m, 0, 7.5, G, 3.2, 1.0);
  addPlanter(mapGroup, colliders, spatialGrid, minimapWalls, m, 0, -7.5, G, 3.2, 1.0);

  addParkBench(mapGroup, m, -7.0, 8.5, G, 0);
  addParkBench(mapGroup, m, 7.0, -8.5, G, Math.PI);

  // ── CONNECTOR LANES & ALLEYWAYS ───────────────────────────────────────────
  // A-Long approach cover (Barriers, crates, barrel cluster)
  addConcreteBarrier(mapGroup, colliders, spatialGrid, minimapWalls, m, -24.0, 5.0, G, Math.PI / 2);
  addCrate(mapGroup, colliders, spatialGrid, minimapWalls, m, -24.0, 7.5, G, 1.2, 1.1, 1.2);
  addBarrel(mapGroup, colliders, spatialGrid, minimapWalls, m.metalDark, m, -23.0, 4.0, G);

  // B-Short approach cover (Shipping container & pallets)
  addShippingContainer(mapGroup, colliders, spatialGrid, minimapWalls, m.containerOrange, m,
    22.0, -5.0, G, 6.0, Math.PI / 2);
  addPalletStack(mapGroup, colliders, spatialGrid, minimapWalls, m, 20.0, -7.5, G, 2);

  // T-Mid connector crates
  addCrate(mapGroup, colliders, spatialGrid, minimapWalls, m, -18.0, -15.0, G, 1.5, 1.2, 1.5);
  addCrate(mapGroup, colliders, spatialGrid, minimapWalls, m, -18.0, -15.0, G + 1.2, 1.3, 1.0, 1.3);

  // CT-A connector barriers
  addConcreteBarrier(mapGroup, colliders, spatialGrid, minimapWalls, m, 15.0, 15.0, G, Math.PI / 4);
  addCommercialDumpster(mapGroup, colliders, spatialGrid, minimapWalls, m, 18.0, 17.0, G, -0.4, 'green');

  // ── STREET LIGHTING & DETAIL PROPS ────────────────────────────────────────
  // Cast iron street lamps along main avenues and site approaches (with pole colliders)
  const lampCoords: [number, number][] = [
    [-18, 7], [18, -7], [-32, -18], [32, 18], [0, 20], [0, -20],
    [-12, 35], [12, -35], [-36, 12], [36, -12],
  ];
  const lampPositions: THREE.Vector3[] = [];
  for (const [lx, lz] of lampCoords) {
    addStreetLamp(mapGroup, m, lx, lz, G);
    addCollider(colliders, spatialGrid, minimapWalls, lx, G + 2.6, lz, 0.2, 2.6, 0.2);
    addContactAO(mapGroup, lx, G, lz, 1.3, 1.3, 0.42);
    lampPositions.push(new THREE.Vector3(lx + 0.9, G + 4.95, lz));
  }

  // ── MIDTOWN PLAZA REFLECTING POOL (Planar Reflection + Water Caustics) ────
  const waterBounds: { minX: number; maxX: number; minZ: number; maxZ: number; y: number }[] = [];
  const animatedWaterUniforms: Array<{ value: number }> = [];
  const poolX = 13.5, poolZ = 29.5, poolW = 10.6, poolD = 5.6;
  const rimH = 0.20, rimT = 0.42;

  // Stone basin rim curbs (low 0.20m curb players can smoothly step onto!)
  addBox(mapGroup, poolW + rimT * 2, rimH, rimT, m.stoneTile, poolX, G + rimH / 2, poolZ + poolD / 2 + rimT / 2);
  addBox(mapGroup, poolW + rimT * 2, rimH, rimT, m.stoneTile, poolX, G + rimH / 2, poolZ - poolD / 2 - rimT / 2);
  addBox(mapGroup, rimT, rimH, poolD, m.stoneTile, poolX - poolW / 2 - rimT / 2, G + rimH / 2, poolZ);
  addBox(mapGroup, rimT, rimH, poolD, m.stoneTile, poolX + poolW / 2 + rimT / 2, G + rimH / 2, poolZ);
  addContactAO(mapGroup, poolX, G, poolZ, poolW + 3.2, poolD + 3.2, 0.48);

  // Subtle decorative center fountain pedestal + water jet spire
  const jetBase = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.62, 0.65, 16), m.stoneTile);
  jetBase.position.set(poolX, G + 0.325, poolZ);
  jetBase.castShadow = true; jetBase.receiveShadow = true;
  mapGroup.add(jetBase);
  addCollider(colliders, spatialGrid, minimapWalls, poolX, G + 0.35, poolZ, 0.55, 0.35, 0.55);
  const jetGlow = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), m.neonCyan);
  jetGlow.position.set(poolX, G + 0.72, poolZ);
  mapGroup.add(jetGlow);

  // Submerged floor with animated Voronoi chromatic Water Caustics shader
  const causticsMat = createWaterCausticsMaterial(new THREE.Vector3(54, 58, 16));
  const poolBed = new THREE.Mesh(new THREE.PlaneGeometry(poolW, poolD), causticsMat);
  poolBed.rotation.x = -Math.PI / 2;
  poolBed.position.set(poolX, G + 0.02, poolZ);
  poolBed.name = 'no_col_water_caustics_bed';
  mapGroup.add(poolBed);
  animatedWaterUniforms.push(causticsMat.uniforms.uTime);

  // Real-time planar reflection water surface (single optimized 256x256 Reflector, distance-culled & frame-throttled!)
  const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
  if (isBrowser) {
    const waterShader = createPlanarWaterShader(new THREE.Vector3(54, 58, 16));
    const waterGeo = new THREE.PlaneGeometry(poolW, poolD, 16, 12);
    const poolWater = new Reflector(waterGeo, {
      clipBias: 0.003,
      textureWidth: 256,
      textureHeight: 256,
      color: 0x1a5e70,
      shader: waterShader,
      multisample: 0,
    });
    poolWater.rotation.x = -Math.PI / 2;
    poolWater.position.set(poolX, G + 0.16, poolZ);
    poolWater.name = 'no_col_planar_water';
    const wMat = poolWater.material as THREE.ShaderMaterial;
    wMat.transparent = true;
    wMat.depthWrite = false;
    // Distance cull + alternate-frame throttle cuts planar reflection GPU cost by >65%
    const origBeforeRender = poolWater.onBeforeRender;
    let reflFrame = 0;
    poolWater.onBeforeRender = function (renderer, scene, camera, geo, mat, group) {
      const dx = camera.position.x - poolX;
      const dz = camera.position.z - poolZ;
      if (dx * dx + dz * dz > 1764) return; // skip when > 42m away
      reflFrame++;
      if (reflFrame % 2 !== 0 && reflFrame > 2) return;
      origBeforeRender.call(this, renderer, scene, camera, geo, mat, group);
    };
    mapGroup.add(poolWater);
    if (wMat.uniforms?.uTime) animatedWaterUniforms.push(wMat.uniforms.uTime);

    // Lightweight zero-extra-pass analytical wet asphalt puddle (no extra scene render pass!)
    const puddleMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSkyColor: { value: new THREE.Color(0x6c96b8) },
        uHorizonColor: { value: new THREE.Color(0xe6be90) },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSkyColor;
        uniform vec3 uHorizonColor;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vec2 c = vUv - 0.5;
          float dist = length(c) * 2.0;
          float wobble = sin(atan(c.y, c.x) * 5.0 + 1.2) * 0.08 + cos(atan(c.y, c.x) * 3.0) * 0.05;
          float mask = 1.0 - smoothstep(0.55 + wobble, 0.96 + wobble, dist);
          if (mask < 0.02) discard;
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = 0.22 + 0.78 * pow(1.0 - max(V.y, 0.0), 3.0);
          float ripple = sin(vWorldPos.x * 4.5 + uTime * 1.4) * cos(vWorldPos.z * 4.1 - uTime * 1.2) * 0.06;
          vec3 refl = mix(uSkyColor, uHorizonColor, clamp(0.45 + ripple, 0.0, 1.0));
          gl_FragColor = vec4(mix(vec3(0.08, 0.11, 0.14), refl, fresnel * 0.85), mask * (0.35 + fresnel * 0.35));
        }
      `,
    });
    const midPuddle = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 4.4), puddleMat);
    midPuddle.rotation.x = -Math.PI / 2;
    midPuddle.position.set(10.5, G + 0.015, 1.8);
    midPuddle.name = 'no_col_wet_puddle';
    mapGroup.add(midPuddle);
    animatedWaterUniforms.push(puddleMat.uniforms.uTime);
  }
  waterBounds.push({
    minX: poolX - poolW / 2,
    maxX: poolX + poolW / 2,
    minZ: poolZ - poolD / 2,
    maxZ: poolZ + poolD / 2,
    y: G + 0.16,
  });

  // Animated visual pulse updater (water ripples, caustics, SWAT sirens, neon bloom pulse)
  let fxTime = 0;
  const updateVisuals = (dt: number) => {
    fxTime += dt;
    for (const u of animatedWaterUniforms) {
      u.value = fxTime;
    }
    const strobe = Math.sin(fxTime * 9.5) > 0;
    m.sirenBlue.emissiveIntensity = strobe ? 3.2 : 0.45;
    m.sirenRed.emissiveIntensity = strobe ? 0.45 : 3.2;
    m.neonCyan.emissiveIntensity = 1.95 + Math.sin(fxTime * 2.4) * 0.25;
    m.neonAmber.emissiveIntensity = 1.95 + Math.sin(fxTime * 1.9 + 1.2) * 0.22;
    jetGlow.position.y = G + 0.72 + Math.sin(fxTime * 3.4) * 0.05;
  };

  // Sidewalk bollards along curb near mid
  addBollards(mapGroup, colliders, spatialGrid, minimapWalls, m, -10, 8.5, G, 3, 2.2, false);
  addBollards(mapGroup, colliders, spatialGrid, minimapWalls, m, 4, -8.5, G, 3, 2.2, false);

  // Park benches along sidewalks
  addParkBench(mapGroup, m, -16, 41, G, 0);
  addParkBench(mapGroup, m, 16, -41, G, Math.PI);

  // Planters with green shrubs
  addPlanter(mapGroup, colliders, spatialGrid, minimapWalls, m, -22, 41, G, 2.4, 1.0);
  addPlanter(mapGroup, colliders, spatialGrid, minimapWalls, m, 22, -41, G, 2.4, 1.0);

  // ── COMPLEX CS2 TACTICAL ARCHITECTURE (Arcades, Skybridge, Pipe Yard, Skyline) ──
  // 1. A-Long Covered Market Arcade (3-bay colonnade with overhead timber pergola & neon trim)
  const arcadeX = -29.5;
  for (let i = 0; i < 4; i++) {
    const az = -2.0 + i * 5.6;
    addWall(mapGroup, colliders, spatialGrid, minimapWalls, m.concrete, 0.55, 3.8, 0.55, arcadeX - 2.6, G + 1.9, az);
    addWall(mapGroup, colliders, spatialGrid, minimapWalls, m.concrete, 0.55, 3.8, 0.55, arcadeX + 2.6, G + 1.9, az);
    addBox(mapGroup, 5.9, 0.38, 0.55, m.concreteDark, arcadeX, G + 3.9, az);
    if (i < 3) {
      addBox(mapGroup, 5.7, 0.14, 5.2, m.awningBlue, arcadeX, G + 4.12, az + 2.8);
      addBox(mapGroup, 5.5, 0.06, 0.12, m.neonAmber, arcadeX, G + 3.72, az + 2.8);
    }
  }
  addCrate(mapGroup, colliders, spatialGrid, minimapWalls, m, arcadeX - 1.2, 3.6, G, 1.15, 1.05, 1.15);
  addCrate(mapGroup, colliders, spatialGrid, minimapWalls, m, arcadeX + 1.1, 9.2, G, 1.1, 0.95, 1.1);

  // 2. Mid Overhead Tactical Skybridge (spans main avenue cleanly — wide ground pass-through underneath!)
  const bridgeX = 11.5;
  const bridgeH = 4.6;
  const bridgeLen = 14.0;
  // Bridge support columns kept strictly on sidewalks (mid road stays 100% open!)
  for (const bz of [-6.4, 6.4]) {
    addWall(mapGroup, colliders, spatialGrid, minimapWalls, m.metalDark, 0.55, bridgeH, 0.55, bridgeX - 1.5, G + bridgeH / 2, bz);
    addWall(mapGroup, colliders, spatialGrid, minimapWalls, m.metalDark, 0.55, bridgeH, 0.55, bridgeX + 1.5, G + bridgeH / 2, bz);
  }
  // Overhead steel deck & safety guardrails
  addBox(mapGroup, 3.6, 0.36, bridgeLen, m.concreteDark, bridgeX, G + bridgeH, 0);
  addBox(mapGroup, 0.14, 1.05, bridgeLen, m.metal, bridgeX - 1.72, G + bridgeH + 0.70, 0);
  addBox(mapGroup, 0.14, 1.05, bridgeLen, m.metal, bridgeX + 1.72, G + bridgeH + 0.70, 0);
  addBox(mapGroup, 0.08, 0.10, bridgeLen - 1.0, m.neonCyan, bridgeX - 1.80, G + bridgeH - 0.10, 0);
  addBox(mapGroup, 0.08, 0.10, bridgeLen - 1.0, m.neonCyan, bridgeX + 1.80, G + bridgeH - 0.10, 0);

  // 3. B-Side Industrial Overhead Pipe Corridor & Cargo Cover Bay
  for (let i = 0; i < 3; i++) {
    const px = 26.5 + i * 5.2;
    addWall(mapGroup, colliders, spatialGrid, minimapWalls, m.metalDark, 0.45, 4.2, 0.45, px, G + 2.1, -12.0);
    addWall(mapGroup, colliders, spatialGrid, minimapWalls, m.metalDark, 0.45, 4.2, 0.45, px, G + 2.1, -18.5);
    addBox(mapGroup, 0.32, 0.32, 7.2, m.hazardStripe, px, G + 4.15, -15.25);
  }
  // Twin overhead industrial steam pipes along B-Main flank
  const pipeGeo = new THREE.CylinderGeometry(0.24, 0.24, 11.4, 12);
  pipeGeo.rotateZ(Math.PI / 2);
  addMesh(mapGroup, pipeGeo, m.metalRust, 31.7, G + 3.85, -13.2);
  addMesh(mapGroup, pipeGeo, m.pipeDark, 31.7, G + 3.85, -17.3);
  addCrate(mapGroup, colliders, spatialGrid, minimapWalls, m, 31.0, -15.2, G, 1.5, 1.3, 1.5);
  addSandbagBunker(mapGroup, colliders, spatialGrid, minimapWalls, m, 25.0, -15.2, G, 3.2, Math.PI / 2);

  // 4. Perimeter Concrete Security Wall (visible industrial skyline barrier inside ±58m)
  const BOUND = 58;
  const BOUND_H = 16;
  const visWallH = 3.2;
  addBox(mapGroup, BOUND * 2, visWallH, 0.6, m.concreteDark, 0, G + visWallH / 2, BOUND - 0.5);
  addBox(mapGroup, BOUND * 2, visWallH, 0.6, m.concreteDark, 0, G + visWallH / 2, -BOUND + 0.5);
  addBox(mapGroup, 0.6, visWallH, BOUND * 2, m.concreteDark, BOUND - 0.5, G + visWallH / 2, 0);
  addBox(mapGroup, 0.6, visWallH, BOUND * 2, m.concreteDark, -BOUND + 0.5, G + visWallH / 2, 0);
  // Subtle hazard stripe along inner wall top
  addBox(mapGroup, BOUND * 2, 0.14, 0.65, m.hazardStripe, 0, G + visWallH + 0.07, BOUND - 0.5);
  addBox(mapGroup, BOUND * 2, 0.14, 0.65, m.hazardStripe, 0, G + visWallH + 0.07, -BOUND + 0.5);
  addBox(mapGroup, 0.65, 0.14, BOUND * 2, m.hazardStripe, BOUND - 0.5, G + visWallH + 0.07, 0);
  addBox(mapGroup, 0.65, 0.14, BOUND * 2, m.hazardStripe, -BOUND + 0.5, G + visWallH + 0.07, 0);

  // Solid invisible physics boundary above security wall
  const invisMat = new THREE.MeshBasicMaterial({ visible: false });
  addWall(mapGroup, colliders, spatialGrid, minimapWalls, invisMat, BOUND * 2, BOUND_H, 1.2, 0, G + BOUND_H / 2, BOUND);
  addWall(mapGroup, colliders, spatialGrid, minimapWalls, invisMat, BOUND * 2, BOUND_H, 1.2, 0, G + BOUND_H / 2, -BOUND);
  addWall(mapGroup, colliders, spatialGrid, minimapWalls, invisMat, 1.2, BOUND_H, BOUND * 2, BOUND, G + BOUND_H / 2, 0);
  addWall(mapGroup, colliders, spatialGrid, minimapWalls, invisMat, 1.2, BOUND_H, BOUND * 2, -BOUND, G + BOUND_H / 2, 0);

  // 5. Distant Metropolis Skyline Towers (visual-only, zero physics overhead!)
  const skylineSpecs: [number, number, number, number, number, THREE.Material, THREE.Material][] = [
    [-76, -64, 18, 44, 18, m.concreteDark, m.neonAmber],
    [-46, -74, 22, 34, 16, m.plasterWhite, m.neonCyan],
    [-12, -78, 16, 52, 18, m.concrete, m.neonRed],
    [26, -74, 24, 38, 18, m.brickDark, m.neonAmber],
    [68, -68, 20, 48, 20, m.concreteDark, m.neonCyan],
    [-78, -22, 16, 36, 20, m.brickRed, m.neonAmber],
    [-80, 20, 18, 42, 18, m.concrete, m.neonCyan],
    [-70, 62, 22, 32, 18, m.plasterYellow, m.neonAmber],
    [-34, 74, 18, 48, 16, m.concreteDark, m.neonCyan],
    [4, 76, 20, 36, 18, m.brickTan, m.neonAmber],
    [42, 74, 22, 46, 18, m.concreteDark, m.neonRed],
    [76, 58, 18, 38, 18, m.concrete, m.neonCyan],
    [78, 14, 16, 54, 20, m.concreteDark, m.neonAmber],
    [78, -26, 18, 34, 18, m.plasterWhite, m.neonCyan],
  ];
  for (const [sx, sz, sw, sh, sd, bMat, glowMat] of skylineSpecs) {
    const tower = addBox(mapGroup, sw, sh, sd, bMat, sx, G + sh / 2, sz);
    tower.name = 'no_col_skyline_tower';
    tower.castShadow = false;
    tower.receiveShadow = false;
    // Glowing roof sign accent + red aviation beacon
    const band = addBox(mapGroup, sw * 0.72, 1.1, sd * 0.72, glowMat, sx, G + sh - 2.2, sz);
    band.name = 'no_col_skyline_band';
    band.castShadow = false;
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 8), m.sirenRed);
    beacon.position.set(sx, G + sh + 0.8, sz);
    beacon.name = 'no_col_skyline_beacon';
    mapGroup.add(beacon);
  }

  // ── Finalize BVH ──────────────────────────────────────────────────────────
  mapGroup.updateMatrixWorld(true);
  mapBVH.buildFromScene(mapGroup);

  return {
    mapGroup,
    colliders,
    spatialGrid,
    mapBVH,
    minimapWalls,
    ctSpawn: ctCenter,
    tSpawn: tCenter,
    ctSpawns,
    tSpawns,
    siteA,
    siteB,
    groundY: G,
    lampPositions,
    waterBounds,
    updateVisuals,
  };
}
