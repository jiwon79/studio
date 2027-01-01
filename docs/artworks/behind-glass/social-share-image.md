# Behind Glass 공유 이미지

실제 작품에서 걷던 사람 한 명을 집어 옮기는 순간을 가져와 왼쪽 위에 작품명만 합성한다. 생성형 이미지나 JPEG 중간 파일은 사용하지 않는다. 일반 제작 기준은 [소셜 공유 이미지 제작](../../guides/social-share-images.md)을 따른다.

## 파일과 역할

- 최종 공유 카드: `pages/behind-glass/assets/og-image.png` (1200 × 630)
- 제작 화면과 합성 코드: `scripts/behind-glass-social-image.html`
- 작품을 한 프레임씩 진행시키는 공통 코드: `scripts/social-image-stage.mjs`
- 공유 메타데이터와 PNG 검사: `pages/behind-glass/social-preview.test.ts`

제작 화면은 작품 페이지를 800 × 420, 픽셀 비율 1.5로 열어 캔버스가 카드와 같은 1200 × 630이 되게 한다. 시간은 제작 화면이 정한 만큼만 흐르므로 같은 설정이면 항상 같은 장면이 나온다. 매번 작품에서 바로 가져오므로 글자 없는 캡처 원본(`og-artwork.png`)은 따로 두지 않는다.

파란 모서리는 작품의 `.selection path`를 그대로 옮겨 그린다. 이 표시가 없는 버전에서는 제작 화면이 오류를 알린다.

제목은 공통 규칙 그대로 `Pretendard Variable` 52px 굵기 700, 왼쪽 56px·기준선 82px, `#161616`이다.

## 재생성

1. `pnpm dev`로 개발 서버를 띄우고 `/scripts/behind-glass-social-image.html`을 연다.
2. 장면을 바꾸려면 `socialImage`를 수정한다. `walk`초 동안 걷게 한 뒤 `person`번 사람을 집어 `carry`초 동안 `target`(카드 픽셀)으로 옮긴다.
3. **PNG 다운로드**로 저장한 파일을 최종 공유 카드 경로에 반영한다.
4. 장면이나 제목이 달라졌다면 `index.html`의 대체 텍스트도 함께 수정한다.
5. `pnpm test pages/behind-glass`와 `pnpm build`를 실행한다.
