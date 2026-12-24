# Silent Letters 폰트 재생성 가이드

단어의 묵음 판정을 고치고 `pages/silent-letters/assets/`의 폰트를 다시 만드는 절차다. 폰트 파일은 직접 편집하지 않는다.

## 준비물

- Python 3와 fontTools (4.69.1에서 확인)
- woff2 압축: Python `brotli`. 없으면 `build.py`가 Node에 내장된 압축기를 쓴다.
- 검사용 `hb-shape` (`brew install harfbuzz`)

## 1. 규칙 고치기

`scripts/silent-letters/rules.txt`를 고친다. 글자마다 위에서부터 보고 **처음 맞는 패턴 하나만** 적용하므로, 특정 단어용 규칙은 일반 규칙보다 위에 둔다.

| 표기 | 뜻 | 예 |
| --- | --- | --- |
| `(x)` | x는 묵음 | `^(k)nV` |
| `{x}` | x는 소리가 남. 아래 규칙을 막는다 | `^recip{e}$` |
| `^` `$` | 단어의 시작과 끝 | `^i(s)land` |
| `V` `C` | 모음(aeiouy), 자음(y 포함) | |
| `[ab]` | a 또는 b | |
| `?` | 바로 앞 항목이 있어도 되고 없어도 됨 | |

폰트를 만들기 전에 결과만 먼저 볼 수 있다. 괄호 안이 흐려질 글자다.

```bash
python3 scripts/silent-letters/rules.py "knight queue recipe"
# (k)ni(gh)t que(ue) recipe
```

## 2. 폰트 만들기

```bash
python3 scripts/silent-letters/build.py
```

`ttf`와 `woff2`를 함께 만들고, 두 파일의 규칙·자간·색·윤곽이 같은지 확인한다. 규칙이 같으면 `ttf`는 매번 같은 파일로 나온다.

## 3. 검사하기

```bash
python3 scripts/silent-letters/check.py   # 폰트가 rules.py와 똑같이 흐리는지, 자간이 Geist와 같은지
pnpm test pages/silent-letters
```

`check.py`는 macOS의 `/usr/share/dict/words`를 쓴다. 다른 환경에서는 단어 목록 파일을 인자로 넘긴다. 판정을 일부러 바꿨다면 `font.test.ts`의 예시도 고친다.

## 4. 발음 사전과 비교하기

```bash
python3 scripts/silent-letters/accuracy.py          # 사전 전체 점수와 틀린 단어
python3 scripts/silent-letters/learn.py             # learned.txt 다시 찾기
python3 scripts/silent-letters/learn.py --holdout   # 단어 20%를 빼 두고 점수만 확인, 저장 안 함
```

- `align.py`가 철자와 CMUdict 발음을 맞춰 정답을 만든다. 정답 자체도 이 정렬 규칙의 결과라 완벽하지 않다.
- `learned.txt`는 `learn.py`가 쓰는 파일이므로 손으로 고치지 않는다. 예외는 `rules.txt`에 적는다.
- `friend`, `people`처럼 사전 정렬과 다르게 정한 단어는 `accuracy.py`의 `CHOICE`에 있다. 점수에서는 틀린 것으로 센다.
- 자주 쓰는 단어만 채점하려면 `[["the", 120], …]` 형식의 JSON을 인자로 넘긴다. 처음 채점에 쓴 빈도 목록은 저장소에 없다.

## 원본 자료

| 파일 | 출처와 라이선스 |
| --- | --- |
| `src/Geist-Regular.ttf` | Geist 1.800, SIL OFL 1.1 (`src/OFL.txt`) |
| `src/cmudict.dict` | CMU Pronouncing Dictionary (`src/CMUDICT-LICENSE.txt`) |
