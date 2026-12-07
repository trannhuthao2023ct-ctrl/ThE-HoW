'use strict';

const bcrypt = require('bcryptjs');
let pool = null;
const memoryUsers = new Map();
const memoryByName = new Map();
let nextId = 1;

async function initDatabase() {
  if (!process.env.DATABASE_URL) {
    console.warn('[database] DATABASE_URL is empty: using temporary in-memory accounts. Add PostgreSQL before public launch.');
    return;
  }
  const { Pool } = require('pg');
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
  });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      username VARCHAR(24) NOT NULL UNIQUE,
      email VARCHAR(254) NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name VARCHAR(32) NOT NULL,
      xp INTEGER NOT NULL DEFAULT 0,
      coins INTEGER NOT NULL DEFAULT 500,
      wins INTEGER NOT NULL DEFAULT 0,
      losses INTEGER NOT NULL DEFAULT 0,
      catches INTEGER NOT NULL DEFAULT 0,
      matches INTEGER NOT NULL DEFAULT 0,
      outfit JSONB NOT NULL DEFAULT '{"body":"#537baf","accent":"#d8b36b","hair":"#292b35"}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS users_leaderboard_idx ON users (wins DESC, xp DESC)');
  console.log('[database] PostgreSQL connected.');
}

function publicUser(row) {
  if (!row) return null;
  return {
    id: String(row.id), username: row.username, email: row.email,
    displayName: row.display_name, xp: Number(row.xp || 0), coins: Number(row.coins || 0),
    wins: Number(row.wins || 0), losses: Number(row.losses || 0),
    catches: Number(row.catches || 0), matches: Number(row.matches || 0),
    outfit: row.outfit || { body: '#537baf', accent: '#d8b36b', hair: '#292b35' }
  };
}

async function createUser({ username, email, password, displayName }) {
  const passwordHash = await bcrypt.hash(password, 12);
  if (pool) {
    const q = `INSERT INTO users (username,email,password_hash,display_name)
               VALUES ($1,$2,$3,$4) RETURNING *`;
    const result = await pool.query(q, [username, email, passwordHash, displayName]);
    return publicUser(result.rows[0]);
  }
  const key = username.toLowerCase();
  if (memoryByName.has(key) || [...memoryUsers.values()].some(u => u.email.toLowerCase() === email.toLowerCase())) {
    const err = new Error('Tên tài khoản hoặc email đã được sử dụng.'); err.code = '23505'; throw err;
  }
  const row = {
    id: nextId++, username, email, password_hash: passwordHash, display_name: displayName,
    xp: 0, coins: 500, wins: 0, losses: 0, catches: 0, matches: 0,
    outfit: { body: '#537baf', accent: '#d8b36b', hair: '#292b35' }
  };
  memoryUsers.set(String(row.id), row); memoryByName.set(key, String(row.id));
  return publicUser(row);
}

async function findUserByLogin(identifier) {
  if (pool) {
    const result = await pool.query('SELECT * FROM users WHERE LOWER(username)=LOWER($1) OR LOWER(email)=LOWER($1) LIMIT 1', [identifier]);
    return result.rows[0] || null;
  }
  const id = memoryByName.get(identifier.toLowerCase()) || [...memoryUsers.entries()].find(([,u]) => u.email.toLowerCase() === identifier.toLowerCase())?.[0];
  return id ? memoryUsers.get(id) : null;
}

async function findUserById(id) {
  if (pool) {
    const result = await pool.query('SELECT * FROM users WHERE id=$1', [id]);
    return result.rows[0] || null;
  }
  return memoryUsers.get(String(id)) || null;
}

async function verifyPassword(row, password) {
  return !!row && bcrypt.compare(password, row.password_hash);
}

async function getPublicUser(id) {
  return publicUser(await findUserById(id));
}

async function updateUser(id, patch) {
  const allowed = ['xp', 'coins', 'wins', 'losses', 'catches', 'matches', 'outfit'];
  const entries = Object.entries(patch).filter(([key]) => allowed.includes(key));
  if (!entries.length) return getPublicUser(id);
  if (pool) {
    const fields = entries.map(([key], i) => `${key}=$${i + 2}`).join(', ');
    const values = entries.map(([key, value]) => key === 'outfit' ? JSON.stringify(value) : value);
    const result = await pool.query(`UPDATE users SET ${fields} WHERE id=$1 RETURNING *`, [id, ...values]);
    return publicUser(result.rows[0]);
  }
  const row = memoryUsers.get(String(id));
  if (!row) return null;
  for (const [key, value] of entries) row[key] = value;
  return publicUser(row);
}

async function leaderboard(limit = 20) {
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 20));
  if (pool) {
    const result = await pool.query('SELECT id,username,display_name,xp,wins,losses,catches,matches FROM users ORDER BY wins DESC,xp DESC LIMIT $1', [safeLimit]);
    return result.rows.map((r, i) => ({ rank: i + 1, id: String(r.id), username: r.username, displayName: r.display_name,
      xp: Number(r.xp), wins: Number(r.wins), losses: Number(r.losses), catches: Number(r.catches), matches: Number(r.matches) }));
  }
  return [...memoryUsers.values()].sort((a,b) => b.wins-a.wins || b.xp-a.xp).slice(0, safeLimit)
    .map((r,i) => ({ rank: i+1, id: String(r.id), username:r.username, displayName:r.display_name,
      xp:r.xp,wins:r.wins,losses:r.losses,catches:r.catches,matches:r.matches }));
}

module.exports = { initDatabase, createUser, findUserByLogin, findUserById, verifyPassword, getPublicUser, updateUser, leaderboard };
