"""Work out which letters are silent by lining a word's spelling up with its CMUdict pronunciation."""
import re
from functools import lru_cache
from pathlib import Path

VOWELS = "AA AE AH AO AW AY EH ER EY IH IY OW OY UH UW".split()
G = {}                                        # spelling chunk -> [(sounds, silent offsets, cost)]


def add(chunks, sounds, cost=0.0, silent=()):
    for g in chunks.split():
        for s in sounds.split("|"):
            G.setdefault(g, []).append((tuple(s.split()), tuple(silent), cost))


# one letter, one sound
for g, s in {"b": "B", "c": "K|S", "d": "D", "f": "F", "g": "G|JH", "h": "HH", "j": "JH", "k": "K", "l": "L", "m": "M", "n": "N|NG",
             "p": "P", "q": "K", "r": "R", "s": "S|Z", "t": "T", "v": "V", "w": "W", "x": "K S|G Z|Z", "y": "Y", "z": "Z"}.items():
    add(g, s)
add("d", "T|JH", .3); add("t", "CH|SH|D", .4); add("s", "SH|ZH", .4); add("c", "CH|SH|G", .6); add("g", "ZH|K", .5); add("f", "V", .5)
add("j", "Y|HH|ZH", .5); add("z", "S|T S|ZH", .5); add("w", "V", .5); add("x", "K SH|S|K", .6); add("b", "P", .8); add("p", "B", .8); add("v", "F", .6)
add("r", "ER", .3); add("l", "AH L", .3); add("m", "AH M", .4); add("n", "AH N", .4); add("i", "Y", .4); add("u", "W", .2); add("o", "W AH", .6)
for v in "aeiouy": add(v, "|".join(VOWELS), .5)
add("u", "Y UW|Y AH|Y UH|Y ER", .5)
# two or more letters sharing one sound: none of them is silent
for c in "bcdfgklmnprstvz": add(c * 2, G[c][0][0][0])
add("ss", "Z|SH|ZH", .3); add("zz", "T S|S", .3); add("ll", "Y|AH L", .5); add("cc", "CH", .3); add("tt", "D", .4); add("gg", "JH", .3); add("rr", "ER", .3)
add("ck", "K"); add("sh sch ch", "SH", .1); add("ch tch", "CH"); add("th", "TH|DH"); add("ph", "F"); add("ph", "V", .5); add("dg dj", "JH"); add("ng", "NG")
add("gh", "F", .4); add("cz", "CH", .3); add("tz", "T S", .1); add("ts", "T S", .1)
add("ti ci si ssi sci xi ch shi chi", "SH|ZH|CH", .6); add("cea", "SH AH", .6); add("ceo", "SH AH", .6); add("gi di dgi", "JH", .6)
for a in "aeiou":
    for b in "aeiouy": add(a + b, "|".join(VOWELS), {"ia": 2.6}.get(a + b, 1.2 if a + b in ("ua", "uo", "io", "iu", "ii", "uu", "aa") else .5)) if a + b != "eo" else add("eo", "IY|EH|IH|AH|AO", .8)
add("ew", "UW|OW|UH", .5); add("aw", "AO|AA|AH", .5); add("ow", "OW|AW|AA|AH|AO", .5); add("ia", "AY", .5); add("ua", "Y AH", .8); add("ro", "ER", .5)
add("eu ew ue ui ieu iew eau", "Y UW|Y UH", .5); add("eau ieu iew oeu eou iou aou", "|".join(VOWELS), .7); add("oi", "W AA|W AY", .6)
add("er ir ur or ar yr ear our eur oar err irr urr orr arr", "ER", .1); add("eur ur", "Y ER", .3)
# h after a consonant, c after s, u after g/q/b/c: the first letter does the work
add("wh", "W|HH W", .2, [1]); add("ch", "K", .2, [1]); add("cch", "K", .3, [2]); add("th", "T", .4, [1]); add("rh", "R", .1, [1]); add("rrh", "R", .1, [2])
add("gh", "G", .2, [1]); add("gh", "", 1.5, [0, 1]); add("sc", "S", .2, [1]); add("cq", "K", .2, [0]); # u that only props up g, q, b or c before another vowel (guess, build, biscuit, conquer)
for c, snd in ("g", "G"), ("q", "K"), ("b", "B"), ("c", "K"):
    for v in "e i y a ee ea ie ai ey ay ei".split(): add(c + "u" + v, "|".join(f"{snd} {x}" for x in VOWELS), .4, [1])
    add(f"{c}uer {c}uar {c}uor", f"{snd} ER", .1, [1])
add("queue", "K Y UW", .5, [3, 4])          # sounds like cue: the second ue adds nothing
add("zh", "ZH|JH|CH", .2); add("tth", "TH|DH", .1); add("ngh", "NG", .2, [2]); add("kh", "K", .2, [1])
SILENT = {c: 2.0 for c in "abcdfghijklmnopqrstuvwxyz"} | {"e": 1.0, "h": 1.5}
LONGEST = max(map(len, G))


def align(word, phones):
    """Cheapest line-up -> (cost, silent indexes), or None if the spelling can't make these sounds."""
    n, m = len(word), len(phones)

    @lru_cache(None)
    def best(i, j):
        if i == n: return (0.0, ()) if j == m else None
        if word[i] == "'": return best(i + 1, j)
        opts = []
        rest = best(i + 1, j)
        if rest: opts.append((rest[0] + SILENT[word[i]], (i,) + rest[1]))
        for k in range(1, min(LONGEST, n - i) + 1):
            for sounds, quiet, cost in G.get(word[i:i + k], ()):
                if phones[j:j + len(sounds)] != sounds: continue
                rest = best(i + k, j + len(sounds))
                if rest: opts.append((rest[0] + cost, tuple(i + q for q in quiet) + rest[1]))
        return min(opts) if opts else None

    return best(0, 0)


def entries(path=Path(__file__).with_name("src") / "cmudict.dict"):
    """word -> list of pronunciations (stress removed)."""
    out = {}
    for line in path.read_text(encoding="ascii").splitlines():
        head, *phones = line.split(" #")[0].split()
        word = re.sub(r"\(\d\)$", "", head)
        if re.fullmatch(r"[a-z]+('[a-z]+)?", word):
            out.setdefault(word, []).append(tuple(re.sub(r"\d", "", p) for p in phones))
    return out


def gold(item):
    """(word, [silent sets, one per pronunciation that lines up])"""
    word, prons = item
    fits = [r for r in (align(word, p) for p in prons) if r and r[0] <= 2.0 + 1.1 * len(word)]
    return word, sorted({r[1] for r in fits}, key=[r[1] for r in fits].index)
