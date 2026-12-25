/**
 * The motion of everything that belongs to the agent: Home's cards, its notes
 * and its pieces fly out of the logo as small coloured boxes, land where they
 * belong and grow into themselves. Leaving plays it backwards.
 *
 * Mark each part with `data-fly`. What only comes and goes with them (captions,
 * the toolbar) is `data-fade`, and the map's connectors are `data-line="root"`
 * (from the logo) or `"goal"`, whose paths need `pathLength={1}`. The logo is
 * whatever carries `data-agent-logo`; while it is on its way itself, the parts
 * follow it (`setLogoPath`). Pages without such parts come and go as a whole
 * (`riseIn`, `fadeOut`). With reduced motion nothing moves.
 */

const SPARKS = ["--spark-mint", "--spark-sky", "--spark-peach", "--spark-lav"];
const EASE = "cubic-bezier(0.3, 0.7, 0.2, 1)";
const SOFT = "cubic-bezier(0.4, 0, 0.3, 1)";
const OUT = "cubic-bezier(0.32, 0.72, 0, 1)";
const BOX = 18;
/** How long one part takes, and between the first and the last setting off, in ms. */
const FLY = { in: 520, out: 430 };
const SPREAD = 220;
const STEP = 16;

const reduced = () => typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let logoPath = null;
/** `path()` gives where the logo's middle will be: `[{ t, x, y }]`, `t` in ms from now, one item when it stands still. */
export function setLogoPath(path) {
  logoPath = path;
}

/** The logo's middle at `t`, on a path of points in order. Pure. */
export function pointAt(path, t) {
  const next = path.findIndex((p) => p.t >= t);
  if (next === -1) return path.at(-1);
  if (next === 0) return path[0];
  const [a, b] = [path[next - 1], path[next]];
  const k = (t - a.t) / (b.t - a.t);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

function whereLogoIs() {
  const logo = document.querySelector("[data-agent-logo]");
  if (!logo) return null;
  const r = logo.getBoundingClientRect();
  return logoPath?.() ?? [{ t: 0, x: r.left + r.width / 2, y: r.top + r.height / 2 }];
}

/** The nearest to where the logo starts goes first. */
function parts(root, from) {
  return [...root.querySelectorAll("[data-fly]")]
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ r }) => r.width > 0 && r.height > 0)
    .map(({ el, r }) => ({ el, w: r.width, h: r.height, x: r.left + r.width / 2, y: r.top + r.height / 2 }))
    .sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y));
}

const play = (el, id, frames, options) => {
  el.getAnimations().forEach((a) => a.id === id && a.cancel());
  return el.animate(frames, { id, ...options });
};

/** Captions and lines: gone before the parts have left, back once they have landed. `landed` in ms. */
function follow(root, dir, landed) {
  for (const el of root.querySelectorAll("[data-fade]")) {
    const [a, b] = dir > 0 ? [0, 1] : [1, 0];
    play(el, "fade", { opacity: [a, b] }, { duration: dir > 0 ? 300 : 170, delay: dir > 0 ? landed * 0.5 : 0, easing: SOFT, fill: "both" });
  }
  for (const g of root.querySelectorAll("[data-line]")) {
    const isRoot = g.dataset.line === "root";
    const timing = dir > 0 ? { duration: 320, delay: landed - (isRoot ? 260 : 80), easing: OUT } : { duration: isRoot ? 220 : 150, delay: isRoot ? 60 : 0, easing: SOFT };
    const drawn = [{ strokeDasharray: "1 1", strokeDashoffset: 1, opacity: 0 }, { opacity: 1, offset: 0.05 }, { strokeDasharray: "1 1", strokeDashoffset: 0, opacity: 1 }];
    const gone = [{ strokeDasharray: "1 1", strokeDashoffset: 0, opacity: 1 }, { opacity: 1, offset: 0.95 }, { strokeDasharray: "1 1", strokeDashoffset: 1, opacity: 0 }];
    for (const el of g.children) {
      const frames = el.tagName === "path" ? (dir > 0 ? drawn : gone) : { opacity: dir > 0 ? [0, 0, 1] : [1, 0, 0] };
      play(el, "line", frames, { ...timing, fill: dir > 0 ? "backwards" : "both" });
    }
  }
}

/**
 * Fly the `[data-fly]` parts under `root` out of the logo (`dir` 1) or back
 * into it (`dir` -1). Returns how long it takes, in ms (0 when nothing moves).
 */
export function flyParts(root = document, dir = 1) {
  if (reduced() || !root) return 0;
  const path = whereLogoIs();
  if (!path) return 0;
  const list = parts(root, dir > 0 ? path.at(-1) : path[0]);
  if (list.length === 0) return 0;
  const css = getComputedStyle(document.documentElement);
  const duration = dir > 0 ? FLY.in : FLY.out;
  const step = Math.min(STEP, SPREAD / list.length);
  list.forEach(({ el, w, h, x, y }, i) => {
    const colour = css.getPropertyValue(SPARKS[i % SPARKS.length]).trim();
    const fill = `inset 0 0 0 2000px ${colour}`;
    const clear = "inset 0 0 0 2000px transparent";
    const delay = i * step;
    const size = (px) => `scale(${px / w}, ${px / h})`;
    // Out of a logo that has got as far as it has when this part sets off; into it where it is when this part arrives.
    const logo = pointAt(path, dir > 0 ? delay : delay + duration);
    const inLogo = `translate(${logo.x - x}px, ${logo.y - y}px) ${size(BOX)}`;
    const tile = `translate(0px, 0px) ${size(BOX * 1.7)}`;
    const whole = "translate(0px, 0px) scale(1, 1)";
    const frames =
      dir > 0
        ? [
            { transform: inLogo, boxShadow: fill, opacity: 0, offset: 0 },
            { transform: inLogo, boxShadow: fill, opacity: 1, offset: 0.1 },
            { transform: tile, boxShadow: fill, opacity: 1, offset: 0.55 },
            { transform: whole, boxShadow: clear, opacity: 1, offset: 1 },
          ]
        : [
            { transform: whole, boxShadow: clear, opacity: 1, offset: 0, easing: OUT },
            { transform: tile, boxShadow: fill, opacity: 1, offset: 0.45, easing: SOFT },
            { transform: inLogo, boxShadow: fill, opacity: 1, offset: 0.92 },
            { transform: inLogo, boxShadow: fill, opacity: 0, offset: 1 },
          ];
    play(el, "fly", frames, { duration, delay, easing: dir > 0 ? EASE : "linear", fill: dir > 0 ? "backwards" : "both" });
  });
  const total = (list.length - 1) * step + duration;
  follow(root, dir, total);
  return total;
}

/** A page comes in as a whole. One inside another that is coming in doesn't move twice. */
export function riseIn(el) {
  if (reduced() || !el) return;
  el.getAnimations({ subtree: true }).forEach((a) => a.id === "rise" && a.cancel());
  for (let up = el.parentElement; up; up = up.parentElement) {
    if (up.getAnimations().some((a) => a.id === "rise" && a.playState === "running")) return;
  }
  el.animate({ opacity: [0, 1], transform: ["translateY(18px)", "none"] }, { id: "rise", duration: 420, easing: OUT });
}

/** The page goes. Returns how long it takes, in ms. */
export function fadeOut(el) {
  if (reduced() || !el) return 0;
  el.animate({ opacity: [1, 0] }, { id: "leave", duration: 170, easing: SOFT, fill: "forwards" });
  return 170;
}

const FAREWELL = ["fly", "fade", "line", "leave"];
/** They stay after all: whatever was leaving `root` comes back the way it went. */
export function comeBack(root) {
  root.getAnimations({ subtree: true }).forEach((a) => FAREWELL.includes(a.id) && a.reverse());
}
