const box = document.querySelector<HTMLTextAreaElement>('#type')!;
const fade = document.querySelector<HTMLInputElement>('#fade')!;
const words = [...document.querySelectorAll<HTMLButtonElement>('.words button')];

// Browsers without `field-sizing` need the text box grown by hand.
const fit = () => {
  if (CSS.supports('field-sizing', 'content')) return;
  box.style.height = 'auto';
  box.style.height = `${box.scrollHeight}px`;
};
const markCurrentWord = () => {
  for (const button of words) button.setAttribute('aria-pressed', String(button.textContent === box.value.trim()));
};
const applyFade = () => document.body.classList.toggle('full', !fade.checked);

box.addEventListener('input', () => { fit(); markCurrentWord(); });
for (const button of words) {
  button.addEventListener('click', () => {
    box.value = button.textContent ?? '';
    fit();
    markCurrentWord();
  });
}
fade.addEventListener('change', applyFade);
window.addEventListener('resize', fit);

// Safari can run this module before the stylesheet arrives. Measuring then would
// freeze the box at the unstyled height, so wait for the page to finish loading.
const start = async () => {
  await document.fonts.load('1em "Silent Letters"');
  fit();
  // Show the full words first, then let the silent letters go.
  setTimeout(applyFade, 700);
};
if (document.readyState === 'complete') start();
else window.addEventListener('load', start, { once: true });
