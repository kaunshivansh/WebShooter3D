import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import type { Team } from '../../gameplay/match/MatchRules.ts';
import { createWeaponMaterialSet, shadowify, makeHands } from './TeamVisuals.ts';

export interface WeaponModelResult {
  group: THREE.Group;
  muzzle: THREE.Object3D;
}

// Single DRACO/GLTF loader pipeline
let dracoLoader: DRACOLoader | null = null;
let gltfLoader: GLTFLoader | null = null;

function getGLTFLoader(): GLTFLoader {
  if (!gltfLoader) {
    dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/draco/');
    gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(dracoLoader);
  }
  return gltfLoader;
}

const weaponGLBCache = new Map<string, THREE.Group>();

export async function loadWeaponModelGLB(
  id: string,
  mode: 'view' | 'world' = 'view',
): Promise<WeaponModelResult | null> {
  const loader = getGLTFLoader();
  const cacheKey = `${id}_${mode}`;

  if (weaponGLBCache.has(cacheKey)) {
    const cachedGroup = weaponGLBCache.get(cacheKey)!.clone(true);
    let muzzle = cachedGroup.getObjectByName('muzzle') || cachedGroup.getObjectByName('barrel_tip');
    if (!muzzle) {
      muzzle = new THREE.Object3D();
      muzzle.name = 'muzzle';
      cachedGroup.add(muzzle);
    }
    return { group: cachedGroup, muzzle };
  }

  const paths = [
    `/assets/models/weapons/${id}_${mode}.glb`,
    `/assets/models/weapons/${id}.glb`,
  ];

  let lastError: any = null;
  for (const path of paths) {
    try {
      const gltf = await loader.loadAsync(path);
      const scene = gltf.scene;
      shadowify(scene);
      weaponGLBCache.set(cacheKey, scene);

      const cloned = scene.clone(true);
      let muzzle = cloned.getObjectByName('muzzle') || cloned.getObjectByName('barrel_tip');
      if (!muzzle) {
        muzzle = new THREE.Object3D();
        muzzle.name = 'muzzle';
        const bbox = new THREE.Box3().setFromObject(cloned);
        muzzle.position.set(0, bbox.max.y * 0.5, bbox.min.z);
        cloned.add(muzzle);
      }
      return { group: cloned, muzzle };
    } catch (err) {
      lastError = err;
    }
  }

  console.warn(`[WeaponModels] No GLB asset found for weapon '${id}' (${mode} mode) at /assets/models/weapons/${id}_${mode}.glb. Using procedural fallback mesh.`);
  return null;
}

/**
 * Creates weapon model with instant procedural fallback and async GLB mesh enrichment.
 */
export function createWeaponModel(
  id: string,
  mode: 'view' | 'world' = 'view',
  team: Team = 'CT',
): WeaponModelResult {
  const M = createWeaponMaterialSet();
  const g = new THREE.Group();
  const sc = mode === 'view' ? 1 : 0.44;
  g.scale.setScalar(sc);
  const muzzle = new THREE.Object3D();
  g.add(muzzle);

  if (mode === 'view') {
    g.add(makeHands(team));
  }

  const addMesh = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    if (rx || ry || rz) mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };

  const box = THREE.BoxGeometry;
  const cyl = THREE.CylinderGeometry;

  // Build fallback procedural mesh first
  switch (id) {
    case 'knife':
      addMesh(new box(0.04, 0.05, 0.18), M.gunPoly, 0.14, -0.22, -0.1, 0, 0, 0.16);
      addMesh(new box(0.015, 0.02, 0.48), M.gunSteel, 0.14, -0.22, -0.48, 0, 0, 0.04);
      addMesh(new box(0.015, 0.04, 0.16), M.gunSteel, 0.14, -0.21, -0.64, Math.PI / 12, 0, 0.04);
      addMesh(new box(0.05, 0.02, 0.06), M.gunSteel, 0.14, -0.22, -0.24);
      muzzle.position.set(0.14, -0.22, -0.78);
      break;

    case 'usp':
      addMesh(new box(0.085, 0.12, 0.44), M.gunPoly, 0.19, -0.21, -0.34);
      addMesh(new box(0.078, 0.082, 0.38), M.gunSteel, 0.19, -0.145, -0.30);
      addMesh(new cyl(0.022, 0.022, 0.48, 12), M.gunMetal, 0.19, -0.155, -0.74, Math.PI / 2, 0, 0);
      addMesh(new box(0.076, 0.24, 0.12), M.gunPoly, 0.18, -0.32, -0.12, -0.28);
      addMesh(new box(0.016, 0.018, 0.42), M.gunMetal, 0.19, -0.098, -0.29);
      muzzle.position.set(0.19, -0.155, -0.99);
      break;

    case 'deagle':
      addMesh(new box(0.095, 0.12, 0.50), M.gunSteel, 0.19, -0.205, -0.34);
      addMesh(new box(0.105, 0.105, 0.46), M.gunSteel, 0.19, -0.125, -0.33);
      addMesh(new box(0.082, 0.25, 0.13), M.gunPoly, 0.18, -0.33, -0.11, -0.32);
      addMesh(new box(0.072, 0.06, 0.22), M.gunSteel, 0.19, -0.165, -0.62);
      addMesh(new cyl(0.024, 0.024, 0.08, 12), M.gunMetal, 0.19, -0.135, -0.59, Math.PI / 2, 0, 0);
      muzzle.position.set(0.19, -0.135, -0.64);
      break;

    case 'glock':
      addMesh(new box(0.082, 0.105, 0.42), M.gunPoly, 0.19, -0.21, -0.31);
      addMesh(new box(0.076, 0.080, 0.38), M.gunSteel, 0.19, -0.148, -0.28);
      addMesh(new box(0.074, 0.22, 0.12), M.gunPoly, 0.18, -0.32, -0.12, -0.30);
      addMesh(new box(0.016, 0.014, 0.38), M.gunSteel, 0.19, -0.102, -0.28);
      addMesh(new cyl(0.017, 0.017, 0.06, 12), M.gunMetal, 0.19, -0.155, -0.50, Math.PI / 2, 0, 0);
      muzzle.position.set(0.19, -0.155, -0.54);
      break;

    case 'mp9':
      addMesh(new box(0.095, 0.13, 0.48), M.gunPoly, 0.19, -0.21, -0.34);
      addMesh(new cyl(0.024, 0.024, 0.44, 12), M.gunMetal, 0.19, -0.185, -0.78, Math.PI / 2, 0, 0);
      addMesh(new box(0.068, 0.28, 0.09), M.gunPoly, 0.18, -0.36, -0.20, -0.14);
      addMesh(new box(0.036, 0.20, 0.12), M.gunSteel, 0.19, -0.35, -0.50, 0.24);
      addMesh(new box(0.068, 0.20, 0.09), M.gunPoly, 0.19, -0.28, -0.56, -0.1);
      addMesh(new box(0.082, 0.048, 0.38), M.gunSteel, 0.19, -0.13, -0.38);
      addMesh(new box(0.048, 0.048, 0.10), M.optic, 0.19, -0.075, -0.30);
      muzzle.position.set(0.19, -0.185, -1.01);
      break;

    case 'mac10':
      addMesh(new box(0.095, 0.16, 0.42), M.gunSteel, 0.19, -0.21, -0.34);
      addMesh(new cyl(0.034, 0.034, 0.38, 12), M.gunMetal, 0.19, -0.185, -0.73, Math.PI / 2, 0, 0);
      addMesh(new box(0.068, 0.30, 0.09), M.gunPoly, 0.18, -0.36, -0.15, -0.10);
      addMesh(new box(0.038, 0.24, 0.12), M.gunSteel, 0.19, -0.37, -0.16, 0);
      addMesh(new box(0.032, 0.06, 0.12), M.gunMetal, 0.19, -0.11, -0.22);
      addMesh(new box(0.072, 0.04, 0.20), M.gunSteel, 0.19, -0.18, -0.56);
      muzzle.position.set(0.19, -0.185, -0.94);
      break;

    case 'm4a1':
      addMesh(new box(0.09, 0.13, 0.56), M.gunMetal, 0.20, -0.21, -0.34);
      addMesh(new cyl(0.020, 0.020, 0.72, 12), M.gunSteel, 0.20, -0.182, -0.92, Math.PI / 2, 0, 0);
      addMesh(new cyl(0.036, 0.036, 0.38, 14), M.gunMetal, 0.20, -0.182, -1.32, Math.PI / 2, 0, 0);
      addMesh(new box(0.07, 0.24, 0.11), M.gunPoly, 0.19, -0.35, -0.22, 0.18);
      addMesh(new box(0.09, 0.15, 0.28), M.gunPoly, 0.16, -0.22, -0.04);
      addMesh(new box(0.078, 0.09, 0.44), M.gunPoly, 0.20, -0.16, -0.72);
      addMesh(new box(0.048, 0.26, 0.11), M.gunMetal, 0.20, -0.34, -0.40, -0.12);
      addMesh(new box(0.056, 0.052, 0.17), M.optic, 0.20, -0.08, -0.44);
      addMesh(new cyl(0.017, 0.017, 0.12, 12), M.gunSteel, 0.20, -0.08, -0.42, Math.PI / 2, 0, 0);
      addMesh(new box(0.028, 0.024, 0.18), M.lens, 0.20, -0.08, -0.44);
      muzzle.position.set(0.20, -0.182, -1.52);
      break;

    case 'ak47':
      addMesh(new box(0.092, 0.13, 0.56), M.gunMetal, 0.20, -0.21, -0.34);
      addMesh(new cyl(0.018, 0.018, 0.72, 12), M.gunSteel, 0.20, -0.185, -0.92, Math.PI / 2, 0, 0);
      addMesh(new cyl(0.011, 0.011, 0.56, 8), M.gunMetal, 0.20, -0.14, -0.82, Math.PI / 2, 0, 0);
      addMesh(new box(0.072, 0.24, 0.11), M.gunWood, 0.19, -0.36, -0.22, 0.25, 0, -0.04);
      addMesh(new box(0.092, 0.15, 0.34), M.gunWood, 0.16, -0.22, -0.03);
      addMesh(new box(0.085, 0.092, 0.32), M.gunWood, 0.20, -0.165, -0.68);
      addMesh(new box(0.048, 0.28, 0.11), M.gunSteel, 0.20, -0.36, -0.46, -0.25);
      addMesh(new box(0.048, 0.08, 0.11), M.gunSteel, 0.20, -0.45, -0.49, -0.45);
      addMesh(new cyl(0.015, 0.015, 0.08, 8), M.gunSteel, 0.20, -0.185, -1.24, Math.PI / 2, 0, 0);
      muzzle.position.set(0.20, -0.185, -1.29);
      break;

    case 'awp':
      addMesh(new box(0.10, 0.135, 0.80), M.gunPoly, 0.20, -0.21, -0.32);
      addMesh(new cyl(0.022, 0.022, 1.18, 12), M.gunSteel, 0.20, -0.17, -1.08, Math.PI / 2, 0, 0);
      addMesh(new cyl(0.032, 0.032, 0.14, 12), M.gunMetal, 0.20, -0.17, -1.68, Math.PI / 2, 0, 0);
      addMesh(new cyl(0.040, 0.040, 0.56, 16), M.optic, 0.20, -0.06, -0.48, Math.PI / 2, 0, 0);
      addMesh(new cyl(0.048, 0.048, 0.08, 16), M.optic, 0.20, -0.06, -0.76, Math.PI / 2, 0, 0);
      addMesh(new box(0.028, 0.024, 0.57), M.lens, 0.20, -0.06, -0.48);
      addMesh(new box(0.078, 0.22, 0.12), M.gunPoly, 0.19, -0.36, -0.22, 0.12);
      addMesh(new box(0.11, 0.15, 0.44), M.gunPoly, 0.15, -0.23, 0.02);
      addMesh(new box(0.09, 0.075, 0.48), M.gunPoly, 0.20, -0.14, -0.72);
      addMesh(new box(0.055, 0.14, 0.12), M.gunSteel, 0.20, -0.30, -0.42);
      muzzle.position.set(0.20, -0.17, -1.75);
      break;

    default:
      addMesh(new box(0.10, 0.12, 0.48), M.gunMetal, 0.18, -0.21, -0.32);
      muzzle.position.set(0.18, -0.19, -0.90);
  }

  shadowify(g);

  // Asynchronously attempt GLB replacement if model exists
  loadWeaponModelGLB(id, mode).then((res) => {
    if (res) {
      // Clear primitive meshes
      while (g.children.length > 0) {
        const c = g.children[0];
        g.remove(c);
      }
      g.add(res.group);
      if (mode === 'view') {
        g.add(makeHands(team));
      }
      muzzle.position.copy(res.muzzle.position);
      g.add(muzzle);
    }
  }).catch((err) => {
    console.warn(`[WeaponModels] Exception loading GLB for weapon '${id}': ${err?.message || err}`);
  });

  return { group: g, muzzle };
}
