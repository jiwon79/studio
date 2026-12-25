"""Check that the built font fades exactly the letters rules.py says, and keeps Geist's spacing. Needs hb-shape."""
import os, re, subprocess, sys, tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import rules as R

HERE = Path(__file__).resolve().parent
FONT = HERE.parents[1] / "pages/silent-letters/assets/SilentLetters-Regular.ttf"


def shape(font, lines, *opts):
    with tempfile.NamedTemporaryFile("w", suffix=".txt", encoding="utf8") as f:
        f.write("\n".join(lines) + "\n"); f.flush()
        out = subprocess.run(["hb-shape", str(font), f"--text-file={f.name}", *opts], capture_output=True, text=True, check=True)
    return out.stdout.splitlines()


def compare(part):
    """Lines in this part where the font and the rules disagree."""
    bad = []
    got = shape(FONT, part, "--no-positions")
    for text, res in zip(part, got, strict=True):
        dims = {int(m[2]) for m in re.finditer(r"([^|\[]+?)\.dim=(\d+)", res)}
        if dims != R.silent(text, RULES) or re.search(r"\.(dim[ifx]|[ifx])=", res): bad.append((text, res))
    return bad


def width(font, part):
    return [sum(map(int, re.findall(r"\+(-?\d+)", r))) for r in shape(font, part, "--no-clusters", "--features=-liga")]


RULES = R.load()
ACRONYMS = """API URL PNG MB GB KB GNU MNIST IDE HSBC DHCP PTO PTA PTSD SQL HTTP HTTPS CSS HTML JSON XML AWS GCP NBA NASA LED OLED ETH BTC GHz MHz kHz mph PhD GDP
kWh BBQ FAQ README TSA PSA PSD SCSI SSH SSL TLS DNS VPN CPU GPU RAM ROM LLM GPT UX UI PDF CSV SVG JPEG GIF MP3 USB HDMI OS iOS CEO CTO CFO HR PR QA KPI ROI SaaS B2B DM RT LOL OMG
WTF BRB IMO TBH FYI ASAP DIY FBI CIA NHS NSFW MBA RGB CMYK DHL KFC BMW IBM AMD NVIDIA MDN NPM CDN CRM ERP SDK CLI DB VR AR XR MVP DJ DJI DJIA EDT PDT WWDC KNN CNN RNN PSG UEFA HMRC""".split()
if __name__ == "__main__":
    words = [w.strip() for w in open(sys.argv[1] if len(sys.argv) > 1 else "/usr/share/dict/words", encoding="utf8") if w.strip()]
    words += [w.upper() for w in words[::7]] + [w.capitalize() for w in words[::7]]
    lines = [" ".join(words[i:i + 6]) + ("'s" if i % 4 else ", we're") for i in range(0, len(words), 6)]
    jobs = max(1, (os.cpu_count() or 2) // 2)
    with ProcessPoolExecutor(jobs) as pool:
        bad = [b for r in pool.map(compare, [lines[i::jobs * 4] for i in range(jobs * 4)]) for b in r]
    for text, res in bad[:5]: print("DIFF", R.show(text, RULES), "\n    ", res)
    print(f"{len(words)} words, {len(lines)} lines, {len(bad)} lines differ from the rules")
    sample = lines[::20]
    a, b = width(FONT, sample), width(HERE / "src/Geist-Regular.ttf", sample)
    print(f"spacing: {sum(x != y for x, y in zip(a, b))} of {len(sample)} lines differ from Geist")
    faded = [R.show(w, RULES) for w in ACRONYMS if R.silent(w, RULES)]
    print(f"acronyms: {len(faded)} of {len(ACRONYMS)} fade a letter {' '.join(faded)}")
    sys.exit(bool(bad or faded))
