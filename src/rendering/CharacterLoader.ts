import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Team } from '../gameplay/match/MatchRules.ts';
import { getTeamVisualPalette, addMesh } from './viewmodel/TeamVisuals.ts';
import { createWeaponModel } from './viewmodel/WeaponModels.ts';
import {
  resolveCharacterBone,
  resolveCharacterClip,
  TEAM_OPERATOR_CONFIG,
} from './CharacterRig.ts';
import { applyProceduralPBR } from './ProceduralTextures.ts';
import { applySurfaceShaderEnhancements } from './ShaderEffects.ts';

export interface ProceduralRig {
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
}

export interface BotModelInstance {
  group: THREE.Group;
  visualGroup: THREE.Group;
  body: THREE.Mesh;
  head: THREE.Group;
  weaponMount: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  actions: {
    idle: THREE.AnimationAction | null;
    walk: THREE.AnimationAction | null;
    run: THREE.AnimationAction | null;
  };
  currentAction: THREE.AnimationAction | null;
  currentActionName?: string;
  spine?: THREE.Object3D;
  proceduralRig?: ProceduralRig;
  onModelLoaded?: (instance: BotModelInstance) => void;
}

const characterCache = new Map<string, { scene: THREE.Group; animations: THREE.AnimationClip[] }>();
const loadingPromises = new Map<string, Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] } | null>>();

// ══════════════════════════════════════════════════════════════════════════════
// CT OPERATOR — Sculpted Navy SWAT officer: PBR fabric/leather/armor, SSS skin,
// Fresnel cyan silhouette rim, tactical helmet + headset + mic + glowing visor
// ══════════════════════════════════════════════════════════════════════════════
function buildCTOperatorRig(
  _pal: ReturnType<typeof getTeamVisualPalette>,
  weaponId: string,
  team: Team,
): { rigGroup: THREE.Group; rig: ProceduralRig; weaponMount: THREE.Group } {
  const rimCol = 0x5cc4ff;
  const uniformMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x2d4864, roughness: 0.80, metalness: 0.04 }), 'fabric', 2, 2, 0.85, 0.72),
    { fresnel: { color: rimCol, intensity: 0.42, power: 2.9 }, cacheKey: 'ct_uniform' },
  );
  const vestMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x1a2a3a, roughness: 0.58, metalness: 0.16 }), 'fabric', 2, 2, 0.9, 0.8),
    { fresnel: { color: rimCol, intensity: 0.36, power: 3.1 }, cacheKey: 'ct_vest' },
  );
  const vestPlate = applyProceduralPBR(
    new THREE.MeshStandardMaterial({ color: 0x22303e, roughness: 0.48, metalness: 0.28 }),
    'metal', 1, 1, 0.55, 0.7,
  );
  const detailMat = applyProceduralPBR(
    new THREE.MeshStandardMaterial({ color: 0x293d50, roughness: 0.68, metalness: 0.08 }),
    'fabric', 2, 2, 0.7, 0.65,
  );
  const helmetMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x192533, roughness: 0.42, metalness: 0.30 }), 'metal', 2, 2, 0.4, 0.6),
    { fresnel: { color: 0x8ad4ff, intensity: 0.55, power: 2.6 }, cacheKey: 'ct_helmet' },
  );
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x164a72,
    emissive: 0x0b72b8,
    emissiveIntensity: 0.85,
    roughness: 0.08,
    metalness: 0.90,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x45c8ff,
    emissive: 0x1eaaff,
    emissiveIntensity: 2.1,
    roughness: 0.15,
  });
  const skinMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0xd8c1a8, roughness: 0.62 }), 'skin', 1, 1, 0.4, 0.3),
    { sss: { color: 0xff7048, strength: 0.65, power: 2.5, distortion: 0.28 }, fresnel: { color: rimCol, intensity: 0.24, power: 3.2 }, cacheKey: 'ct_skin' },
  );
  const gloveMat = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x243444, roughness: 0.74, metalness: 0.1 }), 'leather', 1, 1, 0.7, 0.65);
  const bootMat = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.78, metalness: 0.12 }), 'leather', 1, 1, 0.75, 0.7);
  const balaclava = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x14181f, roughness: 0.88 }), 'fabric', 2, 2, 0.8, 0.75);
  const patchMat = new THREE.MeshStandardMaterial({ color: 0x4da2dc, emissive: 0x1c5480, emissiveIntensity: 0.35, roughness: 0.55 });
  const strapMat = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x162028, roughness: 0.70, metalness: 0.12 }), 'leather', 1, 1, 0.6, 0.6);
  const kneePadMat = new THREE.MeshStandardMaterial({ color: 0x222c34, roughness: 0.42, metalness: 0.38 });

  const rigGroup = new THREE.Group();
  rigGroup.name = 'CT_OperatorRig';
  rigGroup.rotation.y = Math.PI; // align operator forward to -Z (matches aimDir & yaw)

  // ── Pelvis ──────────────────────────────────────────────────────────
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.88, 0);
  rigGroup.add(pelvis);

  // Sculpted pelvic belt & tactical waist rig
  addMesh(pelvis, new THREE.CylinderGeometry(0.18, 0.195, 0.15, 12), uniformMat, 0, 0.01, 0).scale.set(1.12, 1, 0.78);
  addMesh(pelvis, new THREE.BoxGeometry(0.41, 0.055, 0.29), strapMat, 0, 0.06, 0);
  addMesh(pelvis, new THREE.BoxGeometry(0.085, 0.065, 0.04), kneePadMat, 0, 0.06, 0.155); // cobra buckle
  // Side MOLLE dump & utility pouches
  addMesh(pelvis, new THREE.BoxGeometry(0.085, 0.11, 0.11), detailMat, 0.21, -0.02, 0.05);
  addMesh(pelvis, new THREE.BoxGeometry(0.085, 0.11, 0.11), detailMat, -0.21, -0.02, 0.05);
  addMesh(pelvis, new THREE.BoxGeometry(0.11, 0.10, 0.07), detailMat, 0, -0.01, -0.15); // rear IFAK pouch
  // Drop-leg holster & sidearm (right thigh)
  addMesh(pelvis, new THREE.BoxGeometry(0.065, 0.18, 0.085), strapMat, 0.225, -0.12, 0.02);
  addMesh(pelvis, new THREE.BoxGeometry(0.038, 0.09, 0.052), kneePadMat, 0.225, -0.03, 0.03, 0, 0, 0.18);

  // ── Torso ──────────────────────────────────────────────────────────
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.06, 0);
  pelvis.add(torsoPivot);

  // Tapered athletic torso core
  addMesh(torsoPivot, new THREE.CylinderGeometry(0.21, 0.168, 0.48, 12), uniformMat, 0, 0.23, 0).scale.set(1.06, 1, 0.72);
  // Sculpted plate carrier vest shell
  addMesh(torsoPivot, new THREE.BoxGeometry(0.39, 0.39, 0.28), vestMat, 0, 0.25, 0);
  // Beveled front & rear ceramic trauma plates
  addMesh(torsoPivot, new THREE.BoxGeometry(0.28, 0.31, 0.05), vestPlate, 0, 0.265, 0.145);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.22, 0.06, 0.06), vestPlate, 0, 0.395, 0.14, 0.35, 0, 0);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.28, 0.31, 0.05), vestPlate, 0, 0.265, -0.135);
  // Tactical hydration backpack / comms pack
  addMesh(torsoPivot, new THREE.BoxGeometry(0.26, 0.32, 0.12), detailMat, 0, 0.25, -0.205);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.20, 0.10, 0.04), strapMat, 0, 0.16, -0.27);
  // Padded ballistic collar & shoulder pauldrons
  addMesh(torsoPivot, new THREE.CylinderGeometry(0.115, 0.135, 0.065, 12), vestMat, 0, 0.47, 0);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.11, 0.055, 0.30), vestMat, -0.145, 0.445, 0);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.11, 0.055, 0.30), vestMat, 0.145, 0.445, 0);
  // Radio unit on left shoulder + whip antenna + green/cyan IFF beacon
  addMesh(torsoPivot, new THREE.BoxGeometry(0.06, 0.14, 0.06), strapMat, -0.165, 0.40, 0.12);
  addMesh(torsoPivot, new THREE.CylinderGeometry(0.008, 0.011, 0.30, 8), strapMat, -0.165, 0.58, 0.12);
  addMesh(torsoPivot, new THREE.SphereGeometry(0.018, 8, 8), beaconMat, -0.165, 0.475, -0.155);
  // Triple magazine pouches with angled flaps
  for (const px of [-0.075, 0.0, 0.075]) {
    addMesh(torsoPivot, new THREE.BoxGeometry(0.062, 0.125, 0.055), detailMat, px, 0.175, 0.172);
    addMesh(torsoPivot, new THREE.BoxGeometry(0.066, 0.032, 0.062), strapMat, px, 0.225, 0.176);
  }
  // CT tactical badge
  addMesh(torsoPivot, new THREE.BoxGeometry(0.065, 0.065, 0.02), patchMat, -0.12, 0.34, 0.17);

  // ── Head ──────────────────────────────────────────────────────────
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.50, 0.02);
  torsoPivot.add(headPivot);

  addMesh(headPivot, new THREE.CylinderGeometry(0.074, 0.095, 0.11, 12), balaclava, 0, 0.035, 0);
  // Sculpted head + balaclava + SSS skin eye slit
  addMesh(headPivot, new THREE.SphereGeometry(0.135, 16, 14), balaclava, 0, 0.18, 0);
  addMesh(headPivot, new THREE.BoxGeometry(0.135, 0.046, 0.042), skinMat, 0, 0.185, 0.125);
  // High-cut ballistic FAST helmet shell
  addMesh(headPivot, new THREE.SphereGeometry(0.165, 18, 16, 0, Math.PI * 2, 0, Math.PI * 0.56), helmetMat, 0, 0.20, -0.005);
  addMesh(headPivot, new THREE.BoxGeometry(0.27, 0.032, 0.095), helmetMat, 0, 0.215, 0.135, 0.14, 0, 0);
  // NVG shroud mount + top strobe beacon
  addMesh(headPivot, new THREE.BoxGeometry(0.075, 0.052, 0.038), kneePadMat, 0, 0.268, 0.155, 0.22, 0, 0);
  addMesh(headPivot, new THREE.BoxGeometry(0.05, 0.024, 0.11), strapMat, 0, 0.352, -0.01);
  addMesh(headPivot, new THREE.BoxGeometry(0.032, 0.018, 0.032), beaconMat, 0, 0.368, -0.055);
  // Curved tactical goggles with glowing cyan reflection
  addMesh(headPivot, new THREE.BoxGeometry(0.21, 0.062, 0.052), strapMat, 0, 0.198, 0.142);
  addMesh(headPivot, new THREE.BoxGeometry(0.188, 0.046, 0.028), visorMat, 0, 0.198, 0.164);
  addMesh(headPivot, new THREE.BoxGeometry(0.265, 0.026, 0.265), strapMat, 0, 0.20, 0);
  // Comms headset ear cups & boom mic
  addMesh(headPivot, new THREE.CylinderGeometry(0.048, 0.048, 0.052, 12), kneePadMat, -0.162, 0.178, 0, 0, 0, Math.PI / 2);
  addMesh(headPivot, new THREE.CylinderGeometry(0.048, 0.048, 0.052, 12), kneePadMat, 0.162, 0.178, 0, 0, 0, Math.PI / 2);
  addMesh(headPivot, new THREE.CylinderGeometry(0.006, 0.006, 0.14, 6), strapMat, -0.10, 0.135, 0.125, 0.2, 0.5, 1.35);

  // ── Left Arm (rounded shoulder deltoid + elbow pad + sculpted hand) ───────
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.255, 0.42, 0.02);
  torsoPivot.add(leftArmPivot);

  addMesh(leftArmPivot, new THREE.SphereGeometry(0.072, 12, 10), uniformMat, 0.01, 0.0, 0);
  addMesh(leftArmPivot, new THREE.CapsuleGeometry(0.054, 0.17, 6, 10), uniformMat, 0, -0.115, 0, 0.38, 0, -0.28);
  addMesh(leftArmPivot, new THREE.BoxGeometry(0.02, 0.075, 0.075), patchMat, -0.068, -0.08, 0);
  addMesh(leftArmPivot, new THREE.CapsuleGeometry(0.046, 0.18, 6, 10), uniformMat, 0.095, -0.235, 0.155, -0.78, 0.5, -0.58);
  addMesh(leftArmPivot, new THREE.BoxGeometry(0.074, 0.068, 0.102), gloveMat, 0.16, -0.24, 0.315, -0.4, 0.5, -0.2);
  addMesh(leftArmPivot, new THREE.SphereGeometry(0.042, 10, 8), kneePadMat, 0.022, -0.195, -0.015);

  // ── Right Arm ────────────────────────────────────────────────────────
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.255, 0.42, 0.02);
  torsoPivot.add(rightArmPivot);

  addMesh(rightArmPivot, new THREE.SphereGeometry(0.072, 12, 10), uniformMat, -0.01, 0.0, 0);
  addMesh(rightArmPivot, new THREE.CapsuleGeometry(0.054, 0.17, 6, 10), uniformMat, 0, -0.115, 0, 0.35, 0, 0.22);
  addMesh(rightArmPivot, new THREE.CapsuleGeometry(0.046, 0.18, 6, 10), uniformMat, -0.04, -0.22, 0.155, -0.6, -0.3, 0.4);
  addMesh(rightArmPivot, new THREE.BoxGeometry(0.074, 0.068, 0.102), gloveMat, -0.06, -0.24, 0.28, -0.2, -0.2, 0.2);
  addMesh(rightArmPivot, new THREE.SphereGeometry(0.042, 10, 8), kneePadMat, -0.02, -0.195, -0.015);

  // ── Weapon Mount ────────────────────────────────────────────────────
  const weaponMount = new THREE.Group();
  weaponMount.position.set(-0.06, -0.24, 0.28);
  rightArmPivot.add(weaponMount);

  const worldWeapon = createWeaponModel(weaponId, 'world', team);
  worldWeapon.group.rotation.set(0, Math.PI, 0);
  worldWeapon.group.position.set(0.08, 0.12, -0.02);
  worldWeapon.group.scale.multiplyScalar(0.95);
  weaponMount.add(worldWeapon.group);

  // ── Legs (sculpted thighs, cargo pockets, riveted knee pads, treaded boots) ─
  const buildLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.132, -0.04, 0);
    pelvis.add(leg);
    addMesh(leg, new THREE.CapsuleGeometry(0.072, 0.26, 6, 12), uniformMat, 0, -0.19, 0);
    // Thigh rig strap
    addMesh(leg, new THREE.CylinderGeometry(0.079, 0.077, 0.04, 12), strapMat, 0, -0.14, 0);
    // Articulated hard-shell knee pad
    addMesh(leg, new THREE.BoxGeometry(0.105, 0.11, 0.055), kneePadMat, 0, -0.375, 0.062);
    // Tapered shin & calf
    addMesh(leg, new THREE.CapsuleGeometry(0.060, 0.25, 6, 12), uniformMat, 0, -0.54, 0);
    // Combat boot with toe cap & thick lugged sole
    addMesh(leg, new THREE.BoxGeometry(0.118, 0.145, 0.215), bootMat, 0, -0.755, 0.038);
    addMesh(leg, new THREE.SphereGeometry(0.056, 10, 8), bootMat, 0, -0.78, 0.125).scale.set(1.0, 0.65, 1.0);
    addMesh(leg, new THREE.BoxGeometry(0.13, 0.034, 0.245), strapMat, 0, -0.825, 0.042);
    return leg;
  };

  const leftLegPivot = buildLeg(-1);
  const rightLegPivot = buildLeg(1);

  return {
    rigGroup,
    rig: { pelvis, torso: torsoPivot, head: headPivot, leftArm: leftArmPivot, rightArm: rightArmPivot, leftLeg: leftLegPivot, rightLeg: rightLegPivot },
    weaponMount,
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// T OPERATOR — Sculpted desert/olive tactical insurgent with PBR fabrics,
// SSS skin, Fresnel amber rim, shemagh wrap, sunglasses, beret, and AK chest rig
// ══════════════════════════════════════════════════════════════════════════════
function buildTOperatorRig(
  _pal: ReturnType<typeof getTeamVisualPalette>,
  weaponId: string,
  team: Team,
): { rigGroup: THREE.Group; rig: ProceduralRig; weaponMount: THREE.Group } {
  const rimCol = 0xff9852;
  const uniformMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x735634, roughness: 0.82, metalness: 0.03 }), 'fabric', 2, 2, 0.85, 0.72),
    { fresnel: { color: rimCol, intensity: 0.42, power: 2.9 }, cacheKey: 't_uniform' },
  );
  const vestMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x4a3020, roughness: 0.68, metalness: 0.08 }), 'leather', 2, 2, 0.75, 0.75),
    { fresnel: { color: rimCol, intensity: 0.34, power: 3.1 }, cacheKey: 't_vest' },
  );
  const chestRig = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x5c422a, roughness: 0.72, metalness: 0.06 }), 'fabric', 2, 2, 0.85, 0.75);
  const detailMat = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x4d2a18, roughness: 0.76 }), 'leather', 1, 1, 0.7, 0.65);
  const headwrapMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x9b896a, roughness: 0.84 }), 'sandbag', 2, 2, 0.85, 0.7),
    { fresnel: { color: 0xffc688, intensity: 0.32, power: 3.0 }, cacheKey: 't_shemagh' },
  );
  const beretMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x422212, roughness: 0.74 }), 'fabric', 2, 2, 0.6, 0.65),
    { fresnel: { color: rimCol, intensity: 0.48, power: 2.7 }, cacheKey: 't_beret' },
  );
  const skinMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0xcba888, roughness: 0.62 }), 'skin', 1, 1, 0.4, 0.3),
    { sss: { color: 0xff6b3e, strength: 0.72, power: 2.4, distortion: 0.30 }, fresnel: { color: rimCol, intensity: 0.25, power: 3.2 }, cacheKey: 't_skin' },
  );
  const gloveMat = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x6a4a2a, roughness: 0.78 }), 'leather', 1, 1, 0.7, 0.65);
  const bootMat = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x3b2a18, roughness: 0.82 }), 'leather', 1, 1, 0.75, 0.7);
  const strapMat = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x362416, roughness: 0.74 }), 'leather', 1, 1, 0.6, 0.6);
  const bandanaMat = new THREE.MeshStandardMaterial({ color: 0xa43422, emissive: 0x4c1208, emissiveIntensity: 0.35, roughness: 0.72 });
  const shadesMat = new THREE.MeshStandardMaterial({ color: 0x161a20, emissive: 0x4a240e, emissiveIntensity: 0.55, roughness: 0.08, metalness: 0.92 });
  const kneePadMat = new THREE.MeshStandardMaterial({ color: 0x4c3c2a, roughness: 0.52, metalness: 0.25 });

  const rigGroup = new THREE.Group();
  rigGroup.name = 'T_OperatorRig';
  rigGroup.rotation.y = Math.PI; // align operator forward to -Z (matches aimDir & yaw)

  // ── Pelvis ──────────────────────────────────────────────────────────
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.88, 0);
  rigGroup.add(pelvis);

  addMesh(pelvis, new THREE.CylinderGeometry(0.18, 0.195, 0.15, 12), uniformMat, 0, 0.01, 0).scale.set(1.12, 1, 0.78);
  addMesh(pelvis, new THREE.BoxGeometry(0.41, 0.05, 0.29), strapMat, 0, 0.06, 0);
  addMesh(pelvis, new THREE.BoxGeometry(0.10, 0.12, 0.085), detailMat, 0.205, -0.02, 0.07);
  addMesh(pelvis, new THREE.BoxGeometry(0.10, 0.12, 0.085), detailMat, -0.205, -0.02, 0.07);
  addMesh(pelvis, new THREE.CylinderGeometry(0.032, 0.032, 0.10, 10), kneePadMat, -0.22, -0.02, -0.06);

  // ── Torso ──────────────────────────────────────────────────────────
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.06, 0);
  pelvis.add(torsoPivot);

  addMesh(torsoPivot, new THREE.CylinderGeometry(0.205, 0.165, 0.48, 12), uniformMat, 0, 0.23, 0).scale.set(1.06, 1, 0.72);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.36, 0.34, 0.07), chestRig, 0, 0.26, 0.13);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.36, 0.30, 0.05), chestRig, 0, 0.26, -0.125);
  // Tactical assault pack on back
  addMesh(torsoPivot, new THREE.BoxGeometry(0.24, 0.28, 0.11), detailMat, 0, 0.25, -0.195);
  // Cross harness straps
  addMesh(torsoPivot, new THREE.BoxGeometry(0.06, 0.40, 0.25), strapMat, -0.105, 0.28, 0);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.06, 0.40, 0.25), strapMat, 0.105, 0.28, 0);
  // Combat knife in angled chest sheath
  addMesh(torsoPivot, new THREE.BoxGeometry(0.04, 0.18, 0.04), detailMat, -0.14, 0.26, 0.165, 0, 0, 0.4);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.032, 0.08, 0.032), strapMat, -0.10, 0.35, 0.172, 0, 0, 0.4);
  // Triple AK mag pouches
  for (const px of [-0.07, 0.01, 0.09]) {
    addMesh(torsoPivot, new THREE.BoxGeometry(0.062, 0.145, 0.062), detailMat, px, 0.165, 0.168);
    addMesh(torsoPivot, new THREE.BoxGeometry(0.066, 0.03, 0.068), strapMat, px, 0.225, 0.172);
  }
  addMesh(torsoPivot, new THREE.BoxGeometry(0.065, 0.065, 0.02), bandanaMat, 0.14, 0.36, 0.155);

  // ── Head ──────────────────────────────────────────────────────────
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.50, 0.02);
  torsoPivot.add(headPivot);

  addMesh(headPivot, new THREE.CylinderGeometry(0.074, 0.095, 0.11, 12), skinMat, 0, 0.035, 0);
  addMesh(headPivot, new THREE.SphereGeometry(0.136, 16, 14), skinMat, 0, 0.18, 0);
  // Sculpted shemagh wrap around neck & lower face
  addMesh(headPivot, new THREE.TorusGeometry(0.115, 0.048, 8, 16), headwrapMat, 0, 0.095, 0.01, Math.PI / 2, 0, 0);
  addMesh(headPivot, new THREE.BoxGeometry(0.17, 0.07, 0.065), headwrapMat, 0, 0.125, 0.112);
  // Tactical sunglasses with warm amber reflection
  addMesh(headPivot, new THREE.BoxGeometry(0.19, 0.048, 0.036), shadesMat, 0, 0.20, 0.145);
  // Angled beret / boonie cap + red bandana accent
  addMesh(headPivot, new THREE.CylinderGeometry(0.168, 0.15, 0.085, 14), beretMat, 0.015, 0.28, 0, 0, 0, -0.08);
  addMesh(headPivot, new THREE.CylinderGeometry(0.188, 0.176, 0.032, 14), beretMat, 0, 0.24, 0);
  addMesh(headPivot, new THREE.BoxGeometry(0.048, 0.065, 0.042), bandanaMat, 0.15, 0.22, 0.04);

  // ── Left Arm (rolled sleeve + SSS exposed forearm + watch + glove) ─────────
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.255, 0.42, 0.02);
  torsoPivot.add(leftArmPivot);

  addMesh(leftArmPivot, new THREE.SphereGeometry(0.070, 12, 10), uniformMat, 0.01, 0, 0);
  addMesh(leftArmPivot, new THREE.CapsuleGeometry(0.054, 0.17, 6, 10), uniformMat, 0, -0.115, 0, 0.38, 0, -0.28);
  addMesh(leftArmPivot, new THREE.CapsuleGeometry(0.044, 0.18, 6, 10), skinMat, 0.095, -0.235, 0.155, -0.78, 0.5, -0.58);
  addMesh(leftArmPivot, new THREE.CylinderGeometry(0.056, 0.056, 0.03, 10), strapMat, 0.14, -0.24, 0.275);
  addMesh(leftArmPivot, new THREE.BoxGeometry(0.072, 0.068, 0.102), gloveMat, 0.16, -0.24, 0.315, -0.4, 0.5, -0.2);

  // ── Right Arm ────────────────────────────────────────────────────────
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.255, 0.42, 0.02);
  torsoPivot.add(rightArmPivot);

  addMesh(rightArmPivot, new THREE.SphereGeometry(0.070, 12, 10), uniformMat, -0.01, 0, 0);
  addMesh(rightArmPivot, new THREE.CapsuleGeometry(0.054, 0.17, 6, 10), uniformMat, 0, -0.115, 0, 0.35, 0, 0.22);
  addMesh(rightArmPivot, new THREE.CylinderGeometry(0.068, 0.064, 0.06, 10), bandanaMat, 0, -0.14, 0, 0.35, 0, 0.2);
  addMesh(rightArmPivot, new THREE.CapsuleGeometry(0.044, 0.18, 6, 10), skinMat, -0.04, -0.22, 0.155, -0.6, -0.3, 0.4);
  addMesh(rightArmPivot, new THREE.BoxGeometry(0.072, 0.068, 0.102), gloveMat, -0.06, -0.24, 0.28, -0.2, -0.2, 0.2);

  // ── Weapon Mount ────────────────────────────────────────────────────
  const weaponMount = new THREE.Group();
  weaponMount.position.set(-0.06, -0.24, 0.28);
  rightArmPivot.add(weaponMount);

  const worldWeapon = createWeaponModel(weaponId, 'world', team);
  worldWeapon.group.rotation.set(0, Math.PI, 0);
  worldWeapon.group.position.set(0.08, 0.12, -0.02);
  worldWeapon.group.scale.multiplyScalar(0.95);
  weaponMount.add(worldWeapon.group);

  // ── Legs ─────────────────────────────────────────────────────────────
  const buildLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.132, -0.04, 0);
    pelvis.add(leg);
    addMesh(leg, new THREE.CapsuleGeometry(0.074, 0.26, 6, 12), uniformMat, 0, -0.19, 0);
    addMesh(leg, new THREE.BoxGeometry(0.045, 0.11, 0.088), detailMat, side * 0.072, -0.27, 0);
    addMesh(leg, new THREE.BoxGeometry(0.10, 0.088, 0.052), kneePadMat, 0, -0.375, 0.062);
    addMesh(leg, new THREE.CapsuleGeometry(0.060, 0.25, 6, 12), uniformMat, 0, -0.54, 0);
    addMesh(leg, new THREE.BoxGeometry(0.118, 0.142, 0.215), bootMat, 0, -0.752, 0.038);
    addMesh(leg, new THREE.SphereGeometry(0.056, 10, 8), bootMat, 0, -0.778, 0.125).scale.set(1.0, 0.65, 1.0);
    addMesh(leg, new THREE.BoxGeometry(0.13, 0.034, 0.245), strapMat, 0, -0.822, 0.042);
    return leg;
  };

  const leftLegPivot = buildLeg(-1);
  const rightLegPivot = buildLeg(1);

  return {
    rigGroup,
    rig: { pelvis, torso: torsoPivot, head: headPivot, leftArm: leftArmPivot, rightArm: rightArmPivot, leftLeg: leftLegPivot, rightLeg: rightLegPivot },
    weaponMount,
  };
}


// ══════════════════════════════════════════════════════════════════════════════
// createBotModel — Public API, builds team-appropriate operator
// ══════════════════════════════════════════════════════════════════════════════
export function createBotModel(
  team: string,
  weaponId: string,
  gltfLoader?: GLTFLoader
): BotModelInstance {
  const isCT = team === 'CT';
  const pal = getTeamVisualPalette(team as Team);
  const g = new THREE.Group();
  const visualGroup = new THREE.Group();
  g.add(visualGroup);

  // AUTH HITBOXES (invisible, used for raycast hit verification)
  // These are tightly aligned with the visual model dimensions
  const hitBoxMat = new THREE.MeshBasicMaterial({ visible: false });

  // Torso hitbox: capsule from ~waist to shoulders
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.30, 0.58, 5, 12), hitBoxMat);
  torso.position.y = 1.0;
  visualGroup.add(torso);

  // Head hitbox group
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.62, 0.05);
  visualGroup.add(headGroup);

  const faceHitbox = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 12), hitBoxMat);
  faceHitbox.position.set(0, 0.08, 0);
  headGroup.add(faceHitbox);

  // Build the appropriate operator rig
  const rigBuilder = isCT ? buildCTOperatorRig : buildTOperatorRig;
  const { rigGroup, rig, weaponMount } = rigBuilder(pal, weaponId, team as Team);
  visualGroup.add(rigGroup);

  const res: BotModelInstance = {
    group: g,
    visualGroup,
    body: torso,
    head: headGroup,
    weaponMount,
    mixer: null,
    actions: { idle: null, walk: null, run: null },
    currentAction: null,
    spine: rig.torso,
    proceduralRig: rig,
  };

  // Custom operator models are active by default with exact hitbox boundaries.
  // GLTF loading can be forced if explicitly requested via window.__FORCE_GLTF_OPERATOR__.
  const forceGltf = typeof window !== 'undefined' && Boolean((window as any).__FORCE_GLTF_OPERATOR__);
  if (!forceGltf) {
    if (res.onModelLoaded) {
      res.onModelLoaded(res);
    }
    return res;
  }

  // Attempt GLTF load if explicitly forced
  const rawModelFile = TEAM_OPERATOR_CONFIG[team as Team] || 'sas__cs2_agent_model_blue.glb';
  const modelName = rawModelFile.endsWith('.glb') ? rawModelFile.slice(0, -4) : rawModelFile;

  const setupInstance = (data: { scene: THREE.Group; animations: THREE.AnimationClip[] } | null) => {
    if (!data) return;
    const model = SkeletonUtils.clone(data.scene);

    // Apply Team palette tinting to ensure CT and T read as visually distinct tactical operators
    model.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh.material) {
          const originalMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          if (originalMat && 'color' in originalMat) {
            const clonedMat = (originalMat as THREE.MeshStandardMaterial).clone();
            if (!isCT) {
              clonedMat.color.lerp(new THREE.Color(pal.uniformColor), 0.55);
            }
            mesh.material = clonedMat;
          }
        }
      }
    });

    const hand = resolveCharacterBone(model, 'RIGHT_HAND');
    if (hand) {
      rigGroup.visible = false;
      (hand as THREE.Object3D).add(weaponMount);
      weaponMount.position.set(0, 0, 0);
      weaponMount.rotation.set(Math.PI / 2, 0, -Math.PI / 2);
      weaponMount.scale.setScalar(2.2);

      model.rotation.y = Math.PI;

      // Character clip contract resolution
      const idleClip = resolveCharacterClip(data.animations, 'idle');
      const walkClip = resolveCharacterClip(data.animations, 'walk');
      const runClip = resolveCharacterClip(data.animations, 'run');

      if (idleClip || walkClip || runClip) {
        const mixer = new THREE.AnimationMixer(model);
        res.mixer = mixer;
        const iC = idleClip || walkClip || runClip!;
        const wC = walkClip || runClip || iC;
        const rC = runClip || walkClip || iC;
        res.actions.idle = mixer.clipAction(iC);
        res.actions.walk = mixer.clipAction(wC);
        res.actions.run = mixer.clipAction(rC);

        for (const key in res.actions) {
          const action = (res.actions as Record<string, any>)[key];
          if (action) {
            action.enabled = true;
            action.setEffectiveTimeScale(1);
            action.setEffectiveWeight(key === 'idle' ? 1.0 : 0.0);
            action.play();
          }
        }
        res.currentAction = res.actions.idle;
        res.currentActionName = 'idle';
      }
      const spine = resolveCharacterBone(model, 'SPINE');
      if (spine) {
        res.spine = spine;
      }

      const b3 = new THREE.Box3().setFromObject(model);
      const sz = b3.getSize(new THREE.Vector3());
      model.scale.setScalar(1.82 / (sz.y || 1));
      b3.setFromObject(model);
      model.position.y = -b3.min.y;
      visualGroup.add(model);
    }

    if (res.onModelLoaded) {
      res.onModelLoaded(res);
    }
  };

  const cached = characterCache.get(modelName);
  if (cached) {
    setupInstance(cached);
  } else if (gltfLoader) {
    if (!loadingPromises.has(modelName)) {
      const p = new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] } | null>((resolve) => {
        gltfLoader.load(
          `/assets/models/${modelName}.glb`,
          (gltf) => {
            gltf.scene.traverse((c) => {
              if ((c as THREE.Mesh).isMesh) {
                c.castShadow = c.receiveShadow = true;
                const mat = (c as THREE.Mesh).material as any;
                if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
              }
            });
            const d = { scene: gltf.scene, animations: gltf.animations };
            characterCache.set(modelName, d);
            resolve(d);
          },
          undefined,
          () => resolve(null)
        );
      });
      loadingPromises.set(modelName, p);
    }
    loadingPromises.get(modelName)!.then(setupInstance);
  }

  return res;
}
