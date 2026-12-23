"""Measure where each final photograph really ends: shoe soles and hair top.

Pose landmarks sit at the ankle and toe joints, so shoes of different height and
angle can hover or sink while every landmark check passes. Points are stored in
the 512x768 tile after the photograph's own registration, before cut transforms.
"""
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import json
import math
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2] / 'pages/runway-walk'
LIBRARY = ROOT / 'assets/quality'
OPAQUE, MIN_ROW, MAX_TILT = 100, 3, 8
# Share of the figure that is a tall hat rather than a head. Matching the top of
# the hat to other people's hair would shrink the wearer.
TALL_HATS = {'prada-look-26': .073, 'prada-look-186': .073, 'prada-look-318': .039}


def extremes(mask, side):
    """Outline points that can become the lowest (or highest) within ±8° of tilt."""
    columns = np.where(mask.any(0))[0]
    rows = mask.shape[0] - 1 - mask[::-1, columns].argmax(0) if side > 0 else mask[:, columns].argmax(0)
    found = []
    for tilt in range(-MAX_TILT, MAX_TILT + 1):
        angle = math.radians(tilt)
        at = int((side * (columns * math.sin(angle) + rows * math.cos(angle))).argmax())
        point = (int(columns[at]), int(rows[at]))
        if point not in found:
            found.append(point)
    return found


def measure(row, look):
    with Image.open(LIBRARY / row['file']) as image:
        mask = np.asarray(image.convert('RGBA'))[:, :, 3] > OPAQUE
    unit, fit = 512 / mask.shape[1], row['registration']
    rows = np.where(mask.sum(1) >= MIN_ROW)[0]
    rows = rows[rows >= rows[0] + round(TALL_HATS.get(look, 0) * (rows[-1] - rows[0]))]
    mask[:rows[0]] = mask[rows[-1] + 1:] = False
    head = np.where(mask[rows[0]:rows[0] + max(1, (rows[-1] - rows[0]) // 10)])

    def place(x, y):
        return [round(float(v * unit * fit['scale'] + fit[d]), 1) for v, d in ((x, 'dx'), (y, 'dy'))]

    return row['index'], {
        'soles': [place(*p) for p in extremes(mask, 1)],
        'crown': [place(*p) for p in extremes(mask, -1)],
        'head': place(head[1].mean(), rows[0] + head[0].mean()),
    }


if __name__ == '__main__':
    manifest = json.loads((LIBRARY / 'manifest.json').read_text())
    frames = json.loads((ROOT / 'angles.json').read_text())['frames']
    looks = [frames[row['index']].get('look') for row in manifest['frames']]
    with ProcessPoolExecutor() as pool:
        photos = dict(pool.map(measure, manifest['frames'], looks, chunksize=16))
    output = {'version': 'photo-outlines-v1', 'assetVersion': manifest['assetVersion'], 'photos': photos}
    (ROOT / 'photo-outlines.json').write_text(json.dumps(output, separators=(',', ':')) + '\n')
    print(f'{len(photos)} photographs measured')
