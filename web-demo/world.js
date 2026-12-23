import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.164.1/build/three.module.js';

export const BLOCK_SIZE = 0.5;
export const MICRO_VOXEL_SIZE = 0.05;
export const MICRO_VOXELS_PER_BLOCK = 1000;
export const CHUNK_SIZE = 16;

const FACE_DEFS = [
  { dir: [0, 1, 0], corners: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
  { dir: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { dir: [0, 0, -1], corners: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
  { dir: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { dir: [1, 0, 0], corners: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { dir: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] }
];

const MATERIAL_KEYS = ['grassTop', 'grassSide', 'soil', 'sand', 'stone', 'wood', 'leaf'];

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

function makePixelTexture(base, accent, seed) {
  const canvas = document.createElement('canvas');
  canvas.width = 10;
  canvas.height = 10;
  const ctx = canvas.getContext('2d');
  let n = seed | 0;
  function random() {
    n = (Math.imul(n ^ (n >>> 15), 2246822519) + 3266489917) | 0;
    return (n >>> 0) / 4294967295;
  }
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 10; x++) {
      ctx.fillStyle = random() > 0.72 ? accent : base;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestMipmapNearestFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  return texture;
}

function createMaterials() {
  const palettes = {
    grassTop: ['#718b50', '#8ba65b'],
    grassSide: ['#778b55', '#6a7850'],
    soil: ['#725b43', '#927653'],
    sand: ['#c8ad79', '#dfc58f'],
    stone: ['#747a77', '#929692'],
    wood: ['#745238', '#98704a'],
    leaf: ['#496d45', '#648452']
  };
  const materials = {};
  MATERIAL_KEYS.forEach((key, index) => {
    const p = palettes[key];
    materials[key] = new THREE.MeshStandardMaterial({
      map: makePixelTexture(p[0], p[1], 20261218 + index * 97),
      roughness: 0.96,
      metalness: 0.0
    });
  });
  return materials;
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
    this.maxVerticalChunk = 1;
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
    return (this.getColumn(gx, gz).height + 1) * BLOCK_SIZE;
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
    group.name = 'VoxelChunk_' + cx + '_' + cy + '_' + cz;
    group.position.set(cx * CHUNK_SIZE * BLOCK_SIZE, cy * CHUNK_SIZE * BLOCK_SIZE, cz * CHUNK_SIZE * BLOCK_SIZE);

    const buckets = {};
    MATERIAL_KEYS.forEach((key) => {
      buckets[key] = { positions: [], normals: [], uvs: [], indices: [] };
    });

    let faceCount = 0;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const gx = cx * CHUNK_SIZE + lx;
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const gz = cz * CHUNK_SIZE + lz;
        for (let ly = 0; ly < CHUNK_SIZE; ly++) {
          const gy = cy * CHUNK_SIZE + ly;
          const type = this.getBlockAt(gx, gy, gz);
          if (!type) continue;

          for (let faceIndex = 0; faceIndex < FACE_DEFS.length; faceIndex++) {
            const face = FACE_DEFS[faceIndex];
            const neighbor = this.getBlockAt(gx + face.dir[0], gy + face.dir[1], gz + face.dir[2]);
            if (neighbor !== null) continue;

            const materialKey = this._faceMaterial(type, faceIndex);
            const bucket = buckets[materialKey];
            const start = bucket.positions.length / 3;
            const x0 = lx * BLOCK_SIZE;
            const y0 = ly * BLOCK_SIZE;
            const z0 = lz * BLOCK_SIZE;
            for (const corner of face.corners) {
              bucket.positions.push(x0 + corner[0] * BLOCK_SIZE, y0 + corner[1] * BLOCK_SIZE, z0 + corner[2] * BLOCK_SIZE);
              bucket.normals.push(face.dir[0], face.dir[1], face.dir[2]);
            }
            bucket.uvs.push(0, 0, 0, 1, 1, 1, 1, 0);
            bucket.indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
            faceCount++;
          }
        }
      }
    }

    for (const key of MATERIAL_KEYS) {
      const bucket = buckets[key];
      if (bucket.positions.length === 0) continue;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(bucket.positions, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(bucket.normals, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(bucket.uvs, 2));
      geometry.setIndex(bucket.indices);
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, this.materials[key]);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.userData.isVoxelTerrain = true;
      group.add(mesh);
    }

    group.userData.faceCount = faceCount;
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
