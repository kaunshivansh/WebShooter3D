// ProceduralCityMap.ts — Builds a complete, visually stunning urban tactical CS2 map entirely with Three.js geometry.
// High prop density, multi-story detailed buildings, tactical staging areas, and proper AABB collision boundaries.

import * as THREE from 'three';
import { SpatialGrid, type AABBCollider } from './SpatialGrid.ts';
import { MapBVH } from './MapBVH.ts';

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
}

// ── Material Palette ──────────────────────────────────────────────────────────
function makeMats() {
  const concrete = new THREE.MeshStandardMaterial({ color: 0x82807c, roughness: 0.90, metalness: 0.04 });
  const concreteDark = new THREE.MeshStandardMaterial({ color: 0x484644, roughness: 0.88, metalness: 0.06 });
  const concreteLight = new THREE.MeshStandardMaterial({ color: 0xb5afa6, roughness: 0.85, metalness: 0.02 });
  const concreteFoundation = new THREE.MeshStandardMaterial({ color: 0x3d3c3a, roughness: 0.92, metalness: 0.05 });

  const brickRed = new THREE.MeshStandardMaterial({ color: 0x9b4b32, roughness: 0.86, metalness: 0.02 });
  const brickDark = new THREE.MeshStandardMaterial({ color: 0x662d1c, roughness: 0.88, metalness: 0.02 });
  const brickTan = new THREE.MeshStandardMaterial({ color: 0xa87d58, roughness: 0.84, metalness: 0.02 });

  const plasterWhite = new THREE.MeshStandardMaterial({ color: 0xd2cbbd, roughness: 0.80, metalness: 0.02 });
  const plasterYellow = new THREE.MeshStandardMaterial({ color: 0xd8c28a, roughness: 0.82, metalness: 0.02 });
  const plasterOlive = new THREE.MeshStandardMaterial({ color: 0x8a927a, roughness: 0.84, metalness: 0.02 });

  const metal = new THREE.MeshStandardMaterial({ color: 0x5a626a, roughness: 0.40, metalness: 0.70 });
  const metalDark = new THREE.MeshStandardMaterial({ color: 0x282c30, roughness: 0.45, metalness: 0.75 });
  const metalRust = new THREE.MeshStandardMaterial({ color: 0x8a4525, roughness: 0.75, metalness: 0.35 });
  const metalGalvanized = new THREE.MeshStandardMaterial({ color: 0x9098a0, roughness: 0.50, metalness: 0.60 });

  // Shipping containers
  const containerBlue = new THREE.MeshStandardMaterial({ color: 0x1e4b7a, roughness: 0.65, metalness: 0.25 });
  const containerRed = new THREE.MeshStandardMaterial({ color: 0x902820, roughness: 0.65, metalness: 0.25 });
  const containerTeal = new THREE.MeshStandardMaterial({ color: 0x226b68, roughness: 0.65, metalness: 0.25 });
  const containerOrange = new THREE.MeshStandardMaterial({ color: 0xba5a18, roughness: 0.65, metalness: 0.25 });

  // Tactical vehicle materials
  const vanBody = new THREE.MeshStandardMaterial({ color: 0x1a222e, roughness: 0.35, metalness: 0.45 });
  const vanWheel = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.85, metalness: 0.10 });
  const vanBumper = new THREE.MeshStandardMaterial({ color: 0x25282c, roughness: 0.50, metalness: 0.50 });
  const sirenBlue = new THREE.MeshStandardMaterial({ color: 0x0088ff, emissive: 0x0055ff, emissiveIntensity: 0.8, roughness: 0.2 });
  const sirenRed = new THREE.MeshStandardMaterial({ color: 0xff1122, emissive: 0xff0011, emissiveIntensity: 0.8, roughness: 0.2 });

  const wood = new THREE.MeshStandardMaterial({ color: 0x7c5932, roughness: 0.78, metalness: 0.02 });
  const woodDark = new THREE.MeshStandardMaterial({ color: 0x483218, roughness: 0.82, metalness: 0.02 });
  const woodPallet = new THREE.MeshStandardMaterial({ color: 0x9a7b54, roughness: 0.85, metalness: 0.02 });

  const asphalt = new THREE.MeshStandardMaterial({ color: 0x32302e, roughness: 0.95, metalness: 0.02 });
  const sidewalk = new THREE.MeshStandardMaterial({ color: 0x969085, roughness: 0.88, metalness: 0.02 });
  const curb = new THREE.MeshStandardMaterial({ color: 0x6e6860, roughness: 0.90, metalness: 0.03 });

  const roadLineWhite = new THREE.MeshStandardMaterial({ color: 0xeae6da, roughness: 0.82, metalness: 0.02 });
  const roadLineYellow = new THREE.MeshStandardMaterial({ color: 0xcca020, roughness: 0.80, metalness: 0.02 });
  const hazardStripe = new THREE.MeshStandardMaterial({ color: 0xd6a218, roughness: 0.60, metalness: 0.15 });

  const glass = new THREE.MeshStandardMaterial({ color: 0x284860, roughness: 0.10, metalness: 0.60, transparent: true, opacity: 0.45 });
  const glassLit = new THREE.MeshStandardMaterial({ color: 0xffe6a0, emissive: 0xcca840, emissiveIntensity: 0.25, roughness: 0.2 });

  const roofRed = new THREE.MeshStandardMaterial({ color: 0x7e3422, roughness: 0.85, metalness: 0.04 });
  const roofDark = new THREE.MeshStandardMaterial({ color: 0x2c2e30, roughness: 0.90, metalness: 0.08 });
  const roofGreen = new THREE.MeshStandardMaterial({ color: 0x325638, roughness: 0.82, metalness: 0.05 });

  const crate = new THREE.MeshStandardMaterial({ color: 0x6b4f28, roughness: 0.80, metalness: 0.02 });
  const crateDark = new THREE.MeshStandardMaterial({ color: 0x3a2810, roughness: 0.85, metalness: 0.02 });

  const barrier = new THREE.MeshStandardMaterial({ color: 0xc8c4bc, roughness: 0.88, metalness: 0.04 });
  const sandbag = new THREE.MeshStandardMaterial({ color: 0xaa9a72, roughness: 0.95, metalness: 0.01 });

  const foliage = new THREE.MeshStandardMaterial({ color: 0x356832, roughness: 0.90, metalness: 0.01 });
  const planter = new THREE.MeshStandardMaterial({ color: 0x504e4c, roughness: 0.88, metalness: 0.05 });

  const awningBlue = new THREE.MeshStandardMaterial({ color: 0x204882, roughness: 0.65, metalness: 0.05 });
  const awningRed = new THREE.MeshStandardMaterial({ color: 0x8a2416, roughness: 0.65, metalness: 0.05 });
  const awningGreen = new THREE.MeshStandardMaterial({ color: 0x245832, roughness: 0.65, metalness: 0.05 });

  const dumpsterGreen = new THREE.MeshStandardMaterial({ color: 0x26523a, roughness: 0.60, metalness: 0.30 });
  const dumpsterBlue = new THREE.MeshStandardMaterial({ color: 0x1e4468, roughness: 0.60, metalness: 0.30 });
  const dumpsterLid = new THREE.MeshStandardMaterial({ color: 0x181a1c, roughness: 0.75, metalness: 0.15 });

  const transformerGreen = new THREE.MeshStandardMaterial({ color: 0x345442, roughness: 0.55, metalness: 0.35 });
  const craneOrange = new THREE.MeshStandardMaterial({ color: 0xcc6015, roughness: 0.55, metalness: 0.35 });

  const lampGlow = new THREE.MeshStandardMaterial({ color: 0xfff4d0, emissive: 0xffdf80, emissiveIntensity: 1.35, roughness: 0.1 });
  const neonCyan = new THREE.MeshStandardMaterial({ color: 0x00e5ff, emissive: 0x00b4d8, emissiveIntensity: 1.3, roughness: 0.15 });
  const neonAmber = new THREE.MeshStandardMaterial({ color: 0xffa000, emissive: 0xff8c00, emissiveIntensity: 1.3, roughness: 0.15 });
  const neonRed = new THREE.MeshStandardMaterial({ color: 0xff3344, emissive: 0xff1122, emissiveIntensity: 1.2, roughness: 0.15 });
  const neonGreen = new THREE.MeshStandardMaterial({ color: 0x00ff88, emissive: 0x00e070, emissiveIntensity: 1.3, roughness: 0.15 });
  const signBacking = new THREE.MeshStandardMaterial({ color: 0x14181f, roughness: 0.45, metalness: 0.7 });
  const pipeDark = new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.5, metalness: 0.6 });

  return {
    concrete, concreteDark, concreteLight, concreteFoundation,
    brickRed, brickDark, brickTan, plasterWhite, plasterYellow, plasterOlive,
    metal, metalDark, metalRust, metalGalvanized,
    containerBlue, containerRed, containerTeal, containerOrange,
    vanBody, vanWheel, vanBumper, sirenBlue, sirenRed,
    wood, woodDark, woodPallet, asphalt, sidewalk, curb,
    roadLineWhite, roadLineYellow, hazardStripe,
    glass, glassLit, roofRed, roofDark, roofGreen,
    crate, crateDark, barrier, sandbag, foliage, planter,
    awningBlue, awningRed, awningGreen,
    dumpsterGreen, dumpsterBlue, dumpsterLid,
    transformerGreen, craneOrange, lampGlow,
    neonCyan, neonAmber, neonRed, neonGreen, signBacking, pipeDark,
  };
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

  // 1. Foundation Skirt
  addBox(parent, w + 0.3, 0.4, d + 0.3, m.concreteFoundation, cx, groundY + 0.2, cz);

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

  // 5. Windows with Sills, Lintels, and AC units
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
        addBox(parent, winW, winH, 0.06, (f % 2 === 0 && i % 2 === 0) ? m.glassLit : m.glass, wx, winY, cz + d / 2 + 0.04);
        // Window frame trim
        addBox(parent, winW + 0.16, 0.08, 0.12, trimMat, wx, winY - winH / 2 - 0.04, cz + d / 2 + 0.06); // Sill
        addBox(parent, winW + 0.14, 0.10, 0.10, trimMat, wx, winY + winH / 2 + 0.05, cz + d / 2 + 0.05); // Lintel
        // Window mullions (cross)
        addBox(parent, 0.04, winH, 0.08, trimMat, wx, winY, cz + d / 2 + 0.05);
        addBox(parent, winW, 0.04, 0.08, trimMat, wx, winY, cz + d / 2 + 0.05);

        // Window AC unit on select windows for architectural depth
        if (f >= 1 && (f + i) % 2 === 0) {
          addBox(parent, 0.62, 0.42, 0.44, m.concreteLight, wx, winY - 0.32, cz + d / 2 + 0.24);
          addBox(parent, 0.54, 0.34, 0.04, m.metalDark, wx, winY - 0.32, cz + d / 2 + 0.47);
        }

        // Back facade windows
        addBox(parent, winW, winH, 0.06, m.glass, wx, winY, cz - d / 2 - 0.04);
        addBox(parent, winW + 0.16, 0.08, 0.12, trimMat, wx, winY - winH / 2 - 0.04, cz - d / 2 - 0.06);
      }
    }
  }

  // 6. Architectural Downspouts (Corner Drainage Pipes)
  const dsX1 = cx - w / 2 - 0.06, dsX2 = cx + w / 2 + 0.06;
  const dsZ = cz + d / 2 + 0.06;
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
    // Recessed dark entrance framing
    addBox(parent, sfW, sfH, 0.15, m.metalDark, cx, sfY, cz + d / 2 + 0.08);
    // Display windows
    addBox(parent, sfW * 0.38, sfH * 0.75, 0.08, m.glassLit, cx - sfW * 0.25, sfY, cz + d / 2 + 0.14);
    addBox(parent, sfW * 0.38, sfH * 0.75, 0.08, m.glassLit, cx + sfW * 0.25, sfY, cz + d / 2 + 0.14);
    // Center entrance doors
    addBox(parent, 1.4, sfH * 0.85, 0.10, m.woodDark, cx, sfY - 0.15, cz + d / 2 + 0.14);

    // Signboard panel with glowing neon accents
    const signW = sfW + 0.4;
    addBox(parent, signW, 0.58, 0.12, m.signBacking, cx, groundY + sfH + 0.38, cz + d / 2 + 0.14);
    addBox(parent, signW + 0.08, 0.64, 0.04, m.neonCyan, cx, groundY + sfH + 0.38, cz + d / 2 + 0.17);
    addBox(parent, signW * 0.88, 0.28, 0.05, m.neonAmber, cx, groundY + sfH + 0.38, cz + d / 2 + 0.19);

    // Fabric Awning
    if (options.awning !== false) {
      const awMat = options.awningColor === 'red' ? m.awningRed : options.awningColor === 'green' ? m.awningGreen : m.awningBlue;
      const awW = sfW * 0.95;
      const awD = 1.4;
      const awMesh = addBox(parent, awW, 0.08, awD, awMat, cx, groundY + sfH + 0.05, cz + d / 2 + awD / 2 + 0.1);
      awMesh.rotation.x = 0.18;
    }
  }

  // 8. Doorway on specified side
  if (options.doorSide) {
    const dw = 1.4, dh = 2.4;
    const doorY = groundY + dh / 2;
    switch (options.doorSide) {
      case 'z+': addBox(parent, dw, dh, 0.12, m.woodDark, cx, doorY, cz + d / 2 + 0.12); break;
      case 'z-': addBox(parent, dw, dh, 0.12, m.woodDark, cx, doorY, cz - d / 2 - 0.12); break;
      case 'x+': addBox(parent, 0.12, dh, dw, m.woodDark, cx + w / 2 + 0.12, doorY, cz); break;
      case 'x-': addBox(parent, 0.12, dh, dw, m.woodDark, cx - w / 2 - 0.12, doorY, cz); break;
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
    // Platform grate
    const pMesh = addBox(parent, platW, 0.08, platD, m.metalDark, ex, py, ez, rot);
    // Railings around 3 outer sides
    addBox(pMesh, platW, 0.85, 0.04, m.metalDark, 0, 0.45, platD / 2);
    addBox(pMesh, 0.04, 0.85, platD, m.metalDark, platW / 2, 0.45, 0);
    addBox(pMesh, 0.04, 0.85, platD, m.metalDark, -platW / 2, 0.45, 0);
    // Ladder down
    addBox(pMesh, 0.45, floorH, 0.04, m.metalDark, 0, -floorH / 2, platD / 2 - 0.08);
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

  // ── 5v5 SPAWNS & SITES DEFINITIONS ──────────────────────────────────────────
  // Authored competitive positions
  const ctCenter = new THREE.Vector3(30, G, 25);
  const tCenter = new THREE.Vector3(-35, G, -30);
  const siteA = new THREE.Vector3(-12, G, 15);
  const siteB = new THREE.Vector3(12, G, -15);

  // 5 distinct non-overlapping spawn slots per team
  const ctSpawns = [
    ctCenter.clone(),
    new THREE.Vector3(26.8, G, 22.5),
    new THREE.Vector3(33.2, G, 22.5),
    new THREE.Vector3(27.4, G, 27.2),
    new THREE.Vector3(32.6, G, 27.2),
  ];

  const tSpawns = [
    tCenter.clone(),
    new THREE.Vector3(-32.0, G, -27.5),
    new THREE.Vector3(-38.0, G, -27.5),
    new THREE.Vector3(-32.5, G, -32.5),
    new THREE.Vector3(-37.5, G, -32.5),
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

  // Site A Concrete Elevated Platform
  addWall(mapGroup, colliders, spatialGrid, minimapWalls, m.concreteDark,
    9.0, 0.65, 9.0, siteA.x, G + 0.325, siteA.z);

  // Site A Bomb Planting Zone (Painted Hazard Perimeter on platform)
  addBox(mapGroup, 8.4, 0.02, 8.4, m.hazardStripe, siteA.x, G + 0.66, siteA.z);
  addBox(mapGroup, 7.6, 0.03, 7.6, m.concreteDark, siteA.x, G + 0.665, siteA.z);
  addBox(mapGroup, 2.0, 0.04, 2.0, m.hazardStripe, siteA.x, G + 0.67, siteA.z); // Stencil A marker

  // Site A Tactical Stencil Sign on nearby wall
  addBox(mapGroup, 3.2, 0.8, 0.08, m.signBacking, -12.0, G + 2.8, 17.8);
  addBox(mapGroup, 3.3, 0.86, 0.04, m.neonCyan, -12.0, G + 2.8, 17.82);
  addBox(mapGroup, 2.6, 0.35, 0.06, m.neonCyan, -12.0, G + 2.8, 17.86);

  // Shipping Containers around Site A (Cover, choke points, verticality)
  addShippingContainer(mapGroup, colliders, spatialGrid, minimapWalls, m.containerBlue, m,
    -16.5, 12.0, G, 6.0, 0);
  addShippingContainer(mapGroup, colliders, spatialGrid, minimapWalls, m.containerRed, m,
    -16.5, 12.0, G + 2.6, 6.0, 0); // Stacked 2-high container
  addShippingContainer(mapGroup, colliders, spatialGrid, minimapWalls, m.containerOrange, m,
    -7.0, 18.0, G, 6.0, Math.PI / 2);
  addShippingContainer(mapGroup, colliders, spatialGrid, minimapWalls, m.containerTeal, m,
    -22.0, 15.0, G, 6.0, Math.PI / 4);

  // Forklift with pallet near Site A
  addForklift(mapGroup, colliders, spatialGrid, minimapWalls, m, -9.0, 11.5, G, -0.6);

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

  // T-Staging Freight Containers & Cover
  addShippingContainer(mapGroup, colliders, spatialGrid, minimapWalls, m.containerRed, m,
    -36, -21, G, 6.0, Math.PI / 6);
  addShippingContainer(mapGroup, colliders, spatialGrid, minimapWalls, m.containerBlue, m,
    -30, -36, G, 12.0, 0); // 40ft long container
  addShippingContainer(mapGroup, colliders, spatialGrid, minimapWalls, m.containerTeal, m,
    -30, -36, G + 2.6, 6.0, 0); // Stacked partial

  // T Spawn Fortified Sandbag Corner & Dumpster
  addSandbagBunker(mapGroup, colliders, spatialGrid, minimapWalls, m, -29, -27, G, 4.2, Math.PI / 4);
  addCommercialDumpster(mapGroup, colliders, spatialGrid, minimapWalls, m, -32, -32, G, 0.4, 'blue');
  addPalletStack(mapGroup, colliders, spatialGrid, minimapWalls, m, -38, -34, G, 4);

  // Cable spool & barrels in T yard
  addCableSpool(mapGroup, colliders, spatialGrid, minimapWalls, m, -27, -33, G);
  addBarrel(mapGroup, colliders, spatialGrid, minimapWalls, m.metalDark, m, -33, -26, G);
  addBarrel(mapGroup, colliders, spatialGrid, minimapWalls, m.metalDark, m, -33.6, -26.2, G);
  addBarrel(mapGroup, colliders, spatialGrid, minimapWalls, m.metalDark, m, -33.3, -25.5, G);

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

  // Site B Concrete Raised Platform
  addWall(mapGroup, colliders, spatialGrid, minimapWalls, m.concreteDark,
    8.0, 0.55, 8.0, siteB.x, G + 0.275, siteB.z);

  // Site B Bomb Planting Zone (Painted Hazard Perimeter on platform)
  addBox(mapGroup, 7.6, 0.02, 7.6, m.hazardStripe, siteB.x, G + 0.56, siteB.z);
  addBox(mapGroup, 6.8, 0.03, 6.8, m.concreteDark, siteB.x, G + 0.565, siteB.z);
  addBox(mapGroup, 2.0, 0.04, 2.0, m.hazardStripe, siteB.x, G + 0.57, siteB.z); // Stencil B marker

  // Site B Tactical Stencil Sign on substation wall
  addBox(mapGroup, 3.2, 0.8, 0.08, m.signBacking, 12.0, G + 2.8, -19.2);
  addBox(mapGroup, 3.3, 0.86, 0.04, m.neonAmber, 12.0, G + 2.8, -19.22);
  addBox(mapGroup, 2.6, 0.35, 0.06, m.neonAmber, 12.0, G + 2.8, -19.26);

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

  // SWAT Armored Command Vehicle at CT Checkpoint
  addTacticalVan(mapGroup, colliders, spatialGrid, minimapWalls, m, 26.0, 20.0, G, -Math.PI / 5);

  // Fortified Sandbag Checkpoint & Barriers
  addSandbagBunker(mapGroup, colliders, spatialGrid, minimapWalls, m, 24.0, 26.0, G, 4.8, 0);
  addConcreteBarrier(mapGroup, colliders, spatialGrid, minimapWalls, m, 21.0, 22.0, G, Math.PI / 4);
  addBollards(mapGroup, colliders, spatialGrid, minimapWalls, m, 21.0, 26.0, G, 4, 1.8, true);

  // Equipment lockers, pallets, and dumpsters
  addPalletStack(mapGroup, colliders, spatialGrid, minimapWalls, m, 34.0, 20.0, G, 3);
  addCommercialDumpster(mapGroup, colliders, spatialGrid, minimapWalls, m, 36.0, 31.0, G, 0, 'blue');
  addCrate(mapGroup, colliders, spatialGrid, minimapWalls, m, 29.0, 29.0, G, 1.2, 1.0, 1.2);
  addCrate(mapGroup, colliders, spatialGrid, minimapWalls, m, 31.0, 29.0, G, 1.2, 1.0, 1.2);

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
  // Cast iron street lamps along main avenues and site approaches
  addStreetLamp(mapGroup, m, -18, 7, G);
  addStreetLamp(mapGroup, m, 18, -7, G);
  addStreetLamp(mapGroup, m, -32, -18, G);
  addStreetLamp(mapGroup, m, 32, 18, G);
  addStreetLamp(mapGroup, m, 0, 20, G);
  addStreetLamp(mapGroup, m, 0, -20, G);
  addStreetLamp(mapGroup, m, -12, 35, G);
  addStreetLamp(mapGroup, m, 12, -35, G);
  addStreetLamp(mapGroup, m, -36, 12, G);
  addStreetLamp(mapGroup, m, 36, -12, G);

  // Sidewalk bollards along curb near mid
  addBollards(mapGroup, colliders, spatialGrid, minimapWalls, m, -10, 8.5, G, 3, 2.2, false);
  addBollards(mapGroup, colliders, spatialGrid, minimapWalls, m, 4, -8.5, G, 3, 2.2, false);

  // Park benches along sidewalks
  addParkBench(mapGroup, m, -16, 41, G, 0);
  addParkBench(mapGroup, m, 16, -41, G, Math.PI);

  // Planters with green shrubs
  addPlanter(mapGroup, colliders, spatialGrid, minimapWalls, m, -22, 41, G, 2.4, 1.0);
  addPlanter(mapGroup, colliders, spatialGrid, minimapWalls, m, 22, -41, G, 2.4, 1.0);

  // ── MAP PERIMETER BOUNDARY WALLS (Solid Collision) ────────────────────────
  const BOUND = 58;
  const BOUND_H = 16;
  const invisMat = new THREE.MeshBasicMaterial({ visible: false });

  // North Outer Wall
  addWall(mapGroup, colliders, spatialGrid, minimapWalls, invisMat, BOUND * 2, BOUND_H, 1.2, 0, G + BOUND_H / 2, BOUND);
  // South Outer Wall
  addWall(mapGroup, colliders, spatialGrid, minimapWalls, invisMat, BOUND * 2, BOUND_H, 1.2, 0, G + BOUND_H / 2, -BOUND);
  // East Outer Wall
  addWall(mapGroup, colliders, spatialGrid, minimapWalls, invisMat, 1.2, BOUND_H, BOUND * 2, BOUND, G + BOUND_H / 2, 0);
  // West Outer Wall
  addWall(mapGroup, colliders, spatialGrid, minimapWalls, invisMat, 1.2, BOUND_H, BOUND * 2, -BOUND, G + BOUND_H / 2, 0);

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
  };
}
