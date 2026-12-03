export const TALL_IMAGES_SCRIPT = String.raw`(() => {
  const mark = (image) => {
    image.toggleAttribute("data-tall", image.naturalWidth > 0 && image.naturalHeight >= 2 * image.naturalWidth);
  };
  document.addEventListener("load", ({ target }) => {
    if (target instanceof HTMLImageElement && target.closest(".typeset")) mark(target);
  }, true);
  for (const image of document.querySelectorAll(".typeset img")) mark(image);
})()`
