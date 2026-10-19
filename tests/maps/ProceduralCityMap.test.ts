import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProceduralCityMap } from '../../src/maps/ProceduralCityMap.ts';

test('buildProceduralCityMap creates complete tactical map with valid geometry and boundaries', () => {
  const mapData = buildProceduralCityMap();

  assert.ok(mapData.mapGroup, 'mapGroup created');
  assert.equal(mapData.mapGroup.name, 'ProceduralCityMap');

  // Verify colliders
  assert.ok(mapData.colliders.length > 20, `Expected many colliders, got ${mapData.colliders.length}`);

  // Verify spatial grid has entries
  assert.ok(mapData.spatialGrid, 'spatialGrid exists');
  const nearbyAtA = mapData.spatialGrid.getCollidersInRadius(-12, 15, 10);
  assert.ok(nearbyAtA.length > 0, 'Found colliders near Site A');

  // Verify BVH built
  assert.ok(mapData.mapBVH, 'mapBVH exists');

  // Verify spawns and bomb sites
  assert.ok(mapData.ctSpawn, 'ctSpawn exists');
  assert.ok(mapData.tSpawn, 'tSpawn exists');
  assert.ok(mapData.siteA, 'siteA exists');
  assert.ok(mapData.siteB, 'siteB exists');

  // Verify spawns are within map boundaries (-56 to +56)
  assert.ok(Math.abs(mapData.ctSpawn.x) < 56 && Math.abs(mapData.ctSpawn.z) < 56, 'CT spawn in bounds');
  assert.ok(Math.abs(mapData.tSpawn.x) < 56 && Math.abs(mapData.tSpawn.z) < 56, 'T spawn in bounds');
  assert.ok(Math.abs(mapData.siteA.x) < 56 && Math.abs(mapData.siteA.z) < 56, 'Site A in bounds');
  assert.ok(Math.abs(mapData.siteB.x) < 56 && Math.abs(mapData.siteB.z) < 56, 'Site B in bounds');

  // Verify multi-slot 5v5 spawn arrays
  assert.equal(mapData.ctSpawns.length, 5, '5 CT spawn slots');
  assert.equal(mapData.tSpawns.length, 5, '5 T spawn slots');
  for (const s of [...mapData.ctSpawns, ...mapData.tSpawns]) {
    assert.ok(Math.abs(s.x) < 56 && Math.abs(s.z) < 56, 'Multi-slot spawn in bounds');
  }

  // Verify minimap walls generated
  assert.ok(mapData.minimapWalls.length > 20, `Expected minimap walls, got ${mapData.minimapWalls.length}`);
});
