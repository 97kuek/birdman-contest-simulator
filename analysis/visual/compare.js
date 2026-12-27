import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

export function compareScreenshots(baseline, candidate) {
  const before = PNG.sync.read(baseline);
  const after = PNG.sync.read(candidate);
  const { width, height } = before;
  if (width !== after.width || height !== after.height) {
    return { pass: false, message: `${width}×${height} → ${after.width}×${after.height}` };
  }
  const diff = new PNG({width, height});
  const changed = pixelmatch(before.data, after.data, diff.data, width, height, { threshold: .1 });
  const ratio = changed / (width * height);
  return {
    pass: ratio <= .001,
    message: `${changed} px (${(ratio * 100).toFixed(3)}%)`,
    diff: changed ? PNG.sync.write(diff) : null,
  };
}
