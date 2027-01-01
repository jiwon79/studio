/** Shared by the share-image tools that pose a real, moving artwork page before copying its canvas. */
export const card = { width: 1200, height: 630 };

/** Runs inside the artwork page, before its own scripts. */
function installStage(pixelRatio) {
  let now = 0, lastId = 0;
  let waiting = new Map();
  Object.defineProperty(window, 'devicePixelRatio', { value: pixelRatio });
  performance.now = () => now;
  window.requestAnimationFrame = callback => { waiting.set(++lastId, callback); return lastId; };
  window.cancelAnimationFrame = id => { waiting.delete(id); };
  window.advanceFrames = (count, fps) => {
    for (let i = 0; i < count; i++) {
      now += 1000 / fps;
      const callbacks = waiting;
      waiting = new Map();
      callbacks.forEach(callback => callback(now));
    }
  };
  // Events made by a script have no live pointer to capture.
  Element.prototype.setPointerCapture = Element.prototype.releasePointerCapture = () => {};
  Element.prototype.hasPointerCapture = () => false;
}

/**
 * Open an artwork so that one card pixel is one canvas pixel, with time standing still
 * until `advance` is called. The same calls always give the same picture.
 */
export async function openArtwork(frame, url, pixelRatio) {
  frame.style.width = `${card.width / pixelRatio}px`;
  frame.style.height = `${card.height / pixelRatio}px`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} 응답 ${response.status}`);
  const html = await response.text();
  const page = frame.contentDocument;
  const loaded = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
  page.open();
  page.write(html.replace('<head>', `<head><base href="${url}"><script>(${installStage})(${pixelRatio})</script>`));
  page.close();
  await loaded;
  const window = frame.contentWindow;
  const canvas = page.querySelector('canvas');
  if (canvas.width !== card.width || canvas.height !== card.height) {
    throw new Error(`작품 캔버스가 ${canvas.width} × ${canvas.height}입니다. ${card.width} × ${card.height}이어야 합니다.`);
  }
  return {
    page, canvas, pixelRatio,
    /** Skip ahead at 20 fps, the longest step the artworks simulate in full; pose at 60 fps. */
    advance: (seconds, fps = 60) => window.advanceFrames(Math.round(seconds * fps), fps),
    pointer: (target, type, x, y) => target.dispatchEvent(new window.PointerEvent(type, {
      clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, bubbles: true, cancelable: true,
    })),
  };
}

export async function loadTitleFont() {
  const font = new FontFace('Pretendard', 'url(/pages/smile-flower/assets/PretendardVariable.woff2)', { weight: '100 900' });
  document.fonts.add(await font.load());
}

export function drawTitle(context, title, color) {
  context.font = '700 52px Pretendard';
  context.fillStyle = color;
  context.fillText(title, 56, 82);
}

/** Save the card straight from its canvas, never from a screenshot of the tool. */
export function enableDownload(button, canvas, name) {
  button.disabled = false;
  button.addEventListener('click', () => canvas.toBlob(blob => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png'));
}
