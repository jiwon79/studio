"""Moderate, local enhancement of an original cut-out: no generated detail.

The generated photographs carry 2.5-3.5x the fine detail of their originals and
are a little brighter. This goes part of the way with filters only, so faces and
clothes keep the shapes that were filmed. Requires NumPy and Pillow.
"""
import numpy as np
from PIL import Image, ImageDraw

LUMA = np.array([.299, .587, .114])
# Gain of the detail finer than 1, 2 and 4 pixels at delivery size, the noise
# left alone in the finest one, and the most any pixel may change.
DETAIL, NOISE, MOST = (2.6, .9, .3), .8, 22
# Median change of the red, green and blue means between the originals and the
# generated photographs of the same show; STRENGTH of it is applied.
TONE = {'dries24': (1.102, 1.107, 1.082), 'hermes23': (1.15, 1.109, 1.085), 'hermes24': (1.089, 1.04, 1.026),
        'hermes25': (1.215, 1.14, 1.078), 'pradass14': (1.191, 1.186, 1.272)}
STRENGTH, MIDDLE = .6, .42
# Pieces of the show that extraction kept beside a shoulder, arm or shoe, in 512x768 tile coordinates.
LEFTOVERS = {
    2202: [[(187.5, 276), (190.5, 273.5), (195.5, 273.5), (198.3, 276), (199, 285), (200.5, 300), (202.5, 313), (191.5, 314.5), (187, 309),
            (183.5, 302), (182, 293), (184.5, 283)]],
    2203: [[(186, 277), (189, 274.5), (194.5, 274.5), (197.5, 277), (198.5, 283), (200, 295), (202, 306), (202, 314.5), (189.5, 314.5),
            (185, 307), (182, 300), (181.5, 290), (184, 281)],
           [(329.8, 399), (345, 399), (345, 421), (329.8, 421)]],
    2204: [[(323.5, 354), (326, 351), (329, 354), (334, 372), (336, 384), (341, 392), (347, 401), (347.5, 425), (349, 433),
            (352, 440), (351, 452), (324, 452), (324.3, 432), (323.5, 410), (323.5, 380)]],
    3416: [[(271, 139), (277, 139), (277, 164), (273, 160), (270.3, 157), (270, 145)]],
    3417: [[(270, 146), (300, 146), (300, 174.5), (292, 172.3), (285, 171), (277, 168.5), (272, 162.5)],
           [(262, 650), (285, 650), (285, 676), (266, 676), (265.5, 668), (262, 659)]],
    3418: [[(255.5, 150), (286, 150), (286, 175), (276, 171.8), (268, 169), (262, 164), (255.5, 158.5)],
           [(264, 688), (270, 688), (270, 704), (261, 704), (261, 700), (263, 696)]],
    4183: [[(287.5, 138), (340, 138), (340, 186), (326, 186), (324, 181), (316, 173), (306, 166.5), (301, 164),
            (292, 160.5), (283.5, 151), (285.5, 147)],
           [(341, 361), (350, 361), (350, 380), (339.5, 380), (341.5, 372), (342.5, 366)]],
    4184: [[(291, 124), (345, 124), (345, 196), (332, 194), (326, 187), (322, 180), (316, 174), (307, 167),
            (293, 161), (284.5, 149.5), (286.8, 141), (288, 132)]],
}


def blur(plane, sigma):
    reach = max(1, int(np.ceil(3 * sigma)))
    kernel = np.exp(-np.arange(-reach, reach + 1) ** 2 / (2 * sigma * sigma))
    for _ in range(2):
        padded = np.pad(plane, ((reach, reach), (0, 0)), 'edge')
        plane = sum(k * padded[i:i + plane.shape[0]] for i, k in enumerate(kernel / kernel.sum())).T
    return plane


def channels(work, rgb):
    return np.stack([work(rgb[..., c]) for c in range(3)], -1)


def extend(rgb, known):
    """Carry the colours of the known area outwards, so no filter sees the background."""
    result, weight, known = rgb.copy(), known.astype(float), known.copy()
    inside = rgb * weight[..., None]
    for sigma in (1.5, 4, 12, 40):
        spread = blur(weight, sigma)
        reached = ~known & (spread > 1e-3)
        if reached.any():
            result[reached] = (channels(lambda p: blur(p, sigma), inside) / np.maximum(spread, 1e-6)[..., None])[reached]
            known |= reached
    return result


def shrink(mask, pixels):
    for _ in range(pixels):
        p = np.pad(mask, 1)
        mask = p[1:-1, 1:-1] & p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
    return mask


def without_leftovers(alpha, index):
    height, width = alpha.shape
    mask = Image.new('L', (width * 4, height * 4))
    for polygon in LEFTOVERS.get(index, []):
        ImageDraw.Draw(mask).polygon([(x * 4, y * 4) for x, y in polygon], fill=255)
    return alpha * (1 - np.asarray(mask.resize((width, height), Image.Resampling.BOX), float) / 255)


def without_fringe(rgb, solid):
    """The outline still carries the show's light: take its colour from just inside."""
    inner = shrink(solid, 3)
    inside, weight = extend(rgb, inner), blur(inner.astype(float), 1.2).clip(0, 1)[..., None]
    light, wanted = (rgb @ LUMA)[..., None], (inside @ LUMA)[..., None]
    colour = weight * (rgb - light) + (1 - weight) * (inside - wanted)
    return light - (1 - weight) * .7 * np.maximum(light - wanted, 0) + colour


def denoise(plane, reach=2, distance=1.2, difference=5):
    """Bilateral filter: evens out compression noise but keeps edges."""
    padded, total, weights = np.pad(plane, reach, 'edge'), 0, 0
    for y in range(-reach, reach + 1):
        for x in range(-reach, reach + 1):
            near = padded[reach + y:reach + y + plane.shape[0], reach + x:reach + x + plane.shape[1]]
            weight = np.exp(-(x * x + y * y) / (2 * distance ** 2) - (near - plane) ** 2 / (2 * difference ** 2))
            total, weights = total + weight * near, weights + weight
    return total / weights


def sharpen(image, size, show, index):
    """The enhanced photograph at delivery size, in the original's exact framing."""
    def enlarge(plane):
        return np.asarray(Image.fromarray(plane.astype('float32')).resize(size, Image.Resampling.BICUBIC), float)

    pixels = np.asarray(image.convert('RGBA'), float)
    alpha = without_leftovers(pixels[..., 3] / 255, index)
    solid = alpha > .97
    rgb = without_fringe(extend(pixels[..., :3], solid), solid)
    light = rgb @ LUMA
    colour = channels(lambda p: enlarge(blur(p, .8)), rgb - light[..., None])
    steps = [enlarge(denoise(light))]
    steps += [blur(steps[0], sigma) for sigma in (1, 2, 4)]
    fine, medium, coarse = (a - b for a, b in zip(steps, steps[1:]))
    change = DETAIL[0] * np.sign(fine) * np.maximum(np.abs(fine) - NOISE, 0) + DETAIL[1] * medium + DETAIL[2] * coarse
    value = ((steps[0] + MOST * np.tanh(change / MOST))[..., None] + colour).clip(0, 255) / 255
    target = 1 + (np.array(TONE[show]) - 1) * STRENGTH
    gain = target * (1 - MIDDLE) / (1 - target * MIDDLE)
    value = gain * value / (1 + (gain - 1) * value)
    outline = ((enlarge(alpha) - .5) * 1.25 + .5).clip(0, 1)
    return Image.fromarray(np.dstack([value * 255, outline * 255]).round().astype('uint8'), 'RGBA')
