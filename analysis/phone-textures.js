// Regenerate the small WebP assets after exporting new venue photos.
// Run from the repository root with Node and Homebrew webp (cwebp).
import { execFileSync } from 'node:child_process';

const widths = {
  'terrain/matsubara': 1024,
  'terrain/shore': 1024,
  'terrain/hills': 896,
  'terrain/basin': 640,
  'terrain/matsubara-sand-grain': 768,
  'fujikawa/runway': 1024,
  'fujikawa/river': 768,
  'fujikawa/mountains': 640,
};

for (const [stem, width] of Object.entries(widths)) {
  const path = 'assets/' + stem;
  execFileSync('cwebp', ['-quiet', '-q', '82', '-m', '6', '-resize', String(width), '0',
    path + '.webp', '-o', path + '.mobile.webp']);
}
