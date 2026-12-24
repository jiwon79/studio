"""Add unused cut-outs from Git to the photo library, enhanced locally.

add-originals.py <frame index> [<frame index>...]

angles.json lists every cut-out taken from the source videos, but only the ones
an edit needed became final photographs. The others remain in the atlases at
REFERENCE. This copies the chosen tiles unchanged into quality-original/ and
encodes a moderately sharpened version (sharpen_cutout.py) for delivery. Frames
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
import tempfile
from PIL import Image, ImageChops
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


def deliver(image, index, show, recipe):
    """Enhance one photograph and encode it with the library's recipe."""
    size, step = (recipe['width'], recipe['height']), recipe['alphaStep']
    webp, avif = ASSETS / f'quality/{index}.webp', ASSETS / f'quality-avif/{index}.avif'
    shown = sharpen(image, size, show, index)
    alpha = shown.getchannel('A')
    shown.save(webp, 'WEBP', quality=recipe['fallbackQuality'], method=recipe['fallbackMethod'], exact=True)
    shown.putalpha(alpha.point([min(255, round(a / step) * step) for a in range(256)]))
    with tempfile.TemporaryDirectory() as directory:
        png = Path(directory) / 'input.png'
        shown.save(png)
        subprocess.run(['avifenc', '-s', str(recipe['speed']), '-j', '1', '--qcolor', str(recipe['colorQuality']),
                        '--qalpha', str(recipe['alphaQuality']), '-y', recipe['subsampling'], '--cicp', '1/13/6',
                        str(png), str(avif)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    with Image.open(avif) as result:
        error = ImageChops.difference(alpha, result.convert('RGBA').getchannel('A')).getextrema()[1]
        if result.size != size or error > step // 2:
            raise ValueError(f'AVIF {index} does not match the photograph')
    return webp, avif, error


def main():
    wanted = sorted({int(value) for value in sys.argv[1:]})
    data = read(PAGE / 'angles.json')
    paths = {name: ASSETS / name / 'manifest.json' for name in ('quality', 'quality-avif', 'quality-original')}
    final, small, before = (read(path) for path in paths.values())
    provenance = read(ASSETS / 'quality/provenance.json')
    refused = set(read(PAGE / 'quality-originals.json')['frames'])
    generated = {row['index'] for row in final['frames'] if row['provider'] != PROVIDER}
    if not wanted or (refused | generated) & set(wanted) or wanted[-1] >= len(data['frames']):
        raise SystemExit('Give frame indices without a generated photograph that are not listed in quality-originals.json')
    recipe = small['recipe']
    for rows in (final['frames'], small['frames'], before['frames'], provenance):
        rows[:] = [row for row in rows if row['index'] not in wanted]
    tiles = [tile(data, data['frames'][index]) for index in wanted]
    with ProcessPoolExecutor(4) as pool:
        delivered = list(pool.map(deliver, [image for image, _ in tiles], wanted,
                                  [data['frames'][index]['source'] for index in wanted], [recipe] * len(wanted)))
    for index, (image, path), (webp, avif, error) in zip(wanted, tiles, delivered):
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
        small['frames'].append(dict(index=index, file=avif.name, sha256=digest(avif), fallbackSha256=digest(webp),
                                    inputSha256=digest(source), inputReference=None, sourceWidth=image.width,
                                    sourceHeight=image.height, width=recipe['width'], height=recipe['height'],
                                    alphaMaxError=error, bytes=avif.stat().st_size, recipe=recipe))
        provenance.append(dict(index=index, provider=PROVIDER, source=frame['source'], sourceFrame=frame['sourceFrame'],
                               originRef=REFERENCE, originPath=path, originTile=frame['tile']))
    for rows in (final['frames'], small['frames'], before['frames'], provenance):
        rows.sort(key=lambda row: row['index'])
    before['bytes'] = sum(row['bytes'] for row in before['frames'])
    small['bytes'] = sum(row['bytes'] for row in small['frames'])
    small['fallbackBytes'] = sum((ASSETS / 'quality' / row['file']).stat().st_size for row in final['frames'])
    final['deliveryResize'].update(webpBytes=small['fallbackBytes'], avifBytes=small['bytes'])
    for path, value in zip(paths.values(), (final, small, before)):
        write(path, value)
    write(ASSETS / 'quality/provenance.json', provenance)
    print(f'Added {len(wanted)} sharpened photographs; {len(final["frames"])} in the library')


if __name__ == '__main__':
    main()
