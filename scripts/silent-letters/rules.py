"""Parse rules.txt and apply it to plain text (reference for the font)."""
import re
from pathlib import Path

AZ = "abcdefghijklmnopqrstuvwxyz"
VOWEL = frozenset("aeiouy")
CONS = frozenset(set(AZ) - set("aeiou"))
APOS = frozenset("'")


def _tokens(pat):
    """-> [(letters, optional, mark)], starts, ends. mark: 's' silent, 'k' keep, None."""
    out, i, mark, starts, ends = [], 0, None, False, False
    while i < len(pat):
        c = pat[i]
        if c == "^": starts = True
        elif c == "$": ends = True
        elif c in "({": mark = "s" if c == "(" else "k"
        elif c in ")}": mark = None
        elif c == "?": out[-1] = (out[-1][0], True, out[-1][2])
        elif c == "V": out.append((VOWEL, False, mark))
        elif c == "C": out.append((CONS, False, mark))
        elif c == "'": out.append((APOS, False, mark))
        elif c == "[":
            j = pat.index("]", i)
            body = re.sub(r"(.)-(.)", lambda m: AZ[AZ.index(m[1]):AZ.index(m[2]) + 1], pat[i + 1:j])
            out.append((frozenset(body), False, mark)); i = j
        elif c in AZ: out.append((frozenset(c), False, mark))
        elif c.isalpha(): out.append((frozenset(c), False, mark))
        else: raise ValueError(f"bad character {c!r} in {pat}")
        i += 1
    if not any(m for *_, m in out): raise ValueError(f"nothing marked in {pat}")
    return out, starts, ends


def _expand(tokens):
    combos = [[]]
    for letters, optional, mark in tokens:
        with_it = [c + [(letters, mark)] for c in combos]
        combos = with_it + combos if optional else with_it
    return combos


def load(path=Path(__file__).with_name("rules.txt"), learned=None, part="all"):
    """Ordered single-letter rules: (silent, before, target, after, starts, ends)."""
    rules, seen = [], set()
    text = path.read_text(encoding="utf8")
    if learned is None:
        extra = path.with_name("learned.txt")
        learned = extra.read_text(encoding="utf8") if extra.exists() else ""
    if part == "exceptions": text = text.split("@learned")[0]
    text = text.replace("@learned", learned)
    for line in text.splitlines():
        for pat in line.split("#")[0].split():
            tokens, starts, ends = _tokens(pat)
            for seq in _expand(tokens):
                for i, (letters, mark) in enumerate(seq):
                    if not mark: continue
                    rule = (mark == "s", tuple(l for l, _ in seq[:i]), letters,
                            tuple(l for l, _ in seq[i + 1:]), starts, ends)
                    if rule not in seen:
                        seen.add(rule); rules.append(rule)
    return Rules(rules)


class Rules(tuple):
    """Rules in order, also grouped by the letter they decide so lookups are quick."""
    def __new__(cls, items):
        self = super().__new__(cls, items)
        self.by_letter = {ch: [r for r in self if ch in r[2]] for ch in AZ}
        return self


def _fits(t, i, rule):
    _, before, _, after, starts, ends = rule
    a, b = i - len(before), i + 1 + len(after)
    return (a >= 0 and b <= len(t)
            and all(t[a + k] in s for k, s in enumerate(before))
            and all(t[i + 1 + k] in s for k, s in enumerate(after))
            and not (starts and a > 0 and t[a - 1].isalpha())
            and not (ends and b < len(t) and t[b].isalpha()))


def silent(text, rules):
    """Set of indexes in text whose letter is silent."""
    t = text.lower().replace("\u2019", "'")
    out = set()
    for i, ch in enumerate(t):
        if ch not in AZ: continue
        for rule in rules.by_letter[ch]:
            if not _fits(t, i, rule): continue
            if rule[0]: out.add(i)
            break
    return out


def touched(word, rules):
    """Indexes in a lowercase word that some rule decides, whether silent or sounded."""
    return {i for i, ch in enumerate(word) if ch in AZ and any(_fits(word, i, r) for r in rules.by_letter[ch])}


def show(text, rules):
    s = silent(text, rules)
    return re.sub(r"\)\(", "", "".join(f"({c})" if i in s else c for i, c in enumerate(text)))


if __name__ == "__main__":
    import sys
    r = load()
    print(show(" ".join(sys.argv[1:]), r) if len(sys.argv) > 1 else f"{len(r)} rules")
