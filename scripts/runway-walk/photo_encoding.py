"""Encode one final photograph for delivery. Requires Pillow + avifenc.

Lossless transparency used to take about half of every AVIF. Lossy alpha at
quality 80 follows the cut-out's edge more closely than the rounded lossless
alpha it replaces, in far fewer bytes.
"""
from pathlib import Path
import subprocess
import tempfile
from PIL import Image, ImageChops

AVIF = dict(format='avif', colorQuality=50, alphaQuality=80, speed=3, subsampling='444',
            width=640, height=960, resample='lanczos', finalQuality=80, finalMethod=4)
# Only browsers without an AVIF decoder download these.
FALLBACK = dict(format='webp', quality=60, alphaQuality=60, method=6, width=320, height=480, resample='lanczos')
ALPHA_MAX_ERROR = 32


def fit(image, recipe):
    """The renderer already uses a canonical 2:3 portrait rectangle."""
    size = (recipe['width'], recipe['height'])
    image = image.convert('RGBA')
    return image if image.size == size else image.resize(size, Image.Resampling.LANCZOS)


def encode_avif(image, path):
    """Write the AVIF and return its largest alpha error."""
    shown = fit(image, AVIF)
    with tempfile.TemporaryDirectory() as directory:
        png = Path(directory) / 'input.png'
        shown.save(png)
        subprocess.run(['avifenc', '-s', str(AVIF['speed']), '-j', '1', '--qcolor', str(AVIF['colorQuality']),
                        '--qalpha', str(AVIF['alphaQuality']), '-y', AVIF['subsampling'], '--cicp', '1/13/6',
                        str(png), str(path)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    with Image.open(path) as result:
        if result.size != shown.size:
            raise ValueError(f'{path.name}: dimensions do not match the delivery')
        error = ImageChops.difference(shown.getchannel('A'), result.convert('RGBA').getchannel('A')).getextrema()[1]
    if error > ALPHA_MAX_ERROR:
        raise ValueError(f'{path.name}: alpha error {error} exceeds {ALPHA_MAX_ERROR}')
    return error


def encode_fallback(image, path):
    shown = fit(image, FALLBACK)
    shown.save(path, 'WEBP', quality=FALLBACK['quality'], alpha_quality=FALLBACK['alphaQuality'], method=FALLBACK['method'])
    with Image.open(path) as result:
        if result.size != shown.size or result.mode != 'RGBA':
            raise ValueError(f'{path.name}: fallback does not match the delivery')
