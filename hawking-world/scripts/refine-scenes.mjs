// Refines the bundled landmark scenes, reading the untouched originals in assets-source/scenes-original and writing
// public/scenes/<id>/scene.glb. Three passes:
//   1. Crease-angle normals: curved forms (columns, domes, shells, canopies) are shaded smoothly; edges sharper than
//      the crease angle (box corners, roof ridges, octagonal towers) stay crisp.
//   2. Baked ambient occlusion in COLOR_0: ray-traced against the whole scene, so arcades, eaves, courtyards and the
//      feet of walls darken the way real stone does.
//   3. A curated material palette: calmer greens, glossy water and glass, real metals, no blown-out whites.
// The manifest and site layout are updated with the new sizes and hashes. Run: node scripts/refine-scenes.mjs [ids…]
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { BufferAttribute, BufferGeometry, DoubleSide, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const SOURCE = new URL('../assets-source/scenes-original/', import.meta.url);
const TARGET = new URL('../public/scenes/', import.meta.url);
const CREASE_DEGREES = 42;
const AO_RAYS = 32;
// Local contact occlusion only: a longer reach turns dense arcades (the Colosseum) uniformly dark.
const AO_DISTANCE = 5;
const AO_STRENGTH = 0.7;
const AO_FLOOR = 0.45;

// ---------- colour helpers (baseColorFactor is linear; taste is judged in sRGB) ----------
const toSrgb = c => c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
const toLinear = c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
function rgbToHsl([r, g, b]) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hslToRgb([h, s, l]) {
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map(n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)));
}
const hex = value => [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16) / 255);
const clamp01 = v => Math.min(1, Math.max(0, v));

/**
 * Material rules, first match wins. Colour operations work in sRGB HSL: `toward` blends to a reference colour,
 * `hue` shifts degrees, `sat`/`light` scale, `maxLight` caps lightness so sunlit stone keeps its texture.
 */
const RULES = [
  [/recess|entrances|black-lacquer/, { roughness: 1 }],
  [/water|river|pond/, { toward: ['#1f4c58', 0.55], metallic: 0, roughness: 0.07 }],
  [/glass|glazing|windows/, { toward: ['#26394299', 0.45], metallic: 0.35, roughness: 0.12 }],
  [/reflective-facade|silver|steel|mullion/, { sat: 0.7, metallic: 0.8, roughness: 0.28 }],
  [/gild|gold|fittings/, { toward: ['#c9a24a', 0.5], metallic: 1, roughness: 0.32 }],
  [/bronze|brass/, { toward: ['#7a5a2e', 0.3], metallic: 0.85, roughness: 0.42 }],
  [/iron|railing|metal|dock|clockwork/, { metallic: 0.6, roughness: 0.5 }],
  [/copper patina/, { roughness: 0.6 }],
  [/international-orange/, { toward: ['#d9481f', 0.8], roughness: 0.55 }],
  [/vermilion/, { toward: ['#c8341b', 0.6], roughness: 0.42 }],
  [/red-timber/, { toward: ['#86261a', 0.5], roughness: 0.6 }],
  // Greens read pastel under strong sun; deeper, slightly warmer values look like real, well-kept planting.
  [/lawn|park|grass|moss|greenery|foreshore/, { hue: 6, sat: 0.86, light: 0.84, roughness: 1 }],
  [/foliage|canop|crown|evergreen/, { hue: 4, sat: 0.88, light: 0.86, roughness: 0.95 }],
  [/trunk|bark/, { sat: 0.78, roughness: 1 }],
  [/ceramic|tiles/, { maxLight: 0.9, sat: 0.6, roughness: 0.38 }],
  [/road|asphalt/, { toward: ['#3a3d3f', 0.45], roughness: 0.95 }],
  [/slate|roof/, { sat: 0.88, roughness: 0.72 }],
  [/brick|terracotta/, { sat: 0.88, light: 1.02, roughness: 0.92 }],
  [/marble|limestone|stone|plaster|ivory|ribs|granite|masonry|sand|ground|paving|gravel|earth|desert|casing|courses|basalt|enamel|white|opal/,
    { maxLight: 0.86, sat: 0.9, warm: 0.15, roughness: [0.82, 1] }],
];

function refineMaterial(material) {
  const name = material.getName().toLowerCase();
  const rule = RULES.find(([pattern]) => pattern.test(name))?.[1];
  if (!rule) return 'unchanged';
  const linear = material.getBaseColorFactor();
  let srgb = linear.slice(0, 3).map(toSrgb);
  if (rule.toward) {
    const target = hex(rule.toward[0]);
    srgb = srgb.map((c, i) => c + (target[i] - c) * rule.toward[1]);
  }
  let [h, s, l] = rgbToHsl(srgb);
  if (rule.hue) h = (h + rule.hue + 360) % 360;
  if (rule.warm && s > 0.02) h = h + (40 - h) * rule.warm;
  if (rule.sat) s = clamp01(s * rule.sat);
  if (rule.light) l = clamp01(l * rule.light);
  if (rule.maxLight) l = Math.min(l, rule.maxLight);
  srgb = hslToRgb([h, s, l]);
  material.setBaseColorFactor([...srgb.map(toLinear), linear[3]]);
  if (rule.metallic !== undefined) material.setMetallicFactor(rule.metallic);
  if (Array.isArray(rule.roughness)) material.setRoughnessFactor(Math.min(rule.roughness[1], Math.max(rule.roughness[0], material.getRoughnessFactor())));
  else if (rule.roughness !== undefined) material.setRoughnessFactor(rule.roughness);
  return 'refined';
}

// ---------- pass 1: crease-angle normals ----------
function creaseNormals(positions, indices, authored) {
  const vertexCount = positions.length / 3, faceCount = indices.length / 3;
  const faceNormals = new Float64Array(faceCount * 3);
  for (let f = 0; f < faceCount; f++) {
    const a = indices[f * 3] * 3, b = indices[f * 3 + 1] * 3, c = indices[f * 3 + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    // Winding is not consistent in these models (their materials are double-sided), so the authored normals decide
    // which way a face points.
    const ax = authored[a] + authored[b] + authored[c], ay = authored[a + 1] + authored[b + 1] + authored[c + 1];
    const az = authored[a + 2] + authored[b + 2] + authored[c + 2];
    if (nx * ax + ny * ay + nz * az < 0) { nx = -nx; ny = -ny; nz = -nz; }
    faceNormals[f * 3] = nx; faceNormals[f * 3 + 1] = ny; faceNormals[f * 3 + 2] = nz;
  }
  const unit = f => {
    const x = faceNormals[f * 3], y = faceNormals[f * 3 + 1], z = faceNormals[f * 3 + 2], len = Math.hypot(x, y, z) || 1;
    return [x / len, y / len, z / len];
  };
  // Faces meeting at each vertex, and vertices sharing a position (the flat-shaded originals split them).
  const vertexFaces = Array.from({ length: vertexCount }, () => []);
  for (let f = 0; f < faceCount; f++) for (let k = 0; k < 3; k++) vertexFaces[indices[f * 3 + k]].push(f);
  const groups = new Map(), groupOf = new Int32Array(vertexCount);
  for (let v = 0; v < vertexCount; v++) {
    const key = `${Math.round(positions[v * 3] * 1000)},${Math.round(positions[v * 3 + 1] * 1000)},${Math.round(positions[v * 3 + 2] * 1000)}`;
    let id = groups.get(key);
    if (id === undefined) { id = groups.size; groups.set(key, id); }
    groupOf[v] = id;
  }
  const groupFaces = Array.from({ length: groups.size }, () => []);
  for (let v = 0; v < vertexCount; v++) groupFaces[groupOf[v]].push(...vertexFaces[v]);
  const cosine = Math.cos(CREASE_DEGREES * Math.PI / 180);
  const normals = new Float32Array(vertexCount * 3);
  for (let v = 0; v < vertexCount; v++) {
    // The vertex's own direction: its faces were coplanar in the flat-shaded source.
    let ox = 0, oy = 0, oz = 0;
    for (const f of vertexFaces[v]) { ox += faceNormals[f * 3]; oy += faceNormals[f * 3 + 1]; oz += faceNormals[f * 3 + 2]; }
    const olen = Math.hypot(ox, oy, oz) || 1; ox /= olen; oy /= olen; oz /= olen;
    let nx = 0, ny = 0, nz = 0;
    const seen = new Set();
    for (const f of groupFaces[groupOf[v]]) {
      if (seen.has(f)) continue;
      seen.add(f);
      const [ux, uy, uz] = unit(f);
      if (ux * ox + uy * oy + uz * oz < cosine) continue;
      nx += faceNormals[f * 3]; ny += faceNormals[f * 3 + 1]; nz += faceNormals[f * 3 + 2];
    }
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-12) { nx = ox; ny = oy; nz = oz; } else { nx /= len; ny /= len; nz /= len; }
    normals[v * 3] = nx; normals[v * 3 + 1] = ny; normals[v * 3 + 2] = nz;
  }
  const faceUnits = new Float32Array(faceCount * 3);
  for (let f = 0; f < faceCount; f++) faceUnits.set(unit(f), f * 3);
  return { normals, faceUnits };
}

// ---------- pass 2: baked ambient occlusion ----------
function hemisphereSamples(count) {
  // Cosine-weighted, stratified (Fibonacci) directions around +Z.
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, i) => {
    const r = Math.sqrt((i + 0.5) / count), phi = i * golden;
    return [r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(1 - r * r)];
  });
}
const SAMPLES = hemisphereSamples(AO_RAYS);

function bakeOcclusion(bvh, positions, normals, indices) {
  const vertexCount = positions.length / 3;
  // Long triangles (open lawns, plazas) only have vertices at their far corners; occlusion there would smear across
  // the whole surface, so it fades out with edge length.
  const longest = new Float32Array(vertexCount);
  for (let f = 0; f < indices.length; f += 3) for (let k = 0; k < 3; k++) {
    const a = indices[f + k] * 3, b = indices[f + (k + 1) % 3] * 3;
    const len = Math.hypot(positions[a] - positions[b], positions[a + 1] - positions[b + 1], positions[a + 2] - positions[b + 2]);
    longest[indices[f + k]] = Math.max(longest[indices[f + k]], len);
    longest[indices[f + (k + 1) % 3]] = Math.max(longest[indices[f + (k + 1) % 3]], len);
  }
  const openness = new Float32Array(vertexCount);
  const cache = new Map();
  const ray = new Ray(), origin = new Vector3(), dir = new Vector3(), tangent = new Vector3(), bitangent = new Vector3(), normal = new Vector3();
  for (let v = 0; v < vertexCount; v++) {
    const key = `${Math.round(positions[v * 3] * 200)},${Math.round(positions[v * 3 + 1] * 200)},${Math.round(positions[v * 3 + 2] * 200)},`
      + `${Math.round(normals[v * 3] * 20)},${Math.round(normals[v * 3 + 1] * 20)},${Math.round(normals[v * 3 + 2] * 20)}`;
    let open = cache.get(key);
    if (open === undefined) {
      normal.set(normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]);
      if (Math.abs(normal.z) < 0.9) tangent.set(0, 0, 1); else tangent.set(1, 0, 0);
      tangent.cross(normal).normalize();
      bitangent.copy(normal).cross(tangent);
      origin.set(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]).addScaledVector(normal, 0.03);
      let blocked = 0;
      for (const [x, y, z] of SAMPLES) {
        dir.set(0, 0, 0).addScaledVector(tangent, x).addScaledVector(bitangent, y).addScaledVector(normal, z).normalize();
        ray.set(origin, dir);
        const hit = bvh.raycastFirst(ray, DoubleSide, 0.02, AO_DISTANCE);
        if (!hit) continue;
        // Hitting the back of a surface means this vertex is buried inside intersecting geometry (common in these
        // kit-built models); such rays say nothing about what is visible, so they do not occlude.
        const f = hit.faceIndex * 3, fn = bvh.faceNormals;
        if (dir.x * fn[f] + dir.y * fn[f + 1] + dir.z * fn[f + 2] > 0) continue;
        blocked += 1 - (hit.distance / AO_DISTANCE) ** 2;
      }
      open = 1 - blocked / SAMPLES.length;
      cache.set(key, open);
    }
    openness[v] = open;
  }
  // Relative occlusion: a material's typical openness counts as fully lit, so a dense lattice (the Colosseum's
  // arcades) keeps its colour and only the places more enclosed than their surroundings darken.
  const sorted = Float32Array.from(openness).sort();
  const typical = Math.max(0.3, sorted[Math.floor(sorted.length * 0.7)] ?? 1);
  const colors = new Uint8Array(vertexCount * 4);
  for (let v = 0; v < vertexCount; v++) {
    const occluded = 1 - Math.min(1, openness[v] / typical);
    const fade = 1 - clamp01((longest[v] - 14) / 26);
    // Only real enclosure darkens; moderately sheltered faces keep full brightness so forms stay crisp, not muddy.
    const t = clamp01((occluded - 0.2) / 0.6);
    const shade = 1 - t * t * (3 - 2 * t) * AO_STRENGTH * fade;
    const byte = Math.round(clamp01(Math.max(AO_FLOOR, shade)) * 255);
    colors[v * 4] = colors[v * 4 + 1] = colors[v * 4 + 2] = byte;
    colors[v * 4 + 3] = 255;
  }
  return colors;
}

// ---------- per scene ----------
async function refineScene(io, id) {
  const started = Date.now();
  const document = await io.read(fileURLToPath(new URL(`${id}/scene.glb`, SOURCE)));
  const root = document.getRoot();
  const primitives = root.listMeshes().flatMap(mesh => mesh.listPrimitives());
  // Every primitive sits under identity transforms in these scenes; refuse to guess otherwise.
  for (const node of root.listNodes()) {
    const m = node.getMatrix();
    if (m.some((value, i) => Math.abs(value - (i % 5 === 0 ? 1 : 0)) > 1e-9)) throw new Error(`${id}: node transforms are not supported`);
  }
  const prepared = primitives.map(primitive => {
    const positions = primitive.getAttribute('POSITION').getArray();
    const indexAccessor = primitive.getIndices();
    const indices = indexAccessor ? indexAccessor.getArray() : Uint32Array.from({ length: positions.length / 3 }, (_, i) => i);
    const authored = primitive.getAttribute('NORMAL').getArray();
    return { primitive, positions, indices, ...creaseNormals(positions, indices, authored) };
  });
  // One BVH over the whole scene, so a colonnade darkens the wall behind it even across materials.
  const vertexTotal = prepared.reduce((sum, p) => sum + p.positions.length / 3, 0);
  const allPositions = new Float32Array(vertexTotal * 3);
  const allIndices = new Uint32Array(prepared.reduce((sum, p) => sum + p.indices.length, 0));
  const faceNormals = new Float32Array(allIndices.length);
  let vertexOffset = 0, indexOffset = 0;
  for (const p of prepared) {
    allPositions.set(p.positions, vertexOffset * 3);
    for (let i = 0; i < p.indices.length; i++) allIndices[indexOffset + i] = p.indices[i] + vertexOffset;
    faceNormals.set(p.faceUnits, indexOffset);
    vertexOffset += p.positions.length / 3;
    indexOffset += p.indices.length;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(allPositions, 3));
  geometry.setIndex(new BufferAttribute(allIndices, 1));
  // Indirect keeps triangle order, so a hit's faceIndex finds its authored orientation in faceNormals.
  const bvh = new MeshBVH(geometry, { targetLeafSize: 8, indirect: true });
  bvh.faceNormals = faceNormals;

  const buffer = root.listBuffers()[0];
  for (const p of prepared) {
    p.primitive.getAttribute('NORMAL').setArray(p.normals);
    const colors = bakeOcclusion(bvh, p.positions, p.normals, p.indices);
    p.primitive.setAttribute('COLOR_0', document.createAccessor().setType('VEC4').setArray(colors).setNormalized(true).setBuffer(buffer));
  }
  const counts = { refined: 0, unchanged: 0 };
  for (const material of root.listMaterials()) counts[refineMaterial(material)]++;
  const bytes = await io.writeBinary(document);
  writeFileSync(new URL(`${id}/scene.glb`, TARGET), bytes);
  console.log(`${id}: ${vertexTotal} vertices, ${counts.refined}/${root.listMaterials().length} materials refined, ${bytes.length} bytes, ${((Date.now() - started) / 1000).toFixed(1)} s`);
  return { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

const io = new NodeIO();
const manifest = JSON.parse(readFileSync(new URL('manifest.json', SOURCE), 'utf8'));
const layout = JSON.parse(readFileSync(new URL('site-layout.json', TARGET), 'utf8'));
const only = process.argv.slice(2);
const current = JSON.parse(readFileSync(new URL('manifest.json', TARGET), 'utf8'));
for (const scene of manifest.scenes) {
  const live = current.scenes.find(entry => entry.id === scene.id);
  if (only.length && !only.includes(scene.id)) { Object.assign(scene, live); continue; }
  const { bytes, sha256 } = await refineScene(io, scene.id);
  const asset = scene.assets.find(entry => entry.uri === 'scene.glb');
  scene.bytes += bytes - asset.bytes;
  Object.assign(asset, { bytes, sha256 });
  const site = layout.scenes.find(entry => entry.id === scene.id);
  if (site) site.sha256 = sha256;
}
writeFileSync(new URL('manifest.json', TARGET), JSON.stringify(manifest, null, 2) + '\n');
writeFileSync(new URL('site-layout.json', TARGET), JSON.stringify(layout, null, 2) + '\n');
