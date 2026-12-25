# Butterfly Flap

`runway-walk`의 가로형 후속 시안이다. 날갯짓 하나는 끊기지 않고 이어지고, 나비만 0.12초(25fps 기준 3프레임)마다 다른 종으로 바뀐다. 표본 127종이 한 바퀴를 돈다.

## 조작

- 스크롤·위아래 드래그: 양 날개를 잇는 축을 중심으로 돌린다. 윗면 → 정면 → 아랫면으로 끝없이 돌며, 어느 각도에서도 날개 폭이 가로로 유지된다.
- 좌우 드래그: 옆으로 최대 36° 돌린다.
- 클릭·탭·Enter: 지금 나비에서 멈춘다. 날갯짓은 계속한다. 다시 누르면 이어서 바뀐다.
- 방향키 10°씩, Home 처음 각도, Space 재생·정지.
- `D` 또는 `?debug`: 순서(섞기·색 순서), 한 마리 길이, 날갯짓, 그림자 조절.

## 구조

| 파일 | 역할 |
| --- | --- |
| `flap.ts` | 날갯짓 곡선. 몸은 CPU, 날개는 같은 식의 GLSL로 계산한다. 날개 끝과 뒷날개가 조금 늦게 따라온다. |
| `sequence.ts` | 색과 속이 이웃과 겹치지 않는 순서, 색상환 순서. |
| `turn.ts` | 드래그·스크롤·관성. |
| `library.ts` | 재생 순서대로 내려받기. 12종이 준비되면 시작하고 나머지는 재생하면서 받는다. |
| `player.ts` | 박자에 맞춘 교체. 다음 6종만 GPU에 올려 둔다. |
| `renderer.ts` | three.js. 날개·몸·더듬이 메시와 종이 위 그림자. |

표본 사진 한 장은 위쪽이 윗면, 아래쪽이 아랫면이다. 좌표는 몸 중심선이 x=0, 날개 끝이 x=±1, 머리 앞이 y=0이다. `specimens.json`의 `antennae`는 더듬이와 앞날개를 나누는 각도, `tail`은 배 끝 위치다. 더듬이는 날개와 함께 접히지 않도록 셰이더에서 이 각도로 나눈다.

## 사진 출처

Smithsonian National Museum of Natural History, Department of Entomology. [Smithsonian Open Access](https://www.si.edu/openaccess)에서 CC0로 공개한 표본 사진이다. 기록의 `usage.access`가 `CC0`인 사진만 쓴다. 표본별 원본 기록 주소는 `specimens.json`의 `record`, 표본 번호는 `id`에 있다. 윗면과 아랫면은 같은 개체를 찍은 것이다.

배경 제거, 크기·기울기 정렬, 축소 외에 무늬와 색은 바꾸지 않았다. 실제 크기 비율은 반영하지 않고 날개 폭을 모두 같게 맞췄다.

## 사진 다시 만들기

`numpy`, `opencv-python-headless`, `Pillow`가 필요하다. 작업 파일은 Git에서 제외된 `.cache/butterfly-flap/`에 둔다.

```sh
python3 scripts/butterfly-flap/build-specimens.py list     # 앞뒷면이 모두 있는 표본 찾기
python3 scripts/butterfly-flap/build-specimens.py cut      # 내려받기, 누끼, 정렬
python3 scripts/butterfly-flap/build-specimens.py install  # selected.txt의 표본을 작품에 넣기
```

배경과 구분이 어려운 흰 나비, 좌우가 많이 다른 표본, 더듬이가 날개를 가로지르는 표본은 자동으로 제외된다. 553종 중 309종이 통과했고 그중 127종을 눈으로 골랐다. 다른 종을 쓰려면 `selected.txt`를 바꾸고 `install`만 다시 실행한다.
