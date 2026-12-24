import { LoadingManager, Texture, TextureLoader } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { phone } from './phone-profile.js';
import { sceneAssetUrl } from './asset-url.js';
import { prepareSceneryLod } from './terrain/scenery-lod.js';

const manager = new LoadingManager().setURLModifier(sceneAssetUrl);
const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);

// GLTFLoader normally swallows an image error and leaves a white material.
// Retry just the affected photo through the browser image element, using the
// smaller asset when available. Preserve the parser's texture/bitmap contract.
loader.register(parser => ({
  name: 'LakePhotoRecovery',
  beforeRoot() {
    const images = parser.textureLoader;
    parser.textureLoader = {
      isImageBitmapLoader: images.isImageBitmapLoader,
      load(url, done, progress, fail) {
        return images.load(url, done, progress, error => {
          if (!url.includes('/terrain/')) return fail(error);
          const retry = new URL(sceneAssetUrl(url,true));
          retry.searchParams.set('retry','1');
          new TextureLoader().load(retry.href, texture => {
            done(images.isImageBitmapLoader ? texture.image : texture);
          }, progress, fail);
        });
      },
    };
  },
}));

// Share in-flight loads, but allow a retry after a failed download or parse.
export function cachedModel(read) {
  const models = new Map();
  return name => {
    if (!models.has(name)) {
      models.set(name, read(name).catch(error => {
        models.delete(name);
        throw error;
      }));
    }
    return models.get(name);
  };
}

const readAuthored = cachedModel(async name => {
  const url = new URL('models/' + name + '.glb', document.baseURI);
  const { scene } = await loader.loadAsync(url.href);
  scene.traverse(part => {
    if (part.isMesh) part.castShadow = part.receiveShadow = true;
  });
  return scene;
});

export async function loadAuthoredModel(name) {
  return (await readAuthored(name)).clone();
}

// Node analyses read the same geometry without decoding images.
export async function readHeadlessModel(file) {
  const url = new URL('../../assets/models/' + file, import.meta.url);
  const data = await process.getBuiltinModule('fs').promises.readFile(url);
  const raw = file.endsWith('.gz') ? process.getBuiltinModule('zlib').gunzipSync(data) : data;
  return parseHeadlessModel(raw);
}

export async function parseHeadlessModel(raw) {
  const reader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  reader.register(parser => ({
    name: 'HeadlessTextures',
    beforeRoot() {
      // WebP extension handlers also go through loadTextureImage.
      parser.loadTextureImage = async () => new Texture();
    },
  }));
  const { scene } = await reader.parseAsync(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), '');
  return scene;
}

// A static server may already have decoded the GLB ('g' vs gzip's 0x1f).
// Replay just the first nonempty chunk, then let the inflater pull at its own
// pace. Never tee the full response or keep a second compressed Blob alive.
export async function modelBytes(response) {
  if (!response.body || typeof DecompressionStream !== 'function') {
    const bytes = await response.arrayBuffer();
    if (new Uint8Array(bytes)[0] !== 0x1f) return bytes;
    const { gunzipSync } = await import('three/addons/libs/fflate.module.js');
    return gunzipSync(new Uint8Array(bytes)).buffer;
  }
  const reader = response.body.getReader();
  let first;
  do {
    first = await reader.read();
    if (first.done) throw new Error('Empty GLB response');
  } while (!first.value.length);
  const compressed = first.value[0] === 0x1f;
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(first.value); first = null; },
    async pull(controller) {
      const { value, done } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel: reason => reader.cancel(reason),
  });
  return new Response(compressed ? stream.pipeThrough(new DecompressionStream('gzip')) : stream).arrayBuffer();
}

// Large venues stay separate downloads. Native decompression is preferred on
// mobile; the bundled fallback also accepts already-decoded static responses.
async function downloadVenue(name) {
  const url = new URL(sceneAssetUrl('models/' + name + '.glb.gz'));
  const links = [];
  try {
    // Fetch the selected site's images in parallel. Older image-element
    // loaders use another request destination, so leave them to GLTFLoader.
    if (typeof __VENUE_PHOTOS__ !== 'undefined' && typeof createImageBitmap === 'function'
        && 'fetchPriority' in HTMLLinkElement.prototype) {
      for (const path of __VENUE_PHOTOS__[name] ?? []) {
        const link = document.createElement('link');
        link.rel = 'preload';
        link.as = 'fetch';
        link.crossOrigin = 'anonymous';
        link.fetchPriority = 'low';
        link.href = sceneAssetUrl(new URL(path, url).href);
        document.head.append(link);
        links.push(link);
      }
    }
    const response = await fetch(url, phone && name.endsWith('-scenery') ? { priority: 'low' } : undefined);
    if (!response.ok) throw new Error('Could not load ' + url.pathname + ' (' + response.status + ')');
    const bytes = await modelBytes(response);
    const { scene } = await loader.parseAsync(bytes, new URL('.', url).href);
    return scene;
  } finally {
    for (const link of links) link.remove();
  }
}

export async function loadVenueModel(name) {
  const scene = typeof document === 'undefined'
    ? await readHeadlessModel(name + '.glb.gz')
    : await downloadVenue(name);
  const scenery = name.endsWith('-scenery');
  scene.traverse(part => {
    if (!part.isMesh) return;
    if (!scenery) part.castShadow = part.receiveShadow = true;
    const material = part.material;
    if (material.map) material.map.anisotropy = phone && scenery ? 4 : 8;
    const offset = material.userData.offset;
    if (offset) {
      material.polygonOffset = true;
      [material.polygonOffsetFactor, material.polygonOffsetUnits] = offset;
    }
  });
  if (scenery) prepareSceneryLod(scene);
  return scene;
}
