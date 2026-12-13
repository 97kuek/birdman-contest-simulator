import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { defineConfig } from 'vite';

function sceneAssets() {
  const versions = {}, photos = {};
  for (const directory of ['models', 'terrain', 'fujikawa']) {
    const folder = new URL('./assets/' + directory + '/', import.meta.url);
    for (const name of readdirSync(folder)) {
      if (!/\.(?:glb|gz|png|webp|jpg|json)$/.test(name)) continue;
      const content = readFileSync(new URL(name, folder));
      versions[directory + '/' + name] = createHash('sha256').update(content).digest('hex').slice(0, 16);
      if (!name.endsWith('-scenery.glb.gz')) continue;
      // Discover the external images from Blender, without loading a venue at runtime.
      const glb = gunzipSync(content);
      const { images } = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)));
      photos[name.slice(0, -'.glb.gz'.length)] = [...new Set((images ?? [])
        .map(image => image.uri).filter(uri => /^\.\.\/(terrain|fujikawa)\//.test(uri)))];
    }
  }
  return { versions, photos };
}

export default defineConfig(({ command }) => {
  const { versions, photos } = command === 'build' ? sceneAssets() : { versions: {}, photos: {} };
  return {
    define: {
      __SCENE_ASSET_VERSIONS__: JSON.stringify(versions),
      __VENUE_PHOTOS__: JSON.stringify(photos),
    },
    plugins: [{
      name: 'preload-launch-scene',
      apply: 'build',
      transformIndexHtml(_, { path }) {
        if (path !== '/index.html') return;
        return ['models/biwa-scenery.glb.gz', 'models/aircraft-ryukai.glb.gz'].map(file => ({
          tag: 'link', injectTo: 'head-prepend',
          attrs: { rel: 'preload', as: 'fetch', crossorigin: 'anonymous', href: './' + file + '?v=' + versions[file] },
        }));
      },
    }],
    base: './',
    publicDir: 'assets',
    build: {
      rollupOptions: {
        input: ['index.html', 'opening.html', 'cruise.html'],
        output: {
          // Keep Three.js cacheable across flight-model and UI updates.
          // Keep the optional gzip fallback off the initial load path.
          manualChunks(id) {
            if (id.endsWith('/three/build/three.core.js')) return 'three-core';
            if (id.endsWith('/three/build/three.module.js')) return 'three-webgl';
            if (id.includes('/three/examples/jsm/') && !id.endsWith('/fflate.module.js')) return 'three-addons';
          },
        },
      },
    },
  };
});
