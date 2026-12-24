"""Measure the moment of the stride in each photograph.

reference-matches.json fits a mannequin whose feet separate about twice as far
as these walkers' feet do from the front, which shifts and stretches the phase.
Here the walkers are compared with each other: every clip advances at one steady
cadence through a leg motion shared by all clips, with its own amplitude.
Phases keep the mannequin's origin, so they compare with the artwork's clock.

From the front only heights show the stride. Beyond it the feet also separate
sideways, so a second pass fits a leg motion that changes with the viewing angle
and continues from the front phases, and a third does the same up to the side
views: every view then shares one clock.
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
# Largest angle kept and fitted by each later pass. Photographs a little outside
# the kept range steady the shared motion at its edge.
PASSES = ((35, 45), (95, 95))
BAND = 10
TURNED_ERROR, ANCHOR = .03, .004
# Ticks within which separate readings of one walker count as the same moment.
AGREE, AGREE_FRAMES = 2, 24
# Source frames within which a few separate photographs may continue a measured walk.
REACH = 25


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


def split_runs(frames, max_yaw, fewest=MIN_FRAMES):
    """Unbroken stretches of one walker: photograph numbers and their seconds."""
    clips, runs = defaultdict(list), []
    for index, frame in enumerate(frames):
        if abs(frame['yaw']) <= max_yaw:
            clips[frame['clip']].append(index)
    for indices in clips.values():
        indices = np.array(sorted(indices, key=lambda i: frames[i]['sourceFrame']))
        at = np.array([frames[i]['sourceFrame'] for i in indices])
        for run in np.split(np.arange(len(at)), np.where(np.diff(at) > MAX_GAP)[0] + 1):
            if len(run) >= fewest:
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
    """Best steady cadence and start for one run; photographs already measured hold it in place."""
    seconds, signal, yaw, known, bands = run['seconds'], run['signal'], run['yaw'], run['known'], run['bands']
    phase = cadences[:, None, None] * seconds + offsets[None, :, None]
    model = turned_waves(phase, yaw) @ shape
    weight = np.stack([np.interp(yaw, bands, clarity[:, axis]) for axis in range(6)], -1)
    size = np.clip((model * signal * weight).sum((-1, -2)) / np.maximum(1e-9, (model * model * weight).sum((-1, -2))), .4, 1.8)
    miss = np.abs(signal - size[..., None, None] * model) / size[..., None, None]
    error = (np.where(miss < .2, miss ** 2, .2 * (2 * miss - .2)) * weight).mean((-1, -2))
    total = error + (((cadences - usual) / CADENCE_SPREAD) ** 2 * .003 / max(.3, seconds[-1] * usual))[:, None]
    held = ~np.isnan(known)
    if held.any():
        total = total + ANCHOR * (np.minimum(3, np.abs(signed(phase[..., held] - known[held])) * CYCLE_TICKS) ** 2).mean(-1) * held.mean()
    c, o = np.unravel_index(total.argmin(), total.shape)
    if cadences is CADENCES and len(seconds) >= SHAPE_FRAMES:
        return fit_turned(run, shape, clarity, usual, cadences[c] + np.arange(-.008, .0081, .002), offsets[o] + np.arange(-.01, .0101, .0025))
    return {'cadence': cadences[c], 'error': error[c, o], 'size': size[c, o], 'phase': (cadences[c] * seconds + offsets[o]) % 1}


def confirmed(run, labels, shape, clarity, usual):
    """Short steps or a long coat fit loosely. Such a run still counts when each half
    alone leads into the other and the mannequin names the same moments."""
    count = len(run['indices'])
    if count < AGREE_FRAMES:
        return False
    middle, seconds = count // 2, run['seconds']
    halves = [fit_turned({**run, 'seconds': seconds[part] - seconds[part][0], 'signal': run['signal'][part], 'yaw': run['yaw'][part], 'known': np.full(len(seconds[part]), np.nan)}, shape, clarity, usual) for part in (slice(middle), slice(middle, None))]
    seam = signed(halves[1]['phase'][0] - halves[0]['phase'][-1] - (seconds[middle] - seconds[middle - 1]) * run['cadence'])
    apart = np.abs(signed(run['phase'] - np.array([labels[i] for i in run['indices']])))
    return max(abs(seam), np.percentile(apart, 90)) * CYCLE_TICKS <= AGREE


def turned_run(frames, poses, indices, seconds, measured, bands):
    return {'bands': bands, 'indices': indices, 'seconds': seconds, 'yaw': np.array([frames[i]['yaw'] for i in indices]), 'signal': np.array([turned_legs(poses[i]['points']) for i in indices]), 'known': np.array([measured.get(int(i), np.nan) for i in indices])}


def continued(frames, poses, measured, motion, fit_yaw):
    """Three or four photographs cannot show a stride alone. Fit them together with the
    same walker's measured ones nearby and keep them when one steady walk explains both."""
    shape, clarity, usual, bands = motion
    walks, found = defaultdict(list), {}
    for index in measured:
        walks[frames[index]['clip']].append(index)
    for indices, _ in split_runs(frames, fit_yaw, 3):
        if len(indices) >= MIN_FRAMES or any(int(i) in measured for i in indices):
            continue
        first, last = frames[indices[0]]['sourceFrame'], frames[indices[-1]]['sourceFrame']
        nearby = [i for i in walks[frames[indices[0]]['clip']] if first - REACH <= frames[i]['sourceFrame'] <= last + REACH and abs(frames[i]['yaw']) <= fit_yaw]
        if len(nearby) < MIN_FRAMES:
            continue
        both = np.array(sorted([*nearby, *map(int, indices)], key=lambda i: frames[i]['sourceFrame']))
        at = np.array([frames[i]['sourceFrame'] for i in both])
        run = turned_run(frames, poses, both, (at - at[0]) / FPS, measured, bands)
        best, held = fit_turned(run, shape, clarity, usual), ~np.isnan(run['known'])
        moved = np.abs(signed(best['phase'][held] - run['known'][held])).max() * CYCLE_TICKS
        if best['error'] <= TURNED_ERROR and moved <= AGREE:
            found.update({int(i): float(phase) for i, phase in zip(both, best['phase']) if int(i) not in measured})
            print('continued:', frames[both[0]]['clip'], len(indices), 'frames', round(float(best['error']), 3), 'moved', round(float(moved), 1))
    return found


def turned_strides(frames, poses, labels, measured, keep_yaw, fit_yaw):
    bands = np.arange(-fit_yaw, fit_yaw + 1, BAND)
    runs = [{**turned_run(frames, poses, indices, seconds, measured, bands), 'phase': np.array([measured.get(int(i), labels[i]) for i in indices]), 'size': 1, 'error': 0} for indices, seconds in split_runs(frames, fit_yaw)]
    clarity, usual = np.ones((len(bands), 6)), CADENCE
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
            for band, centre in enumerate(bands):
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
        r['clear'] = r['error'] <= TURNED_ERROR or confirmed(r, labels, shape, clarity, usual)
        if not r['clear']:
            print(f'within {keep_yaw}: left out, legs too unclear:', frames[r['indices'][0]]['clip'], len(r['indices']), 'frames', round(float(r['error']), 3))
    return {int(i): float(phase) for r in runs if r['clear'] for i, phase in zip(r['indices'], r['phase']) if abs(frames[i]['yaw']) <= keep_yaw}, (shape, clarity, usual, bands)


def main():
    data, poses = read('angles.json'), read('debug-poses.json')['frames']
    frames, labels = data['frames'], [f['phase'] for f in read('reference-matches.json')['frames']]
    library = {row['index'] for row in read('assets/quality/manifest.json')['frames']}
    front = front_strides(frames, poses, labels)
    strides = front
    for keep_yaw, fit_yaw in PASSES:
        turned, motion = turned_strides(frames, poses, labels, strides, keep_yaw, fit_yaw)
        strides = {**turned, **strides}
    strides.update(continued(frames, poses, strides, motion, fit_yaw))
    photos = {index: round(strides[index] % 1, 4) for index in sorted(strides) if index in library}
    output = {'version': 'shared-leg-motion-v3', 'assetVersion': data['assetVersion'], 'maxYaw': PASSES[-1][0], 'photos': photos}
    (ROOT / 'photo-strides.json').write_text(json.dumps(output, separators=(',', ':')) + '\n')
    print(f'{len(photos)} photographs, {sum(index in front for index in photos)} of them from the front pass')


if __name__ == '__main__':
    main()
