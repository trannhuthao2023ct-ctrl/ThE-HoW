import test from "node:test";
import assert from "node:assert/strict";
import { createScene } from "../core/scene.js";

test("scene add, update, hierarchy and serialization", () => {
  const scene = createScene();
  const root = scene.add({ name: "Root", components: { type: "Cube", pos: [0, 0, 0] } });
  const child = scene.add({ name: "Child", parent: root, components: { type: "Sphere" } });
  scene.set(root, "pos", [1, 2, 3]);
  assert.deepEqual(scene.get(root).pos, [1, 2, 3]);
  assert.deepEqual(scene.children(root), [child]);
  const restored = createScene(scene.serialize());
  assert.equal(restored.get(child).parent, root);
  assert.deepEqual(restored.get(root).pos, [1, 2, 3]);
});

test("undo and redo restore scene state", () => {
  const scene = createScene();
  const id = scene.add({ name: "Cube", components: { pos: [0, 0, 0] } });
  scene.set(id, "pos", [2, 0, 0]);
  assert.deepEqual(scene.get(id).pos, [2, 0, 0]);
  assert.equal(scene.undo(), true);
  assert.deepEqual(scene.get(id).pos, [0, 0, 0]);
  assert.equal(scene.redo(), true);
  assert.deepEqual(scene.get(id).pos, [2, 0, 0]);
});

test("rejects cyclic parenting and removes descendants", () => {
  const scene = createScene();
  const root = scene.add({ name: "Root" });
  const child = scene.add({ name: "Child", parent: root });
  assert.throws(() => scene.reparent(root, child), /vòng lặp/);
  scene.remove(root);
  assert.deepEqual(scene.list(), []);
  assert.throws(() => scene.get(child), /Không có đối tượng/);
});

test("all returns nested group members and preserves them through serialization", () => {
  const scene = createScene();
  const group = scene.add({ name: "Group", components: { type: "Group", pos: [0, 0, 0], motion: { axis: "y", amplitude: 1, speed: 1, enabled: true } } });
  const a = scene.add({ name: "Cube", components: { type: "Cube", pos: [-1, 0, 0] } });
  const b = scene.add({ name: "Sphere", components: { type: "Sphere", pos: [1, 0, 0] } });
  scene.reparent(a, group);
  scene.reparent(b, group);
  assert.equal(scene.list().length, 1);
  assert.deepEqual(scene.children(group), [a, b]);
  assert.equal(scene.all().length, 3);
  const restored = createScene(scene.serialize());
  assert.equal(restored.all().length, 3);
  assert.deepEqual(restored.children(group), [a, b]);
  assert.equal(restored.get(group).motion.axis, "y");
});
