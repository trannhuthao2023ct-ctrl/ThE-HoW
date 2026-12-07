'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PLAYER_MAX_HP, DAMAGE_BY_ROLE, MIN_ROOM_PLAYERS, MAX_ROOM_PLAYERS, damageForRole, validManualRoleCounts } = require('../src/rules');

test('every player starts with exactly 36 HP', () => assert.equal(PLAYER_MAX_HP, 36));
test('hider damage is exactly 1 and seeker damage is exactly 36', () => {
  assert.equal(damageForRole('hider'), 1);
  assert.equal(damageForRole('seeker'), 36);
  assert.deepEqual(DAMAGE_BY_ROLE, { hider: 1, seeker: 36 });
});
test('room limits match the design', () => {
  assert.equal(MIN_ROOM_PLAYERS, 7);
  assert.equal(MAX_ROOM_PLAYERS, 14);
});
test('manual role counts must be positive and add up to the room size', () => {
  assert.equal(validManualRoleCounts(10, 2, 8), true);
  assert.equal(validManualRoleCounts(10, 0, 10), false);
  assert.equal(validManualRoleCounts(10, 3, 6), false);
  assert.equal(validManualRoleCounts(10, 10, 0), false);
});
