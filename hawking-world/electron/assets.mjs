import path from 'node:path';
import { readFile, realpath, stat, readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

export const SCENE_IDS = ['pisa', 'liberty', 'eiffel', 'big-ben', 'colosseum', 'tokyo', 'burj', 'sydney', 'giza', 'fushimi-inari'];
export const APP_URL = 'hawking://app/';
export const CONTENT_POLICY = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'none'";
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const isWithin = (root, target) => {
  const relative = path.relative(root, target);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};
function assetError(status, message) { return Object.assign(new Error(message), { status }); }

export async function resolveAsset(root, requestUrl) {
  let url, pathname;
  try {
    url = new URL(requestUrl);
    pathname = decodeURIComponent(url.pathname);
    if (pathname.includes('\0')) throw new Error();
  } catch { throw assetError(400, 'Invalid asset address'); }
  if (url.protocol !== 'hawking:' || url.host !== 'app' || url.username || url.password)
    throw assetError(403, 'Unknown app address');
  const filename = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!isWithin(root, filename)) throw assetError(403, 'Asset is outside the game');
  const actual = await realpath(filename);
  if (!isWithin(root, actual)) throw assetError(403, 'Asset is outside the game');
  const info = await stat(actual);
  if (!info.isFile()) throw assetError(404, 'Game asset not found');
  return { filename: actual, size: info.size, type: types[path.extname(actual).toLowerCase()] ?? 'application/octet-stream' };
}

export function createAssetHandler(root, fetchFile, log = () => {}) {
  return async request => {
    try {
      if (!['GET', 'HEAD'].includes(request.method))
        return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
      const asset = await resolveAsset(root, request.url);
      const headers = { 'Content-Type': asset.type, 'Content-Length': String(asset.size),
        'Content-Security-Policy': CONTENT_POLICY, 'X-Content-Type-Options': 'nosniff' };
      if (request.method === 'HEAD') return new Response(null, { headers });
      const file = await fetchFile(pathToFileURL(asset.filename).href);
      return new Response(file.body, { status: file.status, headers });
    } catch (error) {
      const status = error.status ?? (['ENOENT', 'ENOTDIR'].includes(error.code) ? 404 : 500);
      log('asset-error', { url: request.url, status, message: error.message });
      return new Response(request.method === 'HEAD' ? null : 'A bundled game file could not be loaded.',
        { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  };
}

export async function validateBundle(directory, { verifyHashes = false } = {}) {
  const root = await realpath(directory);
  const html = await readFile(path.join(root, 'index.html'), 'utf8');
  if (!html.includes("The World Through Hawking's Eyes") || /https:\/\/fonts\.(googleapis|gstatic)\.com/.test(html))
    throw new Error('The offline game page is missing or still uses remote fonts. Rebuild the desktop package.');
  const entryAssets = [...html.matchAll(/(?:src|href)=["'](\/[^"']+)["']/g)].map(match => match[1]);
  if (!entryAssets.some(asset => asset.endsWith('.js')) || !entryAssets.some(asset => asset.endsWith('.css')))
    throw new Error('The game page does not reference its compiled JavaScript and styles.');
  for (const asset of entryAssets) await resolveAsset(root, new URL(asset, APP_URL).href);
  const manifest = JSON.parse(await readFile(path.join(root, 'scenes', 'manifest.json'), 'utf8'));
  if (manifest.version !== 2 || manifest.scenes.length !== SCENE_IDS.length
    || SCENE_IDS.some(id => !manifest.scenes.some(scene => scene.id === id)))
    throw new Error(`The game does not include the expected ${SCENE_IDS.length} original scenes.`);
  for (const scene of manifest.scenes) {
    const folder = path.join(root, 'scenes', scene.id);
    const descriptor = JSON.parse(await readFile(path.join(folder, 'tileset.json'), 'utf8'));
    if (descriptor.root?.content?.uri !== 'scene.glb') throw new Error(`Invalid bundled tileset: ${scene.id}`);
    if (!scene.assets && (await stat(path.join(folder, 'scene.glb'))).size !== scene.bytes)
      throw new Error(`The bundled ${scene.id} model is incomplete.`);
    const declared = scene.assets && new Map(scene.assets.map(asset => [asset.uri, asset]));
    const visited = new Set();
    let tileCount = 0;
    async function visit(tile, descriptorUrl) {
      if (!tile || ++tileCount > 4096) throw new Error(`Invalid tile hierarchy: ${scene.id}`);
      const contents = [...(tile.content ? [tile.content] : []), ...(tile.contents ?? [])];
      for (const content of contents) {
        const uri = content.uri ?? content.url;
        if (typeof uri !== 'string' || !uri) throw new Error(`Invalid tile dependency: ${scene.id}`);
        const url = new URL(uri, descriptorUrl);
        if (url.protocol !== 'hawking:' || url.host !== 'app' || url.search || url.hash)
          throw new Error(`Nonlocal tile dependency: ${scene.id}`);
        const asset = await resolveAsset(root, url.href);
        const relative = path.relative(folder, asset.filename).split(path.sep).join('/');
        if (!isWithin(folder, asset.filename)) throw new Error(`Tile dependency is outside ${scene.id}`);
        if (visited.has(relative)) continue;
        visited.add(relative);
        if (path.extname(relative) === '.json') {
          const child = JSON.parse(await readFile(asset.filename, 'utf8'));
          await visit(child.root, url.href);
        } else {
          const record = declared?.get(relative);
          if (declared && !record) throw new Error(`Undeclared ${scene.id} tile dependency: ${relative}`);
          if (record && asset.size !== record.bytes) throw new Error(`The bundled ${scene.id}/${relative} model is incomplete.`);
          if (verifyHashes && record?.sha256) {
            const bytes = await readFile(asset.filename);
            if (createHash('sha256').update(bytes).digest('hex') !== record.sha256)
              throw new Error(`The bundled ${scene.id}/${relative} integrity check failed.`);
            if (bytes.readUInt32LE(0) !== 0x46546c67) throw new Error(`Invalid GLB: ${scene.id}/${relative}`);
            const model = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
            if ([...(model.buffers ?? []), ...(model.images ?? [])].some(item => item.uri && !item.uri.startsWith('data:')))
              throw new Error(`Unbundled GLB dependency: ${scene.id}/${relative}`);
          }
        }
      }
      for (const child of tile.children ?? []) await visit(child, descriptorUrl);
    }
    await visit(descriptor.root, new URL(`scenes/${scene.id}/tileset.json`, APP_URL));
    if (declared && [...declared.keys()].some(uri => !visited.has(uri)))
      throw new Error(`Unreferenced bundled tile asset: ${scene.id}`);
    if (declared && scene.assets.reduce((sum, a) => sum + a.bytes, 0) !== scene.bytes)
      throw new Error(`Invalid bundled asset total: ${scene.id}`);
  }
  if (!(await readdir(path.join(root, 'cesium', 'Workers'))).some(name => name.endsWith('.js')))
    throw new Error('The Cesium 3D workers are missing.');
  for (const font of ['DM-Sans-Variable.ttf', 'Libre-Caslon-Display-Regular.ttf']) {
    if ((await stat(path.join(root, 'fonts', font))).size < 1000) throw new Error(`The offline font ${font} is incomplete.`);
  }
  if ((await stat(path.join(root, 'scenes', 'site-layout.json'))).size < 1000)
    throw new Error('The walkable site layout is missing.');
  return { root, manifest };
}
