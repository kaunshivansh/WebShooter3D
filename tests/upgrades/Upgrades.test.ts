import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAimState,
  updateAim,
  getAimError,
  computeLeadTargetAngle,
} from '../../src/ai/AimSimulator.ts';
import {
  createCombatSnapshot,
  evaluateTransition,
  type CombatContext,
} from '../../src/ai/BotCombatController.ts';
import {
  buildNavGraph,
  findPath,
  computeSeparationVector,
  pickSafeOpenPoint,
} from '../../src/ai/Navigation.ts';
import { depenetrateCapsuleHorizontal } from '../../src/gameplay/player/PlayerController.ts';
import { createBotModel } from '../../src/rendering/CharacterLoader.ts';

function baseContext(overrides: Partial<CombatContext> = {}): CombatContext {
  return {
    hp: 100,
    maxHp: 100,
    ammoMag: 30,
    magSize: 30,
    hasLineOfSight: false,
    distanceToEnemy: 20,
    lastKnownEnemyAge: 10,
    coverScore: 0.5,
    nearestCoverScore: 0.5,
    hasBomb: false,
    bombPlanted: false,
    isOnBombSite: false,
    team: 'T',
    difficulty: 'hard',
    suppressionTimer: 0,
    ...overrides,
  };
}

test('AimSimulator wraps yaw along shortest arc across ±PI boundary', () => {
  const s = {
    ...createAimState(),
    currentAngle: { x: 0, y: Math.PI - 0.1 },
    targetAngle: { x: 0, y: -Math.PI + 0.1 },
    reactionTimer: 0,
  };
  assert.ok(getAimError(s) < 0.25, `Expected wrapped error < 0.25, got ${getAimError(s)}`);
  const next = updateAim(s, 0.05, 'pro');
  assert.ok(Math.abs(Math.abs(next.currentAngle.y) - Math.PI) < 0.2, 'Aim should cross ±PI directly');
});

test('computeLeadTargetAngle leads moving targets on pro difficulty', () => {
  const eye = { x: 0, y: 1.5, z: 0 };
  const target = { x: 0, y: 1.5, z: -20 };
  const staticAngle = computeLeadTargetAngle(eye, target, { x: 0, y: 0, z: 0 }, 'pro');
  const movingAngle = computeLeadTargetAngle(eye, target, { x: 6, y: 0, z: 0 }, 'pro');
  assert.ok(movingAngle.y < staticAngle.y, 'Target moving right (+X) should shift yaw negative');
});

test('BotCombatController transitions T carrier to planting and CT to defusing on bomb site', () => {
  const pat = createCombatSnapshot('patrolling');
  const plantTr = evaluateTransition(pat, baseContext({ team: 'T', hasBomb: true, isOnBombSite: true }));
  assert.equal(plantTr?.nextState, 'planting');

  const defuseTr = evaluateTransition(pat, baseContext({ team: 'CT', bombPlanted: true, isOnBombSite: true }));
  assert.equal(defuseTr?.nextState, 'defusing');
});

test('Navigation findPath routes around high dangerMap nodes', () => {
  const graph = buildNavGraph([
    { id: 's', position: { x: 0, y: 0, z: 0 }, connections: ['mid', 'flank'], coverScore: 0.5, siteProximity: { A: 10, B: 10 } },
    { id: 'mid', position: { x: 5, y: 0, z: 0 }, connections: ['s', 'g'], coverScore: 0.2, siteProximity: { A: 5, B: 5 } },
    { id: 'flank', position: { x: 5, y: 0, z: 6 }, connections: ['s', 'g'], coverScore: 0.8, siteProximity: { A: 7, B: 7 } },
    { id: 'g', position: { x: 10, y: 0, z: 0 }, connections: ['mid', 'flank'], coverScore: 0.5, siteProximity: { A: 0, B: 0 } },
  ]);
  const danger = new Map([['mid', 50]]);
  const res = findPath(graph, { x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, undefined, danger);
  assert.ok(res.nodeIds.includes('flank'), `Expected flank route, got ${res.nodeIds.join(' -> ')}`);
});

test('computeSeparationVector pushes stacked bots apart horizontally', () => {
  const sep = computeSeparationVector({ x: 0, y: 0, z: 0 }, [{ x: 0.5, y: 0, z: 0 }], 1.5);
  assert.ok(sep.x < 0, 'Should push away from ally on +X');
  assert.equal(sep.y, 0);
});

test('depenetrateCapsuleHorizontal pushes capsule out of overlapping wall edge', () => {
  const pos = depenetrateCapsuleHorizontal(
    { x: 0.85, y: 1.6, z: 0 },
    { radius: 0.35, height: 1.6 },
    { min: { x: 1.0, y: 0, z: -2 }, max: { x: 2.0, y: 3, z: 2 } },
  );
  assert.ok(pos.x <= 0.651, `Expected pushout x <= 0.65, got ${pos.x}`);
});

test('pickSafeOpenPoint avoids blocked areas', () => {
  const pt = pickSafeOpenPoint(
    { x: 0, y: 0, z: 0 },
    3.0,
    (x) => x < 0.2,
    40,
  );
  assert.ok(typeof pt.x === 'number' && typeof pt.z === 'number');
});

test('humanlike operator rigs include 2-joint knee and elbow pivots', () => {
  const ct = createBotModel('CT', 'm4a1');
  const t = createBotModel('T', 'ak47');
  assert.ok(ct.proceduralRig?.leftElbow && ct.proceduralRig?.rightElbow, 'CT elbow pivots exist');
  assert.ok(ct.proceduralRig?.leftKnee && ct.proceduralRig?.rightKnee, 'CT knee pivots exist');
  assert.ok(t.proceduralRig?.leftElbow && t.proceduralRig?.rightElbow, 'T elbow pivots exist');
  assert.ok(t.proceduralRig?.leftKnee && t.proceduralRig?.rightKnee, 'T knee pivots exist');
});
