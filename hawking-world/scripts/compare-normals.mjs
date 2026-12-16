// Compares a refined scene's normals and vertex AO with the original, per material.
// node scripts/compare-normals.mjs <scene-id>
import { NodeIO } from '@gltf-transform/core';

const id = process.argv[2];
const io = new NodeIO();
const original = await io.read(`assets-source/scenes-original/${id}/scene.glb`);
const refined = await io.read(`public/scenes/${id}/scene.glb`);
const before = original.getRoot().listMeshes()[0].listPrimitives();
const after = refined.getRoot().listMeshes()[0].listPrimitives();
for (let p = 0; p < before.length; p++) {
  const a = before[p].getAttribute('NORMAL').getArray(), b = after[p].getAttribute('NORMAL').getArray();
  const ao = after[p].getAttribute('COLOR_0').getArray();
  let flipped = 0, bent = 0, aoSum = 0;
  const count = a.length / 3;
  for (let v = 0; v < count; v++) {
    const dot = a[v * 3] * b[v * 3] + a[v * 3 + 1] * b[v * 3 + 1] + a[v * 3 + 2] * b[v * 3 + 2];
    if (dot < 0) flipped++; else if (dot < 0.9) bent++;
    aoSum += ao[v * 4];
  }
  console.log(`${after[p].getMaterial().getName().padEnd(30)} verts ${String(count).padStart(7)} flipped ${(100 * flipped / count).toFixed(1).padStart(5)}% bent>25° ${(100 * bent / count).toFixed(1).padStart(5)}% ao ${(aoSum / count).toFixed(0)}`);
}
