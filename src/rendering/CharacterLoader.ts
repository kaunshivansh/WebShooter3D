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
  leftElbow?: THREE.Group;
  rightElbow?: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftKnee?: THREE.Group;
  rightKnee?: THREE.Group;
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

// ── Shared Sculpted Anatomical Geometries (cached across all 10 operators!) ───
let _geoCache: {
  torso: THREE.LatheGeometry;
  pelvis: THREE.LatheGeometry;
  thigh: THREE.LatheGeometry;
  shin: THREE.LatheGeometry;
  upperArm: THREE.LatheGeometry;
  foreArm: THREE.LatheGeometry;
  neck: THREE.LatheGeometry;
  headSkull: THREE.LatheGeometry;
} | null = null;

function getAnatomyGeos() {
  if (_geoCache) return _geoCache;

  // Athletic human torso profile (waist -> obliques -> lats/ribcage -> broad pecs/shoulders)
  const torsoPts = [
    new THREE.Vector2(0.01, 0.00),
    new THREE.Vector2(0.145, 0.02),
    new THREE.Vector2(0.152, 0.11),
    new THREE.Vector2(0.168, 0.21),
    new THREE.Vector2(0.198, 0.33),
    new THREE.Vector2(0.205, 0.42),
    new THREE.Vector2(0.145, 0.49),
    new THREE.Vector2(0.075, 0.51),
  ];
  const torso = new THREE.LatheGeometry(torsoPts, 14);
  torso.scale(1.12, 1.0, 0.68);
  torso.computeVertexNormals();

  // Natural hips / pelvis taper
  const pelvisPts = [
    new THREE.Vector2(0.01, -0.09),
    new THREE.Vector2(0.148, -0.07),
    new THREE.Vector2(0.172, 0.00),
    new THREE.Vector2(0.158, 0.08),
    new THREE.Vector2(0.01, 0.09),
  ];
  const pelvis = new THREE.LatheGeometry(pelvisPts, 14);
  pelvis.scale(1.14, 1.0, 0.72);
  pelvis.computeVertexNormals();

  // Tapered muscular thigh (hip -> quad -> knee)
  const thighPts = [
    new THREE.Vector2(0.056, -0.37),
    new THREE.Vector2(0.068, -0.25),
    new THREE.Vector2(0.082, -0.10),
    new THREE.Vector2(0.080, 0.00),
    new THREE.Vector2(0.01, 0.03),
  ];
  const thigh = new THREE.LatheGeometry(thighPts, 12);
  thigh.computeVertexNormals();

  // Sculpted shin/calf (knee -> calf swell -> ankle)
  const shinPts = [
    new THREE.Vector2(0.044, -0.37),
    new THREE.Vector2(0.052, -0.26),
    new THREE.Vector2(0.066, -0.13),
    new THREE.Vector2(0.058, -0.02),
    new THREE.Vector2(0.048, 0.01),
  ];
  const shin = new THREE.LatheGeometry(shinPts, 12);
  shin.computeVertexNormals();

  // Upper arm (shoulder deltoid -> bicep -> elbow)
  const upperArmPts = [
    new THREE.Vector2(0.042, -0.27),
    new THREE.Vector2(0.054, -0.15),
    new THREE.Vector2(0.062, -0.05),
    new THREE.Vector2(0.052, 0.02),
    new THREE.Vector2(0.01, 0.04),
  ];
  const upperArm = new THREE.LatheGeometry(upperArmPts, 10);
  upperArm.computeVertexNormals();

  // Forearm (elbow -> brachioradialis -> slender wrist)
  const foreArmPts = [
    new THREE.Vector2(0.030, -0.24),
    new THREE.Vector2(0.038, -0.15),
    new THREE.Vector2(0.048, -0.04),
    new THREE.Vector2(0.040, 0.01),
  ];
  const foreArm = new THREE.LatheGeometry(foreArmPts, 10);
  foreArm.computeVertexNormals();

  // Slight neck flare
  const neckPts = [
    new THREE.Vector2(0.088, 0.00),
    new THREE.Vector2(0.068, 0.04),
    new THREE.Vector2(0.064, 0.11),
  ];
  const neck = new THREE.LatheGeometry(neckPts, 12);
  neck.computeVertexNormals();

  // Realistic ovoid human head (chin/jawline -> cheekbones -> brow -> cranium)
  const headPts = [
    new THREE.Vector2(0.005, 0.055),
    new THREE.Vector2(0.052, 0.068),
    new THREE.Vector2(0.092, 0.115),
    new THREE.Vector2(0.112, 0.175),
    new THREE.Vector2(0.116, 0.235),
    new THREE.Vector2(0.104, 0.285),
    new THREE.Vector2(0.072, 0.320),
    new THREE.Vector2(0.005, 0.332),
  ];
  const headSkull = new THREE.LatheGeometry(headPts, 16);
  headSkull.scale(0.96, 1.0, 1.12);
  headSkull.computeVertexNormals();

  _geoCache = { torso, pelvis, thigh, shin, upperArm, foreArm, neck, headSkull };
  return _geoCache;
}

// Sculpted human face details (brow, nose bridge, ears, eyes, jaw)
function addHumanFace(
  headPivot: THREE.Group,
  skinMat: THREE.Material,
  darkMat: THREE.Material,
  browColor: number,
  showMouthArea: boolean,
) {
  const browMat = new THREE.MeshStandardMaterial({ color: browColor, roughness: 0.85 });
  const scleraMat = new THREE.MeshStandardMaterial({ color: 0xf0ece6, roughness: 0.25 });
  const irisMat = new THREE.MeshStandardMaterial({ color: 0x263848, roughness: 0.18 });
  const lipMat = new THREE.MeshStandardMaterial({ color: 0x9c6d5c, roughness: 0.7 });

  // Sculpted ears
  addMesh(headPivot, new THREE.SphereGeometry(0.028, 8, 8), skinMat, -0.106, 0.185, -0.005).scale.set(0.42, 1.15, 0.75);
  addMesh(headPivot, new THREE.SphereGeometry(0.028, 8, 8), skinMat, 0.106, 0.185, -0.005).scale.set(0.42, 1.15, 0.75);
  // Subtle jaw/chin ridge
  addMesh(headPivot, new THREE.SphereGeometry(0.056, 10, 8), skinMat, 0, 0.105, 0.068).scale.set(1.05, 0.78, 0.92);
  // Nose bridge & tip
  addMesh(headPivot, new THREE.BoxGeometry(0.026, 0.052, 0.042), skinMat, 0, 0.175, 0.125, -0.22, 0, 0);
  addMesh(headPivot, new THREE.SphereGeometry(0.017, 8, 8), skinMat, 0, 0.155, 0.142);
  // Brow ridge & eyebrows
  addMesh(headPivot, new THREE.BoxGeometry(0.044, 0.012, 0.016), browMat, -0.036, 0.222, 0.124, 0, -0.12, -0.06);
  addMesh(headPivot, new THREE.BoxGeometry(0.044, 0.012, 0.016), browMat, 0.036, 0.222, 0.124, 0, 0.12, 0.06);
  // Expressive recessed eyes
  for (const sx of [-0.036, 0.036]) {
    addMesh(headPivot, new THREE.SphereGeometry(0.015, 8, 8), scleraMat, sx, 0.200, 0.118).scale.set(1.0, 0.68, 0.6);
    addMesh(headPivot, new THREE.SphereGeometry(0.008, 6, 6), irisMat, sx, 0.200, 0.125);
  }
  // Subtle mouth & stubble when uncovered
  if (showMouthArea) {
    addMesh(headPivot, new THREE.BoxGeometry(0.048, 0.011, 0.016), lipMat, 0, 0.124, 0.126);
    addMesh(headPivot, new THREE.SphereGeometry(0.072, 10, 8), darkMat, 0, 0.105, 0.064).scale.set(1.0, 0.52, 0.85);
  }
}

// Articulated gloved hand with distinct fingers + thumb
function addSculptedHand(parent: THREE.Group, gloveMat: THREE.Material, skinMat: THREE.Material, y: number, side: -1 | 1) {
  const hand = new THREE.Group();
  hand.position.set(0, y, 0);
  parent.add(hand);
  // Palm
  addMesh(hand, new THREE.BoxGeometry(0.056, 0.072, 0.034), gloveMat, 0, -0.032, 0.005);
  // 4 curved fingers
  for (let i = 0; i < 4; i++) {
    const fx = -0.020 + i * 0.0135;
    addMesh(hand, new THREE.CapsuleGeometry(0.0065, 0.028, 3, 6), i < 2 ? gloveMat : skinMat, fx, -0.072, 0.016, 0.55, 0, 0);
  }
  // Opposing thumb
  addMesh(hand, new THREE.CapsuleGeometry(0.0075, 0.026, 3, 6), gloveMat, -side * 0.030, -0.042, 0.020, 0.45, side * 0.45, -side * 0.55);
  return hand;
}

// ── Shared 2-joint Leg Builder (Thigh + Knee Pivot + Shin + Combat Boot) ──────
function buildArticulatedLeg(
  pelvis: THREE.Group,
  side: -1 | 1,
  geos: ReturnType<typeof getAnatomyGeos>,
  uniformMat: THREE.Material,
  kneePadMat: THREE.Material,
  bootMat: THREE.Material,
  strapMat: THREE.Material,
  detailMat: THREE.Material,
  withCargoPocket: boolean,
): { leg: THREE.Group; knee: THREE.Group } {
  const leg = new THREE.Group();
  leg.position.set(side * 0.118, -0.05, 0);
  pelvis.add(leg);

  // Muscular thigh
  addMesh(leg, geos.thigh, uniformMat, 0, 0, 0);
  // Tactical thigh retention strap
  addMesh(leg, new THREE.CylinderGeometry(0.080, 0.078, 0.036, 12), strapMat, 0, -0.14, 0);
  if (withCargoPocket) {
    addMesh(leg, new THREE.BoxGeometry(0.038, 0.125, 0.092), detailMat, side * 0.074, -0.22, 0);
  }

  // Knee pivot for realistic stride bending!
  const knee = new THREE.Group();
  knee.position.set(0, -0.37, 0);
  leg.add(knee);

  // Molded hard-shell articulated knee pad
  addMesh(knee, new THREE.SphereGeometry(0.062, 10, 8), kneePadMat, 0, 0.0, 0.036).scale.set(0.95, 1.08, 0.72);
  // Sculpted calf/shin
  addMesh(knee, geos.shin, uniformMat, 0, 0, 0);
  // High-ankle tactical combat boot with rounded toe box, heel, laces & lugged sole
  addMesh(knee, new THREE.CylinderGeometry(0.050, 0.054, 0.11, 10), bootMat, 0, -0.34, 0);
  addMesh(knee, new THREE.BoxGeometry(0.104, 0.085, 0.185), bootMat, 0, -0.415, 0.044);
  addMesh(knee, new THREE.SphereGeometry(0.052, 10, 8), bootMat, 0, -0.425, 0.128).scale.set(1.0, 0.62, 1.05);
  addMesh(knee, new THREE.BoxGeometry(0.114, 0.028, 0.245), strapMat, 0, -0.460, 0.048);

  return { leg, knee };
}

// ══════════════════════════════════════════════════════════════════════════════
// CT OPERATOR — Anatomical SWAT operator with sculpted face, FAST helmet,
// comms headset, boom mic, ceramic plate carrier, 2-joint limbs & SSS skin
// ══════════════════════════════════════════════════════════════════════════════
function buildCTOperatorRig(
  _pal: ReturnType<typeof getTeamVisualPalette>,
  weaponId: string,
  team: Team,
): { rigGroup: THREE.Group; rig: ProceduralRig; weaponMount: THREE.Group } {
  const geos = getAnatomyGeos();
  const rimCol = 0x5cc4ff;
  const uniformMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x2d4864, roughness: 0.80, metalness: 0.04 }), 'fabric', 2, 2, 0.85, 0.72),
    { fresnel: { color: rimCol, intensity: 0.36, power: 3.0 }, cacheKey: 'ct_uniform' },
  );
  const vestMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x1a2a3a, roughness: 0.58, metalness: 0.16 }), 'fabric', 2, 2, 0.9, 0.8),
    { fresnel: { color: rimCol, intensity: 0.32, power: 3.2 }, cacheKey: 'ct_vest' },
  );
  const vestPlate = applyProceduralPBR(
    new THREE.MeshStandardMaterial({ color: 0x22303e, roughness: 0.46, metalness: 0.30 }),
    'metal', 1, 1, 0.55, 0.7,
  );
  const detailMat = applyProceduralPBR(
    new THREE.MeshStandardMaterial({ color: 0x293d50, roughness: 0.68, metalness: 0.08 }),
    'fabric', 2, 2, 0.7, 0.65,
  );
  const helmetMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x1b2735, roughness: 0.42, metalness: 0.30 }), 'metal', 2, 2, 0.35, 0.58),
    { fresnel: { color: 0x8ad4ff, intensity: 0.52, power: 2.7 }, cacheKey: 'ct_helmet' },
  );
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x164a72, emissive: 0x0b72b8, emissiveIntensity: 0.75, roughness: 0.08, metalness: 0.90,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x45c8ff, emissive: 0x1eaaff, emissiveIntensity: 1.9, roughness: 0.15, toneMapped: false,
  });
  const skinMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0xd9bfa4, roughness: 0.56 }), 'skin', 1, 1, 0.35, 0.28),
    { sss: { color: 0xff7048, strength: 0.70, power: 2.4, distortion: 0.30 }, fresnel: { color: rimCol, intensity: 0.22, power: 3.3 }, cacheKey: 'ct_skin' },
  );
  const gloveMat = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x223242, roughness: 0.72, metalness: 0.12 }), 'leather', 1, 1, 0.7, 0.65);
  const bootMat = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.76, metalness: 0.12 }), 'leather', 1, 1, 0.75, 0.7);
  const balaclava = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x161a22, roughness: 0.88 }), 'fabric', 2, 2, 0.75, 0.75);
  const patchMat = new THREE.MeshStandardMaterial({ color: 0x4da2dc, emissive: 0x1c5480, emissiveIntensity: 0.3, roughness: 0.55 });
  const strapMat = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x162028, roughness: 0.70, metalness: 0.12 }), 'leather', 1, 1, 0.6, 0.6);
  const kneePadMat = new THREE.MeshStandardMaterial({ color: 0x222c34, roughness: 0.42, metalness: 0.38 });

  const rigGroup = new THREE.Group();
  rigGroup.name = 'CT_OperatorRig';
  rigGroup.rotation.y = Math.PI; // align forward to -Z

  // ── Pelvis ──────────────────────────────────────────────────────────
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.89, 0);
  rigGroup.add(pelvis);

  addMesh(pelvis, geos.pelvis, uniformMat, 0, 0, 0);
  addMesh(pelvis, new THREE.CylinderGeometry(0.185, 0.185, 0.052, 14), strapMat, 0, 0.062, 0).scale.set(1.12, 1.0, 0.76);
  addMesh(pelvis, new THREE.BoxGeometry(0.08, 0.06, 0.036), kneePadMat, 0, 0.062, 0.145);
  addMesh(pelvis, new THREE.BoxGeometry(0.082, 0.105, 0.105), detailMat, 0.21, -0.01, 0.04);
  addMesh(pelvis, new THREE.BoxGeometry(0.082, 0.105, 0.105), detailMat, -0.21, -0.01, 0.04);
  addMesh(pelvis, new THREE.BoxGeometry(0.12, 0.10, 0.07), detailMat, 0, 0.0, -0.145);
  // Drop-leg holster & sidearm
  addMesh(pelvis, new THREE.BoxGeometry(0.06, 0.17, 0.082), strapMat, 0.22, -0.13, 0.02);
  addMesh(pelvis, new THREE.BoxGeometry(0.036, 0.085, 0.048), kneePadMat, 0.22, -0.04, 0.03, 0, 0, 0.18);

  // ── Torso ──────────────────────────────────────────────────────────
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.06, 0);
  pelvis.add(torsoPivot);

  addMesh(torsoPivot, geos.torso, uniformMat, 0, 0, 0);
  // Tailored plate carrier armor hugging chest & back
  addMesh(torsoPivot, new THREE.BoxGeometry(0.35, 0.36, 0.26), vestMat, 0, 0.255, 0);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.26, 0.29, 0.042), vestPlate, 0, 0.275, 0.138);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.26, 0.29, 0.042), vestPlate, 0, 0.275, -0.132);
  // Tactical hydration pack & radio
  addMesh(torsoPivot, new THREE.BoxGeometry(0.24, 0.30, 0.11), detailMat, 0, 0.26, -0.195);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.056, 0.13, 0.056), strapMat, -0.16, 0.41, 0.115);
  addMesh(torsoPivot, new THREE.CylinderGeometry(0.007, 0.010, 0.30, 8), strapMat, -0.16, 0.59, 0.115);
  addMesh(torsoPivot, new THREE.SphereGeometry(0.016, 8, 8), beaconMat, -0.16, 0.47, -0.155);
  // Collar & shoulder straps
  addMesh(torsoPivot, new THREE.TorusGeometry(0.095, 0.028, 8, 14), vestMat, 0, 0.485, 0, Math.PI / 2, 0, 0);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.095, 0.048, 0.28), vestMat, -0.145, 0.455, 0);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.095, 0.048, 0.28), vestMat, 0.145, 0.455, 0);
  // Triple magazine pouches
  for (const px of [-0.072, 0.0, 0.072]) {
    addMesh(torsoPivot, new THREE.BoxGeometry(0.058, 0.12, 0.052), detailMat, px, 0.175, 0.162);
    addMesh(torsoPivot, new THREE.BoxGeometry(0.062, 0.028, 0.058), strapMat, px, 0.225, 0.165);
  }
  addMesh(torsoPivot, new THREE.BoxGeometry(0.062, 0.062, 0.018), patchMat, -0.118, 0.345, 0.162);

  // ── Head (Sculpted human skull, eyes/brow, balaclava mask, FAST helmet, headset) ──
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.495, 0.012);
  torsoPivot.add(headPivot);

  addMesh(headPivot, geos.neck, skinMat, 0, 0.0, 0);
  addMesh(headPivot, geos.headSkull, skinMat, 0, 0.02, 0);
  addHumanFace(headPivot, skinMat, balaclava, 0x2a2420, false);
  // Lower balaclava gaiter covering mouth/chin seamlessly
  addMesh(headPivot, new THREE.SphereGeometry(0.118, 14, 10, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.58), balaclava, 0, 0.185, 0.01).scale.set(0.98, 1.0, 1.08);
  // High-cut ballistic FAST helmet + NVG mount + chin strap + strobe beacon
  addMesh(headPivot, new THREE.SphereGeometry(0.155, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), helmetMat, 0, 0.22, -0.008).scale.set(0.96, 1.02, 1.09);
  addMesh(headPivot, new THREE.BoxGeometry(0.24, 0.024, 0.08), helmetMat, 0, 0.242, 0.132, 0.16, 0, 0);
  addMesh(headPivot, new THREE.BoxGeometry(0.068, 0.048, 0.032), kneePadMat, 0, 0.292, 0.148, 0.22, 0, 0);
  addMesh(headPivot, new THREE.BoxGeometry(0.032, 0.018, 0.032), beaconMat, 0, 0.375, -0.055);
  // Curved tactical goggles over brow (tinted cyan reflection, shows eyes underneath or sleek lens)
  addMesh(headPivot, new THREE.BoxGeometry(0.19, 0.052, 0.040), strapMat, 0, 0.250, 0.132);
  addMesh(headPivot, new THREE.BoxGeometry(0.172, 0.038, 0.020), visorMat, 0, 0.250, 0.150);
  // Comms ear-pro cups & boom mic
  addMesh(headPivot, new THREE.CylinderGeometry(0.044, 0.044, 0.044, 12), kneePadMat, -0.142, 0.192, 0, 0, 0, Math.PI / 2);
  addMesh(headPivot, new THREE.CylinderGeometry(0.044, 0.044, 0.044, 12), kneePadMat, 0.142, 0.192, 0, 0, 0, Math.PI / 2);
  addMesh(headPivot, new THREE.CylinderGeometry(0.005, 0.005, 0.135, 6), strapMat, -0.09, 0.142, 0.115, 0.22, 0.5, 1.35);

  // ── 2-Joint Articulated Arms (Shoulder -> Upper Arm -> Elbow -> Forearm -> Sculpted Hand) ──
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.245, 0.425, 0.005);
  torsoPivot.add(leftArmPivot);
  addMesh(leftArmPivot, new THREE.SphereGeometry(0.068, 12, 10), uniformMat, 0.012, 0, 0);
  addMesh(leftArmPivot, geos.upperArm, uniformMat, 0, 0, 0);
  addMesh(leftArmPivot, new THREE.BoxGeometry(0.018, 0.070, 0.070), patchMat, -0.062, -0.09, 0);

  const leftElbow = new THREE.Group();
  leftElbow.position.set(0, -0.265, 0);
  leftArmPivot.add(leftElbow);
  addMesh(leftElbow, new THREE.SphereGeometry(0.044, 10, 8), kneePadMat, 0, 0, -0.01);
  addMesh(leftElbow, geos.foreArm, uniformMat, 0, 0, 0);
  addSculptedHand(leftElbow, gloveMat, skinMat, -0.235, -1);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.245, 0.425, 0.005);
  torsoPivot.add(rightArmPivot);
  addMesh(rightArmPivot, new THREE.SphereGeometry(0.068, 12, 10), uniformMat, -0.012, 0, 0);
  addMesh(rightArmPivot, geos.upperArm, uniformMat, 0, 0, 0);

  const rightElbow = new THREE.Group();
  rightElbow.position.set(0, -0.265, 0);
  rightArmPivot.add(rightElbow);
  addMesh(rightElbow, new THREE.SphereGeometry(0.044, 10, 8), kneePadMat, 0, 0, -0.01);
  addMesh(rightElbow, geos.foreArm, uniformMat, 0, 0, 0);
  addSculptedHand(rightElbow, gloveMat, skinMat, -0.235, 1);

  // Weapon mount tucked directly into right palm grip (pointing straight forward)
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0.0, -0.24, 0.02);
  rightElbow.add(weaponMount);

  const worldWeapon = createWeaponModel(weaponId, 'world', team);
  worldWeapon.group.rotation.set(-Math.PI / 2 + 0.12, Math.PI, 0);
  worldWeapon.group.position.set(0.08, 0.05, 0.02);
  worldWeapon.group.scale.multiplyScalar(0.95);
  weaponMount.add(worldWeapon.group);

  // ── 2-Joint Articulated Legs ────────────────────────────────────────
  const leftL = buildArticulatedLeg(pelvis, -1, geos, uniformMat, kneePadMat, bootMat, strapMat, detailMat, false);
  const rightL = buildArticulatedLeg(pelvis, 1, geos, uniformMat, kneePadMat, bootMat, strapMat, detailMat, false);

  return {
    rigGroup,
    rig: {
      pelvis,
      torso: torsoPivot,
      head: headPivot,
      leftArm: leftArmPivot,
      rightArm: rightArmPivot,
      leftElbow,
      rightElbow,
      leftLeg: leftL.leg,
      rightLeg: rightL.leg,
      leftKnee: leftL.knee,
      rightKnee: rightL.knee,
    },
    weaponMount,
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// T OPERATOR — Anatomical desert insurgent with sculpted human face, eyes,
// brow, shemagh wrap, sunglasses, beret, rolled sleeves & 2-joint limbs
// ══════════════════════════════════════════════════════════════════════════════
function buildTOperatorRig(
  _pal: ReturnType<typeof getTeamVisualPalette>,
  weaponId: string,
  team: Team,
): { rigGroup: THREE.Group; rig: ProceduralRig; weaponMount: THREE.Group } {
  const geos = getAnatomyGeos();
  const rimCol = 0xff9852;
  const uniformMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x735634, roughness: 0.82, metalness: 0.03 }), 'fabric', 2, 2, 0.85, 0.72),
    { fresnel: { color: rimCol, intensity: 0.36, power: 3.0 }, cacheKey: 't_uniform' },
  );
  const chestRig = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x5c422a, roughness: 0.72, metalness: 0.06 }), 'fabric', 2, 2, 0.85, 0.75);
  const detailMat = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x4d2a18, roughness: 0.76 }), 'leather', 1, 1, 0.7, 0.65);
  const headwrapMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x9e8b6c, roughness: 0.84 }), 'sandbag', 2, 2, 0.85, 0.7),
    { fresnel: { color: 0xffc688, intensity: 0.28, power: 3.1 }, cacheKey: 't_shemagh' },
  );
  const beretMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x422212, roughness: 0.74 }), 'fabric', 2, 2, 0.6, 0.65),
    { fresnel: { color: rimCol, intensity: 0.44, power: 2.8 }, cacheKey: 't_beret' },
  );
  const skinMat = applySurfaceShaderEnhancements(
    applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0xc9a484, roughness: 0.56 }), 'skin', 1, 1, 0.35, 0.28),
    { sss: { color: 0xff6b3e, strength: 0.74, power: 2.3, distortion: 0.32 }, fresnel: { color: rimCol, intensity: 0.24, power: 3.3 }, cacheKey: 't_skin' },
  );
  const stubbleMat = new THREE.MeshStandardMaterial({ color: 0x3a2a20, roughness: 0.92 });
  const gloveMat = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x6a4a2a, roughness: 0.78 }), 'leather', 1, 1, 0.7, 0.65);
  const bootMat = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x3b2a18, roughness: 0.82 }), 'leather', 1, 1, 0.75, 0.7);
  const strapMat = applyProceduralPBR(new THREE.MeshStandardMaterial({ color: 0x362416, roughness: 0.74 }), 'leather', 1, 1, 0.6, 0.6);
  const bandanaMat = new THREE.MeshStandardMaterial({ color: 0xa43422, emissive: 0x4c1208, emissiveIntensity: 0.30, roughness: 0.72 });
  const shadesMat = new THREE.MeshStandardMaterial({ color: 0x161a20, emissive: 0x4a240e, emissiveIntensity: 0.45, roughness: 0.08, metalness: 0.92 });
  const kneePadMat = new THREE.MeshStandardMaterial({ color: 0x4c3c2a, roughness: 0.52, metalness: 0.25 });

  const rigGroup = new THREE.Group();
  rigGroup.name = 'T_OperatorRig';
  rigGroup.rotation.y = Math.PI; // align forward to -Z

  // ── Pelvis ──────────────────────────────────────────────────────────
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.89, 0);
  rigGroup.add(pelvis);

  addMesh(pelvis, geos.pelvis, uniformMat, 0, 0, 0);
  addMesh(pelvis, new THREE.CylinderGeometry(0.185, 0.185, 0.048, 14), strapMat, 0, 0.062, 0).scale.set(1.12, 1.0, 0.76);
  addMesh(pelvis, new THREE.BoxGeometry(0.095, 0.115, 0.082), detailMat, 0.205, -0.01, 0.06);
  addMesh(pelvis, new THREE.BoxGeometry(0.095, 0.115, 0.082), detailMat, -0.205, -0.01, 0.06);
  addMesh(pelvis, new THREE.CylinderGeometry(0.030, 0.030, 0.095, 10), kneePadMat, -0.215, -0.02, -0.055);

  // ── Torso ──────────────────────────────────────────────────────────
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.06, 0);
  pelvis.add(torsoPivot);

  addMesh(torsoPivot, geos.torso, uniformMat, 0, 0, 0);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.34, 0.32, 0.062), chestRig, 0, 0.265, 0.13);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.34, 0.28, 0.048), chestRig, 0, 0.265, -0.125);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.23, 0.28, 0.10), detailMat, 0, 0.25, -0.19);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.056, 0.39, 0.25), strapMat, -0.10, 0.285, 0);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.056, 0.39, 0.25), strapMat, 0.10, 0.285, 0);
  // Knife in angled chest sheath
  addMesh(torsoPivot, new THREE.BoxGeometry(0.036, 0.165, 0.036), detailMat, -0.138, 0.265, 0.16, 0, 0, 0.4);
  addMesh(torsoPivot, new THREE.BoxGeometry(0.028, 0.075, 0.028), strapMat, -0.098, 0.345, 0.168, 0, 0, 0.4);
  // Triple AK mag pouches
  for (const px of [-0.07, 0.01, 0.09]) {
    addMesh(torsoPivot, new THREE.BoxGeometry(0.058, 0.14, 0.058), detailMat, px, 0.168, 0.164);
    addMesh(torsoPivot, new THREE.BoxGeometry(0.062, 0.028, 0.062), strapMat, px, 0.228, 0.168);
  }
  addMesh(torsoPivot, new THREE.BoxGeometry(0.062, 0.062, 0.018), bandanaMat, 0.135, 0.36, 0.155);

  // ── Head (Exposed human skin + sculpted nose/eyes/brow + shemagh wrap + beret) ──
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.495, 0.012);
  torsoPivot.add(headPivot);

  addMesh(headPivot, geos.neck, skinMat, 0, 0, 0);
  addMesh(headPivot, geos.headSkull, skinMat, 0, 0.02, 0);
  addHumanFace(headPivot, skinMat, stubbleMat, 0x261a12, true);
  // Draped shemagh scarf around neck & chin
  addMesh(headPivot, new THREE.TorusGeometry(0.105, 0.044, 8, 16), headwrapMat, 0, 0.088, 0.008, Math.PI / 2, 0, 0);
  addMesh(headPivot, new THREE.BoxGeometry(0.155, 0.052, 0.042), headwrapMat, 0, 0.108, 0.108);
  // Tactical shades slightly forward over brow
  addMesh(headPivot, new THREE.BoxGeometry(0.165, 0.036, 0.028), shadesMat, 0, 0.206, 0.138);
  // Angled beret / cap + red bandana knot
  addMesh(headPivot, new THREE.CylinderGeometry(0.155, 0.136, 0.078, 16), beretMat, 0.016, 0.30, -0.005, 0.05, 0, -0.10);
  addMesh(headPivot, new THREE.CylinderGeometry(0.168, 0.158, 0.028, 16), beretMat, 0, 0.264, -0.005);
  addMesh(headPivot, new THREE.BoxGeometry(0.042, 0.058, 0.038), bandanaMat, 0.138, 0.245, 0.04);

  // ── 2-Joint Articulated Arms (Rolled sleeves -> SSS bare forearms -> Gloves) ──
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.245, 0.425, 0.005);
  torsoPivot.add(leftArmPivot);
  addMesh(leftArmPivot, new THREE.SphereGeometry(0.066, 12, 10), uniformMat, 0.012, 0, 0);
  addMesh(leftArmPivot, geos.upperArm, uniformMat, 0, 0, 0);

  const leftElbow = new THREE.Group();
  leftElbow.position.set(0, -0.265, 0);
  leftArmPivot.add(leftElbow);
  addMesh(leftElbow, new THREE.SphereGeometry(0.042, 10, 8), skinMat, 0, 0, 0);
  addMesh(leftElbow, geos.foreArm, skinMat, 0, 0, 0);
  addMesh(leftElbow, new THREE.CylinderGeometry(0.040, 0.038, 0.026, 10), strapMat, 0, -0.195, 0);
  addSculptedHand(leftElbow, gloveMat, skinMat, -0.235, -1);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.245, 0.425, 0.005);
  torsoPivot.add(rightArmPivot);
  addMesh(rightArmPivot, new THREE.SphereGeometry(0.066, 12, 10), uniformMat, -0.012, 0, 0);
  addMesh(rightArmPivot, geos.upperArm, uniformMat, 0, 0, 0);
  addMesh(rightArmPivot, new THREE.CylinderGeometry(0.062, 0.058, 0.052, 12), bandanaMat, 0, -0.14, 0);

  const rightElbow = new THREE.Group();
  rightElbow.position.set(0, -0.265, 0);
  rightArmPivot.add(rightElbow);
  addMesh(rightElbow, new THREE.SphereGeometry(0.042, 10, 8), skinMat, 0, 0, 0);
  addMesh(rightElbow, geos.foreArm, skinMat, 0, 0, 0);
  addSculptedHand(rightElbow, gloveMat, skinMat, -0.235, 1);

  // Weapon mount tucked directly into right palm grip (pointing straight forward)
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0.0, -0.24, 0.02);
  rightElbow.add(weaponMount);

  const worldWeapon = createWeaponModel(weaponId, 'world', team);
  worldWeapon.group.rotation.set(-Math.PI / 2 + 0.12, Math.PI, 0);
  worldWeapon.group.position.set(0.08, 0.05, 0.02);
  worldWeapon.group.scale.multiplyScalar(0.95);
  weaponMount.add(worldWeapon.group);

  // ── 2-Joint Articulated Legs (Cargo Pants) ──────────────────────────
  const leftL = buildArticulatedLeg(pelvis, -1, geos, uniformMat, kneePadMat, bootMat, strapMat, detailMat, true);
  const rightL = buildArticulatedLeg(pelvis, 1, geos, uniformMat, kneePadMat, bootMat, strapMat, detailMat, true);

  return {
    rigGroup,
    rig: {
      pelvis,
      torso: torsoPivot,
      head: headPivot,
      leftArm: leftArmPivot,
      rightArm: rightArmPivot,
      leftElbow,
      rightElbow,
      leftLeg: leftL.leg,
      rightLeg: rightL.leg,
      leftKnee: leftL.knee,
      rightKnee: rightL.knee,
    },
    weaponMount,
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// createBotModel — Public API, builds team-appropriate anatomical operator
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

  const hitBoxMat = new THREE.MeshBasicMaterial({ visible: false });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.30, 0.58, 5, 12), hitBoxMat);
  torso.position.y = 1.0;
  visualGroup.add(torso);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.62, 0.05);
  visualGroup.add(headGroup);

  const faceHitbox = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 12), hitBoxMat);
  faceHitbox.position.set(0, 0.08, 0);
  headGroup.add(faceHitbox);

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

  const forceGltf = typeof window !== 'undefined' && Boolean((window as any).__FORCE_GLTF_OPERATOR__);
  if (!forceGltf) {
    if (res.onModelLoaded) res.onModelLoaded(res);
    return res;
  }

  const rawModelFile = TEAM_OPERATOR_CONFIG[team as Team] || 'sas__cs2_agent_model_blue.glb';
  const modelName = rawModelFile.endsWith('.glb') ? rawModelFile.slice(0, -4) : rawModelFile;

  const setupInstance = (data: { scene: THREE.Group; animations: THREE.AnimationClip[] } | null) => {
    if (!data) return;
    const model = SkeletonUtils.clone(data.scene);
    model.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh.material) {
          const originalMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          if (originalMat && 'color' in originalMat) {
            const clonedMat = (originalMat as THREE.MeshStandardMaterial).clone();
            if (!isCT) clonedMat.color.lerp(new THREE.Color(pal.uniformColor), 0.55);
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
      if (spine) res.spine = spine;

      const b3 = new THREE.Box3().setFromObject(model);
      const sz = b3.getSize(new THREE.Vector3());
      model.scale.setScalar(1.82 / (sz.y || 1));
      b3.setFromObject(model);
      model.position.y = -b3.min.y;
      visualGroup.add(model);
    }

    if (res.onModelLoaded) res.onModelLoaded(res);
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
