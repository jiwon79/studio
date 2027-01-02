"""서울 지하철 작품에 나오는 글자만 남긴 글꼴을 만든다.

    pip install fonttools brotli
    python3 scripts/generate-seoul-metro-font.py PretendardVariable.ttf

역 이름이나 화면 문구를 바꾼 뒤 다시 실행한다. 원본은 npm 패키지 pretendard의
dist/public/variable/PretendardVariable.ttf이다.
"""
import sys
from pathlib import Path

from fontTools import subset

PAGE = Path(__file__).resolve().parent.parent / 'pages/seoul-metro'
sources = [PAGE / 'assets/network.json', PAGE / 'index.html', *PAGE.glob('*.ts')]
letters = {chr(code) for code in range(32, 127)}
for source in sources:
    letters |= set(source.read_text(encoding='utf8'))

options = subset.Options()
options.flavor = 'woff2'
options.name_IDs = []
options.layout_features = ['kern', 'liga']
font = subset.load_font(sys.argv[1], options)
subsetter = subset.Subsetter(options)
subsetter.populate(text=''.join(sorted(letters)))
subsetter.subset(font)
output = PAGE / 'assets/metro-label.woff2'
subset.save_font(font, str(output), options)
print(f'{len(letters)}자, {output.stat().st_size // 1024}KB')
