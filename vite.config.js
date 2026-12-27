import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { mobileEnvironment } from './analysis/mobile-environment.js';
import { biwaTiles } from './analysis/biwa-tiles.js';
import { phoneQuery } from './src/rendering/phone-profile.js';
import { soundFiles } from './src/presentation/sound-assets.js';
import { defineConfig } from 'vite';

const version = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

function sceneAssets(build) {
  const versions = {}, photos = {}, assets = new Map();
  const models = [
    'aircraft-ryukai.glb.gz','aircraft-qx25.glb.gz','aircraft-ren.glb.gz','biwa-platform.glb.gz','biwa-scenery.glb.gz',
    'chase-boat.glb.gz','ground-crew.glb','workshop.glb.gz','trial-marks.glb.gz',
  ];
  for (const directory of ['models', 'terrain']) {
    const folder = new URL('./assets/' + directory + '/', import.meta.url);
    for (const name of directory === 'models' ? models : readdirSync(folder)) {
      if (!/\.(?:glb|gz|png|webp|jpg|json)$/.test(name)) continue;
      if (!build) {
        if (name.endsWith('.mobile.webp')) versions[directory + '/' + name] = '';
        continue;
      }
      const content = readFileSync(new URL(name, folder));
      assets.set(directory + '/' + name,content);
      versions[directory + '/' + name] = version(content);
      if (!name.endsWith('-scenery.glb.gz')) continue;
      // Discover the external images from Blender, without loading a venue at runtime.
      const glb = gunzipSync(content);
      const { images } = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)));
      photos[name.slice(0, -'.glb.gz'.length)] = [...new Set((images ?? [])
        .map(image => image.uri).filter(uri => uri?.startsWith('../terrain/')))];
    }
  }
  return { versions, photos, assets };
}

export default defineConfig(async ({ command }) => {
  const { versions, photos, assets } = sceneAssets(command === 'build');
  const source = assets.get('models/biwa-scenery.glb.gz') ??
    readFileSync(new URL('./assets/models/biwa-scenery.glb.gz', import.meta.url));
  const { files, tiles } = await biwaTiles(source);
  files['models/workshop-mobile.hdr']=mobileEnvironment(readFileSync('src/rendering/workshop/foundry.hdr'));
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
        for (const [fileName, source] of assets) this.emitFile({type:'asset',fileName,source});
        for (const fileName of ['_routes.json','_redirects','three-license.txt','mplus1-license.txt','terrain/source.md',
          ...soundFiles.map(name=>'sound/'+name+'.mp3')]) {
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
    server: { proxy: { '/api/ranking': 'http://127.0.0.1:8788' } },
    build: {
      copyPublicDir: false,
      rollupOptions: {
        input: ['index.html', 'opening.html'],
        output: {
          // Keep Three.js cacheable across flight-model and UI updates.
          // Keep the optional gzip fallback off the initial load path.
          manualChunks(id) {
            // Menu and scenery changes can reuse the cached flight solver.
            if (id.includes('/src/domain/')) return 'flight-model';
            if (id.endsWith('/presentation/menu-sound.js') || id.endsWith('/presentation/flight-sound.js')) return 'audio';
            // Cache the cast independently when only menus or physics change.
            if (id.endsWith('/rendering/course-fleet.js') || id.endsWith('/rendering/marine-gear.js') ||
                id.endsWith('/rendering/regatta.js') || id.endsWith('/rendering/trial-buoys.js') ||
                id.endsWith('/rendering/painted-parts.js')) return 'marine';
            if (id.includes('/src/rendering/crew-study/')) return 'crew';
            if (id.endsWith('/three/build/three.core.js')) return 'three-core';
            if (id.endsWith('/three/build/three.module.js')) return 'three-webgl';
            if (id.includes('/three/examples/jsm/') && !id.endsWith('/fflate.module.js')) return 'three-addons';
          },
        },
      },
    },
  };
});
