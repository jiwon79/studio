"""Build the butterfly library from Smithsonian Open Access (CC0) photographs.

  python3 build-specimens.py list     # find specimens photographed on both faces
  python3 build-specimens.py cut      # download, cut out, register, encode
  python3 build-specimens.py install  # copy selected.txt into the artwork

Work files stay in .cache/butterfly-flap/. Requires numpy, opencv-python-headless
and Pillow. Selection is manual: selected.txt lists one USNM number per line.
"""
import os
os.environ.setdefault('OMP_NUM_THREADS', '1')
import collections
import json
import re
import shutil
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from multiprocessing import Pool
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

import cutout

BUCKET = 'https://smithsonian-open-access.s3-us-west-2.amazonaws.com'
ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / '.cache/butterfly-flap'
ASSETS = ROOT / 'pages/butterfly-flap/assets/specimens'
FAMILIES = {'Papilionidae': 99, 'Nymphalidae': 99, 'Pieridae': 3}  # species kept per genus
GENERA = {'Delias': 60, 'Dismorphia': 10, 'Catasticta': 8, 'Hebomoia': 9, 'Pereute': 9, 'Ixias': 9, 'Colotis': 12, 'Prioneris': 9, 'Mylothris': 6}
BODY = .05                 # half width of the thorax, in wing-span units
PIVOT = .05                # where the front edge of the forewing leaves the body


def fetch(url):
    with urllib.request.urlopen(url, timeout=60) as response:
        return response.read()


def shard(url):
    found = []
    for line in fetch(url).splitlines():
        if b'"Lepidoptera"' not in line or b'"online_media":' not in line:
            continue
        record = json.loads(line)
        content = record['content']
        family = (content['indexedStructured'].get('tax_family') or ['?'])[0]
        if family not in FAMILIES:
            continue
        media = {}
        for item in content['descriptiveNonRepeating']['online_media']['media']:
            match = re.fullmatch(r'media:(NMNH-(USNMENT\d+)_\w+?_([MF])_([DV]))', item.get('id', ''))
            if match and item.get('usage', {}).get('access') == 'CC0':
                media[match[4]] = match
        if len(media) == 2:
            found.append(dict(id=media['D'][2], name=' '.join(record['title'].split()[:2]), family=family,
                              sex=media['D'][3], top=media['D'][1], bottom=media['V'][1],
                              record=content['descriptiveNonRepeating']['guid']))
    return found


def list_specimens():
    urls = fetch(f'{BUCKET}/metadata/edan/nmnhento/index.txt').decode().split()
    with ThreadPoolExecutor(12) as pool:
        records = [row for rows in pool.map(shard, urls) for row in rows]
    # One specimen per species; males first because they are usually brighter.
    species, genera = {}, collections.Counter()
    for row in sorted(records, key=lambda r: (r['name'], r['sex'] != 'M', r['id'])):
        genus = row['name'].split()[0]
        if row['name'] in species or genera[genus] >= GENERA.get(genus, FAMILIES[row['family']]):
            continue
        species[row['name']] = row
        genera[genus] += 1
    CACHE.mkdir(parents=True, exist_ok=True)
    (CACHE / 'candidates.json').write_text(json.dumps(list(species.values()), indent=1))
    print(len(records), 'pairs,', len(species), 'species')


def photograph(name):
    path = CACHE / 'photographs' / f'{name}.jpg'
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        full = cv2.imdecode(np.frombuffer(fetch(f'{BUCKET}/media/nmnh/{urllib.parse.quote(name)}.jpg'), np.uint8), 1)
        size = (1600, round(full.shape[0] * 1600 / full.shape[1]))
        cv2.imwrite(str(path), cv2.resize(full, size, interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 93])
    return path


def antenna_lines(alpha):
    """Angle from the body axis that separates each antenna from its forewing."""
    s = cutout.HALF_SPAN
    ys, xs = np.nonzero(alpha > .5)
    x, y = xs / s + cutout.X_RANGE[0], ys / s + cutout.Y_RANGE[0]
    wings = cutout.without_antennae(alpha, 2 * s)[ys, xs] > 0
    lines = []
    for side in (-1, 1):
        dx, dy = side * x - BODY, PIVOT - y
        radius = np.hypot(dx, dy)
        angle = np.degrees(np.arctan2(dx, dy))
        outer = (dx > 0) & (radius > .12)
        # Forewings may carry a stray scale or two; antennae have none left.
        line = float(np.percentile(angle[outer & wings], .02)) - 1.5
        # Antenna pixels on the wing side of the line would flap with the wing.
        stray = outer & ~wings & (radius < .8) & (angle > line) & (angle < line + 14) & (dy > .1)
        if line < 14 or stray.sum() > .006 * s * s:
            raise cutout.Rejected(f'antenna overlaps the forewing ({line:.0f}, {stray.sum()})')
        lines.append(round(line, 1))
    return lines


def cut(row):
    target = CACHE / 'cut' / f"{row['id']}.webp"
    try:
        colour, alpha, contrast = cutout.matte(photograph(row['top']))
        matrix, symmetry = cutout.register(alpha)
        top = cutout.warp(colour, alpha, matrix)
        colour, alpha, contrast_below = cutout.matte(photograph(row['bottom']))
        colour, alpha = colour[:, ::-1].copy(), alpha[:, ::-1].copy()
        matrix, _ = cutout.register(alpha)
        bottom = cutout.warp(colour, alpha, matrix)
        fix = cutout.align_underside(top[1], bottom[1])
        matrix = (np.vstack([fix, [0, 0, 1]]) @ np.vstack([matrix, [0, 0, 1]]))[:2]
        bottom = cutout.warp(colour, alpha, matrix)
        overlap = float(np.minimum(top[1], bottom[1]).sum() / np.maximum(top[1], bottom[1]).sum())
        for limit, value, label in ((34, min(contrast, contrast_below), 'pale outline'), (.9, symmetry, 'asymmetric'), (.955, overlap, 'faces differ')):
            if value < limit:
                raise cutout.Rejected(f'{label} {value:.2f}')
        if max(top[1][[0, -1]].max(), top[1][:, [0, -1]].max()) > .5:
            raise cutout.Rejected('larger than the texture')
        antennae = antenna_lines(top[1])
        middle = slice(int((-cutout.X_RANGE[0] - .008) * cutout.HALF_SPAN), int((-cutout.X_RANGE[0] + .008) * cutout.HALF_SPAN) + 1)
        column = np.nonzero(top[1][:, middle].mean(1) > .6)[0]
        end = column[0] + int(np.argmax(np.append(np.diff(column), 99) > 6))
        sheets = [np.dstack([cutout.bleed(rgb, a)[..., ::-1], a * 255]) for rgb, a in (top, bottom)]
        target.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(np.clip(np.vstack(sheets) + .5, 0, 255).astype(np.uint8)).save(target, quality=82, method=4, exact=True)
        inked = top[1] > .9
        lab = cv2.cvtColor((top[0] / 255).astype(np.float32), cv2.COLOR_BGR2LAB)[inked]
        chroma = np.hypot(lab[:, 1], lab[:, 2])
        a, b = (lab[:, i] @ chroma / chroma.sum() for i in (1, 2))
        return dict(row, antennae=antennae, tail=round(end / cutout.HALF_SPAN + cutout.Y_RANGE[0], 3),
                    hue=round(float(np.degrees(np.arctan2(b, a))) % 360), chroma=round(float(chroma.mean()), 1),
                    light=round(float(lab[:, 0].mean()), 1), contrast=round(min(contrast, contrast_below)))
    except (cutout.Rejected, OSError, ValueError) as error:
        return dict(row, rejected=str(error))


def cut_all():
    cv2.setNumThreads(1)
    rows = json.loads((CACHE / 'candidates.json').read_text())
    # Finished specimens are reused; delete cut.json after changing cutout.py.
    known = CACHE / 'cut.json'
    done = json.loads(known.read_text()) if known.exists() else []
    finished = {r['id'] for r in done}
    rows = [r for r in rows if r['id'] not in finished]
    with Pool() as pool:
        for count, result in enumerate(pool.imap_unordered(cut, rows, chunksize=2), 1):
            done.append(result)
            if count % 50 == 0:
                print(count, '/', len(rows), flush=True)
    done.sort(key=lambda r: r['name'])
    known.write_text(json.dumps(done, indent=1))
    print(sum('rejected' not in r for r in done), 'usable;', collections.Counter(re.sub(r'[\d. (,)]+', ' ', r['rejected']).strip() for r in done if 'rejected' in r))


def install():
    chosen = (Path(__file__).parent / 'selected.txt').read_text().split()
    rows = {r['id']: r for r in json.loads((CACHE / 'cut.json').read_text())}
    if ASSETS.exists():
        shutil.rmtree(ASSETS)
    ASSETS.mkdir(parents=True)
    for key in chosen:
        shutil.copy(CACHE / 'cut' / f'{key}.webp', ASSETS / f'{key}.webp')
    keep = ('id', 'name', 'sex', 'record', 'antennae', 'tail', 'hue', 'chroma', 'light')
    data = dict(halfSpan=cutout.HALF_SPAN, xRange=cutout.X_RANGE, yRange=cutout.Y_RANGE, body=BODY, pivot=PIVOT,
                specimens=[{k: rows[key][k] for k in keep} for key in chosen])
    (ASSETS.parents[1] / 'specimens.json').write_text(json.dumps(data, indent=1, ensure_ascii=False) + '\n')
    print(len(chosen), 'installed,', round(sum(p.stat().st_size for p in ASSETS.iterdir()) / 1e6, 1), 'MB')


if __name__ == '__main__':
    {'list': list_specimens, 'cut': cut_all, 'install': install}[sys.argv[1]]()
