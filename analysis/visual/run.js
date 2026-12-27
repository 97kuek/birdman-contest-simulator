import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { preview } from 'vite';
import { chromium } from 'playwright';
import { compareScreenshots } from './compare.js';

const { values: { update } } = parseArgs({options: {update: {type:'boolean'}}});
const root = '.cache/visual';
const screens = new Map();
const viewports = [
  {name:'phone', width:390, height:844, touch:true},
  {name:'desktop', width:1440, height:900, touch:false},
];

async function capture(browser, url, {name, width, height, touch}) {
  const page = await browser.newPage({
    viewport: {width, height}, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1,
    reducedMotion: 'reduce', locale: 'ja-JP',
  });
  page.setDefaultTimeout(90000);
  const errors = [];
  page.on('pageerror', error => errors.push(error));
  try {
    // Keep the weather draw and wind offset repeatable in this local page only.
    await page.addInitScript(() => {
      let seed = 1;
      Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
      const random = crypto.getRandomValues.bind(crypto);
      crypto.getRandomValues = data => data instanceof Uint32Array && data.length === 1 ? data.fill(0) : random(data);
    });
    async function save(stage) {
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await page.waitForLoadState('networkidle');
      // The 3D loop may skip frames while the airplane is parked.
      await page.evaluate(() => new Promise(resolve => {
        const start = performance.now();
        function frame(now) {
          if (now - start >= 100) resolve();
          else requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      }));
      const png = await page.screenshot({ animations:'disabled', scale:'css' });
      screens.set(`${name}-${stage}.png`, png);
    }
    await page.goto(url);
    await page.locator('#canvas-host[data-ready="true"] canvas').waitFor();
    await page.locator('#choose-glider:enabled').waitFor();
    await save('home');
    await page.locator('#choose-glider').click();
    await page.locator('#launch[data-ready="true"]').waitFor();
    await save('setup');
    await page.locator('#launch').click();
    await page.locator('body[data-stage="align"] #confirm-heading').waitFor();
    await save('align');
    await page.locator('#camera-hud-toggle').click();
    await page.locator('#camera-hud-panel').waitFor();
    await save('menu');
    if (errors.length) throw new AggregateError(errors, name);
  } finally {
    await page.close();
  }
}

const server = await preview({configFile:false, preview:{host:'127.0.0.1', port:0}});
try {
  const browser = await chromium.launch();
  try {
    for (const viewport of viewports) await capture(browser, server.resolvedUrls.local[0], viewport);
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}

// Replace the baseline only after all scenes have rendered successfully.
const output = update ? 'baseline' : 'candidate';
await mkdir(`${root}/${output}`, {recursive:true});
for (const [name, png] of screens) {
  await writeFile(`${root}/${output}/${name}`, png);
  if (update) continue;
  const before = await readFile(`${root}/baseline/${name}`).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  const result = before ? compareScreenshots(before, png) : {pass:false, message:'基準画像なし'};
  console.log(result.pass ? 'PASS' : 'FAIL', name, result.message);
  const diff = `${root}/candidate/diff-${name}`;
  if (result.diff) await writeFile(diff, result.diff);
  else await rm(diff, {force:true});
  if (!result.pass) process.exitCode = 1;
}
console.log(`${root}/${output}/`);
