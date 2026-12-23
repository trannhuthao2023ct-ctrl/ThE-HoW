import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.164.1/build/three.module.js';

export const BLOCK_SIZE = 0.5;
export const MICRO_VOXEL_SIZE = 0.25;
export const MICRO_VOXELS_PER_BLOCK = 8;
export const CHUNK_SIZE = 16;

const FACE_DEFS = [
  { dir: [0, 1, 0], corners: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
  { dir: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { dir: [0, 0, -1], corners: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
  { dir: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { dir: [1, 0, 0], corners: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { dir: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] }
];

const MATERIAL_KEYS = ['terrain', 'trunk', 'canopy'];

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function cellKey(x, y, z) {
  return x + ',' + y + ',' + z;
}

function createMaterials() {
  return {
    terrain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }),
    trunk: new THREE.MeshStandardMaterial({ color: '#66513b', roughness: 1 }),
    canopy: new THREE.MeshStandardMaterial({ color: '#526d48', roughness: 1, flatShading: true })
  };
}

function surfaceColor(column) {
  if (column.biome === 'desert') return new THREE.Color('#c9b17f');
  if (column.moisture > 0.2) return new THREE.Color('#637b50');
  if (column.moisture < -0.2) return new THREE.Color('#87915d');
  return new THREE.Color('#74875a');
}

/**
 * A deterministic, streamed voxel test world.
 * Chunks are 16 x 16 x 16 blocks. Geometry contains exposed faces only.
 * The terrain model is intentionally small; it is a foundation prototype,
 * not a claim that the full world simulation is finished.
 */
export class VoxelWorld {
  constructor(scene, seed) {
    this.scene = scene;
    this.seed = Number(seed || 20261218) | 0;
    this.materials = createMaterials();
    this.chunks = new Map();
    this.meshes = [];
    this.columns = new Map();
    this.featureBlocks = new Map();
    this.featureCells = new Set();
    this.queue = [];
    this.desired = new Set();
    this.centerChunk = null;
    this.renderRadius = 2;
    this.visibleFaces = 0;
    this.maxVerticalChunk = 0;
  }

  reset(seed) {
    for (const group of this.chunks.values()) {
      this.scene.remove(group);
      group.traverse((node) => {
        if (node.isMesh && node.geometry) node.geometry.dispose();
      });
    }
    this.seed = Number(seed) | 0;
    this.chunks.clear();
    this.meshes = [];
    this.columns.clear();
    this.featureBlocks.clear();
    this.featureCells.clear();
    this.queue = [];
    this.desired.clear();
    this.centerChunk = null;
    this.visibleFaces = 0;
  }

  _hash2(x, z, salt) {
    let h = Math.imul((x | 0) ^ this.seed, 374761393);
    h = (h + Math.imul((z | 0) ^ (salt | 0), 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  _valueNoise(x, z, salt) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const fx = smooth(x - ix);
    const fz = smooth(z - iz);
    const a = this._hash2(ix, iz, salt) * 2 - 1;
    const b = this._hash2(ix + 1, iz, salt) * 2 - 1;
    const c = this._hash2(ix, iz + 1, salt) * 2 - 1;
    const d = this._hash2(ix + 1, iz + 1, salt) * 2 - 1;
    return mix(mix(a, b, fx), mix(c, d, fx), fz);
  }

  _fbm(x, z, salt) {
    let sum = 0;
    let amplitude = 0.56;
    let frequency = 1;
    let total = 0;
    for (let octave = 0; octave < 4; octave++) {
      sum += this._valueNoise(x * frequency, z * frequency, salt + octave * 31) * amplitude;
      total += amplitude;
      amplitude *= 0.5;
      frequency *= 2;
    }
    return sum / total;
  }

  getColumn(gx, gz) {
    const key = gx + ',' + gz;
    const cached = this.columns.get(key);
    if (cached) return cached;

    const distance = Math.hypot(gx, gz);
    const moisture = this._fbm((gx + 287) * 0.028, (gz - 419) * 0.028, 41);
    const temperature = this._fbm((gx - 631) * 0.021, (gz + 113) * 0.021, 73);

    let biome = 'plains';
    if (distance < 36) {
      biome = 'plains';
    } else if (gx > 42 && Math.abs(gz) < 78) {
      biome = 'desert';
    } else if ((gx < -24 && moisture > -0.42) || moisture > 0.38) {
      biome = 'forest';
    } else if (temperature > 0.45 && moisture < -0.15) {
      biome = 'desert';
    }

    const broad = this._fbm(gx * 0.026, gz * 0.026, 7);
    const detail = this._fbm(gx * 0.083, gz * 0.083, 19);
    let height = Math.round(9 + broad * 4.5 + detail * 1.7);
    if (biome === 'desert') height = Math.round(8 + broad * 2.8 + detail * 0.9);
    if (biome === 'forest') height = Math.round(10 + broad * 5.2 + detail * 2.2);
    height = clamp(height, 5, 18);

    const column = { height, biome, moisture, temperature };
    this.columns.set(key, column);
    return column;
  }

  getBlockAt(gx, gy, gz) {
    if (gy < 0 || gy > 31) return null;
    const feature = this.featureBlocks.get(cellKey(gx, gy, gz));
    if (feature) return feature;

    const column = this.getColumn(gx, gz);
    if (gy > column.height) return null;
    if (gy === column.height) return column.biome === 'desert' ? 'sand' : 'grass';
    if (gy >= column.height - 3) return column.biome === 'desert' ? 'sand' : 'soil';
    return 'stone';
  }

  getSurfaceY(worldX, worldZ) {
    const gx = Math.floor(worldX / BLOCK_SIZE);
    const gz = Math.floor(worldZ / BLOCK_SIZE);
    const col = this.getColumn(gx, gz);\n    const broad = this._fbm(gx * 0.11, gz * 0.11, 211);\n    const fine = this._fbm(gx * 0.29, gz * 0.29, 239);\n    return (col.height + 1) * BLOCK_SIZE + broad * 0.13 + fine * 0.035;
  }

  getBiomeAt(worldX, worldZ) {
    const gx = Math.floor(worldX / BLOCK_SIZE);
    const gz = Math.floor(worldZ / BLOCK_SIZE);
    return this.getColumn(gx, gz).biome;
  }

  ensureFeaturesForChunk(cx, cz) {
    const margin = 3;
    const minCellX = Math.floor((cx * CHUNK_SIZE - margin) / 12);
    const maxCellX = Math.floor(((cx + 1) * CHUNK_SIZE + margin) / 12);
    const minCellZ = Math.floor((cz * CHUNK_SIZE - margin) / 12);
    const maxCellZ = Math.floor(((cz + 1) * CHUNK_SIZE + margin) / 12);

    for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
      for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
        const cell = cellX + ',' + cellZ;
        if (this.featureCells.has(cell)) continue;
        this.featureCells.add(cell);

        const ax = cellX * 12 + Math.floor(this._hash2(cellX, cellZ, 101) * 12);
        const az = cellZ * 12 + Math.floor(this._hash2(cellX, cellZ, 102) * 12);
        const column = this.getColumn(ax, az);
        const chance = column.biome === 'forest' ? 0.58 : (column.biome === 'plains' ? 0.22 : 0.025);
        if (this._hash2(cellX, cellZ, 103) > chance) continue;

        const ground = column.height;
        if (column.biome !== 'desert') {
          const trunkHeight = 4 + Math.floor(this._hash2(cellX, cellZ, 104) * 3);
          for (let y = 1; y <= trunkHeight; y++) {
            this.featureBlocks.set(cellKey(ax, ground + y, az), 'wood');
          }
          const canopyBase = ground + trunkHeight - 1;
          for (let layer = 0; layer < 3; layer++) {
            const radius = layer === 2 ? 1 : 2;
            for (let dx = -radius; dx <= radius; dx++) {
              for (let dz = -radius; dz <= radius; dz++) {
                if (Math.abs(dx) + Math.abs(dz) > radius * 2 - 1) continue;
                const x = ax + dx;
                const z = az + dz;
                const y = canopyBase + layer;
                const k = cellKey(x, y, z);
                if (!this.featureBlocks.has(k)) this.featureBlocks.set(k, 'leaf');
              }
            }
          }
        } else if (this._hash2(cellX, cellZ, 105) > 0.72) {
          this.featureBlocks.set(cellKey(ax, ground + 1, az), 'stone');
          this.featureBlocks.set(cellKey(ax + 1, ground + 1, az), 'stone');
        }
      }
    }
  }

  requestAround(worldX, worldZ) {
    const gx = Math.floor(worldX / BLOCK_SIZE);
    const gz = Math.floor(worldZ / BLOCK_SIZE);
    const cx = Math.floor(gx / CHUNK_SIZE);
    const cz = Math.floor(gz / CHUNK_SIZE);
    const center = cx + ',' + cz;
    if (center === this.centerChunk) return;
    this.centerChunk = center;

    const wanted = [];
    const wantedKeys = new Set();
    for (let x = cx - this.renderRadius; x <= cx + this.renderRadius; x++) {
      for (let z = cz - this.renderRadius; z <= cz + this.renderRadius; z++) {
        this.ensureFeaturesForChunk(x, z);
        for (let y = 0; y <= this.maxVerticalChunk; y++) {
          const key = x + ',' + y + ',' + z;
          wanted.push({ x, y, z, key });
          wantedKeys.add(key);
        }
      }
    }

    for (const [key, group] of this.chunks.entries()) {
      if (!wantedKeys.has(key)) {
        this.scene.remove(group);
        group.traverse((node) => {
          if (node.isMesh && node.geometry) node.geometry.dispose();
        });
        this.chunks.delete(key);
        this.visibleFaces -= group.userData.faceCount || 0;
      }
    }

    this.desired = wantedKeys;
    this.queue = wanted.filter((item) => !this.chunks.has(item.key));
    this.queue.sort((a, b) => {
      const da = Math.abs(a.x - cx) + Math.abs(a.z - cz) + Math.abs(a.y - 0) * 2;
      const db = Math.abs(b.x - cx) + Math.abs(b.z - cz) + Math.abs(b.y - 0) * 2;
      return da - db;
    });
    this._refreshMeshList();
  }

  processQueue(maxChunks) {
    let built = 0;
    while (this.queue.length > 0 && built < maxChunks) {
      const item = this.queue.shift();
      if (!this.desired.has(item.key) || this.chunks.has(item.key)) continue;
      const group = this._buildChunk(item.x, item.y, item.z);
      this.chunks.set(item.key, group);
      this.scene.add(group);
      this.visibleFaces += group.userData.faceCount || 0;
      built++;
    }
    if (built > 0) this._refreshMeshList();
    return built;
  }

  _faceMaterial(blockType, faceIndex) {
    if (blockType === 'grass') return faceIndex === 0 ? 'grassTop' : 'grassSide';
    if (blockType === 'soil') return 'soil';
    if (blockType === 'sand') return 'sand';
    if (blockType === 'stone') return 'stone';
    if (blockType === 'wood') return 'wood';
    return 'leaf';
  }

  _buildChunk(cx, cy, cz) {
    const group = new THREE.Group();
    group.name = 'THE_HOW_Landform_' + cx + '_' + cz;
    group.position.set(cx * CHUNK_SIZE * BLOCK_SIZE, 0, cz * CHUNK_SIZE * BLOCK_SIZE);

    // Deterministic voxel columns are retained as world data; the visible
    // landform is reconstructed as a faceted natural surface, not cube piles.
    const positions = [], colors = [], indices = [];
    const heights = [];
    for (let x = 0; x <= CHUNK_SIZE; x++) {
      heights[x] = [];
      for (let z = 0; z <= CHUNK_SIZE; z++) {
        const gx = cx * CHUNK_SIZE + x, gz = cz * CHUNK_SIZE + z;
        const col = this.getColumn(gx, gz);
        const broad = this._fbm(gx * 0.11, gz * 0.11, 211);
        const fine = this._fbm(gx * 0.29, gz * 0.29, 239);
        const y = (col.height + 1) * BLOCK_SIZE + broad * 0.13 + fine * 0.035;
        heights[x][z] = y;
        positions.push(x * BLOCK_SIZE, y, z * BLOCK_SIZE);
        const c = surfaceColor(col);
        c.multiplyScalar(0.96 + this._hash2(gx, gz, 307) * 0.08);
        colors.push(c.r, c.g, c.b);
      }
    }
    for (let x = 0; x < CHUNK_SIZE; x++) for (let z = 0; z < CHUNK_SIZE; z++) {
      const i = x * (CHUNK_SIZE + 1) + z;
      indices.push(i, i + CHUNK_SIZE + 1, i + 1, i + CHUNK_SIZE + 1, i + CHUNK_SIZE + 2, i + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    group.add(new THREE.Mesh(geo, this.materials.terrain));

    // Trees are tapered and irregular, with clustered crowns rather than cubes.
    const minX = Math.floor(cx * CHUNK_SIZE / 12), maxX = Math.floor(((cx + 1) * CHUNK_SIZE - 1) / 12);
    const minZ = Math.floor(cz * CHUNK_SIZE / 12), maxZ = Math.floor(((cz + 1) * CHUNK_SIZE - 1) / 12);
    for (let ix = minX; ix <= maxX; ix++) for (let iz = minZ; iz <= maxZ; iz++) {
      const ax = ix * 12 + Math.floor(this._hash2(ix, iz, 101) * 12);
      const az = iz * 12 + Math.floor(this._hash2(ix, iz, 102) * 12);
      if (Math.floor(ax / CHUNK_SIZE) !== cx || Math.floor(az / CHUNK_SIZE) !== cz) continue;
      const col = this.getColumn(ax, az);
      const chance = col.biome === 'forest' ? 0.58 : (col.biome === 'plains' ? 0.22 : 0.025);
      if (col.biome === 'desert' || this._hash2(ix, iz, 103) > chance) continue;
      const tree = new THREE.Group();
      tree.position.set((ax - cx * CHUNK_SIZE) * BLOCK_SIZE, heights[Math.min(CHUNK_SIZE, ax - cx * CHUNK_SIZE)]?.[Math.min(CHUNK_SIZE, az - cz * CHUNK_SIZE)] ?? (col.height + 1) * BLOCK_SIZE, (az - cz * CHUNK_SIZE) * BLOCK_SIZE);
      const h = 2.3 + this._hash2(ix, iz, 104) * 1.5;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.15, h, 6), this.materials.trunk);
      trunk.position.y = h * 0.5;
      tree.add(trunk);
      for (let k = 0; k < 5; k++) {
        const angle = k * 2.399 + this._hash2(ix, iz, 401) * 3;
        const r = k === 0 ? 0 : 0.28 + (k % 2) * 0.2;
        const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.48 + (k % 3) * 0.08, 1), this.materials.canopy);
        crown.position.set(Math.cos(angle) * r, h * 0.78 + (k % 3) * 0.2, Math.sin(angle) * r);
        crown.scale.set(1 + (k % 2) * 0.2, 0.8 + (k % 3) * 0.12, 0.92);
        tree.add(crown);
      }
      group.add(tree);
    }
    group.userData.faceCount = indices.length / 3;
    return group;
  }

  _refreshMeshList() {
    this.meshes = [];
    for (const group of this.chunks.values()) {
      for (const child of group.children) {
        if (child.isMesh) this.meshes.push(child);
      }
    }
  }

  getStats() {
    return {
      loadedChunks: this.chunks.size,
      queuedChunks: this.queue.length,
      visibleFaces: this.visibleFaces,
      seed: this.seed
    };
  }

  dispose() {
    this.reset(this.seed);
    for (const material of Object.values(this.materials)) {
      if (material.map) material.map.dispose();
      material.dispose();
    }
  }
}
