import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { biwaTiles } from './analysis/biwa-tiles.js';
import { phoneQuery } from './src/rendering/phone-profile.js';
import { defineConfig } from 'vite';

const version = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

function sceneAssets(build) {
  const versions = {}, photos = {};
  for (const directory of ['models', 'terrain']) {
    const folder = new URL('./assets/' + directory + '/', import.meta.url);
    for (const name of readdirSync(folder)) {
      if (!/\.(?:glb|gz|png|webp|jpg|json)$/.test(name)) continue;
      if (!build) {
        if (name.endsWith('.mobile.webp')) versions[directory + '/' + name] = '';
        continue;
      }
      if (['fujikawa-scenery.glb.gz', 'chase-van.glb.gz', 'practice-buoy.glb', 'aircraft-ren.glb.gz', 'instrument-gps.glb.gz'].includes(name)) continue;
      const content = readFileSync(new URL(name, folder));
      versions[directory + '/' + name] = version(content);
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

export default defineConfig(async ({ command }) => {
  const { versions, photos } = sceneAssets(command === 'build');
  const source = new URL('./assets/models/biwa-scenery.glb.gz', import.meta.url);
  const { files, tiles } = await biwaTiles(readFileSync(source));
  for (const [name, bytes] of Object.entries(files)) versions[name] = version(bytes);
  photos['biwa-core-scenery'] = photos['biwa-scenery'];
  return {
    define: {
      __BIWA_TILES__: JSON.stringify(tiles),
      __SCENE_ASSET_VERSIONS__: JSON.stringify(versions),
      __VENUE_PHOTOS__: JSON.stringify(photos),
    },
    plugins: [{
      name: 'biwa-mobile-tiles',
      // Keep the experimental runway available to offline analyses only.
      buildStart() {
        if (command !== 'build') return;
        for (const directory of ['models','terrain','sound']) {
          for (const name of readdirSync(new URL('./assets/' + directory + '/', import.meta.url))) {
            const fileName = directory + '/' + name;
            if (directory === 'models' && !versions[fileName]) continue;
            if (name === 'lake-morning.mp3' || name === 'runway-tyres.mp3' || name.startsWith('.')) continue;
            this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL('./assets/' + fileName, import.meta.url)) });
          }
        }
        for (const fileName of ['_routes.json','_redirects']) {
          this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL('./assets/'+fileName, import.meta.url)) });
        }
      },
      generateBundle() {
        for (const [fileName, source] of Object.entries(files)) this.emitFile({ type: 'asset', fileName, source });
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const file = req.url.split('?')[0].slice(1);
          if (!Object.hasOwn(files, file)) return next();
          res.setHeader('Content-Type', 'application/octet-stream');
          res.end(files[file]);
        });
      },
    }, {
      name: 'omit-powered-preview',
      apply: 'build',
      transformIndexHtml: {
        order: 'pre',
        handler: html => html.replace(/<!-- powered-preview -->[\s\S]*?<!-- end-powered-preview -->/g, ''),
      },
    }, {
      name: 'preload-launch-scene',
      apply: 'build',
      transformIndexHtml(_, { path }) {
        if (path !== '/index.html') return;
        return ['models/biwa-scenery.glb.gz', 'models/aircraft-ryukai.glb.gz'].map(file => ({
          tag: 'link', injectTo: file.includes('scenery') ? 'head' : 'head-prepend',
          attrs: {
            rel: 'preload', as: 'fetch', crossorigin: 'anonymous', href: './' + file + '?v=' + versions[file],
            // Let the phone start the aircraft and app before competing for bandwidth with the lake.
            ...(file.includes('scenery') ? { media: 'not all and ' + phoneQuery } : {}),
          },
        }));
      },
    }],
    base: './',
    publicDir: 'assets',
    build: {
      copyPublicDir: false,
      rollupOptions: {
        input: ['index.html', 'opening.html'],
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
