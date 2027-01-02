"""Build the delivered AVIF photographs and the small WebP fallback.

Both come from the input recorded for each photograph in quality-avif/manifest.json
(a high-resolution file in Git, or the untouched cut-out of a sharpened one), so
encoding again never compresses an already compressed photograph. The final WebP
photographs in quality/ are only read. All files are staged and validated before
installation. Requires Pillow + avifenc, and NumPy for the sharpened photographs.
"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import argparse
import json
import shutil
import subprocess
from PIL import Image
from photo_encoding import AVIF, FALLBACK, encode_avif, encode_fallback

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / 'pages/runway-walk/assets'
FINAL, DEST, SMALL = ASSETS / 'quality', ASSETS / 'quality-avif', ASSETS / 'quality-fallback'


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def read_json(path):
    return json.loads(path.read_text())


def write_json(path, value):
    pending = path.with_suffix('.pending')
    pending.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')
    pending.replace(path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--source-ref', help='Git ref to read new high-resolution photographs from')
    parser.add_argument('--cleanup-ref', help='Git ref containing the cleaned photographs')
    args = parser.parse_args()
    final = read_json(FINAL / 'manifest.json')
    previous = read_json(DEST / 'manifest.json')
    recorded = {r['index']: r for r in previous['frames']}
    provenance = read_json(FINAL / 'provenance.json')
    cleaned = {r['index'] for r in provenance if r.get('cleanup')}
    shows = {r['index']: r['source'] for r in provenance if r['provider'] == 'sharpened'}
    for reference in {args.source_ref, args.cleanup_ref} - {None}:
        referenced = json.loads(subprocess.check_output(
            ['git', 'show', f'{reference}:pages/runway-walk/assets/quality/manifest.json'], cwd=ROOT))
        if referenced['assetVersion'] != final['assetVersion']:
            raise ValueError('Git input belongs to a different photograph library')
    if args.source_ref and cleaned and not args.cleanup_ref:
        raise ValueError('Give --cleanup-ref too, or the source ref would restore previously removed objects')
    cache = ROOT / '.cache/runway-walk/delivery'
    cache.mkdir(parents=True, exist_ok=True)
    recipe = dict(avif=AVIF, fallback=FALLBACK)

    def source(row):
        """The best pixels available for a photograph, and where they come from."""
        index, old = row['index'], recorded.get(row['index'], {})
        if index in shows:
            path, reference = ASSETS / f'quality-original/{index}.webp', None
            data = path.read_bytes()
        else:
            override = args.cleanup_ref if index in cleaned else args.source_ref
            reference = override or old.get('inputReference')
            data = (subprocess.check_output(['git', 'show', f"{reference}:pages/runway-walk/assets/quality/{row['file']}"], cwd=ROOT)
                    if reference else (FINAL / row['file']).read_bytes())
            if override:
                old = {}
        found = sha256(data).hexdigest()
        if old and old['inputSha256'] != found:
            raise ValueError(f'Recorded input of photograph {index} changed')
        return data, found, reference

    def encode(row):
        index = row['index']
        if digest(FINAL / row['file']) != row['sha256']:
            raise ValueError(f'Unexpected final photo {index}')
        data, input_sha, reference = source(row)
        avif, small, receipt = cache / f'{index}.avif', cache / f'{index}.webp', cache / f'{index}.json'
        old = read_json(receipt) if receipt.exists() else {}
        if (old.get('recipe') == recipe and old['row']['inputSha256'] == input_sha and old['row']['finalSha256'] == row['sha256']
                and avif.exists() and small.exists()
                and digest(avif) == old['row']['sha256'] and digest(small) == old['small']['sha256']):
            return old
        with Image.open(BytesIO(data)) as image:
            width, height = image.size
            if index in shows:
                from sharpen_cutout import sharpen
                shown = sharpen(image.convert('RGBA'), (AVIF['width'], AVIF['height']), shows[index], index)
            else:
                if width < AVIF['width'] or height < AVIF['height']:
                    raise ValueError('Do not enlarge a low-resolution source')
                shown = image.convert('RGBA')
        error = encode_avif(shown, avif)
        encode_fallback(shown, small)
        saved = dict(recipe=recipe,
                     row=dict(index=index, file=avif.name, sha256=digest(avif), finalSha256=row['sha256'],
                              inputSha256=input_sha, inputReference=reference, sourceWidth=width, sourceHeight=height,
                              alphaMaxError=error, bytes=avif.stat().st_size),
                     small=dict(index=index, file=small.name, sha256=digest(small), finalSha256=row['sha256'],
                                bytes=small.stat().st_size))
        write_json(receipt, saved)
        return saved

    results = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        for done, result in enumerate(pool.map(encode, final['frames']), 1):
            results.append(result)
            if done % 250 == 0:
                print(f'{done}/{len(final["frames"])} validated', flush=True)
    # Keep staged copies for safe resume if installation is interrupted.
    for folder, key, settings in ((DEST, 'row', AVIF), (SMALL, 'small', FALLBACK)):
        folder.mkdir(exist_ok=True)
        rows = [result[key] for result in results]
        for row in rows:
            pending = (folder / row['file']).with_suffix('.pending')
            shutil.copyfile(cache / row['file'], pending)
            pending.replace(folder / row['file'])
        total = sum(row['bytes'] for row in rows)
        write_json(folder / 'manifest.json', dict(assetVersion=final['assetVersion'], recipe=settings, bytes=total, frames=rows))
        print(f"{folder.name}: {settings['width']}x{settings['height']}, {total:,} bytes", flush=True)


if __name__ == '__main__':
    main()
