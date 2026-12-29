# Runway Walk 공유 이미지

실제 작품에서 주황색 롱코트를 입은 모델이 걷는 순간을 가져와 왼쪽 위에 작품명만 합성한다. 생성형 이미지나 JPEG 중간 파일은 사용하지 않는다. 일반 제작 기준은 [소셜 공유 이미지 제작](../../guides/social-share-images.md)을 따른다.

## 파일과 역할

- 최종 공유 카드: `pages/runway-walk/assets/og-image.png` (1200 × 630)
- 제작 화면과 합성 코드: `scripts/runway-walk-social-image.html`
- 공유 메타데이터와 PNG 검사: `pages/runway-walk/social-preview.test.ts`

제작 화면은 `angle.html?angle=30`을 직접 재생하다가 4106번 사진에서 멈추고, 그 캔버스를 카드 높이에 맞춰 그린다. 작품 화면보다 모델이 조금 크고 각도 숫자와 조작 안내는 없다. 배경색과 은은한 빛은 `angle.css`와 같다. 매번 작품에서 바로 가져오므로 글자 없는 캡처 원본(`og-artwork.png`)은 따로 두지 않는다.

제목은 공통 규칙 그대로 `Pretendard Variable` 52px 굵기 700, 왼쪽 56px·기준선 82px, `#161616`이다.

## 재생성

1. `pnpm dev`로 개발 서버를 띄우고 `/scripts/runway-walk-social-image.html`을 연다. 화면이 보이는 상태로 둬야 작품이 제 속도로 재생된다.
2. 장면이나 제목을 바꾸려면 `socialImage`의 `angle`, `frame`, `title`을 수정한다. `frame`은 그 각도의 순서(`reference-schedule.json`)에 있는 사진 번호여야 한다.
3. **PNG 다운로드**로 저장한 파일을 최종 공유 카드 경로에 반영한다.
4. 장면이나 제목이 달라졌다면 두 페이지의 대체 텍스트도 함께 수정한다.
5. `pnpm vitest run pages/runway-walk/social-preview.test.ts`와 `pnpm build`를 실행한다.

## 태그를 두 페이지에 넣는 이유

공유하는 주소는 `/runway-walk/`(`index.html`)지만, 열면 `/runway-walk/angle.html`로 이동한다. 주소창에서 복사한 링크에도 같은 카드가 나오도록 두 파일에 같은 태그를 둔다. 대표 주소(`canonical`, `og:url`)는 둘 다 `/runway-walk/`다.
