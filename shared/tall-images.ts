export const TALL_IMAGES_SCRIPT = String.raw`(() => {
  const sized = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if (target.naturalWidth) target.toggleAttribute("data-tall", target.naturalHeight >= 2 * target.naturalWidth);
    }
  });
  for (const image of document.querySelectorAll(".typeset img")) sized.observe(image);
})()`
