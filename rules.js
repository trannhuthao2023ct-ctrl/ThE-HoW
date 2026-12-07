'use strict';

const PLAYER_MAX_HP = 36;
const DAMAGE_BY_ROLE = Object.freeze({ hider: 1, seeker: 36 });
const MIN_ROOM_PLAYERS = 7;
const MAX_ROOM_PLAYERS = 14;

function damageForRole(role) {
  return role === 'seeker' ? DAMAGE_BY_ROLE.seeker : DAMAGE_BY_ROLE.hider;
}

function validManualRoleCounts(totalPlayers, seekers, hiders) {
  return Number.isInteger(totalPlayers) && Number.isInteger(seekers) && Number.isInteger(hiders) &&
    totalPlayers >= 2 && seekers >= 1 && hiders >= 1 && seekers < totalPlayers && seekers + hiders === totalPlayers;
}

module.exports = { PLAYER_MAX_HP, DAMAGE_BY_ROLE, MIN_ROOM_PLAYERS, MAX_ROOM_PLAYERS, damageForRole, validManualRoleCounts };
