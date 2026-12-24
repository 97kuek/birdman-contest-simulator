import { phone } from './phone-profile.js';

// Public-directory files keep their Blender-relative paths. A content key lets
// browsers reuse unchanged images while fetching the model expected by this build.
const versions = typeof __SCENE_ASSET_VERSIONS__ === 'undefined' ? {} : __SCENE_ASSET_VERSIONS__;

export function sceneAssetUrl(path, compact = phone, manifest = versions) {
  if (path.startsWith('blob:') || path.startsWith('data:')) return path;
  const base = new URL('.', document.baseURI);
  const url = new URL(path, base);
  if (!url.href.startsWith(base.href)) return url.href;
  let key = url.pathname.slice(base.pathname.length);
  if (compact && key.endsWith('.webp')) {
    const small = key.replace(/\.webp$/, '.mobile.webp');
    if (Object.hasOwn(manifest, small)) {
      key = small;
      url.pathname = base.pathname + key;
    }
  }
  const version = manifest[key];
  if (version) url.searchParams.set('v', version);
  return url.href;
}
