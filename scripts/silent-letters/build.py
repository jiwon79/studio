"""Build the Silent Letters ttf and woff2 from Geist + rules.txt, into the page's assets. Needs fontTools."""
import copy
from pathlib import Path

from fontTools.colorLib.builder import buildCOLR, buildCPAL
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import otTables as ot

import rules as R

HERE = Path(__file__).resolve().parent
ASSETS = HERE.parents[1] / "pages/silent-letters/assets"
FAMILY = "Silent Letters"
FADE = (0.5, 0.5, 0.5, 0.45)          # grey that recedes on both white and black
POS = ("", "i", "f", "x")             # mid-word, first, last, single-letter word

font = TTFont(HERE / "src/Geist-Regular.ttf", recalcTimestamp=False)   # same rules in, same bytes out
cmap = font.getBestCmap()
letter = {c: cmap[ord(c)] for c in R.AZ + R.AZ.upper()}
base = list(letter.values())


def name(g, pos, dim):
    """Glyph for a letter in a given word position, sounded or silent."""
    tail = ("dim" if dim else "") + pos
    return f"{g}.{tail}" if tail else g


# ---- 1. extra glyphs: g.dim is drawn, the rest only exist while rules run
order, glyf, hmtx = font.getGlyphOrder()[:], font["glyf"], font["hmtx"]
glyph_set = font.getGlyphSet()
added = [name(g, p, d) for g in base for d in (0, 1) for p in POS if p or d]
for g in base:
    for d in (0, 1):
        for p in POS:
            n = name(g, p, d)
            if n == g: continue
            pen = TTGlyphPen(glyph_set)
            pen.addComponent(g, (1, 0, 0, 1, 0, 0))
            glyf[n] = pen.glyph()
            hmtx[n] = hmtx[g]
font.setGlyphOrder(order + added)
glyf.glyphOrder = font.getGlyphOrder()
font["maxp"].numGlyphs = len(font.getGlyphOrder())
for n in added: glyf[n].recalcBounds(glyf)
if font["post"].formatType == 2.0: font["post"].extraNames, font["post"].mapping = [], {}
if "GDEF" in font and font["GDEF"].table.GlyphClassDef:
    font["GDEF"].table.GlyphClassDef.classDefs.update({n: 1 for n in added})

# ---- 2. rules -> OpenType feature code
def cls(glyphs): return "[" + " ".join(glyphs) + "]"


def token(letters, pos=POS, dims=(0, 1)):
    if letters == R.APOS: return cls([cmap[0x27], cmap[0x2019]])
    out = []
    for c in sorted(letters):
        if c in R.AZ:
            out += [name(letter[k], p, d) for k in (c, c.upper()) for d in dims for p in pos]
        else:
            out += [cmap[ord(k)] for k in (c, c.upper()) if ord(k) in cmap]
    return cls(out)


others = sorted({g for u, g in cmap.items() if chr(u).isalpha() and g not in base})
allv = cls(base + others + [name(g, "i", 0) for g in base])
L, LI = cls(base), cls(base + [name(g, "i", 0) for g in base])


def sub(lookup, src, dst): return f"lookup {lookup} {{ sub {cls(src)} by {cls(dst)}; }} {lookup};"


mid0 = [name(g, "", 0) for g in base]
ini0 = [name(g, "i", 0) for g in base]
every = [(g, p) for g in base for p in POS]
fea = [
    "languagesystem DFLT dflt;",
    sub("ToFirst", mid0, ini0),
    sub("ToLast", mid0 + ini0, [name(g, "f", 0) for g in base] + [name(g, "x", 0) for g in base]),
    sub("ToSilent", [name(g, p, 0) for g, p in every], [name(g, p, 1) for g, p in every]),
    f"lookup First {{ ignore sub {allv} {L}'; sub {L}' lookup ToFirst; }} First;",
    f"lookup Last {{ ignore sub {LI}' {allv}; sub {LI}' lookup ToLast; }} Last;",
    "lookup Main {",
]
FIRST, LAST = ("i", "x"), ("f", "x")
ruleset = R.load()
for dim, before, target, after, starts, ends in ruleset:
    seq = [*before, target, *after]
    parts = []
    for k, letters in enumerate(seq):
        pos = POS
        if starts and k == 0: pos = tuple(p for p in pos if p in FIRST)
        if ends and k == len(seq) - 1: pos = tuple(p for p in pos if p in LAST)
        parts.append(token(letters, pos, (0, 1) if k < len(before) else (0,)))
    parts[len(before)] += "'" + (" lookup ToSilent" if dim else "")
    fea.append(f"  {'' if dim else 'ignore '}sub {' '.join(parts)};")
fea += [
    "} Main;",
    sub("Clean", [name(g, p, d) for g, p in every if p for d in (0, 1)],
        [name(g, "", d) for g, p in every if p for d in (0, 1)]),
    "feature calt { lookup First; lookup Last; lookup Main; lookup Clean; } calt;",
]

# ---- 3. put our lookups before Geist's own (its tt/ff/fi ligatures would hide letters)
tmp = copy.deepcopy(font)
for t in ("GSUB", "GPOS", "GDEF"):
    if t in tmp: del tmp[t]
addOpenTypeFeaturesFromString(tmp, "\n".join(fea))
ours, gsub = tmp["GSUB"].table, font["GSUB"].table
new = ours.LookupList.Lookup
shift = len(new)


def renumber(obj):
    if isinstance(obj, ot.SubstLookupRecord): obj.LookupListIndex += shift; return
    if isinstance(obj, list):
        for x in obj: renumber(x)
    elif hasattr(obj, "__dict__"):
        for x in vars(obj).values():
            if isinstance(x, (list, ot.BaseTable)): renumber(x)


for lk in gsub.LookupList.Lookup:
    if lk.LookupType in (5, 6, 7): renumber(lk.SubTable)
gsub.LookupList.Lookup = new + gsub.LookupList.Lookup
gsub.LookupList.LookupCount = len(gsub.LookupList.Lookup)
for fr in gsub.FeatureList.FeatureRecord:
    fr.Feature.LookupListIndex = [i + shift for i in fr.Feature.LookupListIndex]
main = next(f for f in ours.FeatureList.FeatureRecord if f.FeatureTag == "calt").Feature.LookupListIndex
records = gsub.FeatureList.FeatureRecord
# rclt is the "required" twin of calt: it survives CSS letter-spacing
for tag in ("calt", "rclt"):
    rec = ot.FeatureRecord(); rec.FeatureTag = tag
    rec.Feature = ot.Feature(); rec.Feature.FeatureParams = None
    rec.Feature.LookupListIndex = list(main); rec.Feature.LookupCount = len(main)
    records.append(rec)
idx = [len(records) - 2, len(records) - 1]
gsub.FeatureList.FeatureCount = len(records)
for sr in gsub.ScriptList.ScriptRecord:
    for ls in [sr.Script.DefaultLangSys] + [x.LangSys for x in sr.Script.LangSysRecord]:
        if ls: ls.FeatureIndex = ls.FeatureIndex + idx; ls.FeatureCount = len(ls.FeatureIndex)

# ---- 4. silent letters keep the original kerning
twin = {g: name(g, "", 1) for g in base}
for lk in font["GPOS"].table.LookupList.Lookup:
    for st in lk.SubTable:
        st = getattr(st, "ExtSubTable", st)
        if type(st).__name__ != "PairPos": continue
        cov = st.Coverage.glyphs
        if st.Format == 1:
            for ps in st.PairSet:
                extra = []
                for r in ps.PairValueRecord:
                    if r.SecondGlyph in twin:
                        r2 = copy.copy(r); r2.SecondGlyph = twin[r.SecondGlyph]; extra.append(r2)
                ps.PairValueRecord = sorted(ps.PairValueRecord + extra, key=lambda r: font.getGlyphID(r.SecondGlyph))
                ps.PairValueCount = len(ps.PairValueRecord)
            pairs = dict(zip(cov, st.PairSet))
            pairs.update({twin[g]: copy.deepcopy(pairs[g]) for g in cov if g in twin})
            st.Coverage.glyphs = sorted(pairs, key=font.getGlyphID)
            st.PairSet = [pairs[g] for g in st.Coverage.glyphs]
            st.PairSetCount = len(st.PairSet)
        else:
            for cd in (st.ClassDef1.classDefs, st.ClassDef2.classDefs):
                cd.update({twin[g]: cd[g] for g in list(cd) if g in twin})
            st.Coverage.glyphs = sorted(set(cov) | {twin[g] for g in cov if g in twin}, key=font.getGlyphID)

# ---- 5. colour, name, save
font["CPAL"] = buildCPAL([[FADE]])
font["COLR"] = buildCOLR({twin[g]: [(g, 0)] for g in base}, version=0, glyphMap=font.getReverseGlyphMap())
for n in list(font["name"].names):
    if n.nameID in (1, 16): new_name = FAMILY
    elif n.nameID == 4: new_name = f"{FAMILY} Regular"
    elif n.nameID == 6: new_name = "SilentLetters-Regular"
    elif n.nameID == 3: new_name = "0.1;SilentLetters-Regular"
    elif n.nameID == 5: new_name = "Version 0.1; based on Geist 1.800"
    else: continue
    font["name"].setName(new_name, n.nameID, n.platformID, n.platEncID, n.langID)
out = ASSETS / "SilentLetters-Regular.ttf"
font.save(out)

# ---- 6. compressed copy for the web
try:
    import brotli  # noqa: F401
except ImportError:                       # no Python brotli here: borrow the one built into Node
    import subprocess, sys, types
    js = ("const z=require('zlib'),c=z.constants;process.stdout.write(z.brotliCompressSync(require('fs').readFileSync(0),"
          "{params:{[c.BROTLI_PARAM_QUALITY]:11,[c.BROTLI_PARAM_MODE]:c.BROTLI_MODE_FONT,[c.BROTLI_PARAM_LGWIN]:22}}))")
    un = "process.stdout.write(require('zlib').brotliDecompressSync(require('fs').readFileSync(0)))"
    node = lambda code, data: subprocess.run(["node", "-e", code], input=bytes(data), capture_output=True, check=True).stdout

    class Decompressor:                   # one-shot stand-in for brotli.Decompressor
        done = False
        def process(self, data, output_buffer_limit=None): self.done = True; return node(un, data)
        def is_finished(self): return self.done

    sys.modules["brotli"] = types.SimpleNamespace(MODE_FONT=2, compress=lambda d, **_: node(js, d), Decompressor=Decompressor, error=Exception)
web = TTFont(out, recalcTimestamp=False)
web["post"].formatType = 3.0              # glyph names are only useful in font editors
web.flavor = "woff2"
web.save(out.with_suffix(".woff2"))

# the compressed copy must carry the same rules, spacing, colours and outlines
back, ttf = TTFont(out.with_suffix(".woff2")), TTFont(out)
order = ttf.getGlyphOrder()
back.setGlyphOrder(order); back["glyf"].glyphOrder = order
for t in ("GSUB", "GPOS", "GDEF", "COLR", "CPAL", "cmap", "hmtx"):
    assert back.reader[t] == ttf.reader[t] or t == "hmtx", f"{t} changed in woff2"
assert back["hmtx"].metrics == ttf["hmtx"].metrics, "spacing changed in woff2"
assert all(back["glyf"][g].getCoordinates(back["glyf"])[0] == ttf["glyf"][g].getCoordinates(ttf["glyf"])[0] for g in order), "outlines changed in woff2"
print(f"{out.stem}.woff2, {out.with_suffix('.woff2').stat().st_size / 1024:.0f} KB, same contents")
print(f"{len(ruleset)} rules -> {out.name}, {out.stat().st_size / 1024:.0f} KB (Geist {(HERE / 'src/Geist-Regular.ttf').stat().st_size / 1024:.0f} KB)")
