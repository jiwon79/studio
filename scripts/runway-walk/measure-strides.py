"""Measure the moment of the stride in each photograph up to 35 degrees off the front.

reference-matches.json fits a mannequin whose feet separate about twice as far
as these walkers' feet do from the front, which shifts and stretches the phase.
Here the walkers are compared with each other: every clip advances at one steady
cadence through a leg motion shared by all clips, with its own amplitude.
Phases keep the mannequin's origin, so they compare with the artwork's clock.

From the front only heights show the stride. Beyond it the feet also separate
sideways, so a second pass fits a leg motion that changes with the viewing angle
and continues from the front phases: every view then shares one clock.
"""
from collections import defaultdict
from pathlib import Path
import json
import numpy as np

ROOT = Path(__file__).resolve().parents[2] / 'pages/runway-walk'
MAX_YAW, MAX_GAP, MIN_FRAMES, SHAPE_FRAMES = 12, 4, 5, 14
FPS, HARMONICS, CADENCE, CADENCE_SPREAD, MAX_ERROR = 25, 3, .95, .08, .05
CADENCES, OFFSETS = np.arange(.80, 1.13, .01), np.arange(0, 1, .01)
CYCLE_TICKS = 100 / 3
# Photographs a little outside the reviewed range steady the shared motion at its edge.
TURNED_YAW, FIT_YAW, YAW_BANDS = 35, 45, np.arange(-45, 46, 10)
TURNED_ERROR, ANCHOR = .03, .004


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


def split_runs(frames, max_yaw):
    """Unbroken stretches of one walker: photograph numbers and their seconds."""
    clips, runs = defaultdict(list), []
    for index, frame in enumerate(frames):
        if abs(frame['yaw']) <= max_yaw:
            clips[frame['clip']].append(index)
    for indices in clips.values():
        indices = np.array(sorted(indices, key=lambda i: frames[i]['sourceFrame']))
        at = np.array([frames[i]['sourceFrame'] for i in indices])
        for run in np.split(np.arange(len(at)), np.where(np.diff(at) > MAX_GAP)[0] + 1):
            if len(run) >= MIN_FRAMES:
                runs.append((indices[run], (at[run] - at[run[0]]) / FPS))
    return runs


def signed(phase):
    return (phase + .5) % 1 - .5


def front_strides(frames, poses, labels):
    runs = [(indices, seconds, np.array([legs(poses[i]['points']) for i in indices])) for indices, seconds in split_runs(frames, MAX_YAW)]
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
    for k in range(len(runs)):
        if k not in trusted:
            print('left out, legs too unclear:', frames[runs[k][0][0]]['clip'], len(runs[k][0]), 'frames', round(errors[k], 3))
    print(f'front: {len(trusted)} runs, origin moved {origin:+.3f}')
    return {int(index): float((phase - origin) % 1) for k in trusted for index, phase in zip(runs[k][0], phases[k])}


def turned_legs(points):
    """Left minus right position of ankle, shoe and knee, in leg lengths."""
    p = np.array(points)[:, :2] * (512, 768)
    leg = np.mean([np.hypot(*(p[hip] - p[knee])) + np.hypot(*(p[knee] - p[ankle])) for hip, knee, ankle in ((23, 25, 27), (24, 26, 28))])
    return np.concatenate([p[27] - p[28], (p[29] + p[31] - p[30] - p[32]) / 2, p[25] - p[26]]) / leg


def turned_waves(phase, yaw):
    """The same stride seen from another side: every wave varies with the angle."""
    angle, turn = 2 * np.pi * phase[..., None] * np.arange(1, HARMONICS + 1), np.radians(yaw)
    motion = np.concatenate([np.ones(phase.shape + (1,)), np.cos(angle), np.sin(angle)], -1)
    view = np.broadcast_to(np.stack([np.ones_like(turn), np.sin(turn), np.cos(turn)], -1), phase.shape + (3,))
    return (motion[..., :, None] * view[..., None, :]).reshape(phase.shape + (-1,))


def fit_turned(run, shape, clarity, usual, cadences=CADENCES, offsets=OFFSETS):
    """Best steady cadence and start for one run; front photographs hold it in place."""
    seconds, signal, yaw, front = run['seconds'], run['signal'], run['yaw'], run['front']
    phase = cadences[:, None, None] * seconds + offsets[None, :, None]
    model = turned_waves(phase, yaw) @ shape
    weight = np.stack([np.interp(yaw, YAW_BANDS, clarity[:, axis]) for axis in range(6)], -1)
    size = np.clip((model * signal * weight).sum((-1, -2)) / np.maximum(1e-9, (model * model * weight).sum((-1, -2))), .4, 1.8)
    miss = np.abs(signal - size[..., None, None] * model) / size[..., None, None]
    error = (np.where(miss < .2, miss ** 2, .2 * (2 * miss - .2)) * weight).mean((-1, -2))
    total = error + (((cadences - usual) / CADENCE_SPREAD) ** 2 * .003 / max(.3, seconds[-1] * usual))[:, None]
    held = ~np.isnan(front)
    if held.any():
        total = total + ANCHOR * (np.minimum(3, np.abs(signed(phase[..., held] - front[held])) * CYCLE_TICKS) ** 2).mean(-1) * held.mean()
    c, o = np.unravel_index(total.argmin(), total.shape)
    if cadences is CADENCES and len(seconds) >= SHAPE_FRAMES:
        return fit_turned(run, shape, clarity, usual, cadences[c] + np.arange(-.008, .0081, .002), offsets[o] + np.arange(-.01, .0101, .0025))
    return {'cadence': cadences[c], 'error': error[c, o], 'size': size[c, o], 'phase': (cadences[c] * seconds + offsets[o]) % 1}


def turned_strides(frames, poses, labels, front):
    runs = [{'indices': indices, 'seconds': seconds, 'yaw': np.array([frames[i]['yaw'] for i in indices]), 'signal': np.array([turned_legs(poses[i]['points']) for i in indices]), 'front': np.array([front.get(int(i), np.nan) for i in indices]), 'phase': np.array([front.get(int(i), labels[i]) for i in indices]), 'size': 1, 'error': 0} for indices, seconds in split_runs(frames, FIT_YAW)]
    clarity, usual = np.ones((len(YAW_BANDS), 6)), CADENCE
    for turn in range(6):
        rows = [r for r in runs if len(r['indices']) >= SHAPE_FRAMES and r['error'] < 2 * TURNED_ERROR]
        seen, signal, yaw = np.vstack([turned_waves(r['phase'], r['yaw']) for r in rows]), np.vstack([r['signal'] / r['size'] for r in rows]), np.concatenate([r['yaw'] for r in rows])
        shape = np.zeros((seen.shape[1], 6))
        for axis in range(6):
            trust = np.ones(len(seen))
            for _ in range(5):
                shape[:, axis] = np.linalg.solve(seen.T @ (seen * trust[:, None]) + np.eye(seen.shape[1]), seen.T @ (signal[:, axis] * trust))
                trust = 1 / np.maximum(np.abs(seen @ shape[:, axis] - signal[:, axis]), .02)
        if turn:
            # Trust each joint direction by how closely the walkers agree on it from there.
            rest = np.abs(seen @ shape - signal)
            for band, centre in enumerate(YAW_BANDS):
                near = np.abs(yaw - centre) <= 8
                if near.sum() > 30:
                    clarity[band] = 1 / (np.median(rest[near], 0) ** 2 * 2.2 + .02 ** 2)
            clarity /= clarity.mean(1, keepdims=True)
        for r in runs:
            if turn == 5 or len(r['indices']) >= SHAPE_FRAMES:
                r.update(fit_turned(r, shape, clarity, usual))
        middle = np.median([r['size'] for r in runs if len(r['indices']) >= SHAPE_FRAMES])
        for r in runs:
            r['size'] /= middle
        usual = np.median([r['cadence'] for r in runs if len(r['indices']) >= 25])
    for r in runs:
        if r['error'] > TURNED_ERROR:
            print('left out, legs too unclear:', frames[r['indices'][0]]['clip'], len(r['indices']), 'frames', round(float(r['error']), 3))
    return {int(i): float(phase) for r in runs if r['error'] <= TURNED_ERROR for i, phase in zip(r['indices'], r['phase']) if abs(frames[i]['yaw']) <= TURNED_YAW}


def main():
    data, poses = read('angles.json'), read('debug-poses.json')['frames']
    frames, labels = data['frames'], [f['phase'] for f in read('reference-matches.json')['frames']]
    library = {row['index'] for row in read('assets/quality/manifest.json')['frames']}
    front = front_strides(frames, poses, labels)
    strides = {**turned_strides(frames, poses, labels, front), **front}
    photos = {index: round(strides[index] % 1, 4) for index in sorted(strides) if index in library}
    output = {'version': 'shared-leg-motion-v2', 'assetVersion': data['assetVersion'], 'maxYaw': TURNED_YAW, 'photos': photos}
    (ROOT / 'photo-strides.json').write_text(json.dumps(output, separators=(',', ':')) + '\n')
    print(f'{len(photos)} photographs, {sum(index in front for index in photos)} of them from the front pass')


if __name__ == '__main__':
    main()
