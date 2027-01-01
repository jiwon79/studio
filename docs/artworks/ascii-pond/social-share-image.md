# ASCII Pond 공유 이미지

실제 작품에 큰 잉어를 한 마리 그려 넣고, 그 잉어를 선택해 옮긴 순간을 가져와 왼쪽 위에 작품명만 합성한다. 생성형 이미지나 JPEG 중간 파일은 사용하지 않는다. 일반 제작 기준은 [소셜 공유 이미지 제작](../../guides/social-share-images.md)을 따른다.

## 파일과 역할

- 최종 공유 카드: `pages/ascii-pond/assets/og-image.png` (1200 × 630)
- 제작 화면과 합성 코드: `scripts/ascii-pond-social-image.html`
- 작품을 한 프레임씩 진행시키는 공통 코드: `scripts/social-image-stage.mjs`
- 공유 메타데이터와 PNG 검사: `pages/ascii-pond/social-preview.test.ts`

제작 화면은 작품 페이지를 800 × 420, 픽셀 비율 1.5로 열어 캔버스가 카드와 같은 1200 × 630이 되게 한다. 시간은 제작 화면이 정한 만큼만 흐르므로 같은 설정이면 항상 같은 장면이 나온다. 매번 작품에서 바로 가져오므로 글자 없는 캡처 원본(`og-artwork.png`)은 따로 두지 않는다.

선택 상자·손잡이·크기 표시는 캔버스가 아니라 HTML 요소라서, 실제 위치를 읽어 `style.css`와 같은 색과 크기로 그린다. `style.css`의 선택 표시를 바꾸면 `drawSelection`도 함께 고친다.

아스키 글자는 기기의 기본 고정폭 글꼴로 그려진다. 지금 카드는 DejaVu Sans Mono Bold로 만들었고, 다른 기기에서 다시 만들면 글자 모양이 조금 달라질 수 있다.

제목은 공통 규칙의 `Pretendard Variable` 52px 굵기 700, 왼쪽 56px·기준선 82px를 따르고, 어두운 배경이라 작품의 글자색 `#f3f7ff`를 쓴다.

## 재생성

1. `pnpm dev`로 개발 서버를 띄우고 `/scripts/ascii-pond-social-image.html`을 연다.
2. 장면을 바꾸려면 `socialImage`를 수정한다. `wait`초 뒤 `center`에 길이 `length`, 기울기 `angle`의 잉어를 그리고, `swim`초 헤엄치게 한 다음 `drag`만큼 옮긴다. 위치와 길이는 카드 픽셀이다. 획이 다른 물고기 위에서 시작하면 그 물고기가 선택되므로 `wait`나 `center`를 바꾼다.
3. **PNG 다운로드**로 저장한 파일을 최종 공유 카드 경로에 반영한다.
4. 장면이나 제목이 달라졌다면 `index.html`의 대체 텍스트도 함께 수정한다.
5. `pnpm test pages/ascii-pond`와 `pnpm build`를 실행한다.
