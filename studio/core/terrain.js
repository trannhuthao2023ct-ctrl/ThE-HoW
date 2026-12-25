/**
 * THE HOW Studio — deterministic procedural world terrain.
 * Produces mobile-friendly terrain chunks as triangle-soup geometry:
 * [px, py, pz, nx, ny, nz] per vertex.
 */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = t => t * t * (3 - 2 * t);
function hash2(x, z, seed) {
  let n = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
function valueNoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = smooth(x - ix), fz = smooth(z - iz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  const ab = a + (b - a) * fx, cd = c + (d - c) * fx;
  return ab + (cd - ab) * fz;
}
function fbm(x, z, seed, octaves = 4) {
  let sum = 0, amplitude = .5, total = 0, frequency = 1;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * frequency, z * frequency, seed + i * 1013) * amplitude;
    total += amplitude; amplitude *= .5; frequency *= 2;
  }
  return sum / total;
}
function sampleWorld(x, z, seed) {
  const continent = fbm(x * .018, z * .018, seed, 4);
  const hills = fbm(x * .075, z * .075, seed + 1709, 4);
  const detail = fbm(x * .24, z * .24, seed + 7919, 3);
  const ridge = 1 - Math.abs(fbm(x * .035, z * .035, seed + 3571, 3) * 2 - 1);
  const height = (continent - .48) * 10 + (hills - .5) * 5 + (ridge - .5) * 2.2 + (detail - .5) * .65;
  const temperature = fbm(x * .012 + 37, z * .012 - 19, seed + 101, 3);
  const moisture = fbm(x * .021 - 53, z * .021 + 11, seed + 211, 3);
  return { height, temperature, moisture };
}
const BIOMES = [
  { id: "tundra", name: "Đài nguyên", color: "#a9b8b4" },
  { id: "desert", name: "Sa mạc", color: "#c9a36c" },
  { id: "swamp", name: "Đầm lầy", color: "#647e62" },
  { id: "forest", name: "Rừng", color: "#56845c" },
  { id: "plains", name: "Đồng bằng", color: "#8da86d" },
  { id: "highlands", name: "Cao nguyên", color: "#858d91" }
];
function biomeAt(x, z, seed) {
  const s = sampleWorld(x, z, seed);
  if (s.height > 5.2) return BIOMES[5];
  if (s.temperature < .28) return BIOMES[0];
  if (s.temperature > .68 && s.moisture < .4) return BIOMES[1];
  if (s.moisture > .72) return BIOMES[2];
  if (s.moisture > .56) return BIOMES[3];
  return BIOMES[4];
}
function triangle(out, a, b, c) {
  const ab = [b[0]-a[0], b[1]-a[1], b[2]-a[2]];
  const ac = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
  let n = [ab[1]*ac[2]-ab[2]*ac[1], ab[2]*ac[0]-ab[0]*ac[2], ab[0]*ac[1]-ab[1]*ac[0]];
  if (n[1] < 0) n = n.map(v => -v);
  const length = Math.hypot(...n) || 1; n = n.map(v => v / length);
  for (const p of [a,b,c]) out.push(p[0],p[1],p[2],n[0],n[1],n[2]);
}
function buildChunk({ seed, chunkX, chunkZ, chunkSize, resolution }) {
  const originX = chunkX * chunkSize, originZ = chunkZ * chunkSize;
  const geometry = [], step = chunkSize / resolution;
  for (let z = 0; z < resolution; z++) for (let x = 0; x < resolution; x++) {
    const x0 = x * step - chunkSize / 2, x1 = x0 + step;
    const z0 = z * step - chunkSize / 2, z1 = z0 + step;
    const h00 = sampleWorld(originX+x0, originZ+z0, seed).height;
    const h10 = sampleWorld(originX+x1, originZ+z0, seed).height;
    const h11 = sampleWorld(originX+x1, originZ+z1, seed).height;
    const h01 = sampleWorld(originX+x0, originZ+z1, seed).height;
    const a = [x0,h00,z0], b = [x1,h10,z0], c = [x1,h11,z1], d = [x0,h01,z1];
    triangle(geometry, a, c, b); triangle(geometry, a, d, c);
  }
  const biome = biomeAt(originX, originZ, seed);
  return {
    id: "terrain-" + chunkX + "-" + chunkZ,
    name: biome.name + " · " + chunkX + "," + chunkZ,
    type: "Terrain",
    biome: biome.id,
    seed,
    pos: [originX, 0, originZ],
    rot: [0,0,0],
    scale: [1,1,1],
    color: biome.color,
    rough: .96,
    geometry
  };
}
/**
 * Generate a square chunk grid around the origin.
 * chunksPerSide is clamped to 1..8 and resolution to 8..48 for mobile safety.
 */
export function createTerrainWorld({ seed = 20261225, chunkSize = 16, chunksPerSide = 4, resolution = 20 } = {}) {
  const normalizedSeed = Number.isFinite(Number(seed)) ? (Number(seed) | 0) : 20261225;
  const count = clamp(Math.floor(chunksPerSide), 1, 8);
  const requestedCells = clamp(Math.floor(resolution), 8, 48);
  // Keep serialized mesh data below ~300k numeric values so mobile localStorage remains practical.
  const budgetCells = Math.max(8, Math.floor(Math.sqrt(300000 / (count * count * 36))));
  const cells = Math.min(requestedCells, budgetCells);
  const size = clamp(Number(chunkSize) || 16, 8, 64);
  const start = -Math.floor(count / 2);
  const chunks = [];
  for (let z = 0; z < count; z++) for (let x = 0; x < count; x++) {
    chunks.push(buildChunk({ seed: normalizedSeed, chunkX: start + x, chunkZ: start + z, chunkSize: size, resolution: cells }));
  }
  return {
    seed: normalizedSeed,
    chunksPerSide: count,
    chunkSize: size,
    resolution: cells,
    chunks
  };
}
export { BIOMES, sampleWorld };
