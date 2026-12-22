"""Measure the moment of the stride in each front-view photograph.

reference-matches.json fits a mannequin whose feet separate about twice as far
as these walkers' feet do from the front, which shifts and stretches the phase.
Here the walkers are compared with each other: every clip advances at one steady
cadence through a leg motion shared by all clips, with its own amplitude.
Phases keep the mannequin's origin, so they compare with the artwork's clock.
"""
from collections import defaultdict
from pathlib import Path
import json
import numpy as np

ROOT = Path(__file__).resolve().parents[2] / 'pages/runway-walk'
MAX_YAW, MAX_GAP, MIN_FRAMES, SHAPE_FRAMES = 12, 4, 5, 14
FPS, HARMONICS, CADENCE, CADENCE_SPREAD, MAX_ERROR = 25, 3, .95, .08, .05
CADENCES, OFFSETS = np.arange(.80, 1.13, .01), np.arange(0, 1, .01)


def read(name):
    return json.loads((ROOT / name).read_text())


def legs(points):
    """Left minus right height of ankle, shoe and knee, in leg lengths."""
    p = np.array(points)[:, :2] * (512, 768)
    leg = np.mean([np.hypot(*(p[hip] - p[ankle])) for hip, ankle in ((23, 27), (24, 28))])
    return np.array([p[27, 1] - p[28, 1], (p[29, 1] + p[31, 1] - p[30, 1] - p[32, 1]) / 2, p[25, 1] - p[26, 1]]) / leg


def waves(phase):
    angle = 2 * np.pi * np.outer(phase, np.arange(1, HARMONICS + 1))
    return np.hstack([np.cos(angle), np.sin(angle)])


def fit(seconds, signal, shape):
    best = None
    for cadence in CADENCES:
        # A short run cannot reveal its own cadence, so lean on the usual one.
        prior = ((cadence - CADENCE) / CADENCE_SPREAD) ** 2 * .004 / max(.3, seconds[-1] * CADENCE)
        for offset in OFFSETS:
            model = waves(cadence * seconds + offset) @ shape
            size = max(.15, (model * signal).sum() / max(1e-9, (model * model).sum()))
            miss = np.abs(signal - size * model) / size
            error = np.where(miss < .25, miss ** 2, .25 * (2 * miss - .25)).mean() + prior
            if best is None or error < best[0]:
                best = error, cadence, offset, size
    return best


def main():
    data, poses = read('angles.json'), read('debug-poses.json')['frames']
    frames, labels = data['frames'], [f['phase'] for f in read('reference-matches.json')['frames']]
    library = {row['index'] for row in read('assets/quality/manifest.json')['frames']}
    clips = defaultdict(list)
    for index, frame in enumerate(frames):
        if abs(frame['yaw']) <= MAX_YAW:
            clips[frame['clip']].append(index)
    runs = []
    for indices in clips.values():
        indices = np.array(sorted(indices, key=lambda i: frames[i]['sourceFrame']))
        at = np.array([frames[i]['sourceFrame'] for i in indices])
        for run in np.split(np.arange(len(at)), np.where(np.diff(at) > MAX_GAP)[0] + 1):
            if len(run) >= MIN_FRAMES:
                runs.append((indices[run], (at[run] - at[run[0]]) / FPS, np.array([legs(poses[i]['points']) for i in indices[run]])))
    phases = [np.array([labels[i] for i in run[0]]) for run in runs]
    sizes, errors = [np.abs(run[2]).max() for run in runs], []
    for _ in range(5):
        rows = [(waves(p) * min(1, s) ** .5, run[2] / s * min(1, s) ** .5) for run, p, s in zip(runs, phases, sizes) if len(run[0]) >= SHAPE_FRAMES]
        ridge = np.eye(2 * HARMONICS) * .5
        shape = np.linalg.lstsq(np.vstack([r[0] for r in rows] + [ridge]), np.vstack([r[1] for r in rows] + [np.zeros((2 * HARMONICS, 3))]), rcond=None)[0]
        fits = [fit(seconds, signal, shape) for _, seconds, signal in runs]
        errors, sizes = [f[0] for f in fits], [f[3] for f in fits]
        phases = [(f[1] * run[1] + f[2]) % 1 for f, run in zip(fits, runs)]
    trusted = [k for k, error in enumerate(errors) if error <= MAX_ERROR]
    drift = np.concatenate([phases[k] - np.array([labels[i] for i in runs[k][0]]) for k in trusted])
    origin = np.angle(np.exp(2j * np.pi * drift).mean()) / (2 * np.pi)
    photos = {}
    for k in trusted:
        for index, phase in zip(runs[k][0], phases[k]):
            if int(index) in library:
                photos[int(index)] = round(float((phase - origin) % 1), 4)
    output = {'version': 'shared-leg-motion-v1', 'assetVersion': data['assetVersion'], 'maxYaw': MAX_YAW, 'photos': dict(sorted(photos.items()))}
    (ROOT / 'photo-strides.json').write_text(json.dumps(output, separators=(',', ':')) + '\n')
    for k in range(len(runs)):
        if k not in trusted:
            print('left out, legs too unclear:', frames[runs[k][0][0]]['clip'], len(runs[k][0]), 'frames', round(errors[k], 3))
    print(f'{len(photos)} photographs in {len(trusted)} runs, origin moved {origin:+.3f}')


if __name__ == '__main__':
    main()
