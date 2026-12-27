# /// script
# dependencies = ["fonttools==4.69.1", "brotli==1.2.1"]
# ///
"""Rebuild the UI font after changing Japanese copy: uv run analysis/subset-typeface.py."""
from hashlib import sha256
from pathlib import Path
from urllib.request import urlopen

from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[1]
upstream = 'https://raw.githubusercontent.com/coz-m/MPLUS_FONTS/4bf69824e45a175b9121b248c46abff103569051/'


def source(name, path, digest):
    cached = root / '.cache' / name
    if not cached.exists():
        cached.parent.mkdir(exist_ok=True)
        with urlopen(upstream + path, timeout=30) as response:
            cached.write_bytes(response.read())
    if sha256(cached.read_bytes()).hexdigest() != digest:
        raise ValueError(f'Unexpected file contents: {cached}')
    return cached


ttf = source('MPLUS1.ttf', 'fonts/MPLUS1/variable/MPLUS1%5Bwght%5D.ttf',
             '8a1b600f1ee5853c04bb952dfe04393256394f762dd1f8e20593d7d3a7980812')
license_file = source('MPLUS1-OFL.txt', 'OFL.txt',
                      '04971e3fcee60b247395150d93b3616f6a0b092572332c96187b472976553abc')
font = TTFont(ttf, recalcTimestamp=False)
# Retain complete kana and ASCII for names, and the kanji actually used by
# the game. Other nickname characters fall through to the system font.
characters = set(range(0x20, 0x7f)) | set(range(0x3041, 0x3100))
for file in [root / 'index.html', *(root / 'src').rglob('*.js'), *(root / 'src').rglob('*.css')]:
    characters.update(map(ord, file.read_text(encoding='utf-8')))
options = subset.Options()
options.name_IDs += [13, 14]  # Embed the OFL notice and URL alongside the original copyright.
options.layout_features = ['kern', 'liga', 'locl']
subset_font = subset.Subsetter(options=options)
subset_font.populate(unicodes=characters)
subset_font.subset(font)
font.flavor = 'woff2'
target = root / 'src/presentation/mplus1-game.woff2'
font.save(target)
notice = '\n'.join(line.rstrip() for line in license_file.read_text(encoding='utf-8').splitlines())
(root / 'assets/mplus1-license.txt').write_text(notice.rstrip() + '\n', encoding='utf-8')
print(f'{len(font.getBestCmap())} characters, {target.stat().st_size} bytes')
