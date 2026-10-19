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
// CT OPERATOR — Navy tactical SWAT officer with full Kevlar, helmet, goggles
// ══════════════════════════════════════════════════════════════════════════════
function buildCTOperatorRig(
  pal: ReturnType<typeof getTeamVisualPalette>,
  weaponId: string,
  team: Team,
): { rigGroup: THREE.Group; rig: ProceduralRig; weaponMount: THREE.Group } {
  const uniformMat = new THREE.MeshStandardMaterial({ color: 0x2a4058, roughness: 0.82 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x1a2a38, roughness: 0.60, metalness: 0.15 });
  const vestPlate = new THREE.MeshStandardMaterial({ color: 0x222e3a, roughness: 0.55, metalness: 0.20 });
  const detailMat = new THREE.MeshStandardMaterial({ color: 0x263848, roughness: 0.70 });
  const helmetMat = new THREE.MeshStandardMaterial({ color: 0x1a2430, roughness: 0.48, metalness: 0.25 });
  const visorMat = new THREE.MeshStandardMaterial({ color: 0x102840, roughness: 0.12, metalness: 0.80 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xd4c0a8, roughness: 0.90 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x2a3a4a, roughness: 0.80 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.85 });
  const balaclava = new THREE.MeshStandardMaterial({ color: 0x14181e, roughness: 0.88 });
  const patchMat = new THREE.MeshStandardMaterial({ color: 0x4a8fc0, roughness: 0.70 });
  const strapMat = new THREE.MeshStandardMaterial({ color: 0x18222a, roughness: 0.75 });
  const kneePadMat = new THREE.MeshStandardMaterial({ color: 0x222a30, roughness: 0.70, metalness: 0.10 });

  const rigGroup = new THREE.Group();
  rigGroup.name = 'CT_OperatorRig';

  // ── Pelvis ──────────────────────────────────────────────────────────
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.88, 0);
  rigGroup.add(pelvis);

  // Belt & tactical waist
  addMesh(pelvis, new THREE.BoxGeometry(0.40, 0.14, 0.28), vestMat, 0, 0.02, 0);
  addMesh(pelvis, new THREE.BoxGeometry(0.42, 0.04, 0.30), strapMat, 0, 0.06, 0); // belt
  addMesh(pelvis, new THREE.BoxGeometry(0.08, 0.06, 0.04), detailMat, 0, 0.06, 0.16); // tactical belt buckle
  // Side pouches
  addMesh(pelvis, new THREE.BoxGeometry(0.08, 0.10, 0.10), detailMat, 0.20, -0.02, 0.06);
  addMesh(pelvis, new THREE.BoxGeometry(0.08, 0.10, 0.10), detailMat, -0.20, -0.02, 0.06);
  // Holster with sidearm grip (right hip)
  addMesh(pelvis, new THREE.BoxGeometry(0.06, 0.16, 0.08), strapMat, 0.22, -0.10, 0.02);
  addMesh(pelvis, new THREE.BoxGeometry(0.04, 0.08, 0.05), detailMat, 0.22, -0.02, 0.03, 0, 0, 0.2); // sidearm pistol grip

  // ── Torso ──────────────────────────────────────────────────────────
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.06, 0);
  pelvis.add(torsoPivot);

  // Undershirt
  addMesh(torsoPivot, new THREE.BoxGeometry(0.38, 0.46, 0.26), uniformMat, 0, 0.23, 0);
  // Kevlar vest body
  addMesh(torsoPivot, new THREE.BoxGeometry(0.40, 0.40, 0.30), vestMat, 0, 0.24, 0);
  // Front armor plate
  addMesh(torsoPivot, new THREE.BoxGeometry(0.28, 0.30, 0.04), vestPlate, 0, 0.26, 0.15);
  // Back armor plate
  addMesh(torsoPivot, new THREE.BoxGeometry(0.28, 0.30, 0.04), vestPlate, 0, 0.26, -0.13);
  // Shoulder straps
  addMesh(torsoPivot, new THREE.BoxGeometry(0.10, 0.06, 0.30), vestMat, -0.14, 0.44, 0);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.10, 0.06, 0.30), vestMat, 0.14, 0.44, 0);
  // Radio on left shoulder with tall antenna
  addMesh(torsoPivot, new THREE.BoxGeometry(0.06, 0.14, 0.06), strapMat, -0.16, 0.40, 0.12);
  addMesh(torsoPivot, new THREE.CylinderGeometry(0.010, 0.010, 0.28, 6), strapMat, -0.16, 0.58, 0.12); // whip antenna
  // Chest mag pouches (triple)
  addMesh(torsoPivot, new THREE.BoxGeometry(0.06, 0.12, 0.05), detailMat, -0.06, 0.18, 0.16);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.06, 0.12, 0.05), detailMat, 0.0, 0.18, 0.16);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.06, 0.12, 0.05), detailMat, 0.06, 0.18, 0.16);
  // CT badge on left chest
  addMesh(torsoPivot, new THREE.BoxGeometry(0.06, 0.06, 0.02), patchMat, -0.12, 0.34, 0.16);

  // ── Head ──────────────────────────────────────────────────────────
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.50, 0.02);
  torsoPivot.add(headPivot);

  // Neck
  addMesh(headPivot, new THREE.CylinderGeometry(0.08, 0.10, 0.10, 10), balaclava, 0, 0.03, 0);
  // Head sphere (balaclava)
  addMesh(headPivot, new THREE.SphereGeometry(0.14, 14, 12), balaclava, 0, 0.18, 0);
  // Eye slit
  addMesh(headPivot, new THREE.BoxGeometry(0.13, 0.045, 0.04), skinMat, 0, 0.18, 0.13);
  // Tactical helmet shell
  addMesh(headPivot, new THREE.SphereGeometry(0.17, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.56), helmetMat, 0, 0.20, 0);
  // Helmet brim
  addMesh(headPivot, new THREE.BoxGeometry(0.28, 0.035, 0.10), helmetMat, 0, 0.21, 0.14, 0.15, 0, 0);
  // NVG mount rail on top
  addMesh(headPivot, new THREE.BoxGeometry(0.08, 0.025, 0.16), strapMat, 0, 0.34, 0);
  // Tactical goggles
  addMesh(headPivot, new THREE.BoxGeometry(0.20, 0.06, 0.05), visorMat, 0, 0.20, 0.15);
  // Goggle strap
  addMesh(headPivot, new THREE.BoxGeometry(0.26, 0.025, 0.26), strapMat, 0, 0.20, 0);
  // Ear protection pads
  addMesh(headPivot, new THREE.BoxGeometry(0.05, 0.08, 0.06), helmetMat, -0.16, 0.18, 0);
  addMesh(headPivot, new THREE.BoxGeometry(0.05, 0.08, 0.06), helmetMat, 0.16, 0.18, 0);

  // ── Left Arm ────────────────────────────────────────────────────────
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.26, 0.42, 0.02);
  torsoPivot.add(leftArmPivot);

  // Upper arm & SWAT shoulder patch
  addMesh(leftArmPivot, new THREE.CylinderGeometry(0.065, 0.058, 0.26, 8), uniformMat, 0, -0.12, 0, 0.4, 0, -0.3);
  addMesh(leftArmPivot, new THREE.BoxGeometry(0.02, 0.07, 0.07), patchMat, -0.07, -0.08, 0);
  // Forearm to foregrip
  addMesh(leftArmPivot, new THREE.CylinderGeometry(0.058, 0.050, 0.26, 8), uniformMat, 0.10, -0.24, 0.16, -0.8, 0.5, -0.6);
  // Gloved hand
  addMesh(leftArmPivot, new THREE.BoxGeometry(0.07, 0.07, 0.10), gloveMat, 0.16, -0.24, 0.32, -0.4, 0.5, -0.2);
  // Elbow pad
  addMesh(leftArmPivot, new THREE.BoxGeometry(0.06, 0.06, 0.04), kneePadMat, 0.02, -0.20, -0.02);

  // ── Right Arm ────────────────────────────────────────────────────────
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.26, 0.42, 0.02);
  torsoPivot.add(rightArmPivot);

  // Upper arm
  addMesh(rightArmPivot, new THREE.CylinderGeometry(0.065, 0.058, 0.26, 8), uniformMat, 0, -0.12, 0, 0.35, 0, 0.2);
  // Forearm to trigger
  addMesh(rightArmPivot, new THREE.CylinderGeometry(0.058, 0.050, 0.26, 8), uniformMat, -0.04, -0.22, 0.16, -0.6, -0.3, 0.4);
  // Gloved hand
  addMesh(rightArmPivot, new THREE.BoxGeometry(0.07, 0.07, 0.10), gloveMat, -0.06, -0.24, 0.28, -0.2, -0.2, 0.2);

  // ── Weapon Mount ────────────────────────────────────────────────────
  const weaponMount = new THREE.Group();
  weaponMount.position.set(-0.06, -0.24, 0.28);
  rightArmPivot.add(weaponMount);

  const worldWeapon = createWeaponModel(weaponId, 'world', team);
  worldWeapon.group.rotation.set(0, -Math.PI / 2, Math.PI / 2);
  worldWeapon.group.position.set(0, 0.02, 0.2);
  worldWeapon.group.scale.multiplyScalar(0.88);
  weaponMount.add(worldWeapon.group);

  // ── Left Leg ────────────────────────────────────────────────────────
  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-0.13, -0.04, 0);
  pelvis.add(leftLegPivot);

  addMesh(leftLegPivot, new THREE.CylinderGeometry(0.078, 0.068, 0.38, 8), uniformMat, 0, -0.19, 0);
  // Knee pad
  addMesh(leftLegPivot, new THREE.BoxGeometry(0.10, 0.10, 0.06), kneePadMat, 0, -0.38, 0.06);
  // Shin
  addMesh(leftLegPivot, new THREE.CylinderGeometry(0.068, 0.058, 0.36, 8), uniformMat, 0, -0.54, 0);
  // Combat boot
  addMesh(leftLegPivot, new THREE.BoxGeometry(0.12, 0.16, 0.22), bootMat, 0, -0.76, 0.04);
  // Boot sole
  addMesh(leftLegPivot, new THREE.BoxGeometry(0.13, 0.03, 0.24), strapMat, 0, -0.83, 0.04);

  // ── Right Leg ────────────────────────────────────────────────────────
  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(0.13, -0.04, 0);
  pelvis.add(rightLegPivot);

  addMesh(rightLegPivot, new THREE.CylinderGeometry(0.078, 0.068, 0.38, 8), uniformMat, 0, -0.19, 0);
  addMesh(rightLegPivot, new THREE.BoxGeometry(0.10, 0.10, 0.06), kneePadMat, 0, -0.38, 0.06);
  addMesh(rightLegPivot, new THREE.CylinderGeometry(0.068, 0.058, 0.36, 8), uniformMat, 0, -0.54, 0);
  addMesh(rightLegPivot, new THREE.BoxGeometry(0.12, 0.16, 0.22), bootMat, 0, -0.76, 0.04);
  addMesh(rightLegPivot, new THREE.BoxGeometry(0.13, 0.03, 0.24), strapMat, 0, -0.83, 0.04);

  return {
    rigGroup,
    rig: { pelvis, torso: torsoPivot, head: headPivot, leftArm: leftArmPivot, rightArm: rightArmPivot, leftLeg: leftLegPivot, rightLeg: rightLegPivot },
    weaponMount,
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// T OPERATOR — Tan/olive combat insurgent with chest rig, shemagh, beret
// ══════════════════════════════════════════════════════════════════════════════
function buildTOperatorRig(
  pal: ReturnType<typeof getTeamVisualPalette>,
  weaponId: string,
  team: Team,
): { rigGroup: THREE.Group; rig: ProceduralRig; weaponMount: THREE.Group } {
  const uniformMat = new THREE.MeshStandardMaterial({ color: 0x6a5030, roughness: 0.82 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x4a3020, roughness: 0.68, metalness: 0.08 });
  const chestRig = new THREE.MeshStandardMaterial({ color: 0x5a4028, roughness: 0.70, metalness: 0.06 });
  const detailMat = new THREE.MeshStandardMaterial({ color: 0x4e2818, roughness: 0.75 });
  const headwrapMat = new THREE.MeshStandardMaterial({ color: 0x8a7a60, roughness: 0.80 }); // shemagh
  const beretMat = new THREE.MeshStandardMaterial({ color: 0x3c2010, roughness: 0.72 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc8a88a, roughness: 0.90 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x6a4a2a, roughness: 0.82 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x3a2a18, roughness: 0.85 });
  const strapMat = new THREE.MeshStandardMaterial({ color: 0x3a2818, roughness: 0.78 });
  const bandanaMat = new THREE.MeshStandardMaterial({ color: 0x8a3020, roughness: 0.75 });
  const kneePadMat = new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 0.72 });

  const rigGroup = new THREE.Group();
  rigGroup.name = 'T_OperatorRig';

  // ── Pelvis ──────────────────────────────────────────────────────────
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.88, 0);
  rigGroup.add(pelvis);

  addMesh(pelvis, new THREE.BoxGeometry(0.40, 0.14, 0.28), vestMat, 0, 0.02, 0);
  addMesh(pelvis, new THREE.BoxGeometry(0.42, 0.04, 0.30), strapMat, 0, 0.06, 0);
  // Ammo pouches on belt
  addMesh(pelvis, new THREE.BoxGeometry(0.10, 0.12, 0.08), detailMat, 0.20, -0.02, 0.08);
  addMesh(pelvis, new THREE.BoxGeometry(0.10, 0.12, 0.08), detailMat, -0.20, -0.02, 0.08);
  // Grenade holder
  addMesh(pelvis, new THREE.CylinderGeometry(0.03, 0.03, 0.10, 8), detailMat, -0.22, -0.02, -0.06);

  // ── Torso ──────────────────────────────────────────────────────────
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.06, 0);
  pelvis.add(torsoPivot);

  // T-shirt undershirt  
  addMesh(torsoPivot, new THREE.BoxGeometry(0.38, 0.46, 0.26), uniformMat, 0, 0.23, 0);
  // Chest rig / plate carrier (lighter than CT's Kevlar)
  addMesh(torsoPivot, new THREE.BoxGeometry(0.36, 0.34, 0.06), chestRig, 0, 0.26, 0.13);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.36, 0.30, 0.04), chestRig, 0, 0.26, -0.12);
  // Cross straps
  addMesh(torsoPivot, new THREE.BoxGeometry(0.06, 0.40, 0.24), strapMat, -0.10, 0.28, 0);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.06, 0.40, 0.24), strapMat, 0.10, 0.28, 0);
  // Combat knife in chest sheath
  addMesh(torsoPivot, new THREE.BoxGeometry(0.04, 0.18, 0.04), detailMat, -0.14, 0.26, 0.16, 0, 0, 0.4);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.03, 0.08, 0.03), strapMat, -0.10, 0.35, 0.17, 0, 0, 0.4); // handle
  // AK mag pouches on chest
  addMesh(torsoPivot, new THREE.BoxGeometry(0.06, 0.14, 0.06), detailMat, -0.06, 0.16, 0.16);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.06, 0.14, 0.06), detailMat, 0.02, 0.16, 0.16);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.06, 0.14, 0.06), detailMat, 0.10, 0.16, 0.16);
  // T insignia patch
  addMesh(torsoPivot, new THREE.BoxGeometry(0.06, 0.06, 0.02), bandanaMat, 0.14, 0.36, 0.14);

  // ── Head ──────────────────────────────────────────────────────────
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.50, 0.02);
  torsoPivot.add(headPivot);

  // Neck
  addMesh(headPivot, new THREE.CylinderGeometry(0.08, 0.10, 0.10, 10), skinMat, 0, 0.03, 0);
  // Head (no balaclava, exposed skin with shemagh wrap)
  addMesh(headPivot, new THREE.SphereGeometry(0.14, 14, 12), skinMat, 0, 0.18, 0);
  // Shemagh/headwrap around lower face & neck
  addMesh(headPivot, new THREE.BoxGeometry(0.22, 0.08, 0.18), headwrapMat, 0, 0.10, 0);
  addMesh(headPivot, new THREE.BoxGeometry(0.16, 0.06, 0.06), headwrapMat, 0, 0.12, 0.11);
  // Eyes (dark skin shadow around eyes area)
  addMesh(headPivot, new THREE.BoxGeometry(0.12, 0.04, 0.04), skinMat, 0, 0.20, 0.12);
  // Tactical sunglasses / dust goggles
  addMesh(headPivot, new THREE.BoxGeometry(0.18, 0.045, 0.04), new THREE.MeshStandardMaterial({ color: 0x12141a, roughness: 0.15, metalness: 0.85 }), 0, 0.20, 0.14);
  // Beret / boonie hat
  addMesh(headPivot, new THREE.CylinderGeometry(0.17, 0.15, 0.08, 12), beretMat, 0, 0.28, 0);
  addMesh(headPivot, new THREE.CylinderGeometry(0.19, 0.18, 0.03, 12), beretMat, 0, 0.24, 0); // brim
  // Red bandana tied on head side
  addMesh(headPivot, new THREE.BoxGeometry(0.04, 0.06, 0.04), bandanaMat, 0.15, 0.22, 0.04);

  // ── Left Arm ────────────────────────────────────────────────────────
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.26, 0.42, 0.02);
  torsoPivot.add(leftArmPivot);

  addMesh(leftArmPivot, new THREE.CylinderGeometry(0.065, 0.058, 0.26, 8), uniformMat, 0, -0.12, 0, 0.4, 0, -0.3);
  // Rolled-up sleeve look (forearm partially exposed)
  addMesh(leftArmPivot, new THREE.CylinderGeometry(0.055, 0.048, 0.26, 8), skinMat, 0.10, -0.24, 0.16, -0.8, 0.5, -0.6);
  // Tactical watch on wrist
  addMesh(leftArmPivot, new THREE.CylinderGeometry(0.058, 0.058, 0.03, 8), strapMat, 0.14, -0.24, 0.28);
  addMesh(leftArmPivot, new THREE.BoxGeometry(0.07, 0.07, 0.10), gloveMat, 0.16, -0.24, 0.32, -0.4, 0.5, -0.2);

  // ── Right Arm ────────────────────────────────────────────────────────
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.26, 0.42, 0.02);
  torsoPivot.add(rightArmPivot);

  addMesh(rightArmPivot, new THREE.CylinderGeometry(0.065, 0.058, 0.26, 8), uniformMat, 0, -0.12, 0, 0.35, 0, 0.2);
  // Insurgent arm bandana wrap
  addMesh(rightArmPivot, new THREE.CylinderGeometry(0.070, 0.065, 0.06, 8), bandanaMat, 0, -0.14, 0, 0.35, 0, 0.2);
  addMesh(rightArmPivot, new THREE.CylinderGeometry(0.055, 0.048, 0.26, 8), skinMat, -0.04, -0.22, 0.16, -0.6, -0.3, 0.4);
  addMesh(rightArmPivot, new THREE.BoxGeometry(0.07, 0.07, 0.10), gloveMat, -0.06, -0.24, 0.28, -0.2, -0.2, 0.2);

  // ── Weapon Mount ────────────────────────────────────────────────────
  const weaponMount = new THREE.Group();
  weaponMount.position.set(-0.06, -0.24, 0.28);
  rightArmPivot.add(weaponMount);

  const worldWeapon = createWeaponModel(weaponId, 'world', team);
  worldWeapon.group.rotation.set(0, -Math.PI / 2, Math.PI / 2);
  worldWeapon.group.position.set(0, 0.02, 0.2);
  worldWeapon.group.scale.multiplyScalar(0.88);
  weaponMount.add(worldWeapon.group);

  // ── Left Leg ────────────────────────────────────────────────────────
  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-0.13, -0.04, 0);
  pelvis.add(leftLegPivot);

  // Cargo pants style
  addMesh(leftLegPivot, new THREE.CylinderGeometry(0.080, 0.070, 0.38, 8), uniformMat, 0, -0.19, 0);
  // Cargo pocket
  addMesh(leftLegPivot, new THREE.BoxGeometry(0.04, 0.10, 0.08), detailMat, -0.07, -0.28, 0);
  addMesh(leftLegPivot, new THREE.BoxGeometry(0.10, 0.08, 0.05), kneePadMat, 0, -0.38, 0.06);
  addMesh(leftLegPivot, new THREE.CylinderGeometry(0.068, 0.058, 0.36, 8), uniformMat, 0, -0.54, 0);
  // Desert combat boot
  addMesh(leftLegPivot, new THREE.BoxGeometry(0.12, 0.15, 0.22), bootMat, 0, -0.75, 0.04);
  addMesh(leftLegPivot, new THREE.BoxGeometry(0.13, 0.03, 0.24), strapMat, 0, -0.82, 0.04);

  // ── Right Leg ────────────────────────────────────────────────────────
  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(0.13, -0.04, 0);
  pelvis.add(rightLegPivot);

  addMesh(rightLegPivot, new THREE.CylinderGeometry(0.080, 0.070, 0.38, 8), uniformMat, 0, -0.19, 0);
  addMesh(rightLegPivot, new THREE.BoxGeometry(0.04, 0.10, 0.08), detailMat, 0.07, -0.28, 0);
  addMesh(rightLegPivot, new THREE.BoxGeometry(0.10, 0.08, 0.05), kneePadMat, 0, -0.38, 0.06);
  addMesh(rightLegPivot, new THREE.CylinderGeometry(0.068, 0.058, 0.36, 8), uniformMat, 0, -0.54, 0);
  addMesh(rightLegPivot, new THREE.BoxGeometry(0.12, 0.15, 0.22), bootMat, 0, -0.75, 0.04);
  addMesh(rightLegPivot, new THREE.BoxGeometry(0.13, 0.03, 0.24), strapMat, 0, -0.82, 0.04);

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
