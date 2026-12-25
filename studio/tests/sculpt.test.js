import test from "node:test";
import assert from "node:assert/strict";
import { makeGeometry, sculptGeometry } from "../core/sculpt.js";
import { createScene } from "../core/scene.js";

function assertGeometryEquivalent(actual, expected) {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < actual.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) < 1e-12, `geometry value ${i} differs`);
  }
}

test("creates editable triangle geometry for cube and sphere", () => {
  for (const type of ["Cube", "Sphere"]) {
    const geometry = makeGeometry(type, 6);
    assert.ok(geometry.length > 0);
    assert.equal(geometry.length % 18, 0);
    assert.ok(geometry.every(Number.isFinite));
  }
});

test("sculpt brushes change mesh vertices without changing topology", () => {
  const base = makeGeometry("Sphere", 8);
  for (const mode of ["inflate", "engrave", "file", "flatten", "flattenPlane", "smooth", "polish", "texture"]) {
    const edited = sculptGeometry(base, [0, 0, 1], 0.9, 0.8, mode);
    assert.equal(edited.length, base.length, mode + " preserves triangle topology");
    assert.ok(edited.every(Number.isFinite), mode + " produces finite vertices");
    assert.notDeepEqual(edited, base, mode + " modifies geometry");
  }
});

test("sculpting leaves vertices outside the brush untouched", () => {
  const base = makeGeometry("Sphere", 8);
  const edited = sculptGeometry(base, [0, 0, 1], 0.1, 0.8, "inflate");
  const untouched = [];
  for (let i = 0; i < base.length; i += 6) {
    const d = Math.hypot(base[i], base[i+1], base[i+2]-1);
    if (d > 0.1) untouched.push(i);
  }
  assert.ok(untouched.length > 0);
  assert.deepEqual(edited.slice(untouched[0], untouched[0]+3), base.slice(untouched[0], untouched[0]+3));
});

test("edited geometry survives scene save/load and undo/redo", () => {
  const scene = createScene();
  const original = makeGeometry("Cube", 4);
  const id = scene.add({ name: "Sculpted Cube", components: { type: "Cube", geometry: original } });
  const edited = sculptGeometry(original, [1, 0, 0], 0.9, 0.8, "inflate");
  scene.set(id, "geometry", edited);
  const restored = createScene(scene.serialize());
  assertGeometryEquivalent(restored.get(id).geometry, edited);
  assert.equal(scene.undo(), true);
  assertGeometryEquivalent(scene.get(id).geometry, original);
  assert.equal(scene.redo(), true);
  assertGeometryEquivalent(scene.get(id).geometry, edited);
});
