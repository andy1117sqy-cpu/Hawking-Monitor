// Prints a summary of a GLB's materials, meshes and attributes.
import { readFileSync } from 'node:fs';

for (const file of process.argv.slice(2)) {
  const bytes = readFileSync(file);
  const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'));
  console.log(`\n=== ${file}`);
  console.log(`meshes ${json.meshes?.length} nodes ${json.nodes?.length} textures ${json.textures?.length ?? 0} images ${json.images?.length ?? 0} samplers ${json.samplers?.length ?? 0}`);
  console.log('extensionsUsed', json.extensionsUsed ?? []);
  for (const [i, m] of (json.materials ?? []).entries()) {
    const pbr = m.pbrMetallicRoughness ?? {};
    console.log(`  mat ${i} ${m.name}: base ${JSON.stringify(pbr.baseColorFactor?.map(v => +v.toFixed(3)))} tex ${pbr.baseColorTexture?.index ?? '-'} metal ${pbr.metallicFactor} rough ${pbr.roughnessFactor} normalTex ${m.normalTexture?.index ?? '-'} alpha ${m.alphaMode ?? 'OPAQUE'} double ${m.doubleSided ?? false} ext ${Object.keys(m.extensions ?? {})}`);
  }
  const attrs = new Map();
  for (const mesh of json.meshes ?? []) for (const p of mesh.primitives) {
    const key = Object.keys(p.attributes).sort().join(',') + ` mode${p.mode ?? 4} mat${p.material}`;
    attrs.set(key, (attrs.get(key) ?? 0) + 1);
  }
  for (const [k, v] of attrs) console.log(`  prim x${v}: ${k}`);
  console.log('  mesh names', (json.meshes ?? []).slice(0, 12).map(m => m.name).join(' | '));
}
