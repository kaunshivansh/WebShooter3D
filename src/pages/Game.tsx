import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Team } from '../gameplay/match/MatchRules';
import {
  applyCounterStrafeToVelocity,
  applyGroundFrictionToVelocity,
  computeMovementSpeed,
} from '../gameplay/player/MovementModel';
import {
  advanceRecoilIndex,
  computePitchKick,
  computePlayerSpread,
  recoverRecoilIndex,
} from '../gameplay/player/WeaponFeel';
import {
  advanceAudibleEvents,
  updateBotBlackboard,
  type AudibleEvent,
} from '../ai/BotBlackboard';
import { createBotProfile, type BotDifficulty } from '../ai/TacticalDirector';
import { moveWithCapsuleCollision, lerpCrouchHeight } from '../gameplay/player/PlayerController';
import { findHitPart, type BodyPart } from '../gameplay/combat/Hitbox';
import { computeDamage, type DamageResult } from '../gameplay/combat/CombatSystem';
import { createAimState, setTarget, updateAim, getAimError, isAimReady, computeLeadTargetAngle, type AimState, type AimDifficulty, AIM_DIFFICULTY_PARAMS } from '../ai/AimSimulator';
import { createCombatSnapshot, advanceCombatState, shouldFireWeapon, shouldMove, type BotCombatSnapshot, type CombatContext } from '../ai/BotCombatController';
import { getBotPurchasePlan, updateBotAmmo, shouldBotReload, type TeamEconomy } from '../ai/BotEconomy';
import { buildNavGraph, findPath, smoothPath as navSmoothPath, findNearestNode, createBotNavState, updateNavState, isChokepointAvailable, computeSeparationVector, pickSafeOpenPoint, distanceVec3, type NavGraph, type NavNode } from '../ai/Navigation';
import { getRecoilOffset, recoilToRadians, hasFirstShotAccuracy, movementSpreadPenalty, CAMERA_PUNCH_PITCH, CAMERA_PUNCH_RECOVERY_MS } from '../gameplay/player/RecoilPatterns';
import { audioSystem } from '../audio/AudioSystem';
import { AdaptiveQualityController } from '../rendering/AdaptiveQuality';
import { GameRenderer } from '../rendering/Renderer';
import {
  disposeObject3DResources,
  disposeObject3DResourcesWithOptions,
} from '../rendering/SceneDisposal';
import { getTeamVisualPalette } from '../rendering/viewmodel/TeamVisuals';
import { createWeaponModel } from '../rendering/viewmodel/WeaponModels';
import { createBotModel } from '../rendering/CharacterLoader';
import { createAtmosphericSkyMaterial } from '../rendering/ShaderEffects';
import { createVolumetricFogSystem, type VolumetricFogSystem } from '../rendering/VolumetricFog';
import {
  resolveCharacterBone,
  resolveCharacterClip,
  TEAM_OPERATOR_CONFIG,
} from '../rendering/CharacterRig';
import { buildAmmoView, buildScoreboardView } from '../ui/hud/ScoreboardModel';
import { WEAPONS } from '../weapons/WeaponData';
import { roomManager, type RoomState, type NetworkPlayer } from '../networking/RoomManager';
import { MAP_MANIFEST, type TacticalMapDefinition } from '../maps/MapManifest';
import { MapBVH } from '../maps/MapBVH';
import { SpatialGrid, type AABBCollider } from '../maps/SpatialGrid';
import { extractTightSubColliders } from '../maps/MapLoader';
import { buildProceduralCityMap } from '../maps/ProceduralCityMap';

export default function Game() {
  const [webglError, setWebglError] = useState(false);
  const [lobbyOpen, setLobbyOpen] = useState(true);
  const [menuState, setMenuState] = useState<'mode' | 'single-setup' | 'multi-home' | 'create' | 'join' | 'lobby'>('mode');
  const [username, setUsername] = useState('');
  const [chosenTeam, setChosenTeam] = useState<Team>('CT');
  const [roomCode, setRoomCode] = useState('');
  const [roomSettings, setRoomSettings] = useState({ teamSize: 5, maxRounds: 15, map: 'city' });
  const [mapName, setMapName] = useState('City Grid');
  const [mapRadarName, setMapRadarName] = useState('City');
  const [mapTagline, setMapTagline] = useState('Tactical FPS · City Grid · Round-Based 5v5');
  const loadMapRef = useRef<((id: string) => void) | null>(null);
  const [networkPlayers, setNetworkPlayers] = useState<NetworkPlayer[]>([]);
  const [isHost, setIsHost] = useState(false);
  const [peerId, setPeerId] = useState('');
  const [mapLoaded, setMapLoaded] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [loadingStatus, setLoadingStatus] = useState('CONNECTING');
  const mapLoadedRef = useRef(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const crosshairRef = useRef<HTMLDivElement>(null);
  const hitmarkRef = useRef<HTMLDivElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const damageRef = useRef<HTMLDivElement>(null);
  const phaseRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<HTMLDivElement>(null);
  const ctAliveRef = useRef<HTMLDivElement>(null);
  const tAliveRef = useRef<HTMLDivElement>(null);
  const ctScoreRef = useRef<HTMLSpanElement>(null);
  const tScoreRef = useRef<HTMLSpanElement>(null);
  const bombIconRef = useRef<HTMLDivElement>(null);
  const defuseRef = useRef<HTMLDivElement>(null);
  const defuseBarRef = useRef<HTMLDivElement>(null);
  const plantRef = useRef<HTMLDivElement>(null);
  const plantBarRef = useRef<HTMLDivElement>(null);
  const actionPromptRef = useRef<HTMLDivElement>(null);
  const hpRef = useRef<HTMLSpanElement>(null);
  const hpBarRef = useRef<HTMLDivElement>(null);
  const armorRef = useRef<HTMLSpanElement>(null);
  const armorBarRef = useRef<HTMLDivElement>(null);
  const ctDotsRef = useRef<HTMLDivElement>(null);
  const tDotsRef = useRef<HTMLDivElement>(null);
  const moneyRef = useRef<HTMLSpanElement>(null);
  const weaponNameRef = useRef<HTMLDivElement>(null);
  const ammoRef = useRef<HTMLDivElement>(null);
  const ammoPrimaryRef = useRef<HTMLSpanElement>(null);
  const ammoReserveRef = useRef<HTMLElement>(null);
  const buyRef = useRef<HTMLDivElement>(null);
  const buyGridRef = useRef<HTMLDivElement>(null);
  const roundEndRef = useRef<HTMLDivElement>(null);
  const roundWinnerRef = useRef<HTMLDivElement>(null);
  const roundReasonRef = useRef<HTMLDivElement>(null);
  const killfeedRef = useRef<HTMLDivElement>(null);
  const playerTagRef = useRef<HTMLDivElement>(null);
  const scopeRef = useRef<HTMLDivElement>(null);
  const specBarRef = useRef<HTMLDivElement>(null);
  const roundHistRef = useRef<HTMLDivElement>(null);
  const scoreboardRef = useRef<HTMLDivElement>(null);
  const killstreakRef = useRef<HTMLDivElement>(null);
  const killstreakTextRef = useRef<HTMLDivElement>(null);
  const killstreakSubRef = useRef<HTMLDivElement>(null);
  const lowHpVignetteRef = useRef<HTMLDivElement>(null);
  const mvpCardRef = useRef<HTMLDivElement>(null);
  const mvpNameRef = useRef<HTMLDivElement>(null);
  const mvpReasonRef = useRef<HTMLDivElement>(null);
  // Game bridge refs — written before enterMatch, read by game loop
  const enterMatchRef = useRef<(() => void) | null>(null);
  const gameBridgeRef = useRef<any>(null);
  const playerTeamRef = useRef<Team>('CT');
  const playerNameRef = useRef<string>('Player');
  const isMultiplayerRef = useRef<boolean>(false);
  const isHostRef = useRef<boolean>(false);

  useEffect(() => {
    roomManager.init((id) => {
      setPeerId(id);
    });

    roomManager.onStateUpdate((networkState: RoomState) => {
      setNetworkPlayers(networkState.players);
      setRoomSettings(networkState.settings);
      setRoomCode(networkState.code);

      // Sync game logic state
      if (!isHost && gameBridgeRef.current) {
        gameBridgeRef.current.state.phase = networkState.phase;
        gameBridgeRef.current.state.phaseT = networkState.timer;
        gameBridgeRef.current.state.ctScore = networkState.score.CT;
        gameBridgeRef.current.state.tScore = networkState.score.T;
        gameBridgeRef.current.state.round = networkState.round;
        gameBridgeRef.current.state.attackSite = networkState.attackSite;
      }

      if (networkState.started && lobbyOpen) {
        handleEnterMatch(true);
      }
    });
  }, []);

  const [activeMapId, setActiveMapId] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('map');
      if (p) return p;
    }
    return 'custom_city';
  });

  useEffect(() => {
    if (loadMapRef.current) {
      loadMapRef.current(activeMapId);
    }
  }, [activeMapId]);

  useEffect(() => {
    if (!containerRef.current) return;
    const dom = {
      game: containerRef.current, hud: hudRef.current!, crosshair: crosshairRef.current!,
      hitmark: hitmarkRef.current!, flash: flashRef.current!, damage: damageRef.current!,
      phase: phaseRef.current!, timer: timerRef.current!, ctAlive: ctAliveRef.current!,
      tAlive: tAliveRef.current!, ctScore: ctScoreRef.current!, tScore: tScoreRef.current!,
      bombIcon: bombIconRef.current!, defuse: defuseRef.current!, defuseBar: defuseBarRef.current!,
      plant: plantRef.current!, plantBar: plantBarRef.current!,
      actionPrompt: actionPromptRef.current!, hp: hpRef.current!, hpBar: hpBarRef.current!,
      armor: armorRef.current!, armorBar: armorBarRef.current!,
      ctDots: ctDotsRef.current!, tDots: tDotsRef.current!,
      money: moneyRef.current!, weaponName: weaponNameRef.current!, ammo: ammoRef.current!,
      ammoPrimary: ammoPrimaryRef.current!, ammoReserve: ammoReserveRef.current!,
      buy: buyRef.current!, buyGrid: buyGridRef.current!, roundEnd: roundEndRef.current!,
      roundWinner: roundWinnerRef.current!, roundReason: roundReasonRef.current!,
      killfeed: killfeedRef.current!, playerTag: playerTagRef.current!,
      minimap: minimapRef.current!, scope: scopeRef.current!,
      specBar: specBarRef.current!, roundHist: roundHistRef.current!,
      scoreboard: scoreboardRef.current!,
      killstreak: killstreakRef.current!, killstreakText: killstreakTextRef.current!,
      killstreakSub: killstreakSubRef.current!, lowHpVignette: lowHpVignetteRef.current!,
      mvpCard: mvpCardRef.current!, mvpName: mvpNameRef.current!, mvpReason: mvpReasonRef.current!
    };

    const clamp = (v: number, mn: number, mx: number) => Math.min(mx, Math.max(mn, v));
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const rand = (mn: number, mx: number) => mn + Math.random() * (mx - mn);
    const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
    const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const hspd = (v: THREE.Vector3) => Math.hypot(v.x, v.z);
    const scheduledTimeouts = new Set<number>();
    const scheduleTimeout = (callback: () => void, delayMs: number) => {
      const id = window.setTimeout(() => {
        scheduledTimeouts.delete(id);
        callback();
      }, delayMs);
      scheduledTimeouts.add(id);
      return id;
    };
    const clearScheduledTimeout = (timeoutId: number | undefined) => {
      if (timeoutId === undefined) return;
      scheduledTimeouts.delete(timeoutId);
      clearTimeout(timeoutId);
    };

    // ─── WEB AUDIO SOUND SYSTEM ──────────────────────────────────────────────
    const { playGunshot: _playGunshot, playHitSound: _playHitSound, playFootstep: _playFootstep, playLandSound: _playLandSound, playScopeToggle: _playScopeToggle, playBombPlant: _playBombPlant, updateBombBeep: _updateBombBeep, playBombExplode: _playBombExplode, playRoundStart: _playRoundStart, playDefuseSuccess: _playDefuseSuccess } = audioSystem;
    
    // Bind functions to preserve context and match existing code
    const playGunshot = (id: string) => audioSystem.playGunshot(id);
    const playHitSound = (headshot = false) => audioSystem.playHitSound(headshot);
    const playFootstep = (speedRatio = 1, walking = false) => audioSystem.playFootstep(speedRatio, walking);
    const playLandSound = (intensity = 1) => audioSystem.playLandSound(intensity);
    const playScopeToggle = (scoped: boolean) => audioSystem.playScopeToggle(scoped);
    const playBombPlant = () => audioSystem.playBombPlant();
    const updateBombBeep = (timer: number) => audioSystem.updateBombBeep(timer);
    const stopBombBeep = () => audioSystem.stopBombBeep();
    const playBombExplode = () => audioSystem.playBombExplode();
    const playRoundStart = () => audioSystem.playRoundStart();
    const playDefuseSuccess = () => audioSystem.playDefuseSuccess();
    const stopAmbience = () => audioSystem.stopAmbience();
    const unlockAudio = () => {
      try { audioSystem.unlock(); } catch {}
    };
    let gameRenderer: GameRenderer;
    try {
      gameRenderer = new GameRenderer(dom.game, dom.game.clientWidth, dom.game.clientHeight);
    } catch {
      setWebglError(true);
      return;
    }
    const renderer = gameRenderer.renderer;
    const scene = gameRenderer.scene;
    const camera = gameRenderer.camera;

    if (!renderer.getContext()) {
      setWebglError(true);
      gameRenderer.dispose();
      return;
    }

    let volumetricFog: VolumetricFogSystem | null = null;
    let mapUpdateVisuals: ((dt: number) => void) | null = null;
    let activeWaterBounds: { minX: number; maxX: number; minZ: number; maxZ: number; y: number }[] = [];
    let authoredCtSpawns: THREE.Vector3[] = [];
    let authoredTSpawns: THREE.Vector3[] = [];
    const navDangerMap = new Map<string, number>();

    const adaptiveQuality = new AdaptiveQualityController({
      initialPixelRatio: Math.min(devicePixelRatio, 1.75),
      minPixelRatio: 0.75,
      maxPixelRatio: Math.min(devicePixelRatio, 2),
      targetFps: 60,
      onTierChange: (tier) => {
        gameRenderer.setQualityTier(tier);
        if (volumetricFog) {
          volumetricFog.setIntensity(tier === 'low' ? 0.35 : tier === 'medium' ? 0.85 : 1.1);
        }
      },
    });
    gameRenderer.setPixelRatio(adaptiveQuality.pixelRatio);
    gameRenderer.setQualityTier(adaptiveQuality.qualityTier);
    scene.add(camera);

    // Expose core three.js objects for in-page debug overlay tooling
    try {
      (window as any).THREE = THREE;
      (window as any).__GAME_DEBUG__ = (window as any).__GAME_DEBUG__ || {};
      (window as any).__GAME_DEBUG__.scene = scene;
      (window as any).__GAME_DEBUG__.camera = camera;
      (window as any).__GAME_DEBUG__.renderer = renderer;
    } catch (e) {}

    const hemi = new THREE.HemisphereLight(0xcbe6ff, 0x3b444c, 1.12);
    scene.add(hemi);
    const ambient = new THREE.AmbientLight(0x9fb6c8, 0.28);
    scene.add(ambient);
    const sun = new THREE.DirectionalLight(0xffe0b2, 2.65);
    sun.position.set(54, 58, 16);
    gameRenderer.configureSoftDirectionalShadow(sun, 62);
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0x7cc0ff, 0.52);
    fill.position.set(-34, 26, -18); scene.add(fill);
    // Warm bounce rim light opposing the cool sky fill for crisp 3D depth separation
    const back = new THREE.DirectionalLight(0xffb474, 0.38);
    back.position.set(18, 16, 36); scene.add(back);

    // Atmospheric Rayleigh/Mie scattering sky dome with sun disc & drifting clouds
    const skyGeo = new THREE.SphereGeometry(210, 28, 20);
    const skyMat = createAtmosphericSkyMaterial(sun.position);
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    skyDome.name = 'sky_atmosphere_dome';
    scene.add(skyDome);

    // Shared graphics resources to prevent runtime allocation/lag when shooting/hitting
    const bloodGeo = new THREE.SphereGeometry(1, 6, 6);
    const bloodMat = new THREE.MeshBasicMaterial({ color: 0x8b1515 });
    const impactGeo = new THREE.SphereGeometry(0.055, 7, 7);
    const impactMatDefault = new THREE.MeshBasicMaterial({ color: 0x27211c });
    const impactMatBot = new THREE.MeshBasicMaterial({ color: 0x33271d });
    const tracerPlayerMat = new THREE.LineBasicMaterial({ color: 0xfff0a0, transparent: true, opacity: 0.72 });
    const tracerPlayerScopedMat = new THREE.LineBasicMaterial({ color: 0xffe8aa, transparent: true, opacity: 0.72 });
    const tracerTMat = new THREE.LineBasicMaterial({ color: 0xffd59c, transparent: true, opacity: 0.72 });
    const tracerCTMat = new THREE.LineBasicMaterial({ color: 0x9ad7ff, transparent: true, opacity: 0.72 });

    const colliders: { min: THREE.Vector3; max: THREE.Vector3 }[] = [];
    const spatialGrid = new SpatialGrid(4);
    const mapBVH = new MapBVH();
    let debugCollidersGroup: THREE.Group | null = null;
    try { (window as any).__GAME_DEBUG__ = (window as any).__GAME_DEBUG__ || {}; (window as any).__GAME_DEBUG__.colliders = colliders; (window as any).__GAME_DEBUG__.spatialGrid = spatialGrid; (window as any).__GAME_DEBUG__.mapBVH = mapBVH; } catch (e) {}
    const bots: any[] = [];
    const droppedWeapons: any[] = [];
    let droppedBomb: { pos: THREE.Vector3; baseY: number } | null = null;
    let droppedBombMesh: THREE.Group | null = null;
    const tempV1 = new THREE.Vector3(), tempV2 = new THREE.Vector3();
    const tempBox = new THREE.Box3();
    const raycaster = new THREE.Raycaster();

    const viewModel = new THREE.Group(); viewModel.frustumCulled = false; camera.add(viewModel);
    let activeViewMuzzle: THREE.Object3D | null = null;
    let activeViewWeaponId = '';
    let activeViewTeam: Team = 'CT';

    // Pre-allocated pooled lights to eliminate runtime GC and shader recompilation lag on gunshots
    const viewMuzzleLight = new THREE.PointLight(0xffd7a4, 0, 6.0, 2);
    viewModel.add(viewMuzzleLight);

    const worldMuzzleLight = new THREE.PointLight(0xffaa44, 0, 8.5);
    scene.add(worldMuzzleLight);

    const remotePlayers = new Map<string, { obj: THREE.Group, visualGroup: THREE.Group, body: THREE.Mesh, head: THREE.Object3D, weaponMount: THREE.Group, targetPos: THREE.Vector3, targetYaw: number, targetPitch: number, team: string, name: string, hp: number, weapon: string, mixer: THREE.AnimationMixer | null, actions: { idle: any, walk?: any, run: any }, currentAction: any }>();

    roomManager.onNetworkEvent((event) => {
      if (event.type === 'PLAYER_UPDATE') {
        const data = event.player;
        if (data.id === roomManager.getMyId()) return;
        
        let remote = remotePlayers.get(data.id);
        if (!remote) {
          const model = createBotModel((data.team === 'Spectator' ? 'CT' : data.team) as 'CT' | 'T', data.weapon);
          scene.add(model.group);
          const newRemote = { 
            obj: model.group, visualGroup: model.visualGroup, body: model.body, head: model.head, weaponMount: model.weaponMount,
            mixer: (model as any).mixer as THREE.AnimationMixer | null,
            actions: (model as any).actions,
            currentAction: (model as any).currentAction,
            targetPos: new THREE.Vector3(data.pos.x, data.pos.y - 1.55, data.pos.z),
            targetYaw: data.yaw, targetPitch: data.pitch,
            team: data.team, name: data.name, hp: data.hp, weapon: data.weapon
          };
          remotePlayers.set(data.id, newRemote);
          remote = newRemote;
        }

        if (remote) {
          remote.targetPos.set(data.pos.x, data.pos.y - 1.55, data.pos.z);
          remote.targetYaw = data.yaw;
          remote.targetPitch = data.pitch;
          remote.hp = data.hp;
          remote.weapon = data.weapon;
          
          if (remote.hp <= 0 && remote.obj.visible) remote.obj.visible = false;
          else if (remote.hp > 0 && !remote.obj.visible) remote.obj.visible = true;
        }
      } else if (event.type === 'DAMAGE') {
        const myId = roomManager.getMyId() || '';
        if (event.targetId === myId) {
          // I was hit
          player.hp -= event.damage;
          showDamage();
          if (player.hp <= 0 && player.alive) {
            player.alive = false;
            player.deaths++;
            
            const killer = event.killerId === myId ? { name: playerNameRef.current, team: player.team } 
              : remotePlayers.get(event.killerId) || { name: 'Unknown', team: 'CT' };
            addKillfeed(killer, player, event.weapon);
          }
        } else {
          // Someone else was hit
          const remote = remotePlayers.get(event.targetId);
          if (remote) {
            remote.hp -= event.damage;
            spawnBlood(remote.obj.position.clone().add(new THREE.Vector3(0, 1.2, 0)));
            if (remote.hp <= 0 && remote.obj.visible) {
               remote.obj.visible = false;
               const killer = event.killerId === myId ? { name: playerNameRef.current, team: player.team } 
                 : remotePlayers.get(event.killerId) || { name: 'Unknown', team: 'CT' };
               addKillfeed(killer, remote, event.weapon);
            }
          }
        }
      }
    });

    function updateRemotePlayers(dt: number) {
      remotePlayers.forEach((remote) => {
        // Linear interpolation for smooth movement
        const spd = remote.obj.position.distanceTo(remote.targetPos);
        remote.obj.position.lerp(remote.targetPos, 0.15);
        
        // Simple angle lerp
        const angleDiff = remote.targetYaw - remote.obj.rotation.y;
        remote.obj.rotation.y += angleDiff * 0.2;
        
        const pitchDiff = remote.targetPitch - remote.head.rotation.x;
        remote.head.rotation.x += pitchDiff * 0.2;

        if (remote.mixer) remote.mixer.update(dt);
        syncAnimation(remote, spd / dt, dt);
      });
    }

    function createWeaponMaterialSet() {
      return {
        gunMetal: new THREE.MeshStandardMaterial({ color: 0x1a1e24, metalness: 0.78, roughness: 0.28 }),
        gunSteel: new THREE.MeshStandardMaterial({ color: 0x7a8390, metalness: 0.88, roughness: 0.18 }),
        gunPoly:  new THREE.MeshStandardMaterial({ color: 0x2a2e36, metalness: 0.2, roughness: 0.58 }),
        gunWood:  new THREE.MeshStandardMaterial({ color: 0x6b4422, roughness: 0.72, metalness: 0.06 }),
        gunTan:   new THREE.MeshStandardMaterial({ color: 0x706048, roughness: 0.65, metalness: 0.1 }),
        optic:    new THREE.MeshStandardMaterial({ color: 0x16191f, metalness: 0.55, roughness: 0.28 }),
        lens:     new THREE.MeshStandardMaterial({ color: 0x103050, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.7 }),
        brass:    new THREE.MeshStandardMaterial({ color: 0xb8882e, metalness: 0.85, roughness: 0.2 }),
      };
    }

    function shadowify(obj: THREE.Object3D) {
      obj.traverse(c => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; (c as THREE.Mesh).receiveShadow = true; } });
      return obj;
    }

    function addMesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x=0, y=0, z=0, rx=0, ry=0, rz=0) {
      const m = new THREE.Mesh(geo, mat); m.position.set(x,y,z); m.rotation.set(rx,ry,rz); parent.add(m); return m;
    }

    // ─── WEAPON MODELS ──────────────────────────────────────────────────────────
    function makeHands(team: Team) {
      const g = new THREE.Group();
      const palette = getTeamVisualPalette(team);
      const skin = new THREE.MeshStandardMaterial({ color: palette.skinColor, roughness: 0.9 });
      const glove = new THREE.MeshStandardMaterial({ color: palette.gloveColor, roughness: 0.85 });
      const gloveDark = new THREE.MeshStandardMaterial({ color: palette.gloveDarkColor, roughness: 0.88 });
      const sleeve = new THREE.MeshStandardMaterial({ color: palette.sleeveColor, roughness: 0.82, metalness: 0.04 });
      const sleeveDark = new THREE.MeshStandardMaterial({ color: palette.sleeveDarkColor, roughness: 0.86, metalness: 0.03 });
      const brass = new THREE.MeshStandardMaterial({ color: 0xb8882e, metalness: 0.85, roughness: 0.2 });
      // Left hand
      addMesh(g, new THREE.BoxGeometry(0.09,0.13,0.22), glove,   -0.16,-0.21,-0.14, 0.18,0,-0.18);
      addMesh(g, new THREE.BoxGeometry(0.07,0.07,0.15), gloveDark,  -0.16,-0.24,-0.04, 0.48,0,-0.18);
      addMesh(g, new THREE.BoxGeometry(0.085,0.07,0.14), sleeve, -0.16,-0.275,0.015, 0.52,0,-0.16);
      addMesh(g, new THREE.BoxGeometry(0.07,0.04,0.11), sleeveDark, -0.16,-0.305,0.06, 0.48,0,-0.12);
      addMesh(g, new THREE.CylinderGeometry(0.014,0.016,0.12,8), brass, -0.15,-0.16,-0.02, 0,0,0.4);
      // Right hand
      addMesh(g, new THREE.BoxGeometry(0.09,0.13,0.22), glove,    0.16,-0.21,-0.14, 0.18,0, 0.18);
      addMesh(g, new THREE.BoxGeometry(0.07,0.07,0.15), gloveDark,   0.16,-0.24,-0.04, 0.48,0, 0.18);
      addMesh(g, new THREE.BoxGeometry(0.085,0.07,0.14), sleeve, 0.16,-0.275,0.015, 0.52,0,0.16);
      addMesh(g, new THREE.BoxGeometry(0.07,0.04,0.11), sleeveDark, 0.16,-0.305,0.06, 0.48,0,0.12);
      // fingers stub
      for (let s of [-1,1]) {
        addMesh(g, new THREE.BoxGeometry(0.018,0.06,0.04), skin, s*0.12,-0.18,-0.27, 0.3,0,s*0.05);
        addMesh(g, new THREE.BoxGeometry(0.018,0.06,0.04), skin, s*0.16,-0.17,-0.28, 0.28,0,0);
        addMesh(g, new THREE.BoxGeometry(0.018,0.06,0.04), skin, s*0.20,-0.18,-0.27, 0.3,0,-s*0.05);
      }
      return g;
    }



    const minimapWalls: {x:number,z:number,w:number,d:number}[] = [];

    // Floor
    const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(140,140), new THREE.MeshStandardMaterial({ color:0xb09870, roughness:0.98, metalness:0.02 }));
    floorMesh.rotation.x = -Math.PI/2; floorMesh.receiveShadow = true; scene.add(floorMesh);

    const gltfLoader = new GLTFLoader();
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/draco/');
    gltfLoader.setDRACOLoader(dracoLoader);

    const characterCache = new Map<string, { scene: THREE.Group, animations: THREE.AnimationClip[] }>();

    function prepLoadedMapAsset(root: THREE.Object3D) {
      root.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (!mesh.material) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (!mat) continue;
          if ('map' in mat && (mat as any).map) {
            (mat as any).map.colorSpace = THREE.SRGBColorSpace;
          }
          mat.needsUpdate = true;
        }
      });
    }

    let A_SITE = vec(-30,4.65,-10);
    let B_SITE = vec(30,4.65,-18);
    let CT_SPAWN_POS = vec(24,4.65,28);
    let T_SPAWN_POS = vec(-24,4.65,-36);

    const siteMarkersGroup = new THREE.Group();
    scene.add(siteMarkersGroup);

    let cityGroup: THREE.Group | null = null;

    const NAV_STEP = 1.8, NAV_MIN = -66, NAV_MAX = 66;
    const NAV_W = Math.floor((NAV_MAX - NAV_MIN) / NAV_STEP) + 1;
    const NAV_H = NAV_W;

    function blocksActor(c: { min: THREE.Vector3; max: THREE.Vector3 }) {
      const h = c.max.y - c.min.y;
      return c.max.y > 0.35 && h > 0.35;
    }

    function blockedAt(x: number, z: number, r = 0.42) {
      const nearby = spatialGrid.getCollidersInRadius(x, z, r + 0.5);
      const mnX = x - r, mxX = x + r, mnZ = z - r, mxZ = z + r;
      for (let i = 0; i < nearby.length; i++) {
        const c = nearby[i];
        if (!blocksActor(c)) continue;
        if (mnX < c.max.x && mxX > c.min.x && mnZ < c.max.z && mxZ > c.min.z) return true;
      }
      return false;
    }

    function lineClear2D(a: THREE.Vector3, b: THREE.Vector3, r = 0.42) {
      const dx = b.x - a.x, dz = b.z - a.z;
      const dist = Math.hypot(dx, dz);
      const steps = Math.max(1, Math.ceil(dist / (NAV_STEP * 0.45)));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        if (blockedAt(a.x + dx * t, a.z + dz * t, r)) return false;
      }
      return true;
    }


    function siteMarker(label:string,x:number,z:number,col:string) {
      // Subtle floating CS2 site diamond indicator (floor stencil & gantry live in map geometry)
      const c=document.createElement('canvas');c.width=c.height=128;const ctx=c.getContext('2d')!;
      ctx.fillStyle='rgba(12,16,22,0.72)';ctx.beginPath();ctx.moveTo(64,12);ctx.lineTo(116,64);ctx.lineTo(64,116);ctx.lineTo(12,64);ctx.closePath();ctx.fill();
      ctx.strokeStyle=col;ctx.lineWidth=8;ctx.stroke();
      ctx.fillStyle=col;ctx.font='900 58px Inter,Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(label,64,68);
      const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
      const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:t,transparent:true,opacity:0.86,depthTest:false}));
      sp.scale.set(1.5,1.5,1);sp.position.set(x,CT_SPAWN_POS.y+3.35,z);siteMarkersGroup.add(sp);
    }

    async function processCityModel(city: THREE.Group, mapDef: TacticalMapDefinition) {
      if (!city) return;
      setLoadingStatus('PREPARING GEOMETRY');
      prepLoadedMapAsset(city);
      const b3 = new THREE.Box3().setFromObject(city);
      const size = b3.getSize(new THREE.Vector3());
      const scaleFactor = 140 / (Math.max(size.x, size.z) || 1);
      console.log("GLTF ORIGINAL SIZE:", size.x, size.y, size.z);
      console.log("COMPUTED SCALE FACTOR:", scaleFactor);
      city.scale.setScalar(scaleFactor);
      b3.setFromObject(city); const center = b3.getCenter(new THREE.Vector3());
      console.log("GLTF CENTERED CENTER:", center.x, center.y, center.z);
      console.log("GLTF B3 MIN/MAX:", b3.min.x, b3.min.y, b3.min.z, "MAX:", b3.max.x, b3.max.y, b3.max.z);
      city.position.x -= center.x; city.position.z -= center.z; city.position.y -= b3.min.y;
      scene.add(city);

      // CRITICAL: Update city's world matrix immediately so that bounding boxes
      // and getWorldPosition of spawn nodes are computed with the correct scale and position
      city.updateMatrixWorld(true);

      // Extract authored metadata points (world-space) if present in the GLTF
      let foundSpawnCT = false, foundSpawnT = false, foundSiteA = false, foundSiteB = false;
      city.traverse((child) => {
        const name = (child as THREE.Object3D).name || '';
        if (!name) return;
        const wp = new THREE.Vector3();
        (child as THREE.Object3D).getWorldPosition(wp);
        if (name === 'Spawn_CT') { CT_SPAWN_POS.copy(wp); foundSpawnCT = true; }
        if (name === 'Spawn_T') { T_SPAWN_POS.copy(wp); foundSpawnT = true; }
        if (name === 'Site_A') { A_SITE.copy(wp); foundSiteA = true; }
        if (name === 'Site_B') { B_SITE.copy(wp); foundSiteB = true; }
      });

      const meshes: THREE.Mesh[] = [];
      city.traverse(o => { if ((o as THREE.Mesh).isMesh) { (o as THREE.Mesh).geometry.computeBoundingBox(); meshes.push(o as THREE.Mesh); } });
      
      setLoadingStatus('BUILDING PHYSICS');
      mapBVH.buildFromScene(city);

      for (let i = 0; i < meshes.length; i++) {
        const mesh = meshes[i];
        if (!mesh.geometry.boundingBox) continue;
        
        const name = (mesh.name || '').toLowerCase();
        const isExcluded = 
          name.includes('road') || 
          name.includes('line') || 
          name.includes('panchina') || 
          name.includes('seemaforo') || 
          name.includes('cartello') || 
          name.includes('divieto') || 
          name.includes('cespuglio') ||
          name.includes('sky') ||
          name.includes('dome');

        if (isExcluded) continue;

        const subBoxes = extractTightSubColliders(mesh);
        for (const box of subBoxes) {
          colliders.push(box);
          spatialGrid.insert(box);
          const sizeX = box.max.x - box.min.x;
          const sizeZ = box.max.z - box.min.z;
          minimapWalls.push({ x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2, w: sizeX, d: sizeZ });
        }
      }

      // Ensure solid perimeter boundary walls so players and bots cannot fall out of bounds
      const B_EXT = 58;
      const B_H = 15;
      const perimeterBoxes: AABBCollider[] = [
        { min: new THREE.Vector3(-B_EXT, 0, B_EXT - 1), max: new THREE.Vector3(B_EXT, B_H, B_EXT + 1) },
        { min: new THREE.Vector3(-B_EXT, 0, -B_EXT - 1), max: new THREE.Vector3(B_EXT, B_H, -B_EXT + 1) },
        { min: new THREE.Vector3(B_EXT - 1, 0, -B_EXT), max: new THREE.Vector3(B_EXT + 1, B_H, B_EXT) },
        { min: new THREE.Vector3(-B_EXT - 1, 0, -B_EXT), max: new THREE.Vector3(-B_EXT + 1, B_H, B_EXT) },
      ];
      for (const box of perimeterBoxes) {
        colliders.push(box);
        spatialGrid.insert(box);
      }

      const isDebugColliders = typeof window !== 'undefined' && window.location.search.includes('debugColliders=1');
      if (isDebugColliders) {
        debugCollidersGroup = new THREE.Group();
        debugCollidersGroup.name = 'DebugCollidersGroup';
        for (const c of colliders) {
          const boxGeo = new THREE.BoxGeometry(c.max.x - c.min.x, c.max.y - c.min.y, c.max.z - c.min.z);
          const boxMat = new THREE.MeshBasicMaterial({ color: 0x00ff88, wireframe: true });
          const boxMesh = new THREE.Mesh(boxGeo, boxMat);
          boxMesh.position.set((c.min.x + c.max.x) / 2, (c.min.y + c.max.y) / 2, (c.min.z + c.max.z) / 2);
          debugCollidersGroup.add(boxMesh);
        }
        scene.add(debugCollidersGroup);
      }

      // If the GLTF did not include authored spawn/site nodes, fall back to the mapDef entry
      try {
        const toWorld = (pos: [number, number, number]) => {
          // Manifest positions are already in world-space
          return new THREE.Vector3(pos[0], pos[1], pos[2]);
        };

        if (!foundSpawnCT) {
          const s = mapDef.spawns.find((p) => p.team === 'CT');
          if (s) CT_SPAWN_POS.copy(toWorld(s.position));
        }
        if (!foundSpawnT) {
          const s = mapDef.spawns.find((p) => p.team === 'T');
          if (s) T_SPAWN_POS.copy(toWorld(s.position));
        }

        if (!foundSiteA) {
          const a = mapDef.bombSites.find((b) => b.id === 'A');
          if (a) A_SITE.copy(toWorld(a.position));
        }
        if (!foundSiteB) {
          const b = mapDef.bombSites.find((b) => b.id === 'B');
          if (b) B_SITE.copy(toWorld(b.position));
        }
      } catch (e) {
        console.warn("Manifest fallback failed:", e);
      }




      // Place site markers now that authored positions are known
      siteMarker('A', A_SITE.x, A_SITE.z, '#dc8a66');
      siteMarker('B', B_SITE.x, B_SITE.z, '#dc8a66');

      setLoadingStatus('READY');
      setLoadingProgress(100);
      try {
        (player as any).pos.set(CT_SPAWN_POS.x, CT_SPAWN_POS.y + EYE, CT_SPAWN_POS.z);
      } catch (e) {}

      try {
        (window as any).__MAP_DEBUG__ = {
          ctSpawn: CT_SPAWN_POS.clone(),
          tSpawn: T_SPAWN_POS.clone(),
          aSite: A_SITE.clone(),
          bSite: B_SITE.clone(),
          collidersCount: colliders.length,
          colliders: colliders.map(c => ({ min: { x: c.min.x, y: c.min.y, z: c.min.z }, max: { x: c.max.x, y: c.max.y, z: c.max.z } })),
        };
        (window as any).__BLOCKED_AT__ = (x: number, z: number, r = 0.42) => {
          const mnX = x - r, mxX = x + r, mnZ = z - r, mxZ = z + r;
          for (const c of colliders) {
            const h = c.max.y - c.min.y;
            if (c.max.y > 0.7 && h > 0.48) {
              if (mnX < c.max.x && mxX > c.min.x && mnZ < c.max.z && mxZ > c.min.z) return true;
            }
          }
          return false;
        };
      } catch (e) {}

      // Generate Navigation Graph for pathfinding
      try {
        const nodes: NavNode[] = [];
        const spacing = 3.5;
        
        // 1. Generate walkable nodes
        for (let x = -56; x <= 56; x += spacing) {
          for (let z = -56; z <= 56; z += spacing) {
            if (!blockedAt(x, z, 0.46)) {
              const id = `n_${x.toFixed(1)}_${z.toFixed(1)}`;
              const pos = { x, y: CT_SPAWN_POS.y, z };
              nodes.push({
                id,
                position: pos,
                connections: [],
                coverScore: 0.5,
                siteProximity: {
                  A: distanceVec3(pos, A_SITE),
                  B: distanceVec3(pos, B_SITE),
                }
              });
            }
          }
        }

        // 2. Connect neighbor nodes
        const maxConnectDist = spacing * 1.45;
        for (let i = 0; i < nodes.length; i++) {
          const nodeA = nodes[i];
          for (let j = i + 1; j < nodes.length; j++) {
            const nodeB = nodes[j];
            const dist = distanceVec3(nodeA.position, nodeB.position);
            if (dist <= maxConnectDist) {
              const startVec = new THREE.Vector3(nodeA.position.x, nodeA.position.y, nodeA.position.z);
              const endVec = new THREE.Vector3(nodeB.position.x, nodeB.position.y, nodeB.position.z);
              if (lineClear2D(startVec, endVec, 0.42)) {
                nodeA.connections.push(nodeB.id);
                nodeB.connections.push(nodeA.id);
              }
            }
          }
        }

        navGraph = buildNavGraph(nodes);
        console.log(`[NAV] Generated NavGraph with ${nodes.length} nodes and ${navGraph.chokepoints.size} chokepoints.`);
      } catch (err) {
        console.warn("Failed to generate nav graph:", err);
      }

      setMapLoaded(true); mapLoadedRef.current = true;
    }

    async function loadSelectedMap(mapId: string) {
      setMapLoaded(false);
      mapLoadedRef.current = false;
      setLoadingStatus('LOADING MAP...');
      setLoadingProgress(0);

      // Clean up previous map group
      if (cityGroup) {
        scene.remove(cityGroup);
        disposeObject3DResources(cityGroup);
        cityGroup = null;
      }
      if (volumetricFog) {
        scene.remove(volumetricFog.group);
        volumetricFog.dispose();
        volumetricFog = null;
      }
      mapUpdateVisuals = null;
      activeWaterBounds = [];
      navDangerMap.clear();
      if (debugCollidersGroup) {
        scene.remove(debugCollidersGroup);
        disposeObject3DResources(debugCollidersGroup);
        debugCollidersGroup = null;
      }

      // Clear colliders and spatial grid
      colliders.length = 0;
      minimapWalls.length = 0;
      spatialGrid.clear();
      mapBVH.dispose();

      // Clear site markers
      while (siteMarkersGroup.children.length > 0) {
        const child = siteMarkersGroup.children[0];
        siteMarkersGroup.remove(child);
        disposeObject3DResources(child);
      }



      const mapDef = MAP_MANIFEST.maps.find(m => m.id === mapId) || MAP_MANIFEST.maps[0];
      
      // Update metadata states
      setMapName(mapDef.name);
      setMapRadarName(mapDef.name.split(' ')[0] || mapDef.name);
      setMapTagline(`Tactical FPS · ${mapDef.name} · Round-Based 5v5`);

      // Set baseline values from the manifest
      const ctSpawnDef = mapDef.spawns.find(s => s.team === 'CT');
      if (ctSpawnDef) CT_SPAWN_POS.set(ctSpawnDef.position[0], ctSpawnDef.position[1], ctSpawnDef.position[2]);
      const tSpawnDef = mapDef.spawns.find(s => s.team === 'T');
      if (tSpawnDef) T_SPAWN_POS.set(tSpawnDef.position[0], tSpawnDef.position[1], tSpawnDef.position[2]);

      const siteADef = mapDef.bombSites.find(s => s.id === 'A');
      if (siteADef) A_SITE.set(siteADef.position[0], siteADef.position[1], siteADef.position[2]);
      const siteBDef = mapDef.bombSites.find(s => s.id === 'B');
      if (siteBDef) B_SITE.set(siteBDef.position[0], siteBDef.position[1], siteBDef.position[2]);

      if (mapDef.id === 'custom_city') {
        setLoadingStatus('BUILDING CUSTOM CITY');
        setLoadingProgress(40);
        const procData = buildProceduralCityMap();
        cityGroup = procData.mapGroup;
        scene.add(cityGroup);
        mapUpdateVisuals = procData.updateVisuals ?? null;
        activeWaterBounds = procData.waterBounds ?? [];

        volumetricFog = createVolumetricFogSystem(sun.position, {
          mistColor: 0x9cb8c8,
          rayColor: 0xffe4b8,
          lampPositions: procData.lampPositions ?? [],
        });
        volumetricFog.setIntensity(adaptiveQuality.qualityTier === 'low' ? 0.35 : adaptiveQuality.qualityTier === 'medium' ? 0.85 : 1.1);
        scene.add(volumetricFog.group);

        for (const c of procData.colliders) {
          colliders.push(c);
          spatialGrid.insert(c);
        }
        for (const w of procData.minimapWalls) {
          minimapWalls.push(w);
        }
        mapBVH.dispose();
        mapBVH.buildFromScene(cityGroup);

        CT_SPAWN_POS.copy(procData.ctSpawn);
        T_SPAWN_POS.copy(procData.tSpawn);
        authoredCtSpawns = procData.ctSpawns.map((s) => s.clone());
        authoredTSpawns = procData.tSpawns.map((s) => s.clone());
        A_SITE.copy(procData.siteA);
        B_SITE.copy(procData.siteB);

        const isDebugColliders = typeof window !== 'undefined' && window.location.search.includes('debugColliders=1');
        if (isDebugColliders) {
          debugCollidersGroup = new THREE.Group();
          debugCollidersGroup.name = 'DebugCollidersGroup';
          for (const c of colliders) {
            const boxGeo = new THREE.BoxGeometry(c.max.x - c.min.x, c.max.y - c.min.y, c.max.z - c.min.z);
            const boxMat = new THREE.MeshBasicMaterial({ color: 0x00ff88, wireframe: true });
            const boxMesh = new THREE.Mesh(boxGeo, boxMat);
            boxMesh.position.set((c.min.x + c.max.x) / 2, (c.min.y + c.max.y) / 2, (c.min.z + c.max.z) / 2);
            debugCollidersGroup.add(boxMesh);
          }
          scene.add(debugCollidersGroup);
        }

        // Place site markers
        siteMarker('A', A_SITE.x, A_SITE.z, '#dc8a66');
        siteMarker('B', B_SITE.x, B_SITE.z, '#dc8a66');

        setLoadingStatus('READY');
        setLoadingProgress(100);
        try {
          (player as any).pos.set(CT_SPAWN_POS.x, CT_SPAWN_POS.y + EYE, CT_SPAWN_POS.z);
        } catch (e) {}

        try {
          (window as any).__MAP_DEBUG__ = {
            ctSpawn: CT_SPAWN_POS.clone(),
            tSpawn: T_SPAWN_POS.clone(),
            aSite: A_SITE.clone(),
            bSite: B_SITE.clone(),
            collidersCount: colliders.length,
            colliders: colliders.map(c => ({ min: { x: c.min.x, y: c.min.y, z: c.min.z }, max: { x: c.max.x, y: c.max.y, z: c.max.z } })),
          };
          (window as any).__BLOCKED_AT__ = (x: number, z: number, r = 0.42) => {
            const mnX = x - r, mxX = x + r, mnZ = z - r, mxZ = z + r;
            for (const c of colliders) {
              const h = c.max.y - c.min.y;
              if (c.max.y > 0.7 && h > 0.48) {
                if (mnX < c.max.x && mxX > c.min.x && mnZ < c.max.z && mxZ > c.min.z) return true;
              }
            }
            return false;
          };
        } catch (e) {}

        // Generate clean high-clearance Navigation Graph for pathfinding (prevents wall clipping)
        try {
          const nodes: NavNode[] = [];
          const spacing = 2.8;
          for (let x = -49; x <= 49; x += spacing) {
            for (let z = -49; z <= 49; z += spacing) {
              if (!blockedAt(x, z, 0.56)) {
                const id = `n_${x.toFixed(1)}_${z.toFixed(1)}`;
                const pos = { x, y: CT_SPAWN_POS.y, z };
                // Compute real cover score by probing nearby solid colliders along 4 cardinal directions
                let coverHits = 0;
                const probeDirs = [[1.55, 0], [-1.55, 0], [0, 1.55], [0, -1.55]];
                for (const [pdx, pdz] of probeDirs) {
                  if (blockedAt(x + pdx, z + pdz, 0.32)) coverHits++;
                }
                const realCoverScore = Math.min(1, 0.18 + coverHits * 0.28);
                nodes.push({
                  id,
                  position: pos,
                  connections: [],
                  coverScore: realCoverScore,
                  siteProximity: {
                    A: distanceVec3(pos, A_SITE),
                    B: distanceVec3(pos, B_SITE),
                  }
                });
              }
            }
          }
          const maxConnectDist = spacing * 1.46;
          for (let i = 0; i < nodes.length; i++) {
            const nodeA = nodes[i];
            for (let j = i + 1; j < nodes.length; j++) {
              const nodeB = nodes[j];
              const dist = distanceVec3(nodeA.position, nodeB.position);
              if (dist <= maxConnectDist) {
                const startVec = new THREE.Vector3(nodeA.position.x, nodeA.position.y, nodeA.position.z);
                const endVec = new THREE.Vector3(nodeB.position.x, nodeB.position.y, nodeB.position.z);
                if (lineClear2D(startVec, endVec, 0.52)) {
                  nodeA.connections.push(nodeB.id);
                  nodeB.connections.push(nodeA.id);
                }
              }
            }
          }
          navGraph = buildNavGraph(nodes);
          console.log(`[NAV] Generated NavGraph for custom city with ${nodes.length} nodes and ${navGraph.chokepoints.size} chokepoints.`);
        } catch (err) {
          console.warn("Failed to generate nav graph for custom city:", err);
        }

        setMapLoaded(true); mapLoadedRef.current = true;
        return;
      }

      const mapUrl = `${mapDef.assetRoot}${mapDef.id}.glb`;
      setLoadingStatus('DOWNLOADING MAP');
      gltfLoader.load(mapUrl, (gltf) => {
        cityGroup = gltf.scene;
        processCityModel(cityGroup, mapDef);
      }, (p) => {
        if (p.total) setLoadingProgress(Math.min(20, Math.round((p.loaded / p.total) * 20)));
        else setLoadingProgress(10);
      }, (e) => {
        console.error("Failed to load map asset:", e);
        setLoadingStatus('MAP LOAD FAILED');
        setMapLoaded(true); mapLoadedRef.current = true;
      });
    }

    loadMapRef.current = loadSelectedMap;

    loadSelectedMap(activeMapId);

    // Safety timeout: If map isn't ready in 20s, force proceed with fallback floor
    scheduleTimeout(() => {
      if (!mapLoadedRef.current) {
        console.warn("Map load timeout. Using emergency floor.");
        setLoadingStatus('BOOTING EMERGENCY WORLD');
        setMapLoaded(true); mapLoadedRef.current = true;
      }
    }, 20000);

    // ─── WEAPONS ────────────────────────────────────────────────────────────────
    // Using WEAPONS from WeaponData.ts

    const BUY_ITEMS_CT = [
      {type:'weapon',id:'usp',   label:'USP-S SIDEARM',  key:'1'},
      {type:'weapon',id:'deagle',label:'DESERT EAGLE',   key:'2'},
      {type:'weapon',id:'mp9',   label:'MP9 SMG',        key:'3'},
      {type:'weapon',id:'m4a1',  label:'M4A1-S RIFLE',   key:'4'},
      {type:'weapon',id:'awp',   label:'AWP SNIPER',     key:'5'},
      {type:'gear',  id:'kevlar',label:'KEVLAR',         price:650,  key:'6'},
      {type:'gear',  id:'helmet',label:'HELMET + KEVLAR',price:1000, key:'7'},
      {type:'gear',  id:'kit',   label:'DEFUSE KIT',     price:400,  key:'8'},
      {type:'gear',  id:'ammo',  label:'FULL AMMO REFILL',price:180, key:'9'},
    ];
    const BUY_ITEMS_T = [
      {type:'weapon',id:'glock', label:'GLOCK-18 SIDEARM',key:'1'},
      {type:'weapon',id:'deagle',label:'DESERT EAGLE',    key:'2'},
      {type:'weapon',id:'mac10', label:'MAC-10 SMG',      key:'3'},
      {type:'weapon',id:'ak47',  label:'AK-47 RIFLE',     key:'4'},
      {type:'weapon',id:'awp',   label:'AWP SNIPER',      key:'5'},
      {type:'gear',  id:'kevlar',label:'KEVLAR',          price:650,  key:'6'},
      {type:'gear',  id:'helmet',label:'HELMET + KEVLAR', price:1000, key:'7'},
      {type:'gear',  id:'ammo',  label:'FULL AMMO REFILL',price:180, key:'8'},
    ];
    const BUY_ITEMS = () => player.team === 'T' ? BUY_ITEMS_T : BUY_ITEMS_CT;

    const PLAYER_HEIGHT = 1.72, CROUCH_HEIGHT = 1.34, EYE = 1.55;
    // Find a safe spawn location near `spawn` that does not intersect colliders.
    function findSafeSpawn(spawn: THREE.Vector3, eyeH: number) {
      const r = 0.34; // player horizontal radius used by collisions
      const startY = (spawn.y || 0) + eyeH;

      // helper to test overlap at given x,y,z
      const overlaps = (x: number, y: number, z: number) => {
        const mn = new THREE.Vector3(x - r, y - eyeH, z - r);
        const mx = new THREE.Vector3(x + r, y + 0.1, z + r);
        for (const c of colliders) {
          if (mn.x < c.max.x && mx.x > c.min.x && mn.y < c.max.y && mx.y > c.min.y && mn.z < c.max.z && mx.z > c.min.z) {
            return true;
          }
        }
        return false;
      };

      // Try vertical lifts first
      for (let dy = 0; dy <= 6; dy += 0.25) {
        const y = startY + dy;
        if (!overlaps(spawn.x, y, spawn.z)) return new THREE.Vector3(spawn.x, y, spawn.z);
      }

      // Try radial offsets (spiral)
      const radii = [0.5, 1.0, 1.6, 2.4];
      for (const rad of radii) {
        for (let a = 0; a < 360; a += 45) {
          const ang = (a * Math.PI) / 180;
          const x = spawn.x + Math.cos(ang) * rad;
          const z = spawn.z + Math.sin(ang) * rad;
          for (let dy = 0; dy <= 3.0; dy += 0.25) {
            const y = startY + dy;
            if (!overlaps(x, y, z)) return new THREE.Vector3(x, y, z);
          }
        }
      }

      // Fallback: place on top of the highest collider under spawn
      let highest = -Infinity;
      for (const c of colliders) {
        if (spawn.x >= c.min.x - r && spawn.x <= c.max.x + r && spawn.z >= c.min.z - r && spawn.z <= c.max.z + r) {
          highest = Math.max(highest, c.max.y);
        }
      }
      const y = (highest === -Infinity ? startY : highest + eyeH + 0.05);
      return new THREE.Vector3(spawn.x, y, spawn.z);
    }
    const player: any = {
      pos: vec(CT_SPAWN_POS.x,CT_SPAWN_POS.y + EYE,CT_SPAWN_POS.z), vel: new THREE.Vector3(), onGround:true, crouch:false, walking:false,
      yaw:0, pitch:0, hp:100, armor:0, helmet:false, hasKit:false, money:800,
      inventory:{knife:'knife',sidearm:'usp',primary:null}, ammo:{}, weapon:'usp',
      scoped:false, reloading:false, reloadT:0, reloadWeapon:null, shootCD:0,
      recoilIdx:0, alive:true, team:'CT', hasBomb:false, jumpLock:false, jumpBuffer:0, landBob:0, switchBob:1,
      stepNoiseCd:0,
      kills:0, deaths:0, roundKills:0, roundHeadshots:0,
      inspecting: false, inspectT: 0,
      shooting: false,
      mixer: null as THREE.AnimationMixer | null,
      actions: { idle: null, walk: null, run: null },
      currentAction: null,
      timeSinceStationary: 0,
      timeSinceJump: 0,
      cameraPunch: 0,
    };
    try { (window as any).__GAME_DEBUG__ = (window as any).__GAME_DEBUG__ || {}; (window as any).__GAME_DEBUG__.player = player; } catch (e) {}
    const state: any = {
      started:false, round:1, ctScore:0, tScore:0, maxRounds:15,
      phase:'freeze', phaseT:0, frozenRoundTime:0, bomb:null, buyOpen:false, defusingT:0, attackSite:'A', matchOver:false,
      ctLossStreak:0, tLossStreak:0, roundHistory:[] as {winner:string}[],
      specTarget:null as any, specIdx:0, scoreboardOpen:false,
    };
    gameBridgeRef.current = { state };
    let soundEvents: AudibleEvent[] = [];
    let mouseVelX = 0;
    let mouseVelY = 0;
    let navGraph: NavGraph | null = null;
    const persistentBotStats = new Map<string, { kills: number, deaths: number, money: number }>();

    function emitSoundEvent(team: Team | 'neutral', position: THREE.Vector3, kind: AudibleEvent['kind'], loudness: number) {
      soundEvents.push({
        team,
        kind,
        age: 0,
        loudness,
        position: { x: position.x, y: position.y, z: position.z },
      });
    }

    function updateSoundEvents(dt: number) {
      soundEvents = advanceAudibleEvents(soundEvents, dt);
    }

    function activeWeapon() { return WEAPONS[player.weapon]; }
    function ensureAmmo(id:string,mag?:number,rsv?:number) {
      if(!player.ammo[id]) player.ammo[id]={mag:mag??WEAPONS[id].magSize,reserve:rsv??WEAPONS[id].reserve,magSize:WEAPONS[id].magSize};
      return player.ammo[id];
    }
    function ammoFor(id:string){ return player.ammo[id]||ensureAmmo(id); }
    ensureAmmo('usp');
    function cancelReload(){ player.reloading=false;player.reloadT=0;player.reloadWeapon=null; }

    // ─── VIEW MODEL ─────────────────────────────────────────────────────────────
    function rebuildViewModelFor(weaponId: string, team: Team){
      while(viewModel.children.length) {
        const child = viewModel.children[0];
        viewModel.remove(child);
        disposeObject3DResourcesWithOptions(child, { disposeTextureMaps: false });
      }
      const pack=createWeaponModel(weaponId,'view', team);
      viewModel.add(pack.group); activeViewMuzzle=pack.muzzle;
      activeViewWeaponId = weaponId;
      activeViewTeam = team;
      viewModel.visible = true;
    }
    function rebuildViewModel(){
      rebuildViewModelFor(player.weapon, player.team);
    }
    function syncViewModel(weaponId: string, team: Team) {
      if (activeViewWeaponId === weaponId && activeViewTeam === team) return;
      rebuildViewModelFor(weaponId, team);
    }
    rebuildViewModel();

    function equipWeapon(id:string){
      if(!id||!WEAPONS[id]) return;
      player.weapon=id;player.scoped=false;cancelReload();
      player.recoilIdx=0;player.switchBob=0;player.shootCD=Math.max(player.shootCD,0.08);
      rebuildViewModel();updateHUD();
    }
    function equipSlot(slot:string){ const id=slot==='knife'?'knife':player.inventory[slot]; if(id) equipWeapon(id); }
    function grantWeapon(id:string){ const w=WEAPONS[id];if(!w||w.slot==='knife')return;player.inventory[w.slot]=id;ensureAmmo(id);equipWeapon(id); }

    // ─── DROPPED WEAPONS ────────────────────────────────────────────────────────
    function createDroppedWeapon(id:string,pos:THREE.Vector3,mag=WEAPONS[id].magSize,rsv=WEAPONS[id].reserve, baseY?: number){
      const pack=createWeaponModel(id,'world');
      const base=new THREE.Group();
      pack.group.rotation.set(Math.PI/2,0.2+Math.random()*0.3,Math.PI/2+rand(-0.3,0.3));
      base.add(pack.group);
      const ring=new THREE.Mesh(new THREE.RingGeometry(0.18,0.26,24),new THREE.MeshBasicMaterial({color:0xe8c36a,transparent:true,opacity:0.5,side:THREE.DoubleSide}));
      ring.rotation.x=-Math.PI/2;ring.position.y=-0.11;base.add(ring);
      const actualBaseY = baseY !== undefined ? baseY : pos.y;
      base.position.copy(pos);base.position.y=actualBaseY + 0.38;shadowify(base);scene.add(base);
      const e={id,group:base,ring,ammoMag:mag,ammoReserve:rsv,bobSeed:Math.random()*Math.PI*2, baseY: actualBaseY, vy: 2.2, vx: rand(-0.65, 0.65), vz: rand(-0.65, 0.65), settled: false};
      droppedWeapons.push(e);return e;
    }
    function removeDroppedWeapon(e:any){
      const i=droppedWeapons.indexOf(e);
      if(i>=0)droppedWeapons.splice(i,1);
      scene.remove(e.group);
      disposeObject3DResourcesWithOptions(e.group, { disposeTextureMaps: false });
    }
    function nearestDroppedWeapon(){ let best:any=null,bd=1.8;for(const d of droppedWeapons){const dd=player.pos.distanceTo(d.group.position);if(dd<bd){bd=dd;best=d;}}return best; }
    function dropCurrentWeapon(){
      const w=activeWeapon();if(!player.alive||w.slot==='knife')return;
      const id=player.inventory[w.slot];if(!id)return;
      const ammo=ammoFor(id);
      const playerFootY = player.pos.y - EYE;
      createDroppedWeapon(id,player.pos.clone().add(getCameraDir().setY(0).normalize().multiplyScalar(0.8)),ammo.mag,ammo.reserve, playerFootY);
      player.inventory[w.slot]=null;
      if(player.weapon===id) equipWeapon(player.inventory.primary||player.inventory.sidearm||'knife');
    }
    function pickupWeapon(e:any){
      const w=WEAPONS[e.id];if(!w||w.slot==='knife')return;
      const cur=player.inventory[w.slot];
      if(cur===e.id){ const a=ammoFor(e.id);a.mag=Math.max(a.mag,e.ammoMag);a.reserve=Math.max(a.reserve,e.ammoReserve);removeDroppedWeapon(e);updateHUD();return; }
      if(cur){ const ea=ammoFor(cur);const playerFootY = player.pos.y - EYE; createDroppedWeapon(cur,player.pos.clone().add(getCameraDir().setY(0).normalize().multiplyScalar(0.8)),ea.mag,ea.reserve, playerFootY); }
      player.inventory[w.slot]=e.id;player.ammo[e.id]={mag:e.ammoMag,reserve:e.ammoReserve,magSize:w.magSize};
      removeDroppedWeapon(e);equipWeapon(e.id);
    }

    // ─── BUY MENU ───────────────────────────────────────────────────────────────
    function buildBuyMenu(){
      dom.buyGrid.replaceChildren();
      for(const item of BUY_ITEMS()){
        const price=item.type==='weapon'?WEAPONS[item.id].price:(item as any).price;
        const btn=document.createElement('button');btn.className='game-buybtn';
        const owned=item.type==='weapon'&&player.inventory[WEAPONS[item.id].slot]===item.id;
        const labelWrap = document.createElement('span');
        const key = document.createElement('span');
        key.className = 'game-key';
        key.textContent = `[${item.key}]`;
        labelWrap.append(key, `${item.label}${owned ? ' · OWNED' : ''}`);
        const priceLabel = document.createElement('span');
        priceLabel.className = 'game-price';
        priceLabel.textContent = `$${price}`;
        btn.append(labelWrap, priceLabel);
        btn.disabled=player.money<price;btn.onclick=()=>buyItem(item);dom.buyGrid.appendChild(btn);
      }
    }
    function buyItem(item:any){
      const price=item.type==='weapon'?WEAPONS[item.id].price:item.price;
      if(player.money<price)return;player.money-=price;
      if(item.type==='weapon') grantWeapon(item.id);
      else if(item.id==='kevlar') player.armor=Math.max(player.armor,100);
      else if(item.id==='helmet'){player.armor=100;player.helmet=true;}
      else if(item.id==='kit') player.hasKit=true;
      else if(item.id==='ammo'){
        if(player.inventory.sidearm){const w=WEAPONS[player.inventory.sidearm];ammoFor(player.inventory.sidearm).reserve=w.reserve;}
        if(player.inventory.primary){const w=WEAPONS[player.inventory.primary];ammoFor(player.inventory.primary).reserve=w.reserve;}
      }
      buildBuyMenu();updateHUD();
    }
    function setBuyOpen(open:boolean){
      if(state.phase!=='freeze')open=false;
      state.buyOpen=open;dom.buy.style.display=open?'block':'none';
      if(open){buildBuyMenu();document.exitPointerLock();}
      else if(state.started&&player.alive) requestAimLock();
    }

    const createBotModelHelper = (team: string, weaponId: string) => createBotModel(team, weaponId, gltfLoader);

    // ─── BOT SYSTEM ─────────────────────────────────────────────────────────────
    function botLoadout(team:string){
      if(state.round===1) return team==='CT'?(Math.random()<0.24?'deagle':'usp'):'glock';
      const roll=Math.random();
      if(team==='CT'){ if(state.round>4&&roll<0.16)return'awp';if(roll<0.38)return'mp9';return'm4a1'; }
      if(state.round>4&&roll<0.12)return'awp';if(roll<0.3)return'mac10';return'ak47';
    }

    function botDifficulty(): BotDifficulty {
      if(state.round >= 10) return 'pro';
      if(state.round >= 5) return 'hard';
      if(state.round >= 2) return 'medium';
      return 'easy';
    }

    function makeBot(team:string,pos:THREE.Vector3,name:string,role:string){
      // Get/Initialize persistent stats
      const stats = persistentBotStats.get(name) || { kills: 0, deaths: 0, money: 800 };
      persistentBotStats.set(name, stats);

      // Determine team economy
      const streak = team === 'CT' ? state.ctLossStreak : state.tLossStreak;
      let shouldFullSave = false;
      let isEcoRound = false;
      if (state.round === 1) {
        isEcoRound = true;
      } else if (streak >= 2 && Math.random() < 0.5) {
        shouldFullSave = true;
      } else if (streak >= 1 && Math.random() < 0.6) {
        isEcoRound = true;
      }
      
      const teamEco: TeamEconomy = {
        shouldFullSave,
        isEcoRound,
        averageTeamMoney: shouldFullSave ? 1000 : isEcoRound ? 2000 : 5000,
      };

      const plan = getBotPurchasePlan(stats.money, team as 'CT' | 'T', teamEco, state.round);
      
      // Deduct weapon and armor costs
      let cost = 0;
      if (plan.weapon !== 'knife') {
        const weaponPrice = WEAPONS[plan.weapon]?.price ?? 200;
        cost += weaponPrice;
      }
      if (plan.armor) cost += 650;
      if (plan.helmet) cost += 350;
      stats.money = Math.max(0, stats.money - cost);

      const weaponId = plan.weapon === 'knife' ? (team === 'CT' ? 'usp' : 'glock') : plan.weapon;
      const profile = createBotProfile(botDifficulty(), Math.random());
      const model = createBotModel(team, weaponId, gltfLoader);
      model.group.position.copy(pos); scene.add(model.group);
      const botObj: any = {
        id: 'bot-' + Math.random().toString(36).substr(2, 9),
        obj: model.group,
        visualGroup: model.visualGroup,
        body: model.body,
        head: model.head,
        weaponMount: model.weaponMount,
        modelInstance: model,
        proceduralRig: model.proceduralRig,
        mixer: model.mixer,
        actions: model.actions,
        currentAction: model.currentAction,
        currentActionName: model.currentActionName,
        spine: model.spine,
        team, name, role, hp:100, armor:plan.armor ? 100 : 0, helmet:plan.helmet,
        alive:true, weapon:weaponId, ammoMag:WEAPONS[weaponId].magSize, reloadT:0,
        kills:stats.kills, deaths:stats.deaths, money:stats.money,
        difficulty:profile.difficulty,
        fireCD:rand(0.1,0.35), reactionT:rand(profile.reactionTime*0.75,profile.reactionTime*1.25),
        aimDir:vec(0,0,-1),
        accuracy:profile.accuracy,
        aggression:profile.aggression,
        coordination:profile.coordination,
        soundAwareness:profile.soundAwareness,
        utilityBaitChance:profile.utilityBaitChance,
        peekDiscipline:profile.peekDiscipline,
        // AI state machine
        aiState:'freeze',      // freeze|route|peek|engage|retreat|search|hold|support|plant|defuse
        prevAiState:'freeze',
        stateT:0,              // time in current state
        target:null as any,    // current enemy
        lastSeenPos:null as THREE.Vector3|null,
        lastSeenT:0,           // how long ago we saw enemy
        route:[] as THREE.Vector3[],
        routeIndex:0,
        anchor:pos.clone(),
        holdYaw:Math.PI,
        hasBomb:false,
        plantT:0,
        defuseT:0,
        strafeSeed:Math.random()*Math.PI*2,
        peekSide:Math.random()<0.5?1:-1,
        retreatPos:null as THREE.Vector3|null,
        coverPos:null as THREE.Vector3|null,
        teamCallouts:[] as string[],  // for coordination
        rushDelay:rand(0,1.8),        // stagger T rushes
        shotCount:0,                  // shots fired (for burst discipline)
        burstRest:0,                  // rest timer between bursts
        damagedT:999,
        heardSoundPos:null as THREE.Vector3|null,
        heardSoundAge:999,
        enemyMemory:undefined,
        danger:0,
        lastDecision:'hold-crossfire',
        supportTarget:null as THREE.Vector3|null,
        angleMemory:[] as number[],   // angles this bot is watching
        navPath:[] as THREE.Vector3[],
        navIndex:0,
        navGoal:null as THREE.Vector3|null,
        navRepathAt:0,
        navStuckT:0,
        navLastPos:pos.clone(),
        aimState: createAimState(),
        combatSnapshot: createCombatSnapshot('patrolling'),
        navState: createBotNavState(pos),
      };
      model.onModelLoaded = (inst) => {
        botObj.mixer = inst.mixer;
        botObj.actions = inst.actions;
        botObj.currentAction = inst.currentAction;
        botObj.currentActionName = inst.currentActionName;
        if (inst.spine) botObj.spine = inst.spine;
      };
      return botObj;
    }

    function clearBots(){
      while(bots.length){
        const b=bots.pop();
        scene.remove(b.obj);
        disposeObject3DResourcesWithOptions(b.obj, { disposeTextureMaps: false });
      }
    }
    function clearDroppedWeapons(){
      while(droppedWeapons.length){
        const w = droppedWeapons.pop();
        if (w) {
          scene.remove(w.group);
          disposeObject3DResourcesWithOptions(w.group, { disposeTextureMaps: false });
        }
      }
    }

    function spawnDroppedBomb(pos:THREE.Vector3, baseY=0){
      if(droppedBombMesh){
        scene.remove(droppedBombMesh);
        disposeObject3DResources(droppedBombMesh);
      }
      droppedBombMesh=new THREE.Group();
      const body=new THREE.Mesh(new THREE.BoxGeometry(0.42,0.18,0.3),new THREE.MeshStandardMaterial({color:0x2b2f35,metalness:0.28,roughness:0.56}));
      const led=new THREE.Mesh(new THREE.BoxGeometry(0.08,0.03,0.12),new THREE.MeshStandardMaterial({color:0x990000,emissive:new THREE.Color(0xff4d4d),emissiveIntensity:0.8}));
      led.position.set(0.1,0.06,0); droppedBombMesh.add(body,led);
      droppedBombMesh.position.copy(pos); droppedBombMesh.position.y=baseY + 0.14;
      shadowify(droppedBombMesh); scene.add(droppedBombMesh);
    }

    function clearBombWorld(){
      if(state.bomb?.mesh){
        scene.remove(state.bomb.mesh);
        disposeObject3DResources(state.bomb.mesh);
      }
      state.bomb=null;
      if(droppedBombMesh){
        scene.remove(droppedBombMesh);
        disposeObject3DResources(droppedBombMesh);
        droppedBombMesh=null;
      }
      droppedBomb=null;
    }

    // ─── CS2 LANE ROUTES (aligned to ProceduralCityMap lanes at ground Y=0) ─────
    const routesA = [
      [vec(-30,0,-20),vec(-28,0,0),vec(-20,0,6),vec(-12,0,15)],      // A-Long
      [vec(-24,0,-22),vec(-16,0,-6),vec(-12,0,3),vec(-12,0,15)],      // A-Short / Mid
      [vec(-20,0,-24),vec(-10,0,-2),vec(0,0,2),vec(-8,0,10),vec(-12,0,15)], // Mid split A
      [vec(-30,0,-16),vec(-26,0,8),vec(-18,0,12),vec(-12,0,15)],      // Wide A-Long
      [vec(-22,0,-18),vec(-14,0,0),vec(-12,0,10),vec(-12,0,15)],      // Fast A
    ];
    const routesB = [
      [vec(-22,0,-26),vec(-10,0,-22),vec(2,0,-18),vec(12,0,-15)],     // B-Main direct
      [vec(-20,0,-20),vec(-12,0,-2),vec(4,0,-2),vec(12,0,-10),vec(12,0,-15)], // Mid split B
      [vec(-16,0,-30),vec(4,0,-34),vec(16,0,-34),vec(20,0,-16),vec(12,0,-15)], // B outer flank
      [vec(-24,0,-14),vec(-12,0,0),vec(10,0,0),vec(12,0,-15)],        // Mid-to-B
      [vec(-18,0,-22),vec(0,0,-18),vec(10,0,-12),vec(12,0,-15)],      // B split
    ];

    const ctAnchorsA = [
      {pos:vec(-8,0,10),  yaw:Math.PI*0.75},
      {pos:vec(0,0,2),    yaw:Math.PI*0.5},
      {pos:vec(10,0,-10), yaw:Math.PI*0.4},
      {pos:vec(18,0,12),  yaw:Math.PI*0.65},
    ];
    const ctAnchorsB = [
      {pos:vec(10,0,-10), yaw:Math.PI*0.45},
      {pos:vec(0,0,-2),   yaw:Math.PI*0.55},
      {pos:vec(-6,0,10),  yaw:Math.PI*0.78},
      {pos:vec(20,0,8),   yaw:Math.PI*0.6},
    ];

    function configureBots(){
      if (bots.length > 0) return; 

      let neededCT = 5;
      let neededT = 5;
      
      if (isMultiplayerRef.current) {
        if (!isHostRef.current) return; 
        const roomState = roomManager.getState();
        const teamSize = roomState.settings.teamSize || 5;
        const humanCT = roomState.players.filter(p => p.team === 'CT').length;
        const humanT = roomState.players.filter(p => p.team === 'T').length;
        neededCT = Math.max(0, teamSize - humanCT);
        neededT = Math.max(0, teamSize - humanT);
      } else {
        const team = playerTeamRef.current || 'CT';
        neededCT = team === 'CT' ? 4 : 5;
        neededT = team === 'T' ? 4 : 5;
      }

      console.log(`[MATCH] Spawning ${neededCT} CT and ${neededT} T bots. (Local Team: ${playerTeamRef.current})`);

      // Use authored wide-open 5v5 spawn plazas validated through findSafeSpawn (zero building glitches!)
      const getTeamSpawnSlots = (basePos: THREE.Vector3, isCT: boolean): THREE.Vector3[] => {
        const authored = isCT ? authoredCtSpawns : authoredTSpawns;
        if (authored.length >= 5) return authored.map((p) => p.clone());
        const y = basePos.y;
        return [
          basePos.clone(),
          new THREE.Vector3(basePos.x - 3.0, y, basePos.z - 2.0),
          new THREE.Vector3(basePos.x + 3.0, y, basePos.z - 2.0),
          new THREE.Vector3(basePos.x - 3.0, y, basePos.z + 2.0),
          new THREE.Vector3(basePos.x + 3.0, y, basePos.z + 2.0),
        ];
      };

      const safeBotSlot = (slot: THREE.Vector3): THREE.Vector3 => {
        if (!blockedAt(slot.x, slot.z, 0.65)) return slot.clone();
        const found = findSafeSpawn(slot, EYE);
        return vec(found.x, slot.y, found.z);
      };

      const ctSpawnSlots = getTeamSpawnSlots(CT_SPAWN_POS, true).map(safeBotSlot);
      const tSpawnSlots = getTeamSpawnSlots(T_SPAWN_POS, false).map(safeBotSlot);
      const tRoles = ['LEAD_L','SUPPORT_L','MID','SUPPORT_R','LEAD_R'];
      const ctRoles = ['A_ANCHOR','MID','B_ANCHOR','FLOAT','ROTATE'];
      
      const pTeam = player.team || 'CT';
      let ctSlot = pTeam === 'CT' ? 1 : 0;
      for (let i = 0; i < neededCT; i++) {
        const slotPos = ctSpawnSlots[ctSlot % ctSpawnSlots.length];
        ctSlot++;
        bots.push(makeBot('CT', slotPos, `CT-Bot${i+1}`, ctRoles[i] || 'FLOAT'));
      }

      let tSlot = pTeam === 'T' ? 1 : 0;
      for (let i = 0; i < neededT; i++) {
        const slotPos = tSpawnSlots[tSlot % tSpawnSlots.length];
        tSlot++;
        bots.push(makeBot('T', slotPos, `T-Bot${i+1}`, tRoles[i] || 'SUPPORT'));
      }

      const ts=bots.filter(b=>b.team==='T');
      if (player.team === 'T' && !isMultiplayerRef.current) {
        const carrier = Math.floor(Math.random() * (ts.length + 1));
        if (carrier === ts.length) player.hasBomb = true;
        else if (ts[carrier]) ts[carrier].hasBomb = true;
      } else if (ts.length > 0) {
        pick(ts.slice(0,3)).hasBomb=true;
      }

      // Per-round tactical strategy variety (bots pick shuffled safe lane routes with organic offsets!)
      const strategyRoll = Math.random();
      const tStrategy = strategyRoll < 0.30 ? 'RUSH' : strategyRoll < 0.65 ? 'SPLIT' : 'DEFAULT';
      const routes=(state.attackSite==='A'?routesA:routesB).slice();
      // Shuffle route assignments so bots don't run identical positions every round
      for (let i = routes.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [routes[i], routes[j]] = [routes[j], routes[i]];
      }
      const ctAnchors=state.attackSite==='A'?ctAnchorsA:ctAnchorsB;
      const isBotWall = (x: number, z: number) => blockedAt(x, z, 0.62);
      ts.forEach((bot,i)=>{
        const baseRoute = routes[i % routes.length] || routes[0];
        bot.route = baseRoute.map((p: THREE.Vector3, wi: number) => {
          const jitterR = wi === baseRoute.length - 1 ? 1.4 : 2.1;
          const safePt = pickSafeOpenPoint({ x: p.x, y: CT_SPAWN_POS.y, z: p.z }, jitterR, isBotWall, 10);
          return vec(safePt.x, CT_SPAWN_POS.y, safePt.z);
        });
        bot.routeIndex = 0;
        bot.anchor = (state.attackSite==='A'?A_SITE:B_SITE).clone();
        bot.strategy = tStrategy;
        bot.rushDelay = tStrategy === 'RUSH' ? rand(0, 0.65) : (bot.role === 'LEAD_R' ? rand(2.0, 4.2) : rand(0.3, 1.9));
      });
      const cts=bots.filter(b=>b.team==='CT');
      cts.forEach((bot,i)=>{
        const anchor=ctAnchors[i]||ctAnchors[0];
        bot.anchor.copy(anchor.pos);
        bot.anchor.y = CT_SPAWN_POS.y;
        bot.holdYaw=anchor.yaw;
      });
    }

    function botLoadout2(bot:any){ return botLoadout(bot.team); }

    function plantBomb(pos:THREE.Vector3,by:any){
      state.phase='planted';
      const mesh=new THREE.Group();
      const body=new THREE.Mesh(new THREE.BoxGeometry(0.44,0.2,0.32),new THREE.MeshStandardMaterial({color:0x2b2f35,metalness:0.3,roughness:0.54}));
      const led=new THREE.Mesh(new THREE.BoxGeometry(0.09,0.035,0.14),new THREE.MeshStandardMaterial({color:0x990000,emissive:new THREE.Color(0xff4d4d),emissiveIntensity:0.9}));
      const ant=new THREE.Mesh(new THREE.CylinderGeometry(0.008,0.008,0.22,8),new THREE.MeshStandardMaterial({color:0x888888,metalness:0.7}));
      ant.position.set(-0.12,0.14,0); led.position.set(0.1,0.06,0);
      mesh.add(body,led,ant);
      const baseY = (by.team === 'T' && by.name === playerNameRef.current) ? pos.y - EYE : pos.y;
      mesh.position.copy(pos);mesh.position.y=baseY + 0.14;shadowify(mesh);scene.add(mesh);
      state.bomb={pos:mesh.position.clone(),timer:40,mesh};
      dom.bombIcon.style.display='block';dom.bombIcon.classList.add('armed');
      by.hasBomb=false;droppedBomb=null;
      if(droppedBombMesh){
        scene.remove(droppedBombMesh);
        disposeObject3DResources(droppedBombMesh);
        droppedBombMesh=null;
      }
      emitSoundEvent(by.team === 'CT' || by.team === 'T' ? by.team : 'neutral', mesh.position, 'objective', 1.25);
      playBombPlant();
    }

    // ─── COMBAT HELPERS ─────────────────────────────────────────────────────────
    const hitmarkT: Record<string,any> = {};
    function showHitmark(headshot = false){
      dom.hitmark.style.opacity='1';
      dom.hitmark.style.transform='translate(-50%,-50%) scale(' + (headshot ? '1.4' : '1.1') + ')';
      clearScheduledTimeout(hitmarkT.hm);
      hitmarkT.hm=scheduleTimeout(()=>{
        dom.hitmark.style.opacity='0';
        dom.hitmark.style.transform='translate(-50%,-50%) scale(1)';
      }, 140);
      dom.crosshair.classList.add('game-crosshair-hit');
      clearScheduledTimeout(hitmarkT.cx);
      hitmarkT.cx=scheduleTimeout(()=>dom.crosshair.classList.remove('game-crosshair-hit'), 95);
      if (headshot) {
        audioSystem.playHeadshotDink();
      }
    }

    function showDamage(){
      dom.damage.style.boxShadow='inset 0 0 160px rgba(239,68,68,.75)';
      clearScheduledTimeout(hitmarkT.dmg);
      hitmarkT.dmg=scheduleTimeout(()=>dom.damage.style.boxShadow='inset 0 0 120px rgba(255,0,0,0)', 350);
    }

    function triggerKillstreakBanner(text: string, sub: string) {
      if (!dom.killstreak || !dom.killstreakText || !dom.killstreakSub) return;
      dom.killstreakText.textContent = text;
      dom.killstreakSub.textContent = sub;
      dom.killstreak.classList.add('show');
      clearScheduledTimeout(hitmarkT.ks);
      hitmarkT.ks = scheduleTimeout(() => {
        dom.killstreak.classList.remove('show');
      }, 2400);
    }

    function showMvpCard(winnerTeam: string, name: string, reason: string) {
      if (!dom.mvpCard || !dom.mvpName || !dom.mvpReason) return;
      dom.mvpName.textContent = name;
      dom.mvpReason.textContent = reason;
      dom.mvpCard.classList.add('show');
      clearScheduledTimeout(hitmarkT.mvp);
      hitmarkT.mvp = scheduleTimeout(() => {
        dom.mvpCard.classList.remove('show');
      }, 4200);
    }

    function muzzleFlash(){
      dom.flash.style.opacity='0.14';clearScheduledTimeout(hitmarkT.fl);hitmarkT.fl=scheduleTimeout(()=>dom.flash.style.opacity='0',45);
      if(activeViewMuzzle){
        viewMuzzleLight.position.copy(activeViewMuzzle.position);
        viewMuzzleLight.intensity = 2.4;
        clearScheduledTimeout(hitmarkT.vml);
        hitmarkT.vml = scheduleTimeout(() => { viewMuzzleLight.intensity = 0; }, 38);
      }
    }

    function spawnMuzzleFlashLight(position: THREE.Vector3, direction: THREE.Vector3) {
      const flashPos = position.clone().addScaledVector(direction, 0.45);
      worldMuzzleLight.position.copy(flashPos);
      worldMuzzleLight.intensity = 3.6;
      clearScheduledTimeout(hitmarkT.wml);
      hitmarkT.wml = scheduleTimeout(() => {
        worldMuzzleLight.intensity = 0;
      }, 35);
    }

    function spawnTracer(a:THREE.Vector3,b:THREE.Vector3,color=0xfff0a0){
      const geo=new THREE.BufferGeometry().setFromPoints([a,b]);
      let mat = tracerPlayerMat;
      if (color === 0xffe8aa) mat = tracerPlayerScopedMat;
      else if (color === 0xffd59c) mat = tracerTMat;
      else if (color === 0x9ad7ff) mat = tracerCTMat;
      const line=new THREE.Line(geo,mat); scene.add(line);
      scheduleTimeout(()=>{
        scene.remove(line);
        geo.dispose();
      },75);
    }

    function spawnImpact(pt:THREE.Vector3,c=0x27211c,normal?:THREE.Vector3){
      const hitWater = activeWaterBounds.some(
        (wb) => pt.x >= wb.minX && pt.x <= wb.maxX && pt.z >= wb.minZ && pt.z <= wb.maxZ && Math.abs(pt.y - wb.y) < 0.35
      );
      const n = normal && normal.lengthSq() > 0.01 ? normal.clone().normalize() : new THREE.Vector3(0, 1, 0);

      if (hitWater) {
        // Water splash droplets + expanding ripple ring
        const splashMat = new THREE.MeshBasicMaterial({ color: 0xbff2ff, transparent: true, opacity: 0.78 });
        const splashGroup = new THREE.Group();
        splashGroup.position.copy(pt);
        for (let i = 0; i < 7; i++) {
          const drop = new THREE.Mesh(new THREE.SphereGeometry(0.032, 5, 5), splashMat);
          drop.position.set(rand(-0.14, 0.14), rand(0.04, 0.24), rand(-0.14, 0.14));
          splashGroup.add(drop);
        }
        scene.add(splashGroup);
        scheduleTimeout(() => {
          scene.remove(splashGroup);
          disposeObject3DResources(splashGroup);
        }, 420);
        return;
      }

      const mat = (c === 0x33271d) ? impactMatBot : impactMatDefault;
      const m=new THREE.Mesh(impactGeo,mat);
      m.position.copy(pt).addScaledVector(n, 0.01);
      scene.add(m);
      
      // Surface-normal aligned spark & dust puff burst
      const sparksGroup = new THREE.Group();
      sparksGroup.position.copy(pt);
      const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd060 });
      const dustMat = new THREE.MeshBasicMaterial({ color: 0xc2b8a8, transparent: true, opacity: 0.55 });
      for (let i = 0; i < 6; i++) {
        const isDust = i >= 4;
        const spark = new THREE.Mesh(
          new THREE.SphereGeometry(isDust ? 0.045 : 0.022, 4, 4),
          isDust ? dustMat : sparkMat,
        );
        spark.position.set(
          n.x * rand(0.03, 0.14) + rand(-0.07, 0.07),
          n.y * rand(0.03, 0.14) + rand(-0.04, 0.08),
          n.z * rand(0.03, 0.14) + rand(-0.07, 0.07),
        );
        sparksGroup.add(spark);
      }
      scene.add(sparksGroup);

      scheduleTimeout(()=>{
        scene.remove(m);
        scene.remove(sparksGroup);
        disposeObject3DResources(sparksGroup);
      },2400);
    }

    function spawnBlood(pt:THREE.Vector3){
      const g=new THREE.Group();
      for(let i=0;i<10;i++){
        const p=new THREE.Mesh(bloodGeo,bloodMat);
        p.scale.setScalar(0.038 + Math.random() * 0.035);
        p.position.set(rand(-0.15,0.15),rand(-0.08,0.15),rand(-0.15,0.15));
        g.add(p);
      }
      g.position.copy(pt);scene.add(g);
      scheduleTimeout(()=>{
        scene.remove(g);
        disposeObject3DResources(g);
      },650);
    }
    function getCameraDir(){ const v=new THREE.Vector3(0,0,-1);v.applyEuler(new THREE.Euler(player.pitch,player.yaw,0,'YXZ'));return v; }

    function weaponDamage(w:any,part:string,dist:number,scoped:boolean){
      let dmg=w.dmg*(part==='head'?w.headMul:1);
      dmg*=1-clamp(dist/w.range,0,1.25)*0.12;
      if(w.scoped&&!scoped)dmg*=0.92;
      return Math.max(1,dmg);
    }
    function applyArmor(target:any,dmg:number,w:any,part:string){
      const armored=target.armor>0&&(part!=='head'||target.helmet);
      if(!armored)return dmg;
      const pen=clamp(w.armorPen??0.7,0.4,1);
      const absorbed=dmg*(1-pen)*(part==='head'?0.7:0.9);
      target.armor=Math.max(0,target.armor-absorbed*1.1);
      return Math.max(1,dmg-absorbed*0.55);
    }

    const _vBotEye = new THREE.Vector3();
    const _vTargetEye = new THREE.Vector3();
    const _vTargetChest = new THREE.Vector3();
    const _vAimTarget = new THREE.Vector3();
    const _vRayPoint = new THREE.Vector3();
    const _vPlayerBase = new THREE.Vector3();
    const _vCoverP = new THREE.Vector3();
    const _vCoverEye = new THREE.Vector3();
    const _vNextPos = new THREE.Vector3();
    const _vSideDir = new THREE.Vector3();
    const _vSharedChokepoints = new Map<number, string>();

    function shootRay(origin:THREE.Vector3,dir:THREE.Vector3,range:number,shooter:any){
      raycaster.set(origin,dir);raycaster.far=range;
      let best:any=null;
      const shooterTeam = shooter === 'player' ? player.team : shooter.team;
      
      // 1. Check world wall raycast via BVH to strictly prevent bullets passing through walls
      const bvhHit = mapBVH.raycast(origin, dir, range);
      let maxDist = range;
      if (bvhHit && bvhHit.dist <= range) {
        maxDist = bvhHit.dist;
        best = { dist: bvhHit.dist, isWall: true, point: bvhHit.point.clone(), normal: bvhHit.normal };
      }

      // 2. Check hits on bots using AABB hitboxes (only closer than wall!)
      for(const bot of bots){
        if(!bot.alive||bot===shooter||bot.team===shooterTeam)continue;
        const hitPart = findHitPart(origin, dir, bot.obj.position);
        if (hitPart && hitPart.distance <= maxDist) {
          if (!best || hitPart.distance < best.dist) {
            const hitPoint = _vRayPoint.copy(origin).addScaledVector(dir, hitPart.distance);
            best = { dist: hitPart.distance, bot, part: hitPart.part, point: hitPoint.clone() };
          }
        }
      }
      
      // 3. Check hits on local player (only closer than wall!)
      if(shooter!=='player'&&player.alive&&shooterTeam!==player.team){
        const feetY = player.pos.y - (player.height || (player.crouch ? CROUCH_HEIGHT : PLAYER_HEIGHT));
        _vPlayerBase.set(player.pos.x, feetY, player.pos.z);
        const hitPart = findHitPart(origin, dir, _vPlayerBase);
        if (hitPart && hitPart.distance <= maxDist) {
          if (!best || hitPart.distance < best.dist) {
            const hitPoint = _vRayPoint.copy(origin).addScaledVector(dir, hitPart.distance);
            best = { dist: hitPart.distance, isPlayer: true, part: hitPart.part, point: hitPoint.clone() };
          }
        }
      }
      
      // 4. Check hits on remote players (only closer than wall!)
      for(const [id, remote] of remotePlayers.entries()) {
         if (remote.hp <= 0 || remote.team === shooterTeam) continue;
         const hitPart = findHitPart(origin, dir, remote.obj.position);
         if (hitPart && hitPart.distance <= maxDist) {
           const hitPoint = _vRayPoint.copy(origin).addScaledVector(dir, hitPart.distance);
           if (!best || hitPart.distance < best.dist) {
             best = { dist: hitPart.distance, remoteId: id, remote, part: hitPart.part, point: hitPoint.clone() };
           }
         }
      }

      return best;
    }

    function addKillfeed(killer:any,victim:any,weapon:string, headshot = false){
      const e=document.createElement('div');e.className='game-kf';
      const killerName = document.createElement('span');
      killerName.className = 'game-kf-a';
      killerName.style.color = killer.team==='CT'?'#87b9ff':'#f0a366';
      killerName.textContent = killer.name || 'YOU';
      const weaponName = document.createElement('span');
      weaponName.className = 'game-kf-b';
      weaponName.textContent = `[${weapon}]`;
      const hsSpan = document.createElement('span');
      if (headshot) {
        hsSpan.className = 'game-kf-hs';
        hsSpan.textContent = ' 🎯';
      }
      const victimName = document.createElement('span');
      victimName.className = 'game-kf-a';
      victimName.style.color = victim.team==='CT'?'#87b9ff':'#f0a366';
      victimName.textContent = victim.name || 'YOU';
      e.append(killerName, weaponName, hsSpan, victimName);
      dom.killfeed.appendChild(e);scheduleTimeout(()=>e.remove(),5000);
    }

    function applyDamageToBot(bot:any,dmg:number,remainingArmor:number,w:any,killer:any,part:string,hitPoint:THREE.Vector3){
      if(!bot.alive)return;
      const isHeadshot = part === 'head';
      bot.hp = Math.max(0, bot.hp - dmg);
      bot.armor = remainingArmor;
      bot.damagedT=0;
      if(bot.hp<=0){
        bot.alive=false;bot.obj.visible=false;
        bot.deaths++;
        if(killer==='player') {
          player.kills++;
          player.roundKills++;
          if (isHeadshot) player.roundHeadshots++;

          // Kill chime & streak announcers
          audioSystem.playKillChime(player.roundKills);
          let bannerText = '';
          const subText = `ELIMINATED ${bot.name}`;
          if (player.roundKills === 2) { bannerText = '★ DOUBLE KILL ★'; audioSystem.playAnnouncerVoice('doubleKill'); }
          else if (player.roundKills === 3) { bannerText = '🔥 TRIPLE KILL 🔥'; audioSystem.playAnnouncerVoice('tripleKill'); }
          else if (player.roundKills === 4) { bannerText = '⚡ QUAD KILL ⚡'; audioSystem.playAnnouncerVoice('quadKill'); }
          else if (player.roundKills >= 5) { bannerText = '👑 ACE - 5K RAMPAGE! 👑'; audioSystem.playAnnouncerVoice('ace'); }
          else if (isHeadshot) { bannerText = '🎯 HEADSHOT!'; audioSystem.playAnnouncerVoice('headshot'); }

          if (bannerText) triggerKillstreakBanner(bannerText, subText);
        }
        else if(killer?.kills !== undefined) killer.kills++;
        if(bot.hasBomb){const p=bot.obj.position.clone();const bY=bot.obj.position.y;droppedBomb={pos:p,baseY:bY};spawnDroppedBomb(p,bY);}
        if(bot.weapon!=='knife') createDroppedWeapon(bot.weapon,bot.obj.position.clone(),bot.ammoMag,0, bot.obj.position.y);
        spawnBlood(hitPoint);
        addKillfeed({name:killer==='player'?'YOU':killer.name,team:killer==='player'?player.team:killer.team},bot,w.name, isHeadshot);
        if(killer==='player')player.money=Math.min(16000,player.money+(w.reward||300));
        // Raise tactical danger cost on nearby nav nodes so bots flank around killzones
        if (navGraph) {
          const deadNode = findNearestNode(navGraph, bot.obj.position);
          if (deadNode) {
            navDangerMap.set(deadNode.id, (navDangerMap.get(deadNode.id) ?? 0) + 12);
          }
        }
        // Alert teammates with trade-frag priority
        const radius = 28;
        const killerPos = killer === 'player' ? player.pos.clone() : (killer?.obj?.position.clone() ?? bot.obj.position.clone());
        bots.filter(b => b.alive && b.team === bot.team && b.obj.position.distanceTo(bot.obj.position) < radius).forEach(b => {
          b.lastSeenPos = killerPos.clone();
          b.lastSeenT = 0;
          b.tradeFragTarget = killerPos.clone();
          if (b.combatSnapshot) b.combatSnapshot.state = 'engaging';
          b.stateT = 0;
        });
        checkRoundEnd();
      }
      updateHUD();
    }

    function damagePlayerWithDetails(dmg:number,remainingArmor:number,byBot:any,w:any,part:string){
      if(!player.alive)return;
      player.hp = Math.max(0, player.hp - dmg);
      player.armor = remainingArmor;
      player.inspecting = false; player.inspectT = 0; // Cancel weapon inspect on hit
      showDamage();
      player.shake = Math.min(1.0, (player.shake || 0) + clamp(dmg / 55, 0.18, 0.72));
      if (player.hp > 0 && player.hp < 30) {
        audioSystem.playLowHpHeartbeat();
      }
      if(player.hp<=0){
        player.alive=false;player.hp=0;player.scoped=false;document.exitPointerLock();
        player.deaths++;
        if(player.hasBomb){player.hasBomb=false;const p=player.pos.clone();const bY=player.pos.y-EYE;droppedBomb={pos:p,baseY:bY};spawnDroppedBomb(p,bY);}
        if(byBot?.kills !== undefined) byBot.kills++;
        if(byBot?.obj){
          const killerPos = byBot.obj.position.clone();
          bots.filter(b => b.alive && b.team === player.team).forEach(teammate => {
            if (teammate.obj.position.distanceTo(player.pos) < 28) {
              teammate.lastSeenPos = killerPos.clone();
              teammate.lastSeenT = 0;
              teammate.tradeFragTarget = killerPos.clone();
              if (teammate.combatSnapshot) teammate.combatSnapshot.state = 'engaging';
            }
          });
        }
        addKillfeed({name:byBot.name,team:byBot.team},{name:'YOU',team:player.team},w.name, part==='head');
        checkRoundEnd();
      }
      updateHUD();
    }

    function checkRoundEnd(){
      if(state.phase!=='live'&&state.phase!=='planted')return;
      const ctA=(player.alive&&player.team==='CT'?1:0)+bots.filter(b=>b.alive&&b.team==='CT').length;
      const tA=(player.alive&&player.team==='T'?1:0)+bots.filter(b=>b.alive&&b.team==='T').length;
      if(state.phase==='planted'){
        if(ctA===0)return endRound('T','Bomb planted · CTs eliminated');
        if(tA===0&&!state.bomb)return endRound('CT','Terrorists eliminated');
      } else {
        if(tA===0)return endRound('CT','Terrorists eliminated');
        if(ctA===0)return endRound('T','CTs eliminated');
      }
    }

    function reload(){
      const w=activeWeapon();if(w.type!=='gun'||player.reloading)return;
      const a=ammoFor(player.weapon);if(a.reserve<=0||a.mag>=a.magSize)return;
      player.reloading=true;player.reloadT=w.reload;player.reloadWeapon=player.weapon;player.scoped=false;
    }
    function finishReload(){
      if(!player.reloadWeapon)return;
      const a=ammoFor(player.reloadWeapon);const n=a.magSize-a.mag;const g=Math.min(n,a.reserve);
      a.mag+=g;a.reserve-=g;player.reloading=false;player.reloadWeapon=null;
    }

    // ─── PLAYER INPUT ───────────────────────────────────────────────────────────
    const keys:Record<string,boolean>={};
    let mouseLocked=false,mouseDown=false,mousePressed=false,interactPressed=false;
    const onKD=(e:KeyboardEvent)=>{
      keys[e.code]=true;
      if(e.code==='Tab'){e.preventDefault();state.scoreboardOpen=true;updateHUD();return;}
      if(e.repeat)return;
      unlockAudio();
      if(e.code==='KeyB'&&state.phase==='freeze'&&player.alive)setBuyOpen(!state.buyOpen);
      if(state.buyOpen){
        const n = e.code.startsWith('Digit') ? Number(e.code.slice(5)) : 0;
        const item = n > 0 ? BUY_ITEMS()[n - 1] : null;
        if(item){e.preventDefault();buyItem(item);return;}
        if(e.code==='Escape'){setBuyOpen(false);return;}
      }
      if(e.code==='Digit1'){ player.inspecting=false; player.inspectT=0; equipSlot('primary'); }
      if(e.code==='Digit2'){ player.inspecting=false; player.inspectT=0; equipSlot('sidearm'); }
      if(e.code==='Digit3'){ player.inspecting=false; player.inspectT=0; equipSlot('knife'); }
      if(e.code==='KeyR'){ player.inspecting=false; player.inspectT=0; reload(); }
      if(e.code==='KeyG'){ player.inspecting=false; player.inspectT=0; dropCurrentWeapon(); }
      if(e.code==='KeyF'&&player.alive&&!player.scoped&&!player.reloading){
        player.inspecting = true;
        player.inspectT = 0;
        audioSystem.playInspectSound();
      }
      if(e.code==='KeyE')interactPressed=true;
      // Spectator: cycle through alive teammates when dead
      if(!player.alive&&state.started){
        if(e.code==='Mouse0'||e.code==='ArrowRight'||e.code==='Space'){state.specIdx++;state.specIdx=Math.max(0,state.specIdx);}
        if(e.code==='ArrowLeft'){state.specIdx=Math.max(0,state.specIdx-1);}
      }
    };
    const onKU=(e:KeyboardEvent)=>{ keys[e.code]=false;if(e.code==='Tab'){e.preventDefault();state.scoreboardOpen=false;updateHUD();} };
    const onMD=(e:MouseEvent)=>{ unlockAudio(); if(e.button===0){mouseDown=true;mousePressed=true;} };
    const onMU=(e:MouseEvent)=>{ if(e.button===0){mouseDown=false;mousePressed=false;player.recoilIdx=Math.max(0,player.recoilIdx-1);} };
    const onPD=(e:PointerEvent)=>{ unlockAudio(); if(e.button===2){e.preventDefault();const w=activeWeapon();if(w.scoped){player.scoped=!player.scoped;playScopeToggle(player.scoped);}} };
    const onCM=(e:MouseEvent)=>{ if(e.target===renderer.domElement)e.preventDefault(); };
    const onMM=(e:MouseEvent)=>{
      if(!mouseLocked)return;
      const s=0.0022;
      player.yaw-=e.movementX*s;
      player.pitch-=e.movementY*s;
      player.pitch=clamp(player.pitch,-Math.PI/2+0.01,Math.PI/2-0.01);
      mouseVelX += e.movementX;
      mouseVelY += e.movementY;
    };
    const onPLC=()=>{ mouseLocked=document.pointerLockElement===renderer.domElement; };
    addEventListener('keydown',onKD);addEventListener('keyup',onKU);
    addEventListener('mousedown',onMD);addEventListener('mouseup',onMU);
    addEventListener('pointerdown',onPD);addEventListener('contextmenu',onCM);
    addEventListener('mousemove',onMM);document.addEventListener('pointerlockchange',onPLC);

    function requestAimLock(){
      try{
        const req = renderer.domElement.requestPointerLock();
        if(req && typeof (req as Promise<void>).catch === 'function') void (req as Promise<void>).catch(()=>{});
      } catch {}
    }

    function enterMatch(){
      unlockAudio();
      dom.hud.style.display='block';
      player.team=playerTeamRef.current;
      if(dom.playerTag){dom.playerTag.textContent=`${playerNameRef.current} · ${player.team}`;}
      
      // Ensure local hands match the selected team
      syncViewModel(player.weapon, player.team);
      
      state.started=true;state.matchOver=false;
      requestAimLock();
      console.log(`Entering match as ${player.team}...`);
      startRound();
    }
    enterMatchRef.current=enterMatch;
    const onCanvasClick = () => { if(state.started&&player.alive&&!state.buyOpen&&!mouseLocked) requestAimLock(); };
    renderer.domElement.addEventListener('click', onCanvasClick);

    // ─── PLAYER PHYSICS ──────────────────────────────────────────────────────────
    function moveWithCollision(pos:THREE.Vector3,vel:THREE.Vector3,dt:number,r:number,eyeH:number){
      const try1=(ax:'x'|'y'|'z')=>{
        const n=pos.clone();n[ax]+=vel[ax]*dt;
        const mn=vec(n.x-r,n.y-eyeH,n.z-r),mx=vec(n.x+r,n.y+0.1,n.z+r);
        for(const c of colliders){ if(mn.x<c.max.x&&mx.x>c.min.x&&mn.y<c.max.y&&mx.y>c.min.y&&mn.z<c.max.z&&mx.z>c.min.z){
          if(ax==='y'){
            if(vel.y<0){pos.y=c.max.y+eyeH;vel.y=0;return true;}
            else if(vel.y>0){pos.y=c.min.y-0.1;vel.y=0;return false;}
          }
          vel[ax]=0;return true;
        } }
        pos[ax]=n[ax];
        return false;
      };
      try1('x');try1('z');const hit=try1('y');
      // Enforce map boundaries clamping to [-60.0, 60.0]
      if (pos.x < -60.0) { pos.x = -60.0; vel.x = 0; }
      else if (pos.x > 60.0) { pos.x = 60.0; vel.x = 0; }
      if (pos.z < -60.0) { pos.z = -60.0; vel.z = 0; }
      else if (pos.z > 60.0) { pos.z = 60.0; vel.z = 0; }
      if(pos.y<CT_SPAWN_POS.y+eyeH){pos.y=CT_SPAWN_POS.y+eyeH;vel.y=0;return true;}
      return hit;
    }

    function applyGroundFriction(dt:number, friction:number){
      const next = applyGroundFrictionToVelocity({ x: player.vel.x, z: player.vel.z }, dt, friction);
      player.vel.x = next.x;
      player.vel.z = next.z;
    }

    function acceleratePlayer(wish:THREE.Vector3,wishSpeed:number,accel:number,dt:number){
      const current=player.vel.dot(wish);
      const add=wishSpeed-current;
      if(add<=0)return;
      player.vel.addScaledVector(wish,Math.min(add,accel*wishSpeed*dt));
    }

    function capHorizontalSpeed(maxSpeed:number){
      const speed=hspd(player.vel);
      if(speed<=maxSpeed)return;
      const scale=maxSpeed/speed;
      player.vel.x*=scale;player.vel.z*=scale;
    }

    function counterStrafe(fwd:THREE.Vector3,rgt:THREE.Vector3){
      const next = applyCounterStrafeToVelocity(
        { x: player.vel.x, z: player.vel.z },
        { x: fwd.x, z: fwd.z },
        { x: rgt.x, z: rgt.z },
        {
          forward: !!keys.KeyW,
          backward: !!keys.KeyS,
          left: !!keys.KeyA,
          right: !!keys.KeyD,
        },
      );
      player.vel.x = next.x;
      player.vel.z = next.z;
    }

    function playerShoot(){
      const w=activeWeapon();if(w.type==='melee')return false;
      if(player.shootCD>0||player.reloading)return false;
      const a=ammoFor(player.weapon);if(a.mag<=0){reload();return false;}
      a.mag--;player.shootCD=w.cd;
      player.pitch-=computePitchKick(w, player.recoilIdx);
      player.pitch=clamp(player.pitch,-Math.PI/2+0.01,Math.PI/2-0.01);
      player.recoilIdx=advanceRecoilIndex(w, player.recoilIdx);
      player.cameraPunch = CAMERA_PUNCH_PITCH;
      
      const spd=hspd(player.vel),mr=clamp(spd/(w.moveSpeed||5),0,1.4);
      const spread=computePlayerSpread(w, {
        horizontalSpeedRatio: mr,
        recoilIndex: player.recoilIdx,
        onGround: player.onGround,
        crouched: player.crouch,
        scoped: player.scoped,
        timeSinceStationary: player.timeSinceStationary,
        timeSinceJump: player.timeSinceJump,
        speed: spd,
        maxSpeed: w.moveSpeed || 5.2,
      });
      const dir=getCameraDir();
      dir.x+=(Math.random()-.5)*spread;dir.y+=(Math.random()-.5)*spread;dir.z+=(Math.random()-.5)*spread;dir.normalize();
      muzzleFlash();playGunshot(player.weapon);
      emitSoundEvent(player.team, camera.position, 'gunshot', w.scoped ? 1.15 : 1);
      spawnMuzzleFlashLight(camera.position, dir);
      
      const hit=shootRay(camera.position,dir,w.range,'player');
      if(hit){
        spawnTracer(camera.position,hit.point,w.scoped?0xffe8aa:0xfff0a0);
        if(hit.bot){
          const dmgRes = computeDamage({
            baseDamage: w.scoped && !player.scoped ? w.dmg * 0.92 : w.dmg,
            bodyPart: hit.part as BodyPart,
            armorPenetration: w.armorPen ?? 0.7,
            targetArmor: hit.bot.armor,
            targetHasHelmet: hit.bot.helmet,
            distance: hit.dist,
            maxRange: w.range,
          });
          applyDamageToBot(hit.bot, dmgRes.damage, dmgRes.remainingArmor, w, 'player', hit.part, hit.point);
          showHitmark(dmgRes.isHeadshot);
          playHitSound(dmgRes.isHeadshot);
        }
        else if(hit.remoteId) {
          const dmgRes = computeDamage({
            baseDamage: w.scoped && !player.scoped ? w.dmg * 0.92 : w.dmg,
            bodyPart: hit.part as BodyPart,
            armorPenetration: w.armorPen ?? 0.7,
            targetArmor: hit.remote.armor || 0,
            targetHasHelmet: hit.remote.helmet || false,
            distance: hit.dist,
            maxRange: w.range,
          });
          showHitmark(dmgRes.isHeadshot); playHitSound(dmgRes.isHeadshot); spawnBlood(hit.point);
          roomManager.sendUpdate({
            type: 'DAMAGE',
            targetId: hit.remoteId,
            damage: dmgRes.damage,
            killerId: roomManager.getMyId(),
            weapon: player.weapon,
            part: hit.part
          });
        }
        else if(hit.isWall)spawnImpact(hit.point, 0x27211c, hit.normal);
      } else spawnTracer(camera.position,camera.position.clone().add(dir.multiplyScalar(w.range)));
      updateHUD();return true;
    }

    function updatePlayer(dt:number){
      // Spectator camera when dead
      if(!player.alive && state.started && !state.matchOver) {
        const friendlyBots = bots.filter(b => b.alive && b.team === player.team);
        if(friendlyBots.length > 0) {
          state.specIdx = state.specIdx % friendlyBots.length;
          const spec = friendlyBots[state.specIdx];
          state.specTarget = spec;
          syncViewModel(spec.weapon, spec.team as Team);
          const specEye = spec.obj.position.clone(); specEye.y += 1.55;
          camera.position.lerp(specEye, 0.08);
          const lookDir = spec.aimDir || new THREE.Vector3(0, 0, -1);
          const lookAt = specEye.clone().add(lookDir);
          camera.lookAt(lookAt);
          viewModel.visible = true;
        } else {
          state.specTarget = null;
          viewModel.visible = false;
        }
        return;
      }
      state.specTarget = null;
      syncViewModel(player.weapon, player.team);
      if(!state.started||state.matchOver||!player.alive)return;
      const w=activeWeapon();const ce=mouseLocked&&!state.buyOpen;
      player.crouch=!!keys.ControlLeft;player.walking=!!(keys.ShiftLeft||keys.ShiftRight);
      player.stepNoiseCd=Math.max(0,player.stepNoiseCd-dt);
      const sb=computeMovementSpeed(w.moveSpeed||5.2, {
        crouched: player.crouch,
        walking: player.walking,
        scoped: player.scoped,
      });
      const wish=new THREE.Vector3();
      const fwd=new THREE.Vector3(-Math.sin(player.yaw),0,-Math.cos(player.yaw));
      const rgt=new THREE.Vector3(Math.cos(player.yaw),0,-Math.sin(player.yaw));
      if(ce){if(keys.KeyW)wish.add(fwd);if(keys.KeyS)wish.sub(fwd);if(keys.KeyD)wish.add(rgt);if(keys.KeyA)wish.sub(rgt);}
      const hasWish=wish.lengthSq()>0;
      if(hasWish)wish.normalize();
      if(ce&&keys.Space)player.jumpBuffer=0.105;
      else player.jumpBuffer=Math.max(0,player.jumpBuffer-dt);
      if(player.onGround){
        player.coyoteTime = 0.11;
        if(ce)counterStrafe(fwd,rgt);
        if(!(ce&&player.jumpBuffer>0))applyGroundFriction(dt,hasWish?5.6:8.4);
      } else {
        player.coyoteTime = Math.max(0, (player.coyoteTime || 0) - dt);
      }
      if(hasWish){
        acceleratePlayer(wish,player.onGround?sb:sb*0.92,player.onGround?15.2:3.15,dt);
        capHorizontalSpeed(player.onGround?sb:sb*1.16);
      } else if(!player.onGround) {
        player.vel.x*=Math.max(0,1-0.18*dt);player.vel.z*=Math.max(0,1-0.18*dt);
      }
      const spd=hspd(player.vel);
      if(player.onGround&&hasWish&&spd>1.25){
        playFootstep(clamp(spd/sb,0,1.3),player.walking||player.crouch);
        if(player.stepNoiseCd<=0){
          emitSoundEvent(player.team, player.pos, 'footstep', player.walking||player.crouch ? 0.45 : 0.72);
          player.stepNoiseCd=player.walking||player.crouch?0.48:0.34;
        }
      }
      const canCoyoteJump = player.onGround || (player.coyoteTime || 0) > 0;
      if(ce&&canCoyoteJump&&player.jumpBuffer>0){
        player.vel.y=6.95;player.onGround=false;player.coyoteTime=0;player.jumpBuffer=0;player.scoped=false;
      }
      // First-shot accuracy tracking
      if (spd < 0.1) {
        player.timeSinceStationary = (player.timeSinceStationary || 0) + dt;
      } else {
        player.timeSinceStationary = 0;
      }
      if (player.onGround) {
        player.timeSinceJump = (player.timeSinceJump || 0) + dt;
      } else {
        player.timeSinceJump = 0;
      }

      player.vel.y-=22*dt;
      const wasG=player.onGround;
      const fallSpeed=Math.abs(player.vel.y);

      // Smooth crouch lerping
      const oldHeight = player.height !== undefined ? player.height : (player.crouch ? CROUCH_HEIGHT : PLAYER_HEIGHT);
      player.height = lerpCrouchHeight(oldHeight, player.crouch ? CROUCH_HEIGHT : PLAYER_HEIGHT, dt, 12);
      const dHeight = player.height - oldHeight;
      player.pos.y += dHeight;

      // Capsule movement physics
      const moveRes = moveWithCapsuleCollision(
        { x: player.pos.x, y: player.pos.y, z: player.pos.z },
        { x: player.vel.x, y: player.vel.y, z: player.vel.z },
        dt,
        { radius: 0.3, height: player.height },
        spatialGrid.getCollidersInRadius(player.pos.x, player.pos.z, 2.5)
      );

      player.pos.set(moveRes.position.x, moveRes.position.y, moveRes.position.z);
      player.vel.set(moveRes.velocity.x, moveRes.velocity.y, moveRes.velocity.z);
      player.onGround = moveRes.onGround;

      // Apply floor clamp
      if (player.pos.y < CT_SPAWN_POS.y + player.height) {
        player.pos.y = CT_SPAWN_POS.y + player.height;
        player.vel.y = 0;
        player.onGround = true;
      }

      if(!wasG&&player.onGround){
        player.landBob=1;
        playLandSound(clamp(fallSpeed/6.5,0.7,1.3));
        // Subtle landing slowdown & heavy fall damage physics
        if (fallSpeed > 6.5) {
          player.vel.x *= 0.78;
          player.vel.z *= 0.78;
        }
        if (fallSpeed > 11.8 && player.alive) {
          const fallDmg = Math.round((fallSpeed - 10.5) * 6.5);
          player.hp = Math.max(1, player.hp - fallDmg);
          player.shake = Math.min(1.0, (player.shake || 0) + 0.45);
          showDamage();
        }
      }
      player.landBob=Math.max(0,player.landBob-dt*5);
      player.shake=Math.max(0,(player.shake||0)-dt*3.8);

      // Visual camera punch + subtle impact shake
      player.cameraPunch = Math.max(0, (player.cameraPunch || 0) - dt * (1000 / CAMERA_PUNCH_RECOVERY_MS) * CAMERA_PUNCH_PITCH);
      const shakeAmp = (player.shake || 0) * 0.018;
      const shakePitch = shakeAmp > 0.0005 ? (Math.random() - 0.5) * shakeAmp : 0;
      const shakeRoll = shakeAmp > 0.0005 ? (Math.random() - 0.5) * shakeAmp * 1.4 : 0;

      camera.position.copy(player.pos);
      camera.rotation.set(player.pitch - (player.cameraPunch || 0) + shakePitch, player.yaw, shakeRoll, 'YXZ');
      if(player.shootCD>0)player.shootCD-=dt;
      if(player.reloading){player.reloadT-=dt;if(player.reloadT<=0)finishReload();}
      player.shooting = mouseDown;
      if(ce){const wa=w.auto&&mouseDown;const ws=!w.auto&&mousePressed;if(wa||ws){const f=playerShoot();if(f&&!w.auto)mousePressed=false;}}
      if(!mouseDown)mousePressed=false;
      if(!mouseDown&&player.recoilIdx>0&&player.shootCD<=0)player.recoilIdx=recoverRecoilIndex(player.recoilIdx, dt);
      handleInteractions(dt,ce);interactPressed=false;
    }

    // ─── IMPROVED BOT AI ────────────────────────────────────────────────────────
    function losClear(from:THREE.Vector3,to:THREE.Vector3){
      return mapBVH.losClear(from, to);
    }

    function findEnemy(bot:any){
      const isT=bot.team==='T';
      const targets=[
        ...(isT?bots.filter(b=>b.alive&&b.team==='CT'):[bots.filter(b=>b.alive&&b.team==='T')].flat()),
        ...(player.alive&&player.team!==bot.team?[{isPlayer:true,pos:player.pos,obj:null}]:[] )
      ];
      let best:any=null,bd=999;
      const myEye = _vBotEye.copy(bot.obj.position);
      myEye.y += 1.45;

      const botYaw = bot.obj.rotation.y;
      const botFwdX = Math.sin(botYaw);
      const botFwdZ = Math.cos(botYaw);

      for(const e of targets){
        const isP = Boolean((e as any).isPlayer);
        // Player pos is already camera/eye level; bot position is ground/feet level
        const targetEye = _vTargetEye;
        const targetChest = _vTargetChest;
        if (isP) {
          targetEye.copy((e as any).pos);
          targetChest.copy((e as any).pos);
          targetChest.y -= 0.35;
        } else {
          targetEye.copy((e as any).obj.position);
          targetEye.y += 1.45;
          targetChest.copy((e as any).obj.position);
          targetChest.y += 1.05;
        }

        const dx = targetEye.x - myEye.x;
        const dz = targetEye.z - myEye.z;
        const dSq = dx * dx + dz * dz;
        // Fast distance culling (max 62m)
        if (dSq > 3844) continue;

        // Fast FOV culling: if enemy is behind bot and bot has not taken damage or heard sound recently
        const d = Math.sqrt(dSq + (targetEye.y - myEye.y) * (targetEye.y - myEye.y));
        if (d > 10 && (bot.damagedT ?? 99) > 1.8 && (bot.heardSoundAge ?? 99) > 1.5) {
          const invD = 1 / Math.max(0.1, Math.sqrt(dSq));
          const dot = (dx * invD) * botFwdX + (dz * invD) * botFwdZ;
          if (dot < -0.25) continue;
        }

        // Fast check chest first; only check head if chest blocked and closer than 35m
        const canSee = losClear(myEye, targetChest) || (d < 35 && losClear(myEye, targetEye));
        if(!canSee) continue;

        if(d < bd){
          bd = d;
          best = { ent: e, pos: targetEye.clone(), dist: d, isPlayer: isP };
        }
      }
      if(best){
        bot.lastSeenPos = best.pos.clone();
        bot.lastSeenT = 0;
        const calloutRadius = 14 + (bot.coordination ?? 0.5) * 16;
        for (const b of bots) {
          if (b.alive && b.team === bot.team && b !== bot && b.obj.position.distanceTo(bot.obj.position) < calloutRadius) {
            if (!b.lastSeenPos || b.lastSeenT > 0.6) {
              b.lastSeenPos = best.pos.clone();
              b.lastSeenT = Math.min(b.lastSeenT, 0.35);
            }
          }
        }
      }
      return best;
    }

    function botCollides(pos:THREE.Vector3){
      return blockedAt(pos.x,pos.z,0.46);
    }

    function botMoveDirect(bot:any,target:THREE.Vector3,dt:number,speed=3.2){
      tempV1.copy(target).sub(bot.obj.position);tempV1.y=0;
      const d=tempV1.length();if(d<0.32)return true;
      tempV1.multiplyScalar(1/d);

      const ox = bot.obj.position.x;
      const oz = bot.obj.position.z;
      const stepDist = Math.min(d, speed * dt);
      const baseAngle = Math.atan2(tempV1.z, tempV1.x);

      // Multi-angle obstacle feeler steering so bots smoothly curve AROUND walls & corners
      const feelerOffsets = [0, 0.56, -0.56, 1.08, -1.08, 1.65, -1.65];
      let chosenX = ox, chosenZ = oz;
      let moved = false;

      for (const off of feelerOffsets) {
        const ang = baseAngle + off;
        const dx = Math.cos(ang);
        const dz = Math.sin(ang);
        const probeX = ox + dx * Math.max(stepDist, 0.35);
        const probeZ = oz + dz * Math.max(stepDist, 0.35);
        if (!blockedAt(probeX, probeZ, 0.46)) {
          const candX = ox + dx * stepDist;
          const candZ = oz + dz * stepDist;
          if (!blockedAt(candX, candZ, 0.44)) {
            chosenX = candX;
            chosenZ = candZ;
            moved = true;
            break;
          }
        }
      }

      if (!moved) {
        // Fallback single-axis slide
        if (!blockedAt(ox + tempV1.x * stepDist, oz, 0.44)) {
          chosenX = ox + tempV1.x * stepDist;
        } else if (!blockedAt(ox, oz + tempV1.z * stepDist, 0.44)) {
          chosenZ = oz + tempV1.z * stepDist;
        }
      }

      chosenX = Math.max(-56.0, Math.min(56.0, chosenX));
      chosenZ = Math.max(-56.0, Math.min(56.0, chosenZ));
      bot.obj.position.x = chosenX;
      bot.obj.position.z = chosenZ;
      // Align operator -Z forward cleanly with movement direction
      const mdx = chosenX - ox;
      const mdz = chosenZ - oz;
      if (mdx * mdx + mdz * mdz > 1e-5) {
        bot.obj.rotation.y = Math.atan2(-mdx, -mdz);
      } else {
        bot.obj.rotation.y = Math.atan2(-(target.x - chosenX), -(target.z - chosenZ));
      }
      return false;
    }

    let navReady = false;
    const navWalkable = new Uint8Array(NAV_W * NAV_H);

    function navIdx(x:number,z:number){return z*NAV_W+x;}
    function navIn(x:number,z:number){return x>=0&&z>=0&&x<NAV_W&&z<NAV_H;}
    function worldToNav(v:THREE.Vector3){return {x:clamp(Math.round((v.x-NAV_MIN)/NAV_STEP),0,NAV_W-1),z:clamp(Math.round((v.z-NAV_MIN)/NAV_STEP),0,NAV_H-1)};}
    function navToWorld(x:number,z:number){return vec(NAV_MIN+x*NAV_STEP,0,NAV_MIN+z*NAV_STEP);}

    function ensureNavGrid(){
      if(navReady)return;
      for(let z=0;z<NAV_H;z++){
        for(let x=0;x<NAV_W;x++){
          const p=navToWorld(x,z);
          navWalkable[navIdx(x,z)] = blockedAt(p.x,p.z,0.48) ? 0 : 1;
        }
      }
      navReady=true;
    }

    function nearestWalkableCell(cell:{x:number;z:number}){
      ensureNavGrid();
      if(navIn(cell.x,cell.z)&&navWalkable[navIdx(cell.x,cell.z)])return cell;
      for(let r=1;r<14;r++){
        for(let dz=-r;dz<=r;dz++){
          for(let dx=-r;dx<=r;dx++){
            if(Math.max(Math.abs(dx),Math.abs(dz))!==r)continue;
            const x=cell.x+dx,z=cell.z+dz;
            if(navIn(x,z)&&navWalkable[navIdx(x,z)])return {x,z};
          }
        }
      }
      return cell;
    }

    function smoothPath(points:THREE.Vector3[]){
      if(points.length<3)return points;
      const out=[points[0]];
      let anchor=0;
      while(anchor<points.length-1){
        let far=points.length-1;
        while(far>anchor+1&&!lineClear2D(points[anchor],points[far],0.44))far--;
        out.push(points[far]);
        anchor=far;
      }
      return out;
    }

    function buildNavPath(from:THREE.Vector3,to:THREE.Vector3){
      ensureNavGrid();
      const start=nearestWalkableCell(worldToNav(from));
      const goal=nearestWalkableCell(worldToNav(to));
      const sIdx=navIdx(start.x,start.z),gIdx=navIdx(goal.x,goal.z);
      if(sIdx===gIdx)return [from.clone(), navToWorld(goal.x,goal.z)];
      const total=NAV_W*NAV_H;
      const came=new Int32Array(total);came.fill(-1);
      const gScore=new Float32Array(total);gScore.fill(Infinity);
      const fScore=new Float32Array(total);fScore.fill(Infinity);
      const open:number[]=[sIdx];
      const openSet=new Uint8Array(total);openSet[sIdx]=1;
      gScore[sIdx]=0;
      fScore[sIdx]=Math.hypot(goal.x-start.x,goal.z-start.z);
      const dirs=[[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[1,1,1.414],[-1,1,1.414],[1,-1,1.414],[-1,-1,1.414]];
      while(open.length){
        let bestI=0,best=open[0],bestF=fScore[best];
        for(let i=1;i<open.length;i++){const idx=open[i];if(fScore[idx]<bestF){bestF=fScore[idx];best=idx;bestI=i;}}
        open.splice(bestI,1);openSet[best]=0;
        if(best===gIdx){
          const cells:number[]=[];let cur=best;
          while(cur!==-1){cells.push(cur);cur=came[cur];}
          cells.reverse();
          const pts=cells.map(i=>navToWorld(i%NAV_W,Math.floor(i/NAV_W)));
          return smoothPath(pts);
        }
        const cx=best%NAV_W,cz=Math.floor(best/NAV_W);
        for(const [dx,dz,cost] of dirs){
          const nx=cx+dx,nz=cz+dz;
          if(!navIn(nx,nz))continue;
          const ni=navIdx(nx,nz);
          if(!navWalkable[ni])continue;
          if(dx&&dz&&(!navWalkable[navIdx(cx+dx,cz)]||!navWalkable[navIdx(cx,cz+dz)]))continue;
          const tentative=gScore[best]+cost;
          if(tentative>=gScore[ni])continue;
          came[ni]=best;gScore[ni]=tentative;fScore[ni]=tentative+Math.hypot(goal.x-nx,goal.z-nz);
          if(!openSet[ni]){open.push(ni);openSet[ni]=1;}
        }
      }
      return [from.clone(), to.clone()];
    }

    function botMoveTo(bot:any,target:THREE.Vector3,dt:number,speed=3.2){
      if (bot.counterStrafeT > 0) {
        bot.counterStrafeT -= dt;
        speed *= 0.12;
      }
      const flatDist=Math.hypot(bot.obj.position.x-target.x,bot.obj.position.z-target.z);
      if(flatDist<0.36){
        bot.navState.currentPath = [];
        bot.navState.pathIndex = 0;
        return true;
      }
      if(flatDist<4.8&&lineClear2D(bot.obj.position,target,0.52)){
        bot.navState.currentPath = [];
        bot.navState.pathIndex = 0;
        return botMoveDirect(bot,target,dt,speed);
      }
      
      const now=performance.now()/1000;
      const goalChanged=!bot.navGoal||bot.navGoal.distanceToSquared(target)>4.5;
      
      // Fast stuck detection (0.8s without meaningful progress forces instant repath!)
      const navUpdate = updateNavState(bot.navState, bot.obj.position, dt);
      if (bot._lastCheckPos) {
        const progressed = Math.hypot(bot.obj.position.x - bot._lastCheckPos.x, bot.obj.position.z - bot._lastCheckPos.z);
        if (progressed < 0.25) bot._quickStuckT = (bot._quickStuckT || 0) + dt;
        else { bot._quickStuckT = 0; bot._lastCheckPos.copy(bot.obj.position); }
      } else {
        bot._lastCheckPos = bot.obj.position.clone();
        bot._quickStuckT = 0;
      }
      const forceRepath = navUpdate.repath || (bot._quickStuckT || 0) > 0.85;
      if (forceRepath) {
        bot._quickStuckT = 0;
        // Pick an open perpendicular escape nudge so a stuck bot slides cleanly into open lane
        const escape = pickSafeOpenPoint(
          { x: bot.obj.position.x, y: bot.obj.position.y, z: bot.obj.position.z },
          2.6,
          (x, z) => blockedAt(x, z, 0.56),
          12,
        );
        if (Math.hypot(escape.x - bot.obj.position.x, escape.z - bot.obj.position.z) > 0.6) {
          botMoveDirect(bot, vec(escape.x, bot.obj.position.y, escape.z), dt, speed);
        }
      }
      
      if(goalChanged||!bot.navState.currentPath.length||now>bot.navRepathAt||forceRepath){
        bot.navGoal=target.clone();
        if (navGraph) {
          const targetSite = state.attackSite === 'A' || state.attackSite === 'B' ? state.attackSite : undefined;
          const pathRes = findPath(navGraph, bot.obj.position, target, targetSite, navDangerMap);
          
          if (pathRes.nodeIds.length > 0) {
            const nextNodeId = pathRes.nodeIds[0];
            const sharedChokes = (window as any).__SHARED_CHOKEPOINTS__ || new Map();
            if (navGraph.chokepoints.has(nextNodeId)) {
              if (!isChokepointAvailable(navGraph, nextNodeId, bot.id, sharedChokes)) {
                speed *= 0.25;
              } else {
                sharedChokes.set(nextNodeId, bot.id);
                (window as any).__SHARED_CHOKEPOINTS__ = sharedChokes;
              }
            }
          }
          
          // CRITICAL: Use LOS-checked smoothPath (never navSmoothPath which cuts through buildings!)
          const vecPath = pathRes.path.map((p) => new THREE.Vector3(p.x, p.y, p.z));
          const safePath = vecPath.length >= 2 ? smoothPath(vecPath) : vecPath;
          bot.navState.currentPath = safePath.map((p) => ({ x: p.x, y: p.y, z: p.z }));
          bot.navState.currentNodeIds = pathRes.nodeIds;
          // Skip first waypoint if bot is already standing right next to it
          bot.navState.pathIndex = (safePath.length > 1 && bot.obj.position.distanceTo(safePath[0]) < 1.35) ? 1 : 0;
        } else {
          const fallback = buildNavPath(bot.obj.position, target);
          bot.navState.currentPath = fallback.map((p) => ({ x: p.x, y: p.y, z: p.z }));
          bot.navState.pathIndex = fallback.length > 1 ? 1 : 0;
        }
        bot.navRepathAt=now+rand(0.55,0.95);
      }
      
      // Advance waypoint early when close or clear sight to next waypoint
      const curPath = bot.navState.currentPath;
      while (bot.navState.pathIndex < curPath.length - 1) {
        const curWp = curPath[bot.navState.pathIndex];
        const nxtWp = curPath[bot.navState.pathIndex + 1];
        const dCur = Math.hypot(bot.obj.position.x - curWp.x, bot.obj.position.z - curWp.z);
        if (dCur < 1.15 || lineClear2D(bot.obj.position, new THREE.Vector3(nxtWp.x, nxtWp.y, nxtWp.z), 0.50)) {
          bot.navState.pathIndex++;
        } else break;
      }

      const nextWp = curPath[bot.navState.pathIndex] || target;
      const wp = new THREE.Vector3(nextWp.x, nextWp.y, nextWp.z);
      
      if(bot.navState.pathIndex >= curPath.length - 1 && Math.hypot(bot.obj.position.x - wp.x, bot.obj.position.z - wp.z) < 0.85){
        bot.navState.currentPath = [];
        return true;
      }
      return botMoveDirect(bot,wp,dt,speed);
    }

    function botShootAtTarget(bot:any, aimAt:THREE.Vector3, dt:number){
      const w=WEAPONS[bot.weapon];
      if(bot.reloadT > 0) return;
      if(bot.ammoMag <= 0) {
        bot.reloadT = w.reload;
        return;
      }
      
      // Burst discipline for auto weapons
      if(w.auto&&bot.burstRest>0){bot.burstRest-=dt;return;}
      bot.fireCD-=dt;
      bot.reactionT=Math.max(0,bot.reactionT-dt);
      if(bot.fireCD>0||bot.reactionT>0)return;
      
      // Only shoot if aim is on target!
      let threshold = 0.09;
      if (bot.difficulty === 'easy') threshold = 0.22;
      else if (bot.difficulty === 'medium') threshold = 0.15;
      else if (bot.difficulty === 'hard') threshold = 0.08;
      else if (bot.difficulty === 'pro') threshold = 0.04;
      
      if (!isAimReady(bot.aimState, threshold)) return;
      
      const eye = _vBotEye.copy(bot.obj.position); eye.y += 1.45;
      
      // Do not shoot through solid walls when engaging
      if (bot.combatSnapshot.state === 'engaging' && !losClear(eye, aimAt)) {
        return;
      }

      const dist = eye.distanceTo(aimAt);
      
      // Calculate spread using difficulty params
      const params = AIM_DIFFICULTY_PARAMS[bot.difficulty as AimDifficulty] || AIM_DIFFICULTY_PARAMS.medium;
      let spread = w.spread + (1 - params.burstAccuracy) * 0.015 + clamp(dist/85,0,1)*0.018;
      const scoped=Boolean(w.scoped&&dist>18&&bot.combatSnapshot.state==='engaging');
      if(scoped) spread*=0.22; else if(w.scoped) spread*=5;
      
      bot.fireCD=w.cd*rand(0.88,1.18);
      bot.ammoMag--;
      bot.shotCount++;
      
      playGunshot(bot.weapon);
      emitSoundEvent(bot.team, eye, 'gunshot', w.scoped ? 1.15 : 1);
      
      // Spawn point light muzzle flash
      const dir=bot.aimDir.clone();
      dir.x+=(Math.random()-.5)*spread;dir.y+=(Math.random()-.5)*spread;dir.z+=(Math.random()-.5)*spread;dir.normalize();
      spawnMuzzleFlashLight(eye, dir);
      
      // Counter-strafing: Halt bot movement while bursting for tactical accuracy
      bot.counterStrafeT = 0.24;
      
      // Burst control: SMGs/rifles fire 2-4 round bursts with recoil reset
      const rpm = 60 / Math.max(0.001, w.cd);
      const burstLen = w.auto ? (rpm > 700 ? 4 : 3) : 1;
      if(w.auto && bot.shotCount % burstLen === 0) {
        bot.burstRest = rand(0.12, 0.24);
      }
      
      const hit=shootRay(eye,dir,w.range,bot);
      // Friendly-fire line check: avoid firing directly through a teammate in front
      if (hit && hit.dist > 0.5) {
        const allyBlocking = bots.some((ally) => {
          if (!ally.alive || ally === bot || ally.team !== bot.team) return false;
          const allyPos = ally.obj.position;
          const dx = allyPos.x - eye.x, dz = allyPos.z - eye.z;
          const along = dx * dir.x + dz * dir.z;
          if (along <= 0.4 || along >= hit.dist) return false;
          const perp = Math.abs(dx * dir.z - dz * dir.x);
          return perp < 0.48;
        });
        if (allyBlocking) return;
      }
      spawnTracer(eye,hit?hit.point:eye.clone().add(dir.clone().multiplyScalar(w.range)),bot.team==='CT'?0x9ad7ff:0xffd59c);
      
      if(hit){
        if(hit.isPlayer) {
          const dmgRes = computeDamage({
            baseDamage: w.scoped && !scoped ? w.dmg * 0.92 : w.dmg,
            bodyPart: hit.part as BodyPart,
            armorPenetration: w.armorPen ?? 0.7,
            targetArmor: player.armor,
            targetHasHelmet: player.helmet,
            distance: hit.dist,
            maxRange: w.range,
          });
          damagePlayerWithDetails(dmgRes.damage, dmgRes.remainingArmor, bot, w, hit.part);
        }
        else if(hit.bot&&hit.bot.team!==bot.team) {
          const dmgRes = computeDamage({
            baseDamage: w.scoped && !scoped ? w.dmg * 0.92 : w.dmg,
            bodyPart: hit.part as BodyPart,
            armorPenetration: w.armorPen ?? 0.7,
            targetArmor: hit.bot.armor,
            targetHasHelmet: hit.bot.helmet,
            distance: hit.dist,
            maxRange: w.range,
          });
          applyDamageToBot(hit.bot, dmgRes.damage, dmgRes.remainingArmor, w, bot, hit.part, hit.point);
        }
        else if(hit.isWall) spawnImpact(hit.point, 0x33271d, hit.normal);
      }
      
      bot.reactionT=rand(0.03,0.14)+(1-params.burstAccuracy)*0.1;
    }

    function followRoute(bot:any,dt:number,speed=3.2){
      if(!bot.route.length)return true;
      const idx=clamp(bot.routeIndex,0,bot.route.length-1);
      const t=bot.route[idx];
      const arrived=botMoveTo(bot,t,dt,speed);
      if((arrived||bot.obj.position.distanceTo(t)<1.4)&&bot.routeIndex<bot.route.length-1)bot.routeIndex++;
      return bot.routeIndex>=bot.route.length-1&&(arrived||bot.obj.position.distanceTo(t)<1.8);
    }

    function setAiState(bot:any,newState:string){
      bot.prevAiState=bot.aiState; bot.aiState=newState; bot.stateT=0;
    }

    // Dynamic map-relative CT peek, post-plant, and retake coordinates (fixes old hardcoded y=4.65 bug!)
    function getCTPeekAngles(role: string): THREE.Vector3[] {
      const y = CT_SPAWN_POS.y;
      if (role === 'A_ANCHOR') {
        return [vec(A_SITE.x + 6, y, A_SITE.z - 2), vec(A_SITE.x - 2, y, A_SITE.z - 7)];
      }
      if (role === 'B_ANCHOR') {
        return [vec(B_SITE.x - 6, y, B_SITE.z + 2), vec(B_SITE.x + 2, y, B_SITE.z + 7)];
      }
      if (role === 'MID') {
        return [vec(-6, y, 2), vec(6, y, -2), vec(0, y, 5)];
      }
      return [vec((A_SITE.x + CT_SPAWN_POS.x) * 0.45, y, 6), vec((B_SITE.x + CT_SPAWN_POS.x) * 0.45, y, -4)];
    }
    function sitePostPlantPositions(site:string){
      const y = CT_SPAWN_POS.y;
      const base = site === 'A' ? A_SITE : B_SITE;
      return [
        vec(base.x - 7, y, base.z - 4),
        vec(base.x + 6, y, base.z + 4),
        vec(base.x + 2, y, base.z - 8),
      ];
    }
    function siteRetakePositions(site:string){
      const y = CT_SPAWN_POS.y;
      const base = site === 'A' ? A_SITE : B_SITE;
      return [
        vec(base.x + 5, y, base.z),
        vec(base.x, y, base.z + 6),
        vec(base.x - 5, y, base.z - 4),
      ];
    }

    function findCoverFrom(bot:any,threat:THREE.Vector3){
      const now = performance.now() * 0.001;
      if (bot._coverCache && (now - bot._coverCache.time < 0.95)) {
        if (bot._coverCache.threat.distanceToSquared(threat) < 6.25) {
          return bot._coverCache.cover ? bot._coverCache.cover.clone() : null;
        }
      }

      ensureNavGrid();
      const threatEye = _vCoverEye.copy(threat);
      if (threatEye.y < bot.obj.position.y + 0.5) threatEye.y = bot.obj.position.y + 1.45;
      
      let best:THREE.Vector3|null=null,bestScore=-999;
      const awayAngle = Math.atan2(bot.obj.position.z - threat.z, bot.obj.position.x - threat.x);

      // 3 radii x 8 angles = 24 candidates (down from 60 candidates)
      for(let r = 3.2; r <= 9.6; r += 3.2){
        for(let i = 0; i < 8; i++){
          const a = awayAngle + ((i % 2 === 0 ? 1 : -1) * Math.floor((i + 1) / 2) * (Math.PI / 4));
          const p = _vCoverP.set(bot.obj.position.x + Math.cos(a) * r, bot.obj.position.y, bot.obj.position.z + Math.sin(a) * r);
          if(blockedAt(p.x, p.z, 0.48)) continue;
          const pEye = _vRayPoint.copy(p); pEye.y += 1.45;
          if(losClear(threatEye, pEye)) continue;
          const anchor = bot.anchor || p;
          const score = p.distanceTo(threat) * 0.38 - p.distanceTo(bot.obj.position) * 0.22 - p.distanceTo(anchor) * 0.08 + (lineClear2D(bot.obj.position, p, 0.42) ? 1.1 : 0);
          if(score > bestScore){
            bestScore = score;
            best = p.clone();
            if (score > 1.8 && r <= 6.4) break;
          }
        }
      }
      bot._coverCache = { time: now, threat: threat.clone(), cover: best ? best.clone() : null };
      return best;
    }

    function updateBot(bot:any,dt:number){
      if(!bot.alive)return;
      const w=WEAPONS[bot.weapon];
      bot.stateT+=dt;
      bot.lastSeenT+=dt;
      bot.heardSoundAge+=dt;
      bot.damagedT+=dt;

      // Freeze phase: just stand there
      if(state.phase==='freeze'){
        bot.combatSnapshot.state = 'patrolling';
        return;
      }

      // Look for enemies (staggered time-sliced perception: 1/3 bots per tick or missing cache)
      const botIdx = bots.indexOf(bot);
      let enemy = bot.targetEnemy;
      if (tickCount % 3 === (botIdx >= 0 ? botIdx % 3 : 0) || !enemy || !enemy.ent || (enemy.ent.hp !== undefined && enemy.ent.hp <= 0)) {
        enemy = findEnemy(bot);
        bot.targetEnemy = enemy;
      }

      if (!bot.profile) {
        bot.profile = createBotProfile(bot.difficulty || 'medium');
        bot.peekDiscipline = bot.profile.peekDiscipline;
        bot.utilityBaitChance = bot.profile.utilityBaitChance;
      }
      const objectivePos = state.bomb?.pos ?? (state.attackSite==='A' ? A_SITE : B_SITE);
      const nearbyAllies =
        bots.filter(
          (ally) =>
            ally !== bot &&
            ally.alive &&
            ally.team === bot.team &&
            ally.obj.position.distanceTo(bot.obj.position) < 12,
        ).length +
        (player.alive && player.team === bot.team && player.pos.distanceTo(bot.obj.position) < 12 ? 1 : 0);
        
      const blackboard = updateBotBlackboard({
        botTeam: bot.team as Team,
        botPosition: bot.obj.position,
        hp: bot.hp,
        ammoRatio: Math.max(0, Math.min(1, bot.ammoMag / Math.max(1, w.magSize || 1))),
        distanceToObjective: bot.obj.position.distanceTo(objectivePos),
        visibleEnemies: enemy ? 1 : 0,
        nearbyAllies,
        hasBomb: bot.hasBomb,
        bombPlanted: Boolean(state.bomb),
        soundAwareness: bot.soundAwareness ?? 0.5,
        recentDamageAge: bot.damagedT,
        visibleEnemyPosition: enemy
          ? { x: enemy.pos.x, y: enemy.pos.y, z: enemy.pos.z }
          : undefined,
        previousEnemyMemory: bot.enemyMemory,
        audibleEvents: soundEvents,
        dt,
      });
      bot.enemyMemory = blackboard.enemyMemory;
      bot.danger = blackboard.danger;
      bot.lastDecision = blackboard.decision;
      if(blackboard.heardThreat){
        bot.heardSoundPos = vec(
          blackboard.heardThreat.position.x,
          blackboard.heardThreat.position.y,
          blackboard.heardThreat.position.z,
        );
        bot.heardSoundAge = blackboard.heardThreat.age;
      } else if(bot.heardSoundAge > 6) {
        bot.heardSoundPos = null;
      }
      if(!enemy && bot.enemyMemory){
        bot.lastSeenPos = vec(
          bot.enemyMemory.lastKnownPosition.x,
          bot.enemyMemory.lastKnownPosition.y,
          bot.enemyMemory.lastKnownPosition.z,
        );
        bot.lastSeenT = Math.min(bot.lastSeenT, bot.enemyMemory.age);
      }
      if(!enemy && bot.heardSoundPos && bot.heardSoundAge < 4.5 && bot.lastDecision === 'investigate-sound'){
        bot.lastSeenPos = bot.heardSoundPos.clone();
        bot.lastSeenT = Math.min(bot.lastSeenT, bot.heardSoundAge);
      }
      
      // Update bot ammo and reloading logic using BotEconomy
      const inv = {
        weapon: bot.weapon,
        credits: bot.money || 0,
        ammoMag: bot.ammoMag,
        ammoReserve: bot.ammoReserve !== undefined ? bot.ammoReserve : 90,
        armor: bot.armor,
        helmet: bot.helmet,
        isReloading: bot.reloadT > 0,
        reloadTimeRemaining: bot.reloadT,
      };
      
      const nearestNode = navGraph ? findNearestNode(navGraph, bot.obj.position) : null;
      const coverScore = nearestNode ? nearestNode.coverScore : 0.5;
      
      // Auto-reload check
      if (shouldBotReload(inv, coverScore > 0.5, !!enemy)) {
        bot.reloadT = w.reload;
      }
      
      const updatedInv = updateBotAmmo(inv, dt, w.reload, w.magSize);
      bot.ammoMag = updatedInv.ammoMag;
      bot.ammoReserve = updatedInv.ammoReserve;
      bot.reloadT = updatedInv.reloadTimeRemaining;
      
      // Update combat context
      const context: CombatContext = {
        hp: bot.hp,
        maxHp: 100,
        ammoMag: bot.ammoMag,
        magSize: w.magSize,
        hasLineOfSight: !!enemy,
        distanceToEnemy: enemy ? enemy.dist : 9999,
        lastKnownEnemyAge: bot.lastSeenT,
        coverScore: coverScore,
        nearestCoverScore: 0.7,
        hasBomb: bot.hasBomb,
        bombPlanted: !!state.bomb,
        isOnBombSite: bot.obj.position.distanceTo(state.attackSite === 'A' ? A_SITE : B_SITE) < 6.0,
        team: bot.team as 'CT' | 'T',
        difficulty: bot.difficulty,
        suppressionTimer: bot.combatSnapshot.suppressionTimer,
      };

      // Advance combat state
      bot.combatSnapshot = advanceCombatState(bot.combatSnapshot, context, dt);
      
      const enemyId = enemy ? (enemy.ent.isPlayer ? 'player' : enemy.ent.id) : null;
      const threatId = enemyId || (bot.lastSeenPos && bot.lastSeenT < 5 ? 'lastSeen' : (bot.heardSoundPos && bot.heardSoundAge < 4.5 ? 'heardSound' : null));

      // Determine target angle for aim simulator (with velocity lead prediction for moving targets!)
      let desiredTargetAngle = { x: 0, y: bot.obj.rotation.y };
      if (enemy) {
        const eye = _vBotEye.copy(bot.obj.position); eye.y += 1.45;
        const targetPos = _vAimTarget.copy(enemy.pos);
        if (enemy.isPlayer) targetPos.y -= 0.15;
        const targetVel = enemy.isPlayer
          ? { x: player.vel.x, y: player.vel.y, z: player.vel.z }
          : { x: 0, y: 0, z: 0 };
        desiredTargetAngle = computeLeadTargetAngle(eye, targetPos, targetVel, bot.difficulty as AimDifficulty);
      } else if (bot.lastSeenPos && bot.lastSeenT < 5) {
        const eye = _vBotEye.copy(bot.obj.position); eye.y += 1.45;
        const toPos = _vAimTarget.copy(bot.lastSeenPos).sub(eye);
        const dist2d = Math.sqrt(toPos.x * toPos.x + toPos.z * toPos.z);
        const yaw = Math.atan2(-toPos.x, -toPos.z);
        const pitch = Math.atan2(toPos.y, dist2d);
        desiredTargetAngle = { x: pitch, y: yaw };
      } else if (bot.heardSoundPos && bot.heardSoundAge < 4.5) {
        const eye = _vBotEye.copy(bot.obj.position); eye.y += 1.45;
        const toPos = _vAimTarget.copy(bot.heardSoundPos);
        toPos.y += 1.45;
        toPos.sub(eye);
        const dist2d = Math.sqrt(toPos.x * toPos.x + toPos.z * toPos.z);
        const yaw = Math.atan2(-toPos.x, -toPos.z);
        const pitch = Math.atan2(toPos.y, dist2d);
        desiredTargetAngle = { x: pitch, y: yaw };
      }

      // Check if we are aiming at a different target or a new threat
      if (threatId) {
        if (bot.lastThreatId !== threatId) {
          bot.aimState = setTarget(bot.aimState, desiredTargetAngle, bot.difficulty);
          bot.lastThreatId = threatId;
        } else {
          // Just update the target angle dynamically without resetting the reaction timer
          bot.aimState.targetAngle = desiredTargetAngle;
        }
      } else {
        bot.lastThreatId = null;
        bot.aimState.targetAngle = desiredTargetAngle;
      }
      
      // Update aim state
      bot.aimState = updateAim(bot.aimState, dt, bot.difficulty);
      const cp = bot.aimState.currentAngle.x;
      const cy = bot.aimState.currentAngle.y;
      
      // Update bot rotation and spine bone
      if (shouldMove(bot.combatSnapshot) && bot.navState.currentPath.length > 0) {
        if (bot.spine) {
          let relYaw = cy - bot.obj.rotation.y;
          relYaw = Math.atan2(Math.sin(relYaw), Math.cos(relYaw));
          const maxTwist = 50 * Math.PI / 180;
          relYaw = Math.max(-maxTwist, Math.min(maxTwist, relYaw));
          bot.spine.rotation.y = relYaw;
        }
        if (bot.head) {
          bot.head.rotation.set(cp, 0, 0);
        }
      } else {
        bot.obj.rotation.y = cy;
        if (bot.spine) bot.spine.rotation.y = 0;
        if (bot.head) bot.head.rotation.set(cp, 0, 0);
      }
      if (bot.proceduralRig?.head) {
        bot.proceduralRig.head.rotation.x = cp;
      }

      // Update bot aim direction vector
      bot.aimDir.set(0, 0, -1).applyEuler(new THREE.Euler(cp, cy, 0, 'YXZ')).normalize();

      // Execute action depending on combat state
      const stateName = bot.combatSnapshot.state;
      
      if (stateName === 'engaging' && enemy) {
        const aimAt = _vAimTarget.copy(enemy.pos);
        if (enemy.isPlayer) aimAt.y -= 0.15;
        
        // Smart collision-aware strafe/kite duel logic (never backs blindly into walls!)
        const toEnemy = _vSideDir.copy(enemy.pos).sub(bot.obj.position); toEnemy.y = 0;
        const dist = toEnemy.length();
        const dirToE = toEnemy.clone().normalize();
        const sideDir = vec(-dirToE.z, 0, dirToE.x);
        const rawSign = Math.sin(performance.now() * 0.0042 + bot.strafeSeed) >= 0 ? 1 : -1;
        const safeStrafeTarget = (base: THREE.Vector3, dir: THREE.Vector3, amt: number) => {
          const c1 = base.clone().addScaledVector(dir, amt);
          if (!blockedAt(c1.x, c1.z, 0.52)) return c1;
          const c2 = base.clone().addScaledVector(dir, -amt);
          if (!blockedAt(c2.x, c2.z, 0.52)) return c2;
          return base;
        };
        
        if (w.scoped) {
          if (dist < 12) {
            botMoveTo(bot, safeStrafeTarget(bot.obj.position, dirToE, -2.2), dt, 2.8);
          } else {
            botMoveTo(bot, safeStrafeTarget(bot.obj.position, sideDir, rawSign * 1.4), dt, 1.8);
          }
        } else if (dist > 20 && bot.aggression > 0.58) {
          botMoveTo(bot, safeStrafeTarget(enemy.pos, sideDir, rawSign * 1.8), dt, w.moveSpeed * 0.62);
        } else if (dist > 7.5) {
          botMoveTo(bot, safeStrafeTarget(bot.obj.position, sideDir, rawSign * (1.8 + bot.aggression * 0.8)), dt, w.moveSpeed * 0.52);
        } else {
          botMoveTo(bot, safeStrafeTarget(bot.obj.position, dirToE, -1.6), dt, w.moveSpeed * 0.45);
        }
        
        botShootAtTarget(bot, aimAt, dt);
        
        if (bot.hp < 40 && coverScore > 0.6) {
          bot.retreatPos = findCoverFrom(bot, enemy.pos) || bot.anchor.clone();
        }
        return;
      }
      
      if (stateName === 'suppressing') {
        const suppressPos = bot.lastSeenPos ? _vAimTarget.copy(bot.lastSeenPos) : (bot.heardSoundPos ? _vAimTarget.copy(bot.heardSoundPos) : null);
        if (suppressPos) {
          botShootAtTarget(bot, suppressPos, dt);
        }
        return;
      }
      
      if (stateName === 'retreating') {
        const targetPos = bot.retreatPos || findCoverFrom(bot, bot.lastSeenPos || bot.obj.position) || bot.anchor;
        botMoveTo(bot, targetPos, dt, w.moveSpeed * 0.7);
        return;
      }
      
      if (stateName === 'reloading') {
        const coverPos = findCoverFrom(bot, bot.lastSeenPos || bot.obj.position) || bot.anchor;
        botMoveTo(bot, coverPos, dt, w.moveSpeed * 0.5);
        return;
      }
      
      if (stateName === 'investigating') {
        const searchPos = bot.lastSeenPos || bot.heardSoundPos;
        if (searchPos) {
          botMoveTo(bot, searchPos, dt, w.moveSpeed * 0.55);
        }
        return;
      }
      
      if (stateName === 'planting') {
        const site = state.attackSite === 'A' ? A_SITE : B_SITE;
        const dist = bot.obj.position.distanceTo(site);
        if (dist < 3.8) {
          bot.plantT += dt;
          if (bot.plantT > 3.4) {
            plantBomb(bot.obj.position.clone(), bot);
            bot.plantT = 0;
          }
        } else {
          botMoveTo(bot, site, dt, w.moveSpeed * 0.68);
          bot.plantT = 0;
        }
        return;
      }
      
      if (stateName === 'defusing') {
        if (state.bomb) {
          const dist = bot.obj.position.distanceTo(state.bomb.pos);
          if (dist < 2.0) {
            bot.defuseT += dt;
            if (bot.defuseT > 5) {
              if (state.bomb.mesh) {
                scene.remove(state.bomb.mesh);
                disposeObject3DResources(state.bomb.mesh);
              }
              state.bomb = null;
              endRound('CT', 'Bomb defused');
              bot.defuseT = 0;
            }
          } else {
            botMoveTo(bot, state.bomb.pos, dt, w.moveSpeed * 0.65);
            bot.defuseT = 0;
          }
        }
        return;
      }
      
      // Teammate separation steering prevents bots from stacking on top of each other
      const allyPositions = bots
        .filter((a) => a !== bot && a.alive && a.team === bot.team)
        .map((a) => a.obj.position);
      const sep = computeSeparationVector(bot.obj.position, allyPositions, 1.75);
      if (Math.hypot(sep.x, sep.z) > 0.05) {
        const pushX = bot.obj.position.x + sep.x * dt * 1.4;
        const pushZ = bot.obj.position.z + sep.z * dt * 1.4;
        if (!blockedAt(pushX, pushZ, 0.36)) {
          bot.obj.position.x = pushX;
          bot.obj.position.z = pushZ;
        }
      }

      // Default / patrolling behaviors (CT and T specific route planning)
      if (bot.team === 'T') {
        if (droppedBomb && !bot.hasBomb && !bots.some(b => b.alive && b.hasBomb)) {
          if (bot.obj.position.distanceTo(droppedBomb.pos) < 1.4) {
            bot.hasBomb = true;
            droppedBomb = null;
            if (droppedBombMesh) {
              scene.remove(droppedBombMesh);
              disposeObject3DResources(droppedBombMesh);
              droppedBombMesh = null;
            }
          } else {
            botMoveTo(bot, droppedBomb.pos, dt, w.moveSpeed * 0.65);
            return;
          }
        }
        
        if (state.bomb) {
          const holds = sitePostPlantPositions(state.attackSite);
          const hold = holds[(bot.role.charCodeAt(0) + bot.name.length) % holds.length];
          botMoveTo(bot, hold, dt, w.moveSpeed * 0.6);
          return;
        }
        
        if (bot.hasBomb) {
          if (bot.rushDelay > 0) {
            bot.rushDelay -= dt;
            return;
          }
          const site = state.attackSite === 'A' ? A_SITE : B_SITE;
          botMoveTo(bot, site, dt, w.moveSpeed * 0.68);
          return;
        }
        
        if (bot.route.length) {
          if (bot.rushDelay > 0) {
            bot.rushDelay -= dt;
            return;
          }
          followRoute(bot, dt, w.moveSpeed * 0.65);
          return;
        }
      } else {
        // Coordinated CT retake when bomb is planted!
        if (state.bomb) {
          const distToBomb = bot.obj.position.distanceTo(state.bomb.pos);
          if (distToBomb < 12) {
            botMoveTo(bot, state.bomb.pos, dt, w.moveSpeed * 0.72);
          } else {
            const retakes = siteRetakePositions(state.attackSite);
            const rp = retakes[(bot.role.charCodeAt(0) + bot.name.length) % retakes.length];
            botMoveTo(bot, rp, dt, w.moveSpeed * 0.72);
          }
          return;
        }
        const peekAnglePts = getCTPeekAngles(bot.role);
        const shouldPeek = peekAnglePts.length > 0 && bot.stateT > rand(3, 6) * (1 + (bot.peekDiscipline ?? 0.5) * 0.35) && bot.aiState === 'hold';
        if (shouldPeek) {
          bot.aiState = 'peek';
          bot.coverPos = peekAnglePts[Math.floor(Math.random() * peekAnglePts.length)];
          bot.stateT = 0;
        }
        if (bot.aiState === 'peek' && bot.coverPos) {
          botMoveTo(bot, bot.coverPos, dt, w.moveSpeed * 0.55);
          if (bot.stateT > 2.0) {
            bot.aiState = 'hold';
            bot.stateT = 0;
          }
          return;
        }
        
        // Natural patrol drift inside safe open radius around anchor (never freezes robotically!)
        if (!bot._patrolTarget || bot.stateT > 3.2 || bot.obj.position.distanceTo(bot._patrolTarget) < 1.2) {
          const nextP = pickSafeOpenPoint(
            { x: bot.anchor.x, y: CT_SPAWN_POS.y, z: bot.anchor.z },
            3.2,
            (x, z) => blockedAt(x, z, 0.58),
            10,
          );
          bot._patrolTarget = vec(nextP.x, CT_SPAWN_POS.y, nextP.z);
          bot.stateT = 0;
        }
        botMoveTo(bot, bot._patrolTarget, dt, w.moveSpeed * 0.46);
      }
    }

    function handleInteractions(dt:number,ce:boolean){
      dom.defuse.style.display='none';
      if(dom.plant)dom.plant.style.display='none';
      dom.actionPrompt.style.display='none';
      const nw=nearestDroppedWeapon();
      if(nw&&ce){
        dom.actionPrompt.textContent=`PRESS E TO PICK UP ${WEAPONS[nw.id].name}`;
        dom.actionPrompt.style.display='block';
        if(interactPressed){pickupWeapon(nw);interactPressed=false;return;}
      }
      // T-player: pick up dropped bomb
      if(player.team==='T'&&!player.hasBomb&&droppedBomb&&player.alive){
        const db=droppedBombMesh;
        if(db&&player.pos.distanceTo(db.position)<2.0){
          dom.actionPrompt.textContent='PRESS E TO PICK UP BOMB';dom.actionPrompt.style.display='block';
          if(interactPressed){player.hasBomb=true;scene.remove(droppedBombMesh!);disposeObject3DResources(droppedBombMesh!);droppedBombMesh=null;droppedBomb=null;interactPressed=false;return;}
        }
      }
      // T-player: plant bomb
      if(player.team==='T'&&player.hasBomb&&player.alive&&state.phase==='live'){
        const site=state.attackSite==='A'?A_SITE:B_SITE;
        if(player.pos.distanceTo(site)<4.2){
          dom.actionPrompt.textContent='HOLD E TO PLANT BOMB';dom.actionPrompt.style.display='block';
          if(ce&&keys.KeyE){
            state.plantingT=(state.plantingT||0)+dt;
            if(dom.plant)dom.plant.style.display='block';
            if(dom.plantBar)dom.plantBar.style.width=`${clamp(state.plantingT/3.2,0,1)*100}%`;
            if(state.plantingT>=3.2){plantBomb(player.pos.clone(),{name:playerNameRef.current,team:'T'});player.hasBomb=false;}
          } else state.plantingT=0;
          return;
        }
      }
      state.plantingT=0;
      // CT-player: defuse
      if(player.team==='CT'&&state.bomb&&player.alive){
        const d=player.pos.distanceTo(state.bomb.pos);
        if(d<2.2){
          const dt2=player.hasKit?3.5:5;
          dom.actionPrompt.textContent=`HOLD E TO DEFUSE${player.hasKit?' · KIT':''}`;
          dom.actionPrompt.style.display='block';
          if(ce&&keys.KeyE){
            state.defusingT+=dt;dom.defuse.style.display='block';
            dom.defuseBar.style.width=`${clamp(state.defusingT/dt2,0,1)*100}%`;
            if(state.defusingT>=dt2){if(state.bomb?.mesh){scene.remove(state.bomb.mesh);disposeObject3DResources(state.bomb.mesh);}state.bomb=null;endRound('CT','Bomb defused');}
          } else state.defusingT=0;
          return;
        }
      }
      state.defusingT=0;
    }

    // ─── ROUND MANAGEMENT ───────────────────────────────────────────────────────
    function startRound(){
      state.phase='freeze';state.phaseT=11;state.defusingT=0;state.plantingT=0;
      state.attackSite=Math.random()<0.5?'A':'B';
      state.specTarget=null;
      soundEvents=[];
      player.roundKills = 0; player.roundHeadshots = 0;
      player.inspecting = false; player.inspectT = 0;
      if (dom.mvpCard) dom.mvpCard.classList.remove('show');
      if (dom.killstreak) dom.killstreak.classList.remove('show');
      dom.roundEnd.style.display='none';dom.bombIcon.classList.remove('armed');
      if(dom.plant)dom.plant.style.display='none';
      clearDroppedWeapons();clearBombWorld();
      // Team-aware spawn & loadout
      const pTeam=player.team||'CT';
      if(pTeam==='T'){
        const safe = findSafeSpawn(T_SPAWN_POS, EYE);
        player.pos.copy(safe);
        player.yaw = 0.48;
      } else {
        const safe = findSafeSpawn(CT_SPAWN_POS, EYE);
        player.pos.copy(safe);
        player.yaw = -0.35;
      }
      player.vel.set(0,0,0);
      // Compute onGround by checking proximity to collider tops or floor
      const footY = player.pos.y - EYE;
      let onGroundGuess = false;
      for (const c of colliders) {
        if (player.pos.x > c.min.x - 0.34 && player.pos.x < c.max.x + 0.34 && player.pos.z > c.min.z - 0.34 && player.pos.z < c.max.z + 0.34) {
          if (Math.abs(footY - c.max.y) <= 0.12) { onGroundGuess = true; break; }
        }
      }
      if (!onGroundGuess && footY <= CT_SPAWN_POS.y + 0.05) onGroundGuess = true;
      player.onGround = onGroundGuess;
      player.hp=100;player.alive=true;player.scoped=false;player.crouch=false;player.jumpLock=false;player.jumpBuffer=0;
      player.stepNoiseCd=0;
      player.hasBomb=false;
      cancelReload();mouseDown=false;mousePressed=false;interactPressed=false;
      dom.defuseBar.style.width='0%';dom.actionPrompt.style.display='none';
      const defSidearm=pTeam==='T'?'glock':'usp';
      if(!player.inventory.sidearm)grantWeapon(defSidearm);
      if(state.round===1){player.money=800;player.armor=0;player.helmet=false;player.hasKit=false;
        player.inventory={knife:'knife',sidearm:defSidearm,primary:null};player.ammo={};ensureAmmo(defSidearm);}
      equipWeapon(player.inventory.primary||player.inventory.sidearm||'knife');
      clearBots();configureBots();buildBuyMenu();updateHUD();
    }

    function endRound(winner:string,reason:string){
      if(state.phase==='end'||state.matchOver)return;
      state.frozenRoundTime = state.phase==='planted'&&state.bomb ? state.bomb.timer : state.phaseT;
      state.phase='end';state.phaseT=4.5;
      stopBombBeep();
      // CS2 economy: loss bonus escalates 1400/1900/2400/2900/3400
      const lossBonusTable = [1400, 1900, 2400, 2900, 3400];
      if(winner==='CT'){state.ctLossStreak=0;state.tLossStreak=Math.min(4,state.tLossStreak+1);}
      else{state.tLossStreak=0;state.ctLossStreak=Math.min(4,state.ctLossStreak+1);}
      const playerWon = winner === player.team;
      if(playerWon){
        player.money=Math.min(16000,player.money+3250);
      } else {
        const streak = player.team==='CT'?state.ctLossStreak:state.tLossStreak;
        player.money=Math.min(16000,player.money+lossBonusTable[Math.min(streak,4)]);
      }

      // Update persistent stats for bots
      for (const bot of bots) {
        const stats = persistentBotStats.get(bot.name) || { kills: bot.kills, deaths: bot.deaths, money: bot.money || 800 };
        stats.kills = bot.kills;
        stats.deaths = bot.deaths;
        
        // Award money to bot
        const botWon = winner === bot.team;
        if (botWon) {
          stats.money = Math.min(16000, stats.money + 3250);
        } else {
          const streak = bot.team === 'CT' ? state.ctLossStreak : state.tLossStreak;
          stats.money = Math.min(16000, stats.money + lossBonusTable[Math.min(streak, 4)]);
        }
        persistentBotStats.set(bot.name, stats);
      }

      // Compute MVP Card
      let mvpName = 'Team Synergy';
      let mvpReason = 'Tactical Execution';
      if (player.roundKills > 0) {
        mvpName = playerNameRef.current;
        mvpReason = `FOR ${player.roundKills} ELIMINATIONS (${player.roundHeadshots} HEADSHOTS)`;
      } else {
        const topBot = bots.filter(b => b.team === winner).sort((a,b) => b.kills - a.kills)[0];
        if (topBot && topBot.kills > 0) {
          mvpName = topBot.name;
          mvpReason = `FOR MOST ELIMINATIONS IN ROUND`;
        }
      }
      showMvpCard(winner, mvpName, mvpReason);
      audioSystem.playAnnouncerVoice(winner === 'CT' ? 'ctWin' : 'tWin');

      // Track round history
      state.roundHistory.push({winner});
      dom.roundEnd.style.display='block';
      dom.roundWinner.textContent=`${winner} WIN`;
      dom.roundWinner.style.color=winner==='CT'?'#87b9ff':'#f0a366';
      dom.roundReason.textContent=reason;
      if(winner==='CT')state.ctScore++;else state.tScore++;
      if(reason==='Bomb defused')playDefuseSuccess();
      updateHUD();
      if(state.ctScore>=8||state.tScore>=8||state.round>=state.maxRounds){
        state.matchOver=true;state.started=false;
        const fw=state.ctScore>state.tScore?'CT':'T';
        dom.roundWinner.textContent=`${fw} MATCH`;
        dom.roundWinner.style.color=fw==='CT'?'#87b9ff':'#f0a366';
        dom.roundReason.textContent=`FINAL ${state.ctScore}-${state.tScore} · refresh to replay`;
      }
    }

    function updateDroppedWeapons(dt:number){
      const t=performance.now()/1000;
      for(const d of droppedWeapons){
        const baseY = d.baseY !== undefined ? d.baseY : 0;
        if (!d.settled) {
          d.vy = (d.vy ?? 0) - 18.0 * dt;
          const nx = d.group.position.x + (d.vx ?? 0) * dt;
          const nz = d.group.position.z + (d.vz ?? 0) * dt;
          if (!blockedAt(nx, nz, 0.25)) {
            d.group.position.x = nx;
            d.group.position.z = nz;
          } else {
            d.vx = -(d.vx ?? 0) * 0.4;
            d.vz = -(d.vz ?? 0) * 0.4;
          }
          d.group.position.y += d.vy * dt;
          if (d.group.position.y <= baseY + 0.16) {
            d.group.position.y = baseY + 0.16;
            if (Math.abs(d.vy) > 1.2) {
              d.vy = -d.vy * 0.36;
              d.vx = (d.vx ?? 0) * 0.55;
              d.vz = (d.vz ?? 0) * 0.55;
            } else {
              d.vy = 0;
              d.settled = true;
            }
          }
        } else {
          d.group.position.y=baseY + 0.16 + Math.sin(t*2.4+d.bobSeed)*0.03;
          d.group.rotation.y+=dt*0.24;
        }
      }
      if(droppedBombMesh){
        const baseY = droppedBomb ? droppedBomb.baseY : 0;
        droppedBombMesh.rotation.y+=dt*0.8;
        droppedBombMesh.position.y=baseY + 0.14+Math.sin(t*2.8)*0.03;
      }
    }

    // ─── HUD ────────────────────────────────────────────────────────────────────
    function renderScoreboard(){
      const view = buildScoreboardView({
        round: state.round,
        maxRounds: state.maxRounds,
        score: { CT: state.ctScore, T: state.tScore },
        playerName: playerNameRef.current || 'Player',
        playerTeam: player.team,
        playerMoney: player.money,
        playerHasBomb: player.hasBomb,
        rows: [
          {
            team: player.team,
            name: `${playerNameRef.current || 'Player'} (YOU)`,
            hp: player.hp,
            alive: player.alive,
            weaponName: WEAPONS[player.weapon]?.name || player.weapon,
            kills: player.kills,
            deaths: player.deaths,
            money: player.money,
            hasBomb: player.hasBomb,
          },
          ...bots.map((bot) => ({
            team: bot.team,
            name: bot.name,
            hp: bot.hp,
            alive: bot.alive,
            weaponName: WEAPONS[bot.weapon]?.name || bot.weapon,
            kills: bot.kills,
            deaths: bot.deaths,
            money: null,
            hasBomb: bot.hasBomb,
          })),
          ...Array.from(remotePlayers.values()).map((remote) => ({
            team: remote.team,
            name: remote.name,
            hp: remote.hp,
            alive: remote.hp > 0,
            weaponName: WEAPONS[remote.weapon]?.name || remote.weapon,
            kills: 0,
            deaths: 0,
            money: null,
            hasBomb: false,
          })),
        ],
      });

      const title = document.createElement('div');
      title.className = 'game-score-title';
      const roundLabel = document.createElement('span');
      roundLabel.textContent = `ROUND ${view.round} / ${view.maxRounds}`;
      title.append('MATCH SCOREBOARD', roundLabel);

      const createTeamBlock = (team: Team) => {
        const section = document.createElement('section');
        section.className = 'game-score-team';
        section.style.setProperty('--team', view.teams[team].color);

        const header = document.createElement('header');
        const label = document.createElement('strong');
        label.textContent = view.teams[team].label;
        const score = document.createElement('b');
        score.textContent = String(view.teams[team].score);
        header.append(label, score);

        const head = document.createElement('div');
        head.className = 'game-score-head';
        for (const text of ['PLAYER', 'K', 'D', 'HP', 'WEAPON', '$']) {
          const cell = document.createElement('span');
          cell.textContent = text;
          head.appendChild(cell);
        }

        section.append(header, head);

        for (const row of view.teams[team].rows) {
          const rowEl = document.createElement('div');
          rowEl.className = `game-score-row ${row.alive ? '' : 'dead'}`.trim();

          const name = document.createElement('span');
          name.className = 'game-score-name';
          name.textContent = `${row.prefix}${row.name}`;

          const kills = document.createElement('span');
          kills.textContent = String(row.kills);
          const deaths = document.createElement('span');
          deaths.textContent = String(row.deaths);
          const hp = document.createElement('span');
          hp.textContent = row.displayHp;
          const weapon = document.createElement('span');
          weapon.textContent = row.weaponName;
          const money = document.createElement('span');
          money.textContent = row.displayMoney;

          rowEl.append(name, kills, deaths, hp, weapon, money);
          section.appendChild(rowEl);
        }

        return section;
      };

      dom.scoreboard.replaceChildren(title, createTeamBlock('CT'), createTeamBlock('T'));
    }

    function updateHUD(){
      const hpVal=Math.max(0,Math.round(player.hp));
      dom.hp.textContent=String(hpVal);
      if(dom.hpBar){
        dom.hpBar.style.width=`${Math.min(100,hpVal)}%`;
        if(hpVal>50){
          dom.hpBar.style.background='linear-gradient(90deg, #10b981, #34d399)';
          dom.hp.style.color='#34d399';
        } else if(hpVal>25){
          dom.hpBar.style.background='linear-gradient(90deg, #f59e0b, #fbbf24)';
          dom.hp.style.color='#fbbf24';
        } else {
          dom.hpBar.style.background='linear-gradient(90deg, #ef4444, #f87171)';
          dom.hp.style.color='#f87171';
        }
      }
      if(dom.lowHpVignette){
        dom.lowHpVignette.style.opacity=hpVal<=25?`${((25-hpVal)/25)*0.75}`:'0';
      }

      const armorVal=Math.max(0,Math.round(player.armor));
      const tags=[];if(player.helmet)tags.push('HELM');if(player.hasKit)tags.push('KIT');
      dom.armor.textContent=`${armorVal}%${tags.length?` · ${tags.join(' ')}`:''}`;
      if(dom.armorBar){
        dom.armorBar.style.width=`${Math.min(100,armorVal)}%`;
      }
      dom.money.textContent=String(player.money);
      dom.ctScore.textContent=String(state.ctScore);dom.tScore.textContent=String(state.tScore);
      const ctAliveCount=(player.alive&&player.team==='CT'?1:0)+bots.filter(b=>b.alive&&b.team==='CT').length;
      const tAliveCount=(player.alive&&player.team==='T'?1:0)+bots.filter(b=>b.alive&&b.team==='T').length;
      dom.ctAlive.textContent=String(ctAliveCount);
      dom.tAlive.textContent=String(tAliveCount);

      if(dom.ctDots){
        if(dom.ctDots.children.length!==5){
          for(let i=0;i<5;i++){ const pip=document.createElement('div'); pip.className='alive-pip ct active'; dom.ctDots.appendChild(pip); }
        }
        for(let i=0;i<5;i++){
          const want=`alive-pip ct ${i<ctAliveCount?'active':'dead'}`;
          if(dom.ctDots.children[i].className!==want) dom.ctDots.children[i].className=want;
        }
      }
      if(dom.tDots){
        if(dom.tDots.children.length!==5){
          for(let i=0;i<5;i++){ const pip=document.createElement('div'); pip.className='alive-pip t active'; dom.tDots.appendChild(pip); }
        }
        for(let i=0;i<5;i++){
          const want=`alive-pip t ${i<tAliveCount?'active':'dead'}`;
          if(dom.tDots.children[i].className!==want) dom.tDots.children[i].className=want;
        }
      }
      const w=activeWeapon();
      dom.weaponName.textContent=w.name+(w.scoped&&player.scoped?' · ZOOM':'');
      const ammoView = w.type === 'melee'
        ? buildAmmoView({ type: 'melee' })
        : buildAmmoView({
            type: 'gun',
            mag: ammoFor(player.weapon).mag,
            reserve: ammoFor(player.weapon).reserve,
            reloading: player.reloading,
          });
      dom.ammoPrimary.textContent = ammoView.primary;
      dom.ammoReserve.textContent = ammoView.reserve;
      dom.ammoReserve.style.display = ammoView.reserve ? 'inline' : 'none';
      if(state.bomb){dom.bombIcon.textContent='◆ BOMB ARMED';dom.bombIcon.style.display='block';dom.bombIcon.classList.add('armed');}
      else if(droppedBomb){dom.bombIcon.textContent='◆ BOMB DOWN';dom.bombIcon.style.display='block';dom.bombIcon.classList.remove('armed');}
      else if(player.hasBomb){dom.bombIcon.textContent='◆ C4 CARRIED';dom.bombIcon.style.display='block';dom.bombIcon.classList.remove('armed');}
      else{dom.bombIcon.style.display='none';dom.bombIcon.classList.remove('armed');}
      const spd=hspd(player.vel);
      const ms=player.scoped?0:clamp(1+spd*0.12+player.recoilIdx*0.05+(player.onGround?0:0.45),1,2.4);
      dom.crosshair.style.transform=`translate(-50%,-50%) scale(${ms})`;
      dom.crosshair.style.opacity=player.scoped?'0':'1';
      // Scope overlay
      if(dom.scope) dom.scope.style.display=player.scoped?'block':'none';
      // Spectator bar
      if(dom.specBar){
        if(!player.alive&&state.started&&!state.matchOver){
          const friendlyBots=bots.filter(b=>b.alive&&b.team===player.team);
          if(friendlyBots.length>0){
            const spec=friendlyBots[state.specIdx%friendlyBots.length];
            dom.specBar.style.display='block';
            dom.specBar.textContent=`SPECTATING: ${spec.name} · ← → to cycle`;
          } else dom.specBar.style.display='none';
        } else dom.specBar.style.display='none';
      }
      // Round history dots (only rebuild when history length changes — avoids 60Hz GC thrash!)
      if(dom.roundHist && dom.roundHist.dataset.count !== String(state.roundHistory.length)){
        dom.roundHist.dataset.count = String(state.roundHistory.length);
        dom.roundHist.replaceChildren();
        for(const rh of state.roundHistory.slice(-10)){
          const dot=document.createElement('div');
          dot.style.cssText=`width:8px;height:8px;border-radius:50%;background:${rh.winner==='CT'?'#00e5ff':'#ff9f1c'};opacity:0.9;`;
          dom.roundHist.appendChild(dot);
        }
      }
      if(dom.scoreboard){
        dom.scoreboard.style.display=state.scoreboardOpen?'block':'none';
        if(state.scoreboardOpen) renderScoreboard();
      }
    }

    function updateRound(dt:number){
      if(!state.started||state.matchOver)return;
      
      if (state.phase === 'live' || state.phase === 'planted') {
         const tAliveCount = (player.alive && player.team === 'T' ? 1 : 0) + 
                             bots.filter(b => b.alive && b.team === 'T').length + 
                             Array.from(remotePlayers.values()).filter(r => r.hp > 0 && r.team === 'T').length;
                             
         const ctAliveCount = (player.alive && player.team === 'CT' ? 1 : 0) + 
                              bots.filter(b => b.alive && b.team === 'CT').length + 
                              Array.from(remotePlayers.values()).filter(r => r.hp > 0 && r.team === 'CT').length;

         if (state.phase !== 'planted') { 
             if (tAliveCount === 0 && ctAliveCount === 0) endRound('CT', 'Draw');
             else if (tAliveCount === 0) endRound('CT', 'Terrorists eliminated');
             else if (ctAliveCount === 0) endRound('T', 'Counter-Terrorists eliminated');
         } else if (ctAliveCount === 0) {
             endRound('T', 'Counter-Terrorists eliminated');
         }
      }

      if(state.phase==='freeze'){state.phaseT-=dt;if(state.phaseT<=0){state.phase='live';state.phaseT=115;setBuyOpen(false);playRoundStart();}}
      else if(state.phase==='live'){state.phaseT-=dt;if(state.phaseT<=0)endRound('CT','Time expired');}
      else if(state.phase==='planted'){
        if(state.bomb){state.bomb.timer-=dt;
          updateBombBeep(state.bomb.timer);
          if(state.bomb.timer<=0){
            stopBombBeep(); playBombExplode();
            worldMuzzleLight.position.copy(state.bomb.pos);
            worldMuzzleLight.intensity = 6.0;
            worldMuzzleLight.distance = 35;
            clearScheduledTimeout(hitmarkT.wml);
            hitmarkT.wml = scheduleTimeout(() => { worldMuzzleLight.intensity = 0; worldMuzzleLight.distance = 8.5; }, 350);
            // Explosion particles
            for(let i=0;i<20;i++){const p=new THREE.Mesh(new THREE.SphereGeometry(0.15+Math.random()*0.2,6,6),new THREE.MeshBasicMaterial({color:0xff6622}));p.position.copy(state.bomb.pos);p.position.x+=rand(-3,3);p.position.y+=rand(0,4);p.position.z+=rand(-3,3);scene.add(p);scheduleTimeout(()=>{scene.remove(p);disposeObject3DResources(p);},800+Math.random()*400);}
            if(state.bomb.mesh){scene.remove(state.bomb.mesh);disposeObject3DResources(state.bomb.mesh);}state.bomb=null;endRound('T','Bomb detonated');
          }
        }
      }
      else if(state.phase==='end'){state.phaseT-=dt;if(state.phaseT<=0&&!state.matchOver){state.round++;startRound();}}
      const shown=state.phase==='end'?state.frozenRoundTime:(state.phase==='planted'&&state.bomb?state.bomb.timer:state.phaseT);
      const cl=Math.max(0,shown);
      dom.timer.textContent=`${Math.floor(cl/60)}:${String(Math.floor(cl%60)).padStart(2,'0')}`;
      dom.phase.textContent=state.phase==='freeze'?'BUY TIME':state.phase==='planted'?'C4 ARMED':state.phase==='end'?'ROUND OVER':'MATCH LIVE';
      if(state.phase==='planted'){
        dom.timer.classList.add('bomb-urgent');
      } else {
        dom.timer.classList.remove('bomb-urgent');
      }
    }

    function updateViewModel(dt:number){
      const specTarget = !player.alive ? state.specTarget : null;
      const w=specTarget?WEAPONS[specTarget.weapon]:activeWeapon();
      const scoped=specTarget?false:player.scoped;
      const recoilIdx=specTarget?0:player.recoilIdx;
      const speed=specTarget?0:hspd(player.vel);
      const landBob=specTarget?0:player.landBob;
      const switchBob=specTarget?1:player.switchBob;
      const pitchRef=specTarget?camera.rotation.x:player.pitch;
      const yawRef=specTarget?camera.rotation.y:player.yaw;
      const targetFov=w.scoped?(scoped?(w.scopeFov ?? 28):75):75;
      camera.fov+=( targetFov-camera.fov)*Math.min(1,dt*9);camera.updateProjectionMatrix();
      const t=performance.now()/1000;
      const spd=Math.min(1,speed/5);
      const bx=Math.sin(t*6.2)*0.008*spd;
      const by=Math.abs(Math.sin(t*8.4))*0.007*spd+landBob*0.018;
      const tz=w.scoped&&scoped?-0.44:-0.60-Math.min(0.05,recoilIdx*0.006);

      // Viewmodel sway calculation from mouse movements
      mouseVelX *= Math.exp(-15 * dt);
      mouseVelY *= Math.exp(-15 * dt);
      const swayX = clamp(-mouseVelX * 0.0006, -0.06, 0.06);
      const swayY = clamp(mouseVelY * 0.0006, -0.06, 0.06);

      // Inspect animation progression
      if (player.inspecting) {
        player.inspectT = Math.min(2.5, player.inspectT + dt);
        if (player.inspectT >= 2.5) { player.inspecting = false; player.inspectT = 0; }
      } else {
        player.inspectT = Math.max(0, player.inspectT - dt * 3.5);
      }
      const inspectArc = Math.sin((player.inspectT / 2.5) * Math.PI);
      const inspectRotY = inspectArc * 0.72;
      const inspectRotZ = inspectArc * 0.35;
      const inspectPosX = inspectArc * -0.07;
      const inspectPosY = inspectArc * 0.04;

      viewModel.position.lerp(vec(0.19+bx+swayX+inspectPosX,-0.25-by-(1-switchBob)*0.08+swayY+inspectPosY,tz),0.18);
      viewModel.rotation.x=lerp(viewModel.rotation.x,(w.scoped&&scoped?-0.07:0)-pitchRef*0.028,0.12);
      viewModel.rotation.y=lerp(viewModel.rotation.y,Math.sin(t*1.2)*0.01*spd-yawRef*0.012 + inspectRotY,0.1);
      viewModel.rotation.z=lerp(viewModel.rotation.z,Math.sin(t*3.3)*0.012*spd + inspectRotZ,0.1);
      player.switchBob=clamp(player.switchBob+dt*7,0,1);
    }

    // ─── MINIMAP (CS2-STYLE PLAYER-CENTERED) ──────────────────────────────────
    const MM_SIZE = 220;
    const MM_ZOOM = 3.2; // pixels per world unit (zoomed in on player)

    function worldToMinimap(wx:number,wz:number){
      // Player-centered: player is always at center of minimap
      const cx = MM_SIZE/2 + (wx - player.pos.x) * MM_ZOOM;
      const cy = MM_SIZE/2 + (wz - player.pos.z) * MM_ZOOM;
      return { x:cx, y:cy };
    }

    function drawMinimap(){
      if(!dom.minimap) return;
      if(dom.minimap.width !== MM_SIZE || dom.minimap.height !== MM_SIZE){
        dom.minimap.width = MM_SIZE; dom.minimap.height = MM_SIZE;
      }
      const ctx=dom.minimap.getContext('2d');if(!ctx)return;
      ctx.clearRect(0,0,MM_SIZE,MM_SIZE);

      // Background with slight gradient
      const bgGrad = ctx.createRadialGradient(MM_SIZE/2,MM_SIZE/2,0,MM_SIZE/2,MM_SIZE/2,MM_SIZE*0.7);
      bgGrad.addColorStop(0,'rgba(12,16,22,0.92)');
      bgGrad.addColorStop(1,'rgba(6,8,12,0.96)');
      ctx.fillStyle=bgGrad;ctx.fillRect(0,0,MM_SIZE,MM_SIZE);

      // Grid lines (subtle)
      ctx.strokeStyle='rgba(255,255,255,0.03)';ctx.lineWidth=0.5;
      const gridStep = 10 * MM_ZOOM;
      const offsetX = (MM_SIZE/2) % gridStep - ((player.pos.x * MM_ZOOM) % gridStep);
      const offsetY = (MM_SIZE/2) % gridStep - ((player.pos.z * MM_ZOOM) % gridStep);
      for(let gx = offsetX; gx < MM_SIZE; gx += gridStep){ ctx.beginPath();ctx.moveTo(gx,0);ctx.lineTo(gx,MM_SIZE);ctx.stroke(); }
      for(let gy = offsetY; gy < MM_SIZE; gy += gridStep){ ctx.beginPath();ctx.moveTo(0,gy);ctx.lineTo(MM_SIZE,gy);ctx.stroke(); }

      // Map walls
      ctx.fillStyle='rgba(100,92,76,0.72)';
      for(const w of minimapWalls){
        const p=worldToMinimap(w.x-w.w/2,w.z-w.d/2);
        const pw=w.w*MM_ZOOM, pd=w.d*MM_ZOOM;
        // Cull offscreen walls
        if(p.x+pw<0||p.x>MM_SIZE||p.y+pd<0||p.y>MM_SIZE) continue;
        ctx.fillRect(p.x,p.y,pw,pd);
      }
      // Wall outlines for depth
      ctx.strokeStyle='rgba(140,130,110,0.25)';ctx.lineWidth=0.5;
      for(const w of minimapWalls){
        const p=worldToMinimap(w.x-w.w/2,w.z-w.d/2);
        const pw=w.w*MM_ZOOM, pd=w.d*MM_ZOOM;
        if(p.x+pw<0||p.x>MM_SIZE||p.y+pd<0||p.y>MM_SIZE) continue;
        ctx.strokeRect(p.x,p.y,pw,pd);
      }

      // Site markers
      for(const [sx,sz,lbl] of [[A_SITE.x,A_SITE.z,'A'],[B_SITE.x,B_SITE.z,'B']] as any[]){
        const p=worldToMinimap(sx,sz);
        if(p.x<-30||p.x>MM_SIZE+30||p.y<-30||p.y>MM_SIZE+30) continue;
        // Site zone glow
        const sGrad=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,18);
        sGrad.addColorStop(0,'rgba(220,100,80,0.12)');
        sGrad.addColorStop(1,'rgba(220,100,80,0)');
        ctx.fillStyle=sGrad;ctx.fillRect(p.x-20,p.y-20,40,40);
        // Site border
        ctx.strokeStyle='rgba(220,100,80,0.5)';ctx.lineWidth=1.5;
        ctx.strokeRect(p.x-12,p.y-12,24,24);
        // Label
        ctx.fillStyle='rgba(220,100,80,0.85)';ctx.font='bold 11px Inter,Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(lbl,p.x,p.y);
      }

      // Dropped weapons
      for(const d of droppedWeapons){
        const p=worldToMinimap(d.group.position.x,d.group.position.z);
        if(p.x<-5||p.x>MM_SIZE+5||p.y<-5||p.y>MM_SIZE+5) continue;
        ctx.fillStyle='rgba(200,180,60,0.65)';
        ctx.beginPath();ctx.arc(p.x,p.y,2.5,0,Math.PI*2);ctx.fill();
      }

      // Bomb (dropped or planted)
      if(droppedBomb){
        const p=worldToMinimap(droppedBomb.pos.x,droppedBomb.pos.z);
        ctx.fillStyle=`rgba(255,120,40,${0.6+Math.sin(performance.now()*0.006)*0.4})`;
        ctx.beginPath();ctx.arc(p.x,p.y,4.5,0,Math.PI*2);ctx.fill();
        ctx.strokeStyle='rgba(255,200,100,0.4)';ctx.lineWidth=1;ctx.stroke();
      }
      if(state.bomb){
        const p=worldToMinimap(state.bomb.pos.x,state.bomb.pos.z);
        const pulse=Math.sin(performance.now()*0.012*(1+Math.max(0,40-state.bomb.timer)/8));
        const flash=pulse>0;
        // Bomb glow ring
        ctx.strokeStyle=flash?'rgba(255,60,60,0.5)':'rgba(255,180,60,0.3)';
        ctx.lineWidth=2;ctx.beginPath();ctx.arc(p.x,p.y,8+pulse*2,0,Math.PI*2);ctx.stroke();
        ctx.fillStyle=flash?'rgba(255,60,60,1)':'rgba(255,180,60,0.9)';
        ctx.beginPath();ctx.arc(p.x,p.y,5,0,Math.PI*2);ctx.fill();
        ctx.strokeStyle='rgba(255,255,255,0.6)';ctx.lineWidth=1;ctx.stroke();
      }

      // Bots (only show same-team bots, enemy bots shown only when engaged)
      for(const bot of bots){
        if(!bot.alive)continue;
        const p=worldToMinimap(bot.obj.position.x,bot.obj.position.z);
        if(p.x<-10||p.x>MM_SIZE+10||p.y<-10||p.y>MM_SIZE+10) continue;
        const isFriendly = bot.team === player.team;
        // Show friendly always, enemy only if recently seen or engaged
        if(!isFriendly && bot.aiState !== 'engage' && bot.lastSeenT > 2) continue;
        const dotColor = bot.team==='CT'?'rgba(80,160,255,0.92)':'rgba(255,120,60,0.92)';
        const dirColor = bot.team==='CT'?'rgba(120,190,255,0.7)':'rgba(255,160,90,0.7)';
        ctx.fillStyle=dotColor;
        ctx.beginPath();ctx.arc(p.x,p.y,isFriendly?4:3.5,0,Math.PI*2);ctx.fill();
        // Direction tick
        const yaw=bot.obj.rotation.y;
        ctx.strokeStyle=dirColor;ctx.lineWidth=1.4;
        ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x+Math.sin(yaw)*7,p.y+Math.cos(yaw)*7);ctx.stroke();
        // Name label for friendlies
        if(isFriendly){
          ctx.fillStyle='rgba(255,255,255,0.5)';ctx.font='7px Inter,Arial';ctx.textAlign='center';ctx.textBaseline='top';
          ctx.fillText(bot.name,p.x,p.y+6);
        }
        // Engagement indicator
        if(bot.aiState==='engage'){ctx.fillStyle='rgba(255,255,80,0.9)';ctx.beginPath();ctx.arc(p.x+4,p.y-4,2,0,Math.PI*2);ctx.fill();}
      }

      // Player (always at center)
      const pc = { x: MM_SIZE/2, y: MM_SIZE/2 };
      if(player.alive){
        // Direction cone / FOV indicator
        const cy=player.yaw;
        const fovGrad=ctx.createRadialGradient(pc.x,pc.y,0,pc.x,pc.y,28);
        fovGrad.addColorStop(0,'rgba(255,255,255,0.14)');
        fovGrad.addColorStop(1,'rgba(255,255,255,0)');
        ctx.fillStyle=fovGrad;
        ctx.beginPath();ctx.moveTo(pc.x,pc.y);
        ctx.arc(pc.x,pc.y,28,cy-0.48+Math.PI/2-Math.PI,cy+0.48+Math.PI/2-Math.PI);ctx.closePath();ctx.fill();
        // Player chevron (triangle pointing forward)
        ctx.save();
        ctx.translate(pc.x,pc.y);
        ctx.rotate(-cy);
        ctx.fillStyle='rgba(255,255,255,1)';
        ctx.beginPath();
        ctx.moveTo(0,-6);ctx.lineTo(-4.5,4);ctx.lineTo(0,2);ctx.lineTo(4.5,4);ctx.closePath();
        ctx.fill();
        ctx.strokeStyle='rgba(0,0,0,0.4)';ctx.lineWidth=0.8;ctx.stroke();
        ctx.restore();
      } else {
        // Dead X marker
        ctx.strokeStyle='rgba(255,80,80,0.8)';ctx.lineWidth=2;
        ctx.beginPath();ctx.moveTo(pc.x-5,pc.y-5);ctx.lineTo(pc.x+5,pc.y+5);ctx.stroke();
        ctx.beginPath();ctx.moveTo(pc.x+5,pc.y-5);ctx.lineTo(pc.x-5,pc.y+5);ctx.stroke();
      }

      // Compass directions at edges
      ctx.fillStyle='rgba(255,255,255,0.3)';ctx.font='bold 9px Inter,Arial';ctx.textAlign='center';ctx.textBaseline='middle';
      const compassR = MM_SIZE/2 - 8;
      const dirs = [{l:'N',a:Math.PI},{l:'S',a:0},{l:'W',a:Math.PI/2},{l:'E',a:-Math.PI/2}];
      for(const d of dirs){
        const a = d.a - player.yaw + Math.PI; // No rotation — just static compass
        // Static compass: just place at edges based on player yaw offset
        const nx = MM_SIZE/2 + Math.sin(d.a) * compassR;
        const ny = MM_SIZE/2 + Math.cos(d.a) * compassR;
        if(nx>4&&nx<MM_SIZE-4&&ny>4&&ny<MM_SIZE-4) ctx.fillText(d.l,nx,ny);
      }

      // Vignette border
      const vGrad = ctx.createRadialGradient(MM_SIZE/2,MM_SIZE/2,MM_SIZE*0.32,MM_SIZE/2,MM_SIZE/2,MM_SIZE*0.52);
      vGrad.addColorStop(0,'rgba(0,0,0,0)');
      vGrad.addColorStop(1,'rgba(0,0,0,0.35)');
      ctx.fillStyle=vGrad;ctx.fillRect(0,0,MM_SIZE,MM_SIZE);

      // Border
      ctx.strokeStyle='rgba(255,255,255,0.08)';ctx.lineWidth=1;ctx.strokeRect(0.5,0.5,MM_SIZE-1,MM_SIZE-1);
    }

    const onResize=()=>{gameRenderer.resize(dom.game.clientWidth,dom.game.clientHeight,adaptiveQuality.pixelRatio);};
    addEventListener('resize',onResize);

    function syncAnimation(entity: any, speed: number, dt: number) {
      const activeMixer = entity.mixer || entity.modelInstance?.mixer;
      const activeActions = entity.actions || entity.modelInstance?.actions;

      if (activeMixer && activeActions && activeActions.idle && activeActions.run) {
        const walkThreshold = 0.15;
        const runThreshold = 2.6;
        let play = 'idle';
        if (speed > runThreshold) {
          play = 'run';
        } else if (speed > walkThreshold) {
          play = 'walk';
        }

        if (entity.currentActionName === undefined) {
          entity.currentActionName = 'idle';
          entity.currentAction = activeActions.idle;
        }
        
        if (entity.currentActionName !== play) {
          const current = activeActions[play];
          const old = activeActions[entity.currentActionName];
          
          if (current && old) {
            const fade = 0.35;
            current.reset();
            current.weight = 1.0;
            current.stopFading();
            old.stopFading();

            if (play !== 'idle') {
              const currentDuration = current.getClip().duration;
              const oldDuration = old.getClip().duration;
              if (currentDuration > 0 && oldDuration > 0) {
                current.time = old.time * (currentDuration / oldDuration);
              }
            }

            old.fadeOut(fade);
            current.fadeIn(fade);
            current.play();
            entity.currentActionName = play;
            entity.currentAction = current;
          }
        }
      }

      // 2-Joint Articulated Human Operator Procedural Animation (hips, torso twist, knees, elbows, head)
      const rig = entity.proceduralRig || entity.modelInstance?.proceduralRig;
      if (rig) {
        if (entity.procTime === undefined) entity.procTime = Math.random() * 10;
        entity.procTime += dt;
        const t = entity.procTime;
        const isMoving = speed > 0.18;

        if (isMoving) {
          const strideSpeed = Math.min(speed, 6.2) * 2.75;
          const phase = t * strideSpeed;
          const amp = clamp(speed / 4.2, 0.35, 1.0);
          const legSwing = Math.sin(phase) * 0.62 * amp;

          rig.leftLeg.rotation.x = legSwing;
          rig.rightLeg.rotation.x = -legSwing;
          // Realistic trailing knee bend during swing phase
          if (rig.leftKnee) rig.leftKnee.rotation.x = Math.max(0, -Math.sin(phase + 0.45)) * 0.88 * amp;
          if (rig.rightKnee) rig.rightKnee.rotation.x = Math.max(0, Math.sin(phase + 0.45)) * 0.88 * amp;

          // Natural combat-ready arm swing + bent elbows holding weapon
          rig.leftArm.rotation.x = -legSwing * 0.16 - 0.58;
          rig.rightArm.rotation.x = legSwing * 0.12 - 0.62;
          if (rig.leftElbow) rig.leftElbow.rotation.x = -0.78 + Math.sin(phase) * 0.12 * amp;
          if (rig.rightElbow) rig.rightElbow.rotation.x = -0.72 - Math.sin(phase) * 0.08 * amp;

          // Pelvis bounce + counter-rotating shoulders & stabilized head
          rig.pelvis.position.y = 0.89 + Math.abs(Math.sin(phase)) * 0.042 * amp;
          rig.torso.rotation.y = Math.sin(phase) * 0.065 * amp;
          rig.torso.rotation.z = Math.sin(phase * 0.5) * 0.03 * amp;
          rig.torso.rotation.x = 0.06 * amp; // slight athletic forward lean
          rig.head.rotation.y = -rig.torso.rotation.y * 0.8;
        } else {
          const breath = Math.sin(t * 1.75);
          rig.leftLeg.rotation.x = 0;
          rig.rightLeg.rotation.x = 0;
          if (rig.leftKnee) rig.leftKnee.rotation.x = 0.05;
          if (rig.rightKnee) rig.rightKnee.rotation.x = 0.05;
          rig.leftArm.rotation.x = -0.52 + breath * 0.02;
          rig.rightArm.rotation.x = -0.58 + breath * 0.02;
          if (rig.leftElbow) rig.leftElbow.rotation.x = -0.82 + breath * 0.025;
          if (rig.rightElbow) rig.rightElbow.rotation.x = -0.76 + breath * 0.025;
          rig.pelvis.position.y = 0.89 + breath * 0.006;
          rig.torso.rotation.y = Math.sin(t * 0.65) * 0.03;
          rig.torso.rotation.z = 0;
          rig.torso.rotation.x = breath * 0.012;
          rig.head.rotation.y = Math.sin(t * 0.8) * 0.06;
        }
      }

      if (!entity.visualGroup) return;

      if (entity.procTime === undefined) {
        entity.procTime = Math.random() * 100;
      }
      entity.procTime += dt;

      const time = entity.procTime;
      const isMoving = speed > 0.15;

      if (!isMoving) {
        entity.visualGroup.position.y = Math.sin(time * 2.2) * 0.015;
        entity.visualGroup.rotation.z = Math.sin(time * 1.5) * 0.01;
        entity.visualGroup.rotation.x = Math.sin(time * 1.2) * 0.008;
      } else {
        const bobSpeed = Math.min(speed, 6.0) * 1.8;
        const bobAmp = 0.03 + Math.min(speed, 6.0) * 0.008;

        entity.visualGroup.position.y = Math.sin(time * bobSpeed * 2) * bobAmp - (bobAmp * 0.5);
        entity.visualGroup.position.x = Math.sin(time * bobSpeed) * bobAmp * 0.5;

        const targetLeanX = Math.min(speed, 6.0) * 0.025;
        entity.visualGroup.rotation.x = targetLeanX + Math.sin(time * bobSpeed * 2) * 0.015;
        entity.visualGroup.rotation.z = Math.sin(time * bobSpeed) * 0.03;
      }
    }

    let last=performance.now(),animId=0,lastBroadcast=0,lastPlayerBroadcast=0,tickCount=0;
    function tick(){
      tickCount++;
      _vSharedChokepoints.clear();
      (window as any).__SHARED_CHOKEPOINTS__ = _vSharedChokepoints;
      try {
        const now=performance.now();const dt=Math.min(0.05,(now-last)/1000);last=now;
        // Animate sky clouds, volumetric fog, water reflections, caustics, sirens & neon bloom
        skyMat.uniforms.uTime.value += dt;
        if (volumetricFog) volumetricFog.update(dt);
        if (mapUpdateVisuals) mapUpdateVisuals(dt);
        // Smoothly decay AI tactical danger heatmap over time
        if (navDangerMap.size > 0 && tickCount % 15 === 0) {
          for (const [k, v] of navDangerMap.entries()) {
            const nextV = v - 0.65;
            if (nextV <= 0.05) navDangerMap.delete(k);
            else navDangerMap.set(k, nextV);
          }
        }
        if(adaptiveQuality.sampleFrame(dt)) gameRenderer.setPixelRatio(adaptiveQuality.pixelRatio);
        if(state.started){
          updateSoundEvents(dt);
          // Multi: only host runs round logic. Singleplayer always updates.
          if (menuState === 'mode' || isHost || !isMultiplayerRef.current) {
            updateRound(dt);
          }
          updatePlayer(dt);
          if (player.mixer) player.mixer.update(dt);
          syncAnimation(player, hspd(player.vel), dt);

          for(const b of bots){
            const prevX = b.obj.position.x;
            const prevZ = b.obj.position.z;
            updateBot(b,dt);
            const activeMixer = b.mixer || b.modelInstance?.mixer;
            if (activeMixer) activeMixer.update(dt);
            const movedDist = Math.hypot(b.obj.position.x - prevX, b.obj.position.z - prevZ);
            syncAnimation(b, movedDist / Math.max(0.001, dt), dt);
          }
          updateDroppedWeapons(dt);
          if (tickCount % 4 === 0) updateHUD();
          else {
            const spd=hspd(player.vel);
            const ms=player.scoped?0:clamp(1+spd*0.12+player.recoilIdx*0.05+(player.onGround?0:0.45),1,2.2);
            dom.crosshair.style.transform=`translate(-50%,-50%) scale(${ms})`;
            dom.crosshair.style.opacity=player.scoped?'0':'1';
          }
          
          if (isMultiplayerRef.current && now - lastPlayerBroadcast > 50) {
            lastPlayerBroadcast = now;
            roomManager.sendUpdate({
              type: 'PLAYER_UPDATE',
              player: {
                id: roomManager.getMyId(),
                name: playerNameRef.current,
                team: player.team,
                pos: { x: player.pos.x, y: player.pos.y, z: player.pos.z },
                yaw: player.yaw,
                pitch: player.pitch,
                weapon: player.weapon,
                hp: player.hp,
                isShooting: player.shooting
              }
            });
            if (isHost) {
              for (const b of bots) {
                roomManager.sendUpdate({
                  type: 'PLAYER_UPDATE',
                  player: {
                    id: b.id,
                    name: b.name,
                    team: b.team,
                    pos: { x: b.obj.position.x, y: b.obj.position.y + 1.55, z: b.obj.position.z },
                    yaw: b.obj.rotation.y,
                    pitch: b.head.rotation.x,
                    weapon: b.weapon,
                    hp: b.hp,
                    isShooting: false
                  }
                });
              }
            }
          }

          if (isHost && now - lastBroadcast > 100) {
            lastBroadcast = now;
            // Broadcast state periodically
            roomManager.broadcastState({ 
              phase: state.phase, 
              timer: state.phaseT,
              score: { CT: state.ctScore, T: state.tScore },
              round: state.round,
              attackSite: state.attackSite
            });
          }
        }
        if (!state.started) {
          // Live cinematic lobby orbit camera over Custom City (Site A, Mid, Pool, Skyline)
          const t = now * 0.00014;
          const camX = Math.sin(t) * 28;
          const camZ = Math.cos(t * 0.85) * 30;
          const camY = 9.5 + Math.sin(t * 1.4) * 3.0;
          camera.position.set(camX, camY, camZ);
          camera.lookAt(Math.sin(t * 0.5) * 6, 2.2, Math.cos(t * 0.5) * 4);
          if (typeof viewModel !== 'undefined' && viewModel) viewModel.visible = false;
        }
        updateRemotePlayers(dt);
        if (state.started) {
          if (typeof viewModel !== 'undefined' && viewModel) viewModel.visible = true;
          updateViewModel(dt);
          if (tickCount % 3 === 0) drawMinimap();
        }
        gameRenderer.render(dt);animId=requestAnimationFrame(tick);
      } catch (err: any) {
        console.error("Game loop crashed:", err);
        const overlay = document.createElement('div');
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(150,0,0,0.85);color:white;z-index:9999;padding:40px;font-family:monospace;white-space:pre-wrap;overflow:auto;';
        overlay.textContent = `FATAL GAME LOOP ERROR:\n\n${err?.message}\n\n${err?.stack}`;
        document.body.appendChild(overlay);
        document.exitPointerLock?.();
      }
    }
    tick();updateHUD();

    return()=>{
      cancelAnimationFrame(animId);
      for (const timeoutId of scheduledTimeouts) clearTimeout(timeoutId);
      scheduledTimeouts.clear();
      removeEventListener('keydown',onKD);removeEventListener('keyup',onKU);
      removeEventListener('mousedown',onMD);removeEventListener('mouseup',onMU);
      removeEventListener('pointerdown',onPD);removeEventListener('contextmenu',onCM);
      removeEventListener('mousemove',onMM);document.removeEventListener('pointerlockchange',onPLC);
      removeEventListener('resize',onResize);renderer.domElement.removeEventListener('click', onCanvasClick);audioSystem.stopBombBeep();audioSystem.stopAmbience();
      audioSystem.dispose();
      clearDroppedWeapons();
      if (volumetricFog) {
        scene.remove(volumetricFog.group);
        volumetricFog.dispose();
        volumetricFog = null;
      }
      clearBombWorld();
      clearBots();
      bloodGeo.dispose();
      bloodMat.dispose();
      impactGeo.dispose();
      impactMatDefault.dispose();
      impactMatBot.dispose();
      tracerPlayerMat.dispose();
      tracerPlayerScopedMat.dispose();
      tracerTMat.dispose();
      tracerCTMat.dispose();
      disposeObject3DResources(scene);
      gameRenderer.dispose();
    };
  },[]);

  if(webglError){
    return(
      <div style={{position:'fixed',inset:0,background:'#0c0f12',color:'#f3eee2',fontFamily:'"Trebuchet MS",Arial,sans-serif',display:'flex',alignItems:'center',justifyContent:'center',flexDirection:'column',gap:20,padding:32,textAlign:'center'}}>
        <div style={{fontSize:48}}>⚠️</div>
        <h1 style={{fontSize:28,letterSpacing:'.16em',margin:0,color:'#f4d89a'}}>WEBGL REQUIRED</h1>
        <p style={{fontSize:15,opacity:.78,maxWidth:480,lineHeight:1.7,margin:0}}>
          This tactical FPS needs WebGL. Open it in a modern browser with hardware acceleration enabled.
        </p>
        <a href={window.location.href} target="_blank" rel="noreferrer" style={{marginTop:8,background:'linear-gradient(180deg,#f0d895,#d7ab53)',color:'#15120d',padding:'14px 36px',fontFamily:'inherit',fontSize:14,fontWeight:800,letterSpacing:'.28em',cursor:'pointer',borderRadius:999,textDecoration:'none'}}>
          OPEN IN BROWSER
        </a>
      </div>
    );
  }

  const isCT = chosenTeam === 'CT';

  function handleEnterMatch(isMulti = false) {
    if (!mapLoaded) {
      alert("Map still loading... please wait a few seconds.");
      return;
    }
    const name = username.trim() || 'Player';
    playerNameRef.current = name;
    isMultiplayerRef.current = isMulti;
    if (isMulti) {
      const roomState = roomManager.getState();
      const me = roomState.players.find(p => p.id === roomManager.getMyId());
      if (me) playerTeamRef.current = me.team as Team;
    } else {
      playerTeamRef.current = chosenTeam;
    }
    setLobbyOpen(false);
    setTimeout(() => enterMatchRef.current?.(), 60);
  }

  const onCreateRoom = () => {
    roomManager.createRoom(roomSettings, username || 'Player');
    setIsHost(true);
    isHostRef.current = true;
    setMenuState('lobby');
  };

  const onJoinRoom = () => {
    roomManager.joinRoom(roomCode, username || 'Player');
    setMenuState('lobby');
  };

  const onStartMultiplayerMatch = () => {
    roomManager.startMatch();
  };

  return (
    <div style={{position:'fixed',inset:0,background:'#0a0c10',color:'var(--ink)',fontFamily:'var(--font-ui)',overflow:'hidden',userSelect:'none'}}>
      <div ref={containerRef} style={{position:'fixed',inset:0}} />

      {/* HUD */}
      <div ref={hudRef} style={{position:'fixed',inset:0,pointerEvents:'none',color:'var(--ink)',display:'none'}}>
        {/* Crosshair */}
        <div ref={crosshairRef} id="game-crosshair" style={{position:'absolute',left:'50%',top:'50%',width:28,height:28,transform:'translate(-50%,-50%)'}} />
        <div ref={hitmarkRef} id="game-hitmark" style={{position:'absolute',left:'50%',top:'50%',transform:'translate(-50%,-50%)',width:18,height:18,opacity:0,pointerEvents:'none'}} />
        <div ref={flashRef} style={{position:'absolute',inset:0,background:'#fff',opacity:0,pointerEvents:'none',transition:'opacity .2s'}} />
        <div ref={damageRef} style={{position:'absolute',inset:0,boxShadow:'inset 0 0 120px rgba(255,0,0,0)',pointerEvents:'none',transition:'box-shadow .25s'}} />
        <div ref={lowHpVignetteRef} className="low-hp-vignette" />

        {/* Killstreak Announcer Banner */}
        <div ref={killstreakRef} className="killstreak-banner">
          <div ref={killstreakTextRef} className="killstreak-text">DOUBLE KILL</div>
          <div ref={killstreakSubRef} className="killstreak-sub">TARGET DOWN</div>
        </div>

        {/* Round MVP Slate */}
        <div ref={mvpCardRef} className="mvp-card-container">
          <div className="mvp-title">ROUND MVP</div>
          <div ref={mvpNameRef} className="mvp-name">PLAYER</div>
          <div ref={mvpReasonRef} className="mvp-reason">3 ELIMINATIONS</div>
        </div>

        {/* Weapon Inspect Hint */}
        <div className="inspect-hint">
          <span className="inspect-key">F</span> INSPECT
        </div>

        {/* AWP Scope overlay */}
        <div ref={scopeRef} className="game-scope" style={{display:'none'}}>
          <div className="game-scope-lens">
            <div className="game-scope-line game-scope-line-v" />
            <div className="game-scope-line game-scope-line-h" />
            <div className="game-scope-dot" />
          </div>
        </div>

        {/* Spectator bar */}
        <div ref={specBarRef} style={{position:'absolute',bottom:'46%',left:'50%',transform:'translate(-50%,50%)',background:'var(--plate)',padding:'8px 20px',borderLeft:'3px solid var(--amber)',border:'1px solid var(--hairline)',display:'none',fontFamily:'var(--font-mono)',fontSize:11,letterSpacing:'.16em',color:'var(--amber)',textAlign:'center',zIndex:5}} />

        {/* Top Bar — Sharp Chamfered Tactical Match Strip */}
        <div className="esports-top-bar" style={{position:'absolute',top:12,left:'50%',transform:'translateX(-50%)',display:'flex',flexDirection:'column',alignItems:'center',gap:5}}>
          <div style={{display:'flex',gap:3,alignItems:'stretch'}}>
            {/* CT Side */}
            <div className="team-badge ct-badge ws-chamfer-tl" style={{minWidth:132,background:'var(--plate)',border:'1px solid var(--hairline)',borderTop:'3px solid var(--ct)',padding:'6px 12px',display:'flex',alignItems:'center',justifyContent:'space-between',gap:10}}>
              <div>
                <div style={{fontFamily:'var(--font-mono)',fontSize:9,color:'var(--ct)',letterSpacing:'.2em',fontWeight:700}}>CT</div>
                <div style={{display:'flex',alignItems:'baseline',gap:5}}>
                  <div ref={ctAliveRef} style={{fontFamily:'var(--font-display)',fontSize:28,fontWeight:900,lineHeight:0.95,color:'var(--ink)'}}>5</div>
                  <div style={{fontFamily:'var(--font-mono)',fontSize:8,color:'var(--muted)'}}>UP</div>
                </div>
                <div ref={ctDotsRef} className="alive-pips-container" style={{display:'flex',gap:3,marginTop:4}} />
              </div>
              <span ref={ctScoreRef} style={{fontFamily:'var(--font-display)',color:'var(--ct)',fontWeight:900,fontSize:34,lineHeight:0.9}}>0</span>
            </div>

            {/* Clock Center */}
            <div className="match-center-plaque" style={{minWidth:146,background:'#0a0d11',border:'1px solid var(--hairline)',borderTop:'3px solid var(--amber)',padding:'6px 14px',textAlign:'center'}}>
              <div ref={phaseRef} className="match-phase-badge" style={{fontFamily:'var(--font-mono)',fontSize:8,color:'var(--amber)',letterSpacing:'.24em',fontWeight:700,marginBottom:2}}>BUY PHASE</div>
              <div ref={timerRef} className="match-timer" style={{fontFamily:'var(--font-mono)',fontSize:24,fontWeight:800,color:'var(--ink)',lineHeight:1.05,fontVariantNumeric:'tabular-nums'}}>0:00</div>
              <div style={{fontFamily:'var(--font-mono)',fontSize:8,color:'var(--muted)',letterSpacing:'.16em',marginTop:3}}>FT8 // {mapRadarName}</div>
            </div>

            {/* T Side */}
            <div className="team-badge t-badge ws-chamfer" style={{minWidth:132,background:'var(--plate)',border:'1px solid var(--hairline)',borderTop:'3px solid var(--t)',padding:'6px 12px',display:'flex',alignItems:'center',justifyContent:'space-between',gap:10}}>
              <span ref={tScoreRef} style={{fontFamily:'var(--font-display)',color:'var(--t)',fontWeight:900,fontSize:34,lineHeight:0.9}}>0</span>
              <div style={{textAlign:'right'}}>
                <div style={{fontFamily:'var(--font-mono)',fontSize:9,color:'var(--t)',letterSpacing:'.2em',fontWeight:700}}>T</div>
                <div style={{display:'flex',alignItems:'baseline',justifyContent:'flex-end',gap:5}}>
                  <div style={{fontFamily:'var(--font-mono)',fontSize:8,color:'var(--muted)'}}>UP</div>
                  <div ref={tAliveRef} style={{fontFamily:'var(--font-display)',fontSize:28,fontWeight:900,lineHeight:0.95,color:'var(--ink)'}}>5</div>
                </div>
                <div ref={tDotsRef} className="alive-pips-container" style={{display:'flex',gap:3,marginTop:4,justifyContent:'flex-end'}} />
              </div>
            </div>
          </div>
          {/* Round history ticks */}
          <div ref={roundHistRef} style={{display:'flex',gap:4,padding:'3px 8px',background:'rgba(10,13,17,0.82)',border:'1px solid rgba(255,255,255,0.08)'}} />
        </div>

        {/* Radar — top-left corner, crisp steel corner frame */}
        <div className="ws-chamfer" style={{position:'absolute',top:12,left:12,overflow:'hidden',border:'1px solid var(--hairline)',borderLeft:'3px solid var(--amber)',background:'rgba(8,10,14,0.92)'}}>
          <canvas ref={minimapRef} width={220} height={220} style={{display:'block'}} />
          <div style={{position:'absolute',top:5,left:7,fontFamily:'var(--font-mono)',fontSize:8,letterSpacing:'.18em',color:'var(--amber)',fontWeight:700}}>RADAR // {mapRadarName}</div>
        </div>

        {/* Killfeed */}
        <div ref={killfeedRef} style={{position:'absolute',top:12,right:14,display:'flex',flexDirection:'column',gap:4,alignItems:'flex-end'}} />

        {/* Bomb / player tag strip */}
        <div style={{position:'absolute',top:244,left:12,display:'flex',flexDirection:'column',gap:4}}>
          <div ref={bombIconRef} style={{background:'var(--plate)',padding:'5px 11px',borderLeft:'3px solid var(--danger)',border:'1px solid rgba(230,57,70,0.45)',fontFamily:'var(--font-mono)',fontSize:10,fontWeight:700,color:'var(--amber)',display:'none',letterSpacing:'.18em'}}>C4</div>
          <div ref={playerTagRef} style={{background:'rgba(10,13,17,0.82)',padding:'4px 10px',borderLeft:'2px solid rgba(255,255,255,0.35)',fontFamily:'var(--font-mono)',fontSize:9,letterSpacing:'.18em',color:'var(--ink)'}} />
        </div>

        {/* Defuse bar */}
        <div ref={defuseRef} className="ws-chamfer" style={{position:'absolute',left:'50%',bottom:'30%',transform:'translateX(-50%)',background:'var(--plate)',padding:'10px 18px',border:'1px solid var(--hairline)',borderLeft:'4px solid var(--ct)',display:'none',fontFamily:'var(--font-mono)',fontSize:11,fontWeight:700,color:'var(--ct)',letterSpacing:'.2em',textAlign:'center'}}>
          DEFUSING C4
          <div style={{marginTop:7,height:6,width:240,background:'rgba(255,255,255,0.1)',overflow:'hidden'}}>
            <div ref={defuseBarRef} style={{height:'100%',background:'var(--ct)',width:'0%',transition:'width .08s linear'}} />
          </div>
        </div>

        {/* Plant bar */}
        <div ref={plantRef} className="ws-chamfer" style={{position:'absolute',left:'50%',bottom:'30%',transform:'translateX(-50%)',background:'var(--plate)',padding:'10px 18px',border:'1px solid var(--hairline)',borderLeft:'4px solid var(--t)',display:'none',fontFamily:'var(--font-mono)',fontSize:11,fontWeight:700,color:'var(--t)',letterSpacing:'.2em',textAlign:'center'}}>
          PLANTING C4
          <div style={{marginTop:7,height:6,width:240,background:'rgba(255,255,255,0.1)',overflow:'hidden'}}>
            <div ref={plantBarRef} style={{height:'100%',background:'var(--t)',width:'0%',transition:'width .08s linear'}} />
          </div>
        </div>

        {/* Action prompt */}
        <div ref={actionPromptRef} style={{position:'absolute',left:'50%',bottom:'22%',transform:'translateX(-50%)',background:'var(--plate)',padding:'7px 16px',border:'1px solid var(--hairline)',borderLeft:'3px solid var(--amber)',display:'none',fontFamily:'var(--font-mono)',fontSize:10,fontWeight:700,letterSpacing:'.16em',color:'var(--amber)'}} />

        {/* Scoreboard */}
        <div ref={scoreboardRef} className="game-scoreboard" style={{display:'none'}} />

        {/* Bottom HUD — Stark Chamfered Steel Telemetry Plates */}
        <div style={{position:'absolute',bottom:16,left:16,right:16,display:'flex',justifyContent:'space-between',alignItems:'flex-end',gap:16}}>
          {/* Health / Armor / Cash */}
          <div className="ws-chamfer" style={{display:'flex',alignItems:'stretch',gap:16,background:'var(--plate)',border:'1px solid var(--hairline)',borderLeft:'4px solid var(--amber)',padding:'10px 18px'}}>
            <div style={{minWidth:96}}>
              <div style={{display:'flex',alignItems:'baseline',justifyContent:'space-between',gap:8}}>
                <span style={{fontFamily:'var(--font-mono)',fontSize:9,letterSpacing:'.18em',color:'var(--muted)',fontWeight:700}}>HP</span>
                <span ref={hpRef} style={{fontFamily:'var(--font-display)',color:'#34d399',fontSize:40,fontWeight:900,lineHeight:0.88,fontVariantNumeric:'tabular-nums'}}>100</span>
              </div>
              <div style={{height:4,width:'100%',background:'rgba(255,255,255,0.1)',marginTop:6}}>
                <div ref={hpBarRef} style={{height:'100%',width:'100%',background:'#34d399',transition:'width .12s ease'}} />
              </div>
            </div>
            <div style={{width:1,background:'var(--hairline)'}} />
            <div style={{minWidth:88}}>
              <div style={{display:'flex',alignItems:'baseline',justifyContent:'space-between',gap:8}}>
                <span style={{fontFamily:'var(--font-mono)',fontSize:9,letterSpacing:'.18em',color:'var(--muted)',fontWeight:700}}>AP</span>
                <span ref={armorRef} style={{fontFamily:'var(--font-mono)',color:'#7dc4ff',fontSize:11,fontWeight:700}}>0%</span>
              </div>
              <div style={{height:4,width:'100%',background:'rgba(255,255,255,0.1)',marginTop:6}}>
                <div ref={armorBarRef} style={{height:'100%',width:'0%',background:'var(--ct)',transition:'width .12s ease'}} />
              </div>
              <div style={{marginTop:10,fontFamily:'var(--font-mono)',fontSize:15,fontWeight:800,color:'var(--amber)',letterSpacing:'.04em'}}>
                $<span ref={moneyRef}>800</span>
              </div>
            </div>
          </div>

          {/* Weapon / Ammo */}
          <div className="ws-chamfer-tl" style={{display:'flex',flexDirection:'column',alignItems:'flex-end',gap:2,minWidth:186,background:'var(--plate)',border:'1px solid var(--hairline)',borderRight:'4px solid var(--ink)',padding:'10px 18px'}}>
            <div ref={weaponNameRef} style={{fontFamily:'var(--font-mono)',fontSize:10,fontWeight:700,letterSpacing:'.2em',color:'var(--amber)',textTransform:'uppercase'}}>KNIFE</div>
            <div style={{display:'flex',alignItems:'baseline',gap:6}}>
              <span ref={ammoPrimaryRef} style={{fontFamily:'var(--font-display)',fontSize:48,fontWeight:900,lineHeight:0.86,color:'var(--ink)',fontVariantNumeric:'tabular-nums'}}>—</span>
              <small ref={ammoReserveRef} style={{fontFamily:'var(--font-mono)',fontSize:16,fontWeight:700,color:'var(--muted)'}} />
            </div>
          </div>
        </div>

        {/* Buy menu */}
        <div ref={buyRef} className="ws-chamfer" style={{position:'absolute',left:'50%',top:'50%',transform:'translate(-50%,-50%)',background:'rgba(10,13,17,0.96)',border:'1px solid var(--hairline)',borderTop:'4px solid var(--amber)',padding:22,width:'min(660px,calc(100vw - 28px))',maxHeight:'min(78vh,740px)',overflow:'auto',display:'none',pointerEvents:'auto'}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'baseline',marginBottom:14,paddingBottom:10,borderBottom:'1px solid var(--hairline)'}}>
            <h2 style={{margin:0,fontFamily:'var(--font-display)',letterSpacing:'.14em',color:'var(--ink)',fontSize:28,fontWeight:900,lineHeight:1}}>ARMORY // BUY</h2>
            <span style={{fontFamily:'var(--font-mono)',fontSize:10,color:'var(--amber)',letterSpacing:'.16em'}}>[ B ] CLOSE</span>
          </div>
          <div ref={buyGridRef} style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:6}} />
          <div style={{marginTop:14,paddingTop:10,borderTop:'1px solid var(--hairline)',fontFamily:'var(--font-mono)',fontSize:9,color:'var(--muted)',display:'flex',justifyContent:'space-between',letterSpacing:'.14em'}}>
            <span>[1-9] BUY</span><span>[R] RELOAD</span><span>[G] DROP</span><span>[E] USE</span><span>[F] INSPECT</span>
          </div>
        </div>

        {/* Round end */}
        <div ref={roundEndRef} className="ws-chamfer" style={{position:'absolute',left:'50%',top:'24%',transform:'translate(-50%,-50%)',background:'rgba(10,13,17,0.95)',padding:'18px 44px',border:'1px solid var(--hairline)',borderTop:'4px solid var(--amber)',textAlign:'center',display:'none'}}>
          <div ref={roundWinnerRef} style={{fontFamily:'var(--font-display)',fontSize:42,fontWeight:900,letterSpacing:'.16em',lineHeight:1}}>CT WIN</div>
          <div ref={roundReasonRef} style={{fontFamily:'var(--font-mono)',fontSize:10,color:'var(--muted)',marginTop:6,letterSpacing:'.2em',textTransform:'uppercase'}} />
        </div>
      </div>

      {/* ── CUSTOM TACTICAL LOBBY OVER LIVE 3D CITY ─────────────────────────── */}
      {lobbyOpen && (
        <div className="ws-lobby-overlay">
          <div className="ws-scanline" />
          <div className="ws-hazard-bar" />

          {/* Left-docked asymmetric command rail */}
          <div className="ws-rail">
            <div className="ws-brand-kicker">TACTICAL 5V5 DEFUSAL</div>
            <h1 className="ws-brand-title">
              WEB<span>SHOOTER</span>
              <br />
              3D
            </h1>
            <div className="ws-brand-meta">
              <span>{mapName}</span>
              <span className="ws-brand-sep" />
              <span>FIRST TO 8</span>
              <span className="ws-brand-sep" />
              <span>PBR + AI V2</span>
            </div>

            {!mapLoaded && (
              <div style={{width:'100%'}}>
                <div style={{display:'flex',justifyContent:'space-between',fontFamily:'var(--font-mono)',fontSize:10,letterSpacing:'0.2em',color:'var(--amber)',marginBottom:8}}>
                  <span>{loadingStatus}</span>
                  <span>{loadingProgress}%</span>
                </div>
                <div style={{width:'100%',height:4,background:'rgba(255,255,255,0.12)'}}>
                  <div style={{width:`${loadingProgress}%`,height:'100%',background:'var(--amber)',transition:'width 0.25s linear'}} />
                </div>
              </div>
            )}

            {mapLoaded && (
              <div style={{width:'100%'}}>
                {menuState === 'mode' && (
                  <div>
                    <button className="ws-nav-btn" onClick={() => setMenuState('single-setup')}>
                      <span>PLAY</span>
                      <small>5V5 VS AI →</small>
                    </button>
                    <button className="ws-nav-btn secondary" onClick={() => setMenuState('multi-home')}>
                      <span>MULTIPLAYER</span>
                      <small>P2P ROOM →</small>
                    </button>
                    <div style={{marginTop:20,fontFamily:'var(--font-mono)',fontSize:10,color:'var(--muted)',letterSpacing:'0.14em',display:'flex',flexWrap:'wrap',gap:'6px 14px'}}>
                      <span>[WASD] MOVE</span>
                      <span>[SHIFT] WALK</span>
                      <span>[B] BUY</span>
                      <span>[F] INSPECT</span>
                      <span>[TAB] SCORE</span>
                    </div>
                  </div>
                )}

                {menuState === 'single-setup' && (
                  <div>
                    <div style={{fontFamily:'var(--font-mono)',fontSize:9,color:'var(--muted)',letterSpacing:'0.2em',marginBottom:6}}>CALLSIGN</div>
                    <input
                      className="ws-input"
                      type="text"
                      maxLength={20}
                      placeholder="OPERATOR"
                      value={username}
                      onChange={e => setUsername(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') handleEnterMatch(false); }}
                      style={{marginBottom:16}}
                    />

                    <div style={{fontFamily:'var(--font-mono)',fontSize:9,color:'var(--muted)',letterSpacing:'0.2em',marginBottom:6}}>FACTION</div>
                    <div style={{display:'flex',gap:8,marginBottom:18}}>
                      <button className={`ws-side-btn ${chosenTeam === 'CT' ? 'active-ct' : ''}`} onClick={() => setChosenTeam('CT')}>
                        CT // DEFUSE
                      </button>
                      <button className={`ws-side-btn ${chosenTeam === 'T' ? 'active-t' : ''}`} onClick={() => setChosenTeam('T')}>
                        T // PLANT
                      </button>
                    </div>

                    <button className="ws-nav-btn" onClick={() => handleEnterMatch(false)}>
                      <span>DEPLOY</span>
                      <small>ENTER MATCH →</small>
                    </button>
                    <div style={{marginTop:8}}>
                      <button className="ws-back-btn" onClick={() => setMenuState('mode')}>← BACK</button>
                    </div>
                  </div>
                )}

                {menuState === 'multi-home' && (
                  <div>
                    <div style={{fontFamily:'var(--font-mono)',fontSize:9,color:'var(--muted)',letterSpacing:'0.2em',marginBottom:6}}>CALLSIGN</div>
                    <input
                      className="ws-input"
                      type="text"
                      maxLength={20}
                      placeholder="OPERATOR"
                      value={username}
                      onChange={e => setUsername(e.target.value)}
                      style={{marginBottom:16}}
                    />
                    <button className="ws-nav-btn" onClick={() => setMenuState('create')}>
                      <span>HOST ROOM</span>
                      <small>CREATE →</small>
                    </button>
                    <button className="ws-nav-btn secondary" onClick={() => setMenuState('join')}>
                      <span>JOIN ROOM</span>
                      <small>BY CODE →</small>
                    </button>
                    <div style={{marginTop:8}}>
                      <button className="ws-back-btn" onClick={() => setMenuState('mode')}>← BACK</button>
                    </div>
                  </div>
                )}

                {menuState === 'create' && (
                  <div>
                    <div style={{fontFamily:'var(--font-mono)',fontSize:10,color:'var(--amber)',letterSpacing:'0.22em',marginBottom:12}}>MATCH CONFIG</div>
                    <div style={{display:'flex',gap:10,marginBottom:18}}>
                      <div style={{flex:1}}>
                        <label style={{display:'block',fontFamily:'var(--font-mono)',fontSize:9,color:'var(--muted)',letterSpacing:'0.18em',marginBottom:5}}>FORMAT</label>
                        <select value={roomSettings.teamSize} onChange={e => setRoomSettings({...roomSettings, teamSize: parseInt(e.target.value)})} className="ws-input">
                          {[1,2,3,4,5].map(n => <option key={n} value={n}>{n}V{n}</option>)}
                        </select>
                      </div>
                      <div style={{flex:1}}>
                        <label style={{display:'block',fontFamily:'var(--font-mono)',fontSize:9,color:'var(--muted)',letterSpacing:'0.18em',marginBottom:5}}>ROUNDS</label>
                        <select value={roomSettings.maxRounds} onChange={e => setRoomSettings({...roomSettings, maxRounds: parseInt(e.target.value)})} className="ws-input">
                          {[5,10,15,30].map(n => <option key={n} value={n}>{n} MR</option>)}
                        </select>
                      </div>
                    </div>
                    <button className="ws-nav-btn" onClick={onCreateRoom}>
                      <span>CREATE</span>
                      <small>OPEN LOBBY →</small>
                    </button>
                    <div style={{marginTop:8}}>
                      <button className="ws-back-btn" onClick={() => setMenuState('multi-home')}>← BACK</button>
                    </div>
                  </div>
                )}

                {menuState === 'join' && (
                  <div>
                    <div style={{fontFamily:'var(--font-mono)',fontSize:10,color:'var(--amber)',letterSpacing:'0.22em',marginBottom:8}}>ROOM CODE</div>
                    <input
                      className="ws-input"
                      type="text"
                      placeholder="ENTER CODE"
                      value={roomCode}
                      onChange={e => setRoomCode(e.target.value)}
                      style={{marginBottom:16}}
                    />
                    <button className="ws-nav-btn" onClick={onJoinRoom}>
                      <span>CONNECT</span>
                      <small>JOIN →</small>
                    </button>
                    <div style={{marginTop:8}}>
                      <button className="ws-back-btn" onClick={() => setMenuState('multi-home')}>← BACK</button>
                    </div>
                  </div>
                )}

                {menuState === 'lobby' && (
                  <div>
                    <div style={{background:'var(--plate)',border:'1px solid var(--hairline)',borderLeft:'4px solid var(--amber)',padding:'10px 14px',marginBottom:14,display:'flex',justifyContent:'space-between',alignItems:'baseline'}}>
                      <span style={{fontFamily:'var(--font-mono)',fontSize:9,color:'var(--muted)',letterSpacing:'0.2em'}}>CODE</span>
                      <span style={{fontFamily:'var(--font-mono)',fontSize:20,fontWeight:800,color:'var(--amber)',letterSpacing:'0.12em'}}>{roomCode || '...'}</span>
                    </div>

                    <div style={{display:'flex',gap:6,marginBottom:14}}>
                      <button className="ws-side-btn active-ct" onClick={() => roomManager.requestTeam('CT')}>CT</button>
                      <button className="ws-side-btn active-t" onClick={() => roomManager.requestTeam('T')}>T</button>
                      <button className="ws-side-btn" onClick={() => roomManager.requestTeam('Spectator')}>SPEC</button>
                    </div>

                    <div style={{marginBottom:14}}>
                      <div style={{fontFamily:'var(--font-mono)',fontSize:9,color:'var(--muted)',letterSpacing:'0.18em',marginBottom:6}}>ROSTER ({networkPlayers.length})</div>
                      <div style={{display:'grid',gridTemplateColumns:'1fr',gap:4,maxHeight:150,overflow:'auto'}}>
                        {networkPlayers.map(p => (
                          <div key={p.id} style={{background:'rgba(10,13,17,0.85)',padding:'7px 12px',display:'flex',justifyContent:'space-between',borderLeft:`3px solid ${p.team==='CT'?'var(--ct)':p.team==='T'?'var(--t)':'var(--muted)'}`,borderTop:'1px solid var(--hairline)',borderRight:'1px solid var(--hairline)',borderBottom:'1px solid var(--hairline)',fontFamily:'var(--font-mono)',fontSize:11}}>
                            <span>{p.name}{p.isHost ? ' [HOST]' : ''}</span>
                            <span style={{color:p.team==='CT'?'var(--ct)':p.team==='T'?'var(--t)':'var(--muted)'}}>{p.team.toUpperCase()}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {isHost ? (
                      <button className="ws-nav-btn cta-ct" onClick={onStartMultiplayerMatch}>
                        <span>START MATCH</span>
                        <small>LIVE →</small>
                      </button>
                    ) : (
                      <div style={{fontFamily:'var(--font-mono)',fontSize:11,letterSpacing:'0.16em',color:'var(--amber)'}}>AWAITING HOST...</div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bottom live telemetry bar */}
          <div className="ws-footer-bar">
            <span>SECTOR 04 // {mapName.toUpperCase()}</span>
            <span>ACES FILMIC · PLANAR WATER · VOLUMETRIC FOG</span>
          </div>
          <div className="ws-hazard-bar" />
        </div>
      )}

      <style>{`
        #game-crosshair::before,#game-crosshair::after{content:"";position:absolute;background:#22ff6a;outline:1px solid rgba(0,0,0,0.88)}
        #game-crosshair::before{left:50%;top:1px;width:2px;height:7px;transform:translateX(-50%);box-shadow:0 17px 0 #22ff6a,0 0 0 1px rgba(0,0,0,.65)}
        #game-crosshair::after{top:50%;left:1px;height:2px;width:7px;transform:translateY(-50%);box-shadow:17px 0 0 #22ff6a,0 0 0 1px rgba(0,0,0,.65)}
        #game-crosshair.game-crosshair-hit::before{background:#ff3b4c;box-shadow:0 17px 0 #ff3b4c}
        #game-crosshair.game-crosshair-hit::after{background:#ff3b4c;box-shadow:17px 0 0 #ff3b4c}
        #game-hitmark::before,#game-hitmark::after{content:"";position:absolute;background:#fff;width:10px;height:2px;top:50%;left:50%}
        #game-hitmark::before{transform:translate(-50%,-50%) rotate(45deg)}
        #game-hitmark::after{transform:translate(-50%,-50%) rotate(-45deg)}
        #game-hitmark.game-hitmark-head::before,#game-hitmark.game-hitmark-head::after{background:#f0a828;width:16px}
        .game-scope{position:absolute;inset:0;pointer-events:none;z-index:10;background:rgba(0,0,0,.04)}
        .game-scope-lens{position:absolute;left:50%;top:50%;width:min(78vmin,860px);height:min(78vmin,860px);transform:translate(-50%,-50%);border-radius:50%;box-shadow:0 0 0 9999px rgba(0,0,0,.97),inset 0 0 0 2px rgba(8,8,8,.95),inset 0 0 42px rgba(0,0,0,.5)}
        .game-scope-line{position:absolute;background:rgba(0,0,0,.88)}
        .game-scope-line-v{left:50%;top:0;bottom:0;width:1px;transform:translateX(-50%)}
        .game-scope-line-h{top:50%;left:0;right:0;height:1px;transform:translateY(-50%)}
        .game-scope-dot{position:absolute;left:50%;top:50%;width:4px;height:4px;border-radius:50%;background:#e63946;transform:translate(-50%,-50%)}
        .game-buybtn{background:rgba(16,20,26,0.92);border:1px solid var(--hairline);border-left:3px solid rgba(240,168,40,0.45);color:var(--ink);padding:11px 14px;cursor:pointer;font-family:var(--font-display);font-size:17px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;text-align:left;display:flex;justify-content:space-between;align-items:center;transition:background .1s,border-color .1s,color .1s;width:100%}
        .game-buybtn:hover{background:var(--amber);color:#0b0d10;border-color:var(--amber)}
        .game-buybtn:hover .game-price,.game-buybtn:hover .game-key{color:#1a1508;opacity:1}
        .game-buybtn:disabled{opacity:.32;cursor:not-allowed}
        .game-price{color:var(--amber);font-family:var(--font-mono);font-weight:700;font-size:12px}
        .game-key{font-family:var(--font-mono);font-size:10px;opacity:.55;margin-right:8px}
        .game-scoreboard{position:absolute;left:50%;top:50%;width:min(860px,calc(100vw - 32px));transform:translate(-50%,-50%);background:rgba(9,12,16,0.96);border:1px solid var(--hairline);border-top:4px solid var(--amber);padding:18px;z-index:9}
        .game-score-title{display:flex;justify-content:space-between;align-items:center;color:var(--ink);font-family:var(--font-display);font-size:24px;font-weight:900;letter-spacing:.14em;margin:0 0 12px;text-transform:uppercase}
        .game-score-title span{font-family:var(--font-mono);font-size:10px;color:var(--amber);letter-spacing:.18em}
        .game-score-team{border:1px solid var(--hairline);border-left:4px solid var(--team);background:rgba(255,255,255,0.02);margin-top:8px}
        .game-score-team header{display:flex;justify-content:space-between;align-items:center;background:rgba(255,255,255,0.04);padding:7px 12px;color:var(--team);font-family:var(--font-display);font-size:18px;font-weight:800;letter-spacing:.12em}
        .game-score-team header b{font-family:var(--font-display);font-size:26px;color:var(--ink)}
        .game-score-head,.game-score-row{display:grid;grid-template-columns:1.8fr .32fr .32fr .52fr 1fr .52fr;gap:8px;align-items:center;padding:6px 12px;font-family:var(--font-mono);font-size:11px}
        .game-score-head{color:var(--muted);letter-spacing:.16em;font-size:9px;border-bottom:1px solid var(--hairline)}
        .game-score-row{color:rgba(236,234,226,0.88);border-bottom:1px solid rgba(255,255,255,0.04)}
        .game-score-row.dead{opacity:.38}
        .game-score-row span:not(.game-score-name){text-align:right}
        .game-score-name{font-family:var(--font-display);font-size:16px;font-weight:700;color:var(--ink);letter-spacing:.06em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .armed{color:#e63946!important;animation:gm-pulse .5s infinite}
        select:focus{outline:none;border-color:var(--amber)!important}
        option{background:#12161c;color:#fff}
        @keyframes gm-pulse{50%{opacity:.35}}
        .alive-pip{width:13px;height:3px;background:rgba(255,255,255,0.14)}
        .alive-pip.ct.active{background:var(--ct)}
        .alive-pip.t.active{background:var(--t)}
        .alive-pip.dead{background:rgba(255,255,255,0.10)}
        .bomb-urgent{color:#e63946!important;animation:bomb-flash .4s infinite alternate}
        @keyframes bomb-flash{0%{opacity:1}100%{opacity:.35}}

        @media (max-width:720px){
          .ws-rail{padding:20px 22px;width:100vw}
          .ws-footer-bar{padding:10px 22px 14px;flex-direction:column;align-items:flex-start;gap:4px}
          .game-scoreboard{top:52%!important;width:calc(100vw - 18px)!important;padding:10px!important}
          .game-score-head,.game-score-row{grid-template-columns:1.5fr .28fr .28fr .45fr .9fr!important;gap:5px!important;font-size:9px!important;padding:6px!important}
          .game-score-head span:last-child,.game-score-row span:last-child{display:none}
        }
      `}</style>
    </div>
  );
}
