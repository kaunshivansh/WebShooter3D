import * as THREE from 'three';
import type { Team } from '../../gameplay/match/MatchRules.ts';
import { applyProceduralPBR } from '../ProceduralTextures.ts';
import { applySurfaceShaderEnhancements } from '../ShaderEffects.ts';

export interface TeamVisualPalette {
  gloveColor: number;
  gloveDarkColor: number;
  sleeveColor: number;
  sleeveDarkColor: number;
  uniformColor: number;
  vestColor: number;
  vestDetailColor: number;
  helmetColor: number;
  skinColor: number;
  visorColor: number;
  badgeColor: number;
}

const TEAM_VISUALS: Record<Team, TeamVisualPalette> = {
  CT: {
    gloveColor: 0x3d6b96,
    gloveDarkColor: 0x18202a,
    sleeveColor: 0x3a5f84,
    sleeveDarkColor: 0x2a4055,
    uniformColor: 0x3a5f84,
    vestColor: 0x1c2e3c,
    vestDetailColor: 0x263848,
    helmetColor: 0x182430,
    skinColor: 0xd4c0a8,
    visorColor: 0x1a3348,
    badgeColor: 0x4a8fc0,
  },
  T: {
    gloveColor: 0x8a4a30,
    gloveDarkColor: 0x3c2010,
    sleeveColor: 0x8a4a30,
    sleeveDarkColor: 0x5e3424,
    uniformColor: 0x8a4a30,
    vestColor: 0x3c1e14,
    vestDetailColor: 0x4e2818,
    helmetColor: 0x3c2010,
    skinColor: 0xc8a88a,
    visorColor: 0x281408,
    badgeColor: 0xd1844f,
  },
};

export function getTeamVisualPalette(team: Team): TeamVisualPalette {
  return { ...TEAM_VISUALS[team] };
}

export function createWeaponMaterialSet() {
  const gunMetal = applyProceduralPBR(
    new THREE.MeshStandardMaterial({ color: 0x20252d, metalness: 0.80, roughness: 0.30 }),
    'metal', 2, 2, 0.55, 0.65,
  );
  applySurfaceShaderEnhancements(gunMetal, {
    fresnel: { color: 0x9ac6e8, intensity: 0.24, power: 3.4 },
    cacheKey: 'wpn_metal_fresnel',
  });
  const gunSteel = applyProceduralPBR(
    new THREE.MeshStandardMaterial({ color: 0x87909e, metalness: 0.90, roughness: 0.20 }),
    'metal', 2, 2, 0.45, 0.55,
  );
  const gunPoly = applyProceduralPBR(
    new THREE.MeshStandardMaterial({ color: 0x2b3038, metalness: 0.18, roughness: 0.60 }),
    'leather', 2, 2, 0.5, 0.6,
  );
  const gunWood = applyProceduralPBR(
    new THREE.MeshStandardMaterial({ color: 0x764c27, roughness: 0.72, metalness: 0.05 }),
    'wood', 2, 1, 0.7, 0.65,
  );
  const gunTan = applyProceduralPBR(
    new THREE.MeshStandardMaterial({ color: 0x7c6a50, roughness: 0.65, metalness: 0.08 }),
    'fabric', 2, 2, 0.45, 0.55,
  );
  return {
    gunMetal,
    gunSteel,
    gunPoly,
    gunWood,
    gunTan,
    optic:    new THREE.MeshStandardMaterial({ color: 0x16191f, metalness: 0.58, roughness: 0.26 }),
    lens:     new THREE.MeshStandardMaterial({ color: 0x144068, metalness: 0.28, roughness: 0.06, transparent: true, opacity: 0.78, emissive: 0x0a2e4d, emissiveIntensity: 0.45 }),
    brass:    new THREE.MeshStandardMaterial({ color: 0xc99636, metalness: 0.88, roughness: 0.20 }),
  };
}

export function shadowify(obj: THREE.Object3D) {
  obj.traverse(c => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; (c as THREE.Mesh).receiveShadow = true; } });
  return obj;
}

export function addMesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x=0, y=0, z=0, rx=0, ry=0, rz=0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x,y,z);
  m.rotation.set(rx,ry,rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function makeHands(team: Team) {
  const g = new THREE.Group();
  const palette = getTeamVisualPalette(team);
  const rimCol = team === 'CT' ? 0x62b8ff : 0xff9650;

  const skin = applyProceduralPBR(
    new THREE.MeshStandardMaterial({ color: palette.skinColor, roughness: 0.68 }),
    'skin', 1, 1, 0.45, 0.35,
  );
  applySurfaceShaderEnhancements(skin, {
    sss: { color: 0xff6e48, strength: 0.62, power: 2.6, distortion: 0.28 },
    fresnel: { color: rimCol, intensity: 0.22, power: 3.4 },
    cacheKey: `fp_skin_${team}`,
  });

  const glove = applyProceduralPBR(
    new THREE.MeshStandardMaterial({ color: palette.gloveColor, roughness: 0.76, metalness: 0.08 }),
    'leather', 2, 2, 0.7, 0.6,
  );
  applySurfaceShaderEnhancements(glove, {
    fresnel: { color: rimCol, intensity: 0.28, power: 3.2 },
    cacheKey: `fp_glove_${team}`,
  });

  const gloveDark = applyProceduralPBR(
    new THREE.MeshStandardMaterial({ color: palette.gloveDarkColor, roughness: 0.80, metalness: 0.14 }),
    'leather', 2, 2, 0.65, 0.65,
  );
  const knuckleMat = new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.38, metalness: 0.55 });
  const sleeve = applyProceduralPBR(
    new THREE.MeshStandardMaterial({ color: palette.sleeveColor, roughness: 0.82, metalness: 0.04 }),
    'fabric', 2, 2, 0.8, 0.7,
  );
  applySurfaceShaderEnhancements(sleeve, {
    fresnel: { color: rimCol, intensity: 0.32, power: 3.0 },
    cacheKey: `fp_sleeve_${team}`,
  });
  const sleeveDark = applyProceduralPBR(
    new THREE.MeshStandardMaterial({ color: palette.sleeveDarkColor, roughness: 0.86, metalness: 0.03 }),
    'fabric', 2, 2, 0.75, 0.7,
  );
  const watchDial = new THREE.MeshStandardMaterial({
    color: 0x0b1622,
    emissive: team === 'CT' ? 0x1fa2ff : 0xff7b28,
    emissiveIntensity: 1.45,
    roughness: 0.15,
    metalness: 0.6,
  });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc29234, metalness: 0.88, roughness: 0.2 });

  // ── Left arm (continuous support hand aligned cleanly under weapon foregrip) ──
  const leftArm = new THREE.Group();
  leftArm.position.set(0.06, -0.245, -0.24);
  leftArm.rotation.set(0.18, -0.42, -0.22);
  addMesh(leftArm, new THREE.CylinderGeometry(0.038, 0.048, 0.24, 10), sleeve, 0, -0.02, 0.14, Math.PI / 2, 0, 0);
  addMesh(leftArm, new THREE.CylinderGeometry(0.042, 0.042, 0.042, 10), sleeveDark, 0, -0.012, 0.035, Math.PI / 2, 0, 0);
  addMesh(leftArm, new THREE.BoxGeometry(0.026, 0.010, 0.030), gloveDark, -0.008, 0.030, 0.035);
  addMesh(leftArm, new THREE.BoxGeometry(0.020, 0.008, 0.022), watchDial, -0.008, 0.035, 0.035);
  addMesh(leftArm, new THREE.BoxGeometry(0.068, 0.056, 0.095), glove, 0.005, -0.005, -0.035);
  addMesh(leftArm, new THREE.BoxGeometry(0.070, 0.016, 0.034), knuckleMat, 0.005, 0.024, -0.052);
  addMesh(leftArm, new THREE.CapsuleGeometry(0.009, 0.030, 4, 6), skin, -0.015, 0.008, -0.090, 0.65, 0, 0.15);
  addMesh(leftArm, new THREE.CapsuleGeometry(0.009, 0.032, 4, 6), skin, 0.012, 0.012, -0.096, 0.62, 0, 0.05);
  g.add(leftArm);

  // ── Right arm (continuous trigger hand aligned directly to weapon grip) ───
  const rightArm = new THREE.Group();
  rightArm.position.set(0.19, -0.245, -0.14);
  rightArm.rotation.set(0.10, 0.10, 0.10);
  addMesh(rightArm, new THREE.CylinderGeometry(0.040, 0.050, 0.24, 10), sleeve, 0.012, -0.025, 0.145, Math.PI / 2, 0, 0);
  addMesh(rightArm, new THREE.CylinderGeometry(0.043, 0.043, 0.040, 10), sleeveDark, 0.006, -0.015, 0.045, Math.PI / 2, 0, 0);
  addMesh(rightArm, new THREE.BoxGeometry(0.070, 0.060, 0.098), glove, 0, -0.002, -0.020);
  addMesh(rightArm, new THREE.BoxGeometry(0.072, 0.016, 0.034), knuckleMat, 0, 0.028, -0.042);
  addMesh(rightArm, new THREE.CapsuleGeometry(0.009, 0.030, 4, 6), skin, -0.018, 0.004, -0.078, 0.55, 0, -0.12);
  addMesh(rightArm, new THREE.CapsuleGeometry(0.009, 0.032, 4, 6), skin, 0.004, 0.010, -0.084, 0.50, 0, -0.05);
  g.add(rightArm);
  return g;
}
