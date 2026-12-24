"""Find spelling patterns in CMUdict that rules.txt gets wrong and write them to learned.txt.
learn.py            learn from the whole dictionary
learn.py --holdout  learn from 80% of the words, score the other 20%, write nothing"""
import os, sys, zlib
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path
import accuracy as X, rules as R

MIN_GAIN, PRECISION, SPAN = 4, .9, 6
OUT = Path(__file__).with_name("learned.txt")


def safe(p):
    """Skip vowel-less patterns at a word edge: true in surnames, but they would hit PTO, HSBC or DHCP."""
    return not (("^" in p or "$" in p) and not set(p) & R.VOWEL)


def windows(w, i):
    """Patterns around letter i: up to 4 letters each side, ^ and $ for word edges."""
    s, i = "^" + w + "$", i + 1
    for a in range(0, 5):
        if i - a < 0: break
        for b in range(0, 5):
            if i + b >= len(s): break
            if 2 <= a + b <= SPAN and "'" not in s[i - a:i + b + 1] and safe(s[i - a:i + b + 1]): yield s[i - a:i], s[i], s[i + 1:i + b + 1]


def current(words, base, n_exc):
    """For each word: letters silent now, and letters an exception already decides."""
    base, exceptions = R.Rules(base), R.Rules(base[:n_exc])
    return [(R.silent(w, base), R.touched(w, exceptions)) for w in words]


def learn(words, gold, base):
    n_exc = len(R.load(part="exceptions"))
    state = {}
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 2) // 4)) as pool:
        results = pool.map(partial(current, base=tuple(base), n_exc=n_exc), [words[i:i + 6000] for i in range(0, len(words), 6000)])
        flat = [r for part in results for r in part]
    for w, (got, fixed) in zip(words, flat, strict=True):
        near = got if got in gold[w] or w in X.CHOICE else min(gold[w], key=lambda q: len(q ^ got))
        state[w] = [got, near, fixed]
    want = {(win, i in near) for w, (got, near, fixed) in state.items() for i in got ^ near if i not in fixed for win in windows(w, i)}
    keys = {k for k, _ in want}
    where = defaultdict(list)
    for w, (got, near, fixed) in state.items():
        for i in range(len(w)):
            if i in fixed: continue
            for win in windows(w, i):
                if win in keys: where[win].append((w, i))
    now = {(w, i): (i in got, i in near or None) for w, (got, near, fixed) in state.items() for i in range(len(w)) if i not in fixed}
    now = {k: [g, bool(n)] for k, (g, n) in now.items()}

    def gain(win, dim):
        good = bad = agree = 0
        for k in where[win]:
            g, n = now[k]
            agree += n == dim
            if g != dim: good, bad = good + (n == dim), bad + (n != dim)
        return good - bad, agree / len(where[win])

    ranked = sorted(((gain(*c)[0], c) for c in want), key=lambda x: (-x[0], len(x[1][0][0]) + len(x[1][0][2]), x[1]))
    chosen = []
    for first, (win, dim) in ranked:
        if first < MIN_GAIN: break
        g, precise = gain(win, dim)
        if g < MIN_GAIN or precise < PRECISION: continue
        # keep only patterns that stay right on everything they touch, so order does not matter much
        chosen.append((g, win, dim))
        for k in where[win]: now[k][0] = dim
    # later choices were made knowing the earlier ones, so they must win: newest first
    return [f"{a}{'(' if d else '{'}{x}{')' if d else '}'}{b}" for _, (a, x, b), d in reversed(chosen)]


if __name__ == "__main__":
    OUT.exists() and "--holdout" not in sys.argv and OUT.unlink()
    gold, base = X.gold_all(), R.load(learned="")
    if "--holdout" in sys.argv:
        # split by the first five letters so relatives (bach, bachs, bach's) stay on one side
        test = [w for w in gold if zlib.crc32(w[:5].encode()) % 5 == 0]
        train = [w for w in gold if zlib.crc32(w[:5].encode()) % 5]
        pats = learn(train, gold, base)
        print(len(pats), "patterns from", len(train), "words")
        X.report("unseen words, before", test, gold, base)
        X.report("unseen words, after ", test, gold, R.load(learned=" ".join(pats)))
    else:
        pats = learn(list(gold), gold, base)
        OUT.write_text("# Patterns found by learn.py in CMUdict. Do not edit by hand.\n" + "\n".join(" ".join(pats[i:i + 12]) for i in range(0, len(pats), 12)) + "\n")
        print(len(pats), "patterns ->", OUT.name)
