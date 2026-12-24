/**
 * The site's one motion: a page's parts fly out of the agent's logo as small
 * coloured boxes, in reading order (top to bottom, then left to right), land
 * where they belong and grow into themselves. Leaving plays it backwards.
 *
 * Mark each part with `data-fly`. The logo is whatever carries
 * `data-agent-logo` (the shell mounts one on every page of an agent hub).
 * With reduced motion, or no logo on the page, nothing moves.
 */

const SPARKS = ["--spark-mint", "--spark-sky", "--spark-peach", "--spark-lav"];
const EASE = "cubic-bezier(0.3, 0.7, 0.2, 1)";
const BOX = 18;

const reduced = () => typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function parts(root) {
  return [...root.querySelectorAll("[data-fly]")]
    .map((el) => [el, el.getBoundingClientRect()])
    .filter(([, r]) => r.width > 0 && r.height > 0)
    .sort((a, b) => a[1].top - b[1].top || a[1].left - b[1].left);
}

/**
 * Fly the `[data-fly]` parts under `root` out of the logo (`dir` 1) or back
 * into it (`dir` -1). Returns how long it takes, in ms (0 when nothing moves).
 */
export function flyParts(root = document, dir = 1) {
  if (reduced() || !root) return 0;
  const logo = document.querySelector("[data-agent-logo]");
  if (!logo) return 0;
  const lg = logo.getBoundingClientRect();
  const lx = lg.left + lg.width / 2;
  const ly = lg.top + lg.height / 2;
  const css = getComputedStyle(document.documentElement);
  const list = parts(root);
  if (list.length === 0) return 0;
  const step = Math.min(70, 1400 / list.length);
  list.forEach(([el, r], i) => {
    el.getAnimations().forEach((a) => a.id === "fly" && a.cancel());
    const colour = css.getPropertyValue(SPARKS[i % SPARKS.length]).trim();
    const fill = `inset 0 0 0 2000px ${colour}`;
    const sx = BOX / r.width;
    const sy = BOX / r.height;
    const from = `translate(${lx - (r.left + r.width / 2)}px, ${ly - (r.top + r.height / 2)}px) scale(${sx}, ${sy})`;
    const landed = `translate(0px, 0px) scale(${sx * 1.7}, ${sy * 1.7})`;
    let frames = [
      { transform: from, boxShadow: fill, opacity: 0, offset: 0 },
      { transform: from, boxShadow: fill, opacity: 1, offset: 0.1 },
      { transform: landed, boxShadow: fill, opacity: 1, offset: 0.55 },
      { transform: "translate(0px, 0px) scale(1, 1)", boxShadow: "inset 0 0 0 2000px transparent", opacity: 1, offset: 1 },
    ];
    if (dir < 0) frames = frames.reverse().map((f) => ({ ...f, offset: 1 - f.offset }));
    el.animate(frames, {
      id: "fly",
      duration: 620,
      delay: (dir > 0 ? i : list.length - 1 - i) * step,
      fill: dir > 0 ? "backwards" : "forwards",
      easing: EASE,
    });
  });
  return list.length * step + 620;
}
