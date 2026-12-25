/**
 * Where the sticky notes stand on Home: down the left side first, then down the
 * right, and the room that leaves for the middle. Pure: sizes in, places out.
 *
 * Three to a side. Past six the newest three keep the right side and all the
 * older ones overlap on the left like a pile, oldest at the back. A side is
 * only used if the middle keeps the width it needs; with no side at all the
 * notes are a strip above the page, which needs no places.
 */

export const NOTE_W = 232;
/** A note that isn't picked is never taller than this. */
export const NOTE_H = 148;
const MARGIN = 24;
const GAP = 16;
export const SIDE = MARGIN + NOTE_W + GAP;
export const PER_SIDE = 3;
export const SIDES_FROM = 1200;

/** Tops of notes under each other. Too many to fit are spread evenly, so they overlap. */
function tops(hs, height) {
  const last = (h) => Math.max(0, height - MARGIN - h);
  const total = hs.reduce((n, h) => n + h + GAP, -GAP);
  if (total <= height - 2 * MARGIN) {
    let y = MARGIN;
    return hs.map((h) => {
      const at = y;
      y += h + GAP;
      return at;
    });
  }
  const top = Math.min(MARGIN, last(hs.at(-1)));
  const step = hs.length > 1 ? (last(hs.at(-1)) - top) / (hs.length - 1) : 0;
  return hs.map((h, i) => Math.min(top + i * step, last(h)));
}

/**
 * @param {object} o
 * @param {string[]} o.ids  oldest first
 * @param {Record<string, number>} o.heights  measured, by id
 * @param {string|null} o.picked
 * @param {number} o.min  the width the middle needs
 */
export function notesLayout({ ids, heights, picked, width, height, min }) {
  const none = { left: 0, right: 0 };
  if (ids.length === 0) return { mode: "none", rects: {}, room: none };
  const sides = width < SIDES_FROM ? 0 : Math.min(2, Math.floor((width - min) / SIDE));
  if (sides < 1) return { mode: "strip", rects: {}, room: none };

  const right = sides === 2 && ids.length > PER_SIDE ? Math.min(PER_SIDE, ids.length - PER_SIDE) : 0;
  const cut = ids.length - right;
  const rects = {};
  const put = (list, x) => {
    const ys = tops(list.map((id) => heights[id] ?? NOTE_H), height);
    list.forEach((id, i) => {
      rects[id] = { x, y: ys[i], w: NOTE_W, z: id === picked ? ids.length + 1 : i + 1 };
    });
  };
  put(ids.slice(0, cut), MARGIN);
  put(ids.slice(cut), width - MARGIN - NOTE_W);
  return { mode: "sides", rects, room: { left: SIDE, right: right ? SIDE : 0 } };
}
