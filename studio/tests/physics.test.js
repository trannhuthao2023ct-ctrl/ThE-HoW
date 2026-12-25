import test from "node:test";
import assert from "node:assert/strict";
import { createPhysicsWorld } from "../core/physics.js";
import { createRuntime } from "../core/runtime.js";
import { createScene } from "../core/scene.js";

test("fixed-step integration applies gravity and resolves the ground plane", () => {
  const world = createPhysicsWorld({ gravity: [0, -9.81, 0] });
  world.addBody({ id: "box", type: "dynamic", position: [0, 3, 0], halfExtents: [.5,.5,.5], friction: .8 });
  for (let i = 0; i < 150; i++) world.advance(1 / 60);
  const box = world.getBody("box");
  assert.ok(Math.abs(box.position[1] - .5) < .02);
  assert.ok(Math.abs(box.velocity[1]) < .05);
});

test("dynamic body collides with static AABB and does not pass through it", () => {
  const world = createPhysicsWorld();
  world.addBody({ id: "platform", type: "static", position: [0, 1, 0], halfExtents: [2,.5,2] });
  world.addBody({ id: "box", type: "dynamic", position: [0, 4, 0], halfExtents: [.5,.5,.5] });
  const events = [];
  for (let i = 0; i < 150; i++) events.push(...world.advance(1 / 60).events);
  assert.ok(world.getBody("box").position[1] >= 1.99);
  assert.ok(events.some(e => e.type === "collision-enter"));
});

test("trigger bodies emit enter events without applying collision impulses", () => {
  const world = createPhysicsWorld({ gravity: [0,0,0] });
  world.addBody({ id: "zone", type: "static", position: [0,0,0], halfExtents: [.5,.5,.5], trigger: true });
  world.addBody({ id: "player", type: "dynamic", position: [-2,0,0], velocity: [2,0,0], halfExtents: [.25,.25,.25] });
  const events = [];
  for (let i = 0; i < 90; i++) events.push(...world.advance(1 / 60).events);
  assert.ok(events.some(e => e.type === "trigger-enter"));
  assert.ok(world.getBody("player").position[0] > 0);
});

test("physics advance uses fixed steps and caps runaway frame time", () => {
  const world = createPhysicsWorld({ gravity: [0,0,0] });
  const result = world.advance(10);
  assert.equal(result.steps, 8);
  assert.equal(world.tick, 8);
});

test("play runtime simulates a private scene copy and stop restores its initial snapshot", () => {
  const scene = createScene();
  const id = scene.add({ name: "Falling Box", components: {
    type: "Cube", pos: [0,3,0], scale: [1,1,1],
    physics: { enabled: true, bodyType: "dynamic", mass: 1, restitution: 0, friction: .7 }
  }});
  const runtime = createRuntime(scene.toJSON());
  runtime.start();
  assert.equal(runtime.getEntity(id).id, id);
  assert.ok(runtime.getEntities().some(entity => entity.id === id));
  for (let i = 0; i < 90; i++) runtime.update(1 / 60);
  assert.ok(runtime.getEntity(id).pos[1] < 3);
  assert.deepEqual(scene.get(id).pos, [0,3,0]);
  runtime.stop();
  assert.deepEqual(runtime.getEntity(id).pos, [0,3,0]);
});

test("events survive multiple fixed substeps in one render frame", () => {
  const world = createPhysicsWorld({ gravity: [0,0,0], fixedDelta: .01 });
  world.addBody({ id: "zone", type: "static", position: [0,0,0], halfExtents: [.5,.5,.5], trigger: true });
  world.addBody({ id: "player", type: "dynamic", position: [-.6,0,0], velocity: [0,0,0], halfExtents: [.25,.25,.25] });
  const result = world.advance(.025);
  assert.ok(result.steps >= 2);
  assert.ok(result.events.some(e => e.type === "trigger-enter"));
});
