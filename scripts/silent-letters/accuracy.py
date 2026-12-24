"""Score rules.txt against CMUdict. Usage: accuracy.py [freq.json]  (list of [word, count], most common first)"""
import hashlib, json, os, pickle, sys, tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import align as A, rules as R

# Deliberate choices that differ from a strict line-up with the dictionary. learn.py leaves them alone; scores still count them as wrong.
CHOICE = set("friend friends friendly friendship people peoples leopard leopards jeopardy leonard colonel colonels unfriend befriend friendlier friendliest friendliness unfriendly "
             "gnu whereas whereabouts thereafter makeup solely aux unknowns favourite favourites faux interestingly".split())


def gold_all():
    here = Path(__file__).parent
    key = hashlib.sha256((here / "align.py").read_bytes() + (here / "src/cmudict.dict").read_bytes()).hexdigest()[:16]
    cache = Path(tempfile.gettempdir()) / f"silent-letters-{os.getuid()}-{key}.pkl"      # lining up takes a while; reuse it
    if cache.exists() and cache.stat().st_uid == os.getuid(): return pickle.loads(cache.read_bytes())
    jobs = max(1, (os.cpu_count() or 2) // 2)
    with ProcessPoolExecutor(jobs) as pool:
        out = {w: [frozenset(q) for q in qs] for w, qs in pool.map(A.gold, A.entries().items(), chunksize=2000) if qs}
    cache.write_bytes(pickle.dumps(out))
    return out


def score(words, gold, ruleset):
    wrong, extra, missed, letters = [], 0, 0, 0
    for w in words:
        got = R.silent(w, ruleset); letters += len(w)
        if got in gold[w]: continue
        near = min(gold[w], key=lambda q: len(q ^ got))
        extra += len(got - near); missed += len(near - got); wrong.append((w, got, near))
    return wrong, extra, missed, letters


def mark(w, q): return "".join(f"({c})" if i in q else c for i, c in enumerate(w)).replace(")(", "")


def report(name, words, gold, ruleset):
    wrong, extra, missed, letters = score(words, gold, ruleset)
    print(f"{name}: {len(words)} words, {100 * (1 - len(wrong) / len(words)):.1f}% right; letters {100 * (1 - (extra + missed) / letters):.2f}% right "
          f"({extra} faded by mistake, {missed} missed)")
    return wrong


if __name__ == "__main__":
    gold, ruleset = gold_all(), R.load()
    print(f"{len(gold)} words lined up of {len(A.entries())}")
    if len(sys.argv) > 1:
        freq = [(w, n) for w, n in json.load(open(sys.argv[1])) if w in gold and len(w) > 1]
        top = [w for w, _ in freq]
        for k in (1000, 3000, 10000): report(f"top {k}", top[:k], gold, ruleset)
        wrong = {w for w, *_ in score(top, gold, ruleset)[0]}
        print(f"running text: {100 * (1 - sum(n for w, n in freq if w in wrong) / sum(n for _, n in freq)):.2f}% of words right")
    report("whole dictionary", list(gold), gold, ruleset)
