"""Cut a pinned butterfly out of its museum photograph and register it.

Coordinates after registration: the body axis is x = 0, the wing tips reach
x = +-1, and y = 0 is the front of the head with +y toward the abdomen.
"""
import cv2
import numpy as np

HALF_SPAN = 560            # pixels per unit in the finished texture
X_RANGE = (-1.06, 1.06)
Y_RANGE = (-0.76, 1.32)
WIDTH = round((X_RANGE[1] - X_RANGE[0]) * HALF_SPAN)
HEIGHT = round((Y_RANGE[1] - Y_RANGE[0]) * HALF_SPAN)


class Rejected(Exception):
    """The photograph cannot be separated or registered reliably."""


def _background(image, keep):
    """Fit the slowly varying paper colour with a quadratic per channel."""
    h, w = keep.shape
    ys, xs = np.mgrid[0:h:8, 0:w:8]
    sample = keep[::8, ::8]
    basis = lambda x, y: np.stack([np.ones_like(x), x, y, x * x, x * y, y * y], -1)
    nx, ny = xs / w - .5, ys / h - .5
    coefficients, *_ = np.linalg.lstsq(basis(nx[sample], ny[sample]), image[::8, ::8][sample], rcond=None)
    low = basis(nx, ny) @ coefficients
    return cv2.resize(low.astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC)


def matte(path):
    image = cv2.imread(str(path)).astype(np.float32)
    h, w = image.shape[:2]
    paper = np.median(np.concatenate([image[:, :12].reshape(-1, 3), image[:, -12:].reshape(-1, 3)]), 0)
    distance = np.abs(image - paper).max(-1)
    for _ in range(3):
        rough = cv2.dilate((distance > 18).astype(np.uint8), np.ones((25, 25), np.uint8)) > 0
        if (~rough).mean() < .08:
            raise Rejected('no visible paper')
        paper = _background(image, ~rough)
        distance = np.abs(image - paper).max(-1)
    solid = (distance > 26).astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(solid, connectivity=8)
    main = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    x, y, bw, bh, area = stats[main]
    if x < 3 or y < 3 or x + bw > w - 3 or y + bh > h - 3:
        raise Rejected('touches the frame')
    body = (labels == main).astype(np.uint8)
    # Paper enclosed beside the abdomen must stay open, while pale scales
    # inside a wing must not become holes.
    middle = np.nonzero(body)[1].mean()
    _, hole_labels, hole_stats, centres = cv2.connectedComponentsWithStats(1 - body, connectivity=4)
    for index in range(1, len(hole_stats)):
        hx, hy, hw, hh, size = hole_stats[index]
        if index == hole_labels[0, 0]:
            continue
        window = np.s_[hy:hy + hh, hx:hx + hw]
        inside = hole_labels[window] == index
        beside_body = abs(centres[index][0] - middle) < bw * .13
        if size < 60 or not beside_body or np.median(distance[window][inside]) > 7:
            body[window][inside] = 1
    near = cv2.dilate(body, np.ones((5, 5), np.uint8))
    core = cv2.erode(body, np.ones((5, 5), np.uint8))
    alpha = np.clip((distance - 12) / 34, 0, 1) * near
    alpha = np.where(core > 0, 1, alpha)
    # Contrast along the outline tells how trustworthy a pale wing's edge is.
    ring = (cv2.dilate(body, np.ones((3, 3), np.uint8)) - cv2.erode(body, np.ones((9, 9), np.uint8))) > 0
    contrast = float(np.percentile(distance[ring], 30))
    edge = np.clip(alpha, .08, 1)[..., None]
    colour = np.clip((image - (1 - alpha[..., None]) * paper) / edge, 0, 255)
    return colour, alpha.astype(np.float32), contrast


def without_antennae(alpha, span):
    size = max(5, int(span * .022)) | 1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))
    return cv2.morphologyEx((alpha > .5).astype(np.uint8), cv2.MORPH_OPEN, kernel)


def body_axis(alpha):
    """Rotation and centre line that best map one wing pair onto the other."""
    scale = 400 / alpha.shape[1]
    small = cv2.resize(alpha, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    h, w = small.shape
    ys, xs = np.nonzero(small > .5)
    cx0, cy = xs.mean(), ys.mean()
    best = (-1, 0, cx0)

    def score(angle, cx):
        m = cv2.getRotationMatrix2D((cx, cy), angle, 1)
        m[0, 2] += w / 2 - cx
        turned = cv2.warpAffine(small, m, (w, h))
        flipped = turned[:, ::-1]
        # An even width puts the mirror line between two pixels.
        return np.minimum(turned, flipped).sum() / np.maximum(turned, flipped).sum()

    for step_a, step_x, reach in ((2, 3, 5), (.5, 1, 4), (.15, .25, 4)):
        _, a0, x0 = best
        for i in range(-reach, reach + 1):
            for j in range(-reach, reach + 1):
                a, c = a0 + i * step_a, x0 + j * step_x
                s = score(a, c)
                if s > best[0]:
                    best = (s, a, c)
    symmetry, angle, cx = best
    return symmetry, angle, cx / scale, cy / scale


def _affine(angle, cx, cy, scale, tx, ty):
    m = cv2.getRotationMatrix2D((float(cx), float(cy)), angle, scale)
    m[0, 2] += tx - cx
    m[1, 2] += ty - cy
    return m


def register(alpha):
    """Return the 2x3 matrix from photograph pixels to texture pixels."""
    symmetry, angle, cx, cy = body_axis(alpha)
    if symmetry < .80:
        raise Rejected(f'asymmetric {symmetry:.2f}')
    h, w = alpha.shape
    upright = cv2.warpAffine(alpha, _affine(angle, cx, cy, 1, w / 2, h / 2), (w, h))
    wings = without_antennae(upright, w)
    xs = np.nonzero(wings.any(0))[0]
    half = min(w / 2 - xs[0], xs[-1] - w / 2) * .5 + max(w / 2 - xs[0], xs[-1] - w / 2) * .5
    band = upright[:, int(w / 2 - half * .012):int(w / 2 + half * .012) + 1].mean(1) > .6
    column = np.nonzero(band)[0]
    if not len(column):
        raise Rejected('no body on the axis')
    head = column[0]
    scale = HALF_SPAN / half
    return _affine(angle, cx, cy, scale, -X_RANGE[0] * HALF_SPAN,
                   -Y_RANGE[0] * HALF_SPAN - (head - h / 2) * scale), symmetry


def warp(colour, alpha, matrix):
    pre = np.dstack([colour * alpha[..., None], alpha * 255]).astype(np.float32)
    out = cv2.warpAffine(pre, matrix, (WIDTH, HEIGHT), flags=cv2.INTER_AREA if matrix[0, 0] < .7 else cv2.INTER_LINEAR)
    a = np.clip(out[..., 3] / 255, 0, 1)
    rgb = out[..., :3] / np.maximum(a, 1e-3)[..., None]
    return np.clip(rgb, 0, 255), a


def align_underside(top, bottom):
    """Refine the mirrored underside so both faces share one outline."""
    size = (WIDTH // 4, HEIGHT // 4)
    a, b = (cv2.GaussianBlur(cv2.resize(m, size, interpolation=cv2.INTER_AREA), (0, 0), 2) for m in (top, bottom))
    m = np.eye(2, 3, dtype=np.float32)
    try:
        _, m = cv2.findTransformECC(a, b, m, cv2.MOTION_AFFINE, (3, 80, 1e-5), None, 3)
    except cv2.error as error:
        raise Rejected('underside does not align') from error
    m[:, 2] *= 4
    return cv2.invertAffineTransform(m)


def bleed(rgb, alpha):
    """Extend edge colours outward so mipmaps never pick up the paper."""
    weight = (alpha > .85).astype(np.float32)
    colour, w = rgb * weight[..., None], weight
    result = rgb.copy()
    filled = alpha > .85
    for sigma in (1.5, 4, 12, 40):
        c, k = cv2.GaussianBlur(colour, (0, 0), sigma), cv2.GaussianBlur(w, (0, 0), sigma)
        take = ~filled & (k > .02)
        result[take] = c[take] / k[take][:, None]
        filled |= take
    return np.where((alpha > .85)[..., None], rgb, result)
