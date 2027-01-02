"""Add unused cut-outs from Git to the photo library, enhanced locally.

add-originals.py <frame index> [<frame index>...]

angles.json lists every cut-out taken from the source videos, but only the ones
an edit needed became final photographs. The others remain in the atlases at
REFERENCE. This copies the chosen tiles unchanged into quality-original/ and
encodes a moderately sharpened version (sharpen_cutout.py) for delivery (photo_encoding.py). Frames
added earlier are encoded again, so it also applies a changed enhancement.
Run measure-outlines.py and measure-strides.py afterwards. Requires NumPy, Pillow + avifenc.
"""
from concurrent.futures import ProcessPoolExecutor
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import json
import subprocess
import sys
from PIL import Image
from photo_encoding import AVIF, FALLBACK, encode_avif, encode_fallback
from sharpen_cutout import sharpen

ROOT = Path(__file__).resolve().parents[2]
PAGE = ROOT / 'pages/runway-walk'
ASSETS = PAGE / 'assets'
REFERENCE, ATLASES = 'c8d352ef', 'pages/runway-walk/media/angles/'
PROVIDER = 'sharpened'


def read(path):
    return json.loads(path.read_text())


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def tile(data, frame):
    """The untouched pixels of one cut-out, and where they come from."""
    path = ATLASES + data['atlases'][frame['atlas']]
    atlas = Image.open(BytesIO(subprocess.check_output(['git', 'show', f'{REFERENCE}:{path}'], cwd=ROOT))).convert('RGBA')
    width, height = data['tileWidth'], data['tileHeight']
    left, top = frame['tile'] % data['columns'] * width, frame['tile'] // data['columns'] * height
    return atlas.crop((left, top, left + width, top + height)), path


def deliver(image, index, show):
    """Enhance one photograph and encode it with the library's recipe."""
    final, avif, small = (ASSETS / f'quality/{index}.webp', ASSETS / f'quality-avif/{index}.avif',
                          ASSETS / f'quality-fallback/{index}.webp')
    shown = sharpen(image, (AVIF['width'], AVIF['height']), show, index)
    shown.save(final, 'WEBP', quality=AVIF['finalQuality'], method=AVIF['finalMethod'], exact=True)
    error = encode_avif(shown, avif)
    encode_fallback(shown, small)
    return final, avif, small, error


def main():
    wanted = sorted({int(value) for value in sys.argv[1:]})
    data = read(PAGE / 'angles.json')
    paths = {name: ASSETS / name / 'manifest.json' for name in ('quality', 'quality-avif', 'quality-fallback', 'quality-original')}
    final, avifs, fallbacks, before = (read(path) for path in paths.values())
    provenance = read(ASSETS / 'quality/provenance.json')
    refused = set(read(PAGE / 'quality-originals.json')['frames'])
    generated = {row['index'] for row in final['frames'] if row['provider'] != PROVIDER}
    if not wanted or (refused | generated) & set(wanted) or wanted[-1] >= len(data['frames']):
        raise SystemExit('Give frame indices without a generated photograph that are not listed in quality-originals.json')
    if avifs['recipe'] != AVIF or fallbacks['recipe'] != FALLBACK:
        raise SystemExit('Run encode-avif.py first; the library was encoded with other settings')
    for rows in (final['frames'], avifs['frames'], fallbacks['frames'], before['frames'], provenance):
        rows[:] = [row for row in rows if row['index'] not in wanted]
    tiles = [tile(data, data['frames'][index]) for index in wanted]
    with ProcessPoolExecutor(4) as pool:
        delivered = list(pool.map(deliver, [image for image, _ in tiles], wanted,
                                  [data['frames'][index]['source'] for index in wanted]))
    for index, (image, path), (webp, avif, small, error) in zip(wanted, tiles, delivered):
        frame = data['frames'][index]
        source = ASSETS / f'quality-original/{index}.webp'
        image.save(source, 'WEBP', lossless=True, exact=True)
        with Image.open(source) as saved:
            if saved.convert('RGBA').tobytes() != image.tobytes():
                raise ValueError(f'Original {index} changed while saving')
        before['frames'].append(dict(index=index, file=source.name, sha256=digest(source), originRef=REFERENCE,
                                     originPath=path, originTile=frame['tile'], bytes=source.stat().st_size))
        final['frames'].append(dict(index=index, file=webp.name, provider=PROVIDER,
                                    registration=dict(scale=1, dx=0, dy=0), sha256=digest(webp)))
        avifs['frames'].append(dict(index=index, file=avif.name, sha256=digest(avif), finalSha256=digest(webp),
                                    inputSha256=digest(source), inputReference=None, sourceWidth=image.width,
                                    sourceHeight=image.height, alphaMaxError=error, bytes=avif.stat().st_size))
        fallbacks['frames'].append(dict(index=index, file=small.name, sha256=digest(small), finalSha256=digest(webp),
                                        bytes=small.stat().st_size))
        provenance.append(dict(index=index, provider=PROVIDER, source=frame['source'], sourceFrame=frame['sourceFrame'],
                               originRef=REFERENCE, originPath=path, originTile=frame['tile']))
    for rows in (final['frames'], avifs['frames'], fallbacks['frames'], before['frames'], provenance):
        rows.sort(key=lambda row: row['index'])
    for manifest in (avifs, fallbacks, before):
        manifest['bytes'] = sum(row['bytes'] for row in manifest['frames'])
    for path, value in zip(paths.values(), (final, avifs, fallbacks, before)):
        write(path, value)
    write(ASSETS / 'quality/provenance.json', provenance)
    print(f'Added {len(wanted)} sharpened photographs; {len(final["frames"])} in the library')


if __name__ == '__main__':
    main()
