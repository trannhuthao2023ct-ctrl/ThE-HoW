import test from "node:test";
import assert from "node:assert/strict";
import { createTerrainWorld, BIOMES, sampleWorld } from "../core/terrain.js";

test("terrain generation is deterministic for the same seed", () => {
  const a = createTerrainWorld({ seed: 42, chunksPerSide: 2, resolution: 8 });
  const b = createTerrainWorld({ seed: 42, chunksPerSide: 2, resolution: 8 });
  assert.deepEqual(a, b);
});

test("terrain generator creates bounded chunk grids with valid mesh data", () => {
  const world = createTerrainWorld({ seed: 2026, chunksPerSide: 3, resolution: 12 });
  assert.equal(world.chunks.length, 9);
  for (const chunk of world.chunks) {
    assert.equal(chunk.type, "Terrain");
    assert.ok(BIOMES.some(b => b.id === chunk.biome));
    assert.ok(chunk.geometry.length > 0);
    assert.equal(chunk.geometry.length % 18, 0);
    assert.ok(chunk.geometry.every(Number.isFinite));
    for (let i = 0; i < chunk.geometry.length; i += 6) {
      const n = chunk.geometry.slice(i + 3, i + 6);
      assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-5);
      assert.ok(n[1] >= -1e-6);
    }
  }
});

test("terrain generation clamps expensive settings for mobile", () => {
  const world = createTerrainWorld({ seed: "invalid", chunksPerSide: 100, resolution: 100, chunkSize: 1000 });
  assert.equal(world.seed, 20261225);
  assert.equal(world.chunksPerSide, 8);
  assert.ok(world.resolution >= 8 && world.resolution <= 11);
  assert.equal(world.chunkSize, 64);
  assert.equal(world.chunks.length, 64);
});

test("sampleWorld returns finite height and climate values", () => {
  const value = sampleWorld(-100, 250, 7);
  assert.ok(Number.isFinite(value.height));
  assert.ok(value.temperature >= 0 && value.temperature <= 1);
  assert.ok(value.moisture >= 0 && value.moisture <= 1);
});

test("large worlds respect the mobile mesh memory budget", () => {
  const world = createTerrainWorld({ seed: 1, chunksPerSide: 8, resolution: 48 });
  const totalValues = world.chunks.reduce((sum, chunk) => sum + chunk.geometry.length, 0);
  assert.ok(totalValues <= 300000);
});
