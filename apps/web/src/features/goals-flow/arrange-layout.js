/**
 * Where things stand when the agent rearranges Home: goals in focus, the
 * pieces beside them, and the other goals stepped back into one row. Pure:
 * sizes in, rectangles out. Under the map's own width it is one column.
 *
 * Two goals and no piece stand side by side. With a piece, goals take the
 * left column and pieces the wider right one. Pieces without a goal in focus
 * are centred. When it is taller than the window it scrolls. The sticky notes'
 * room at the sides stays free; what is left may be too narrow for two columns.
 */

import { MAP_MIN_WIDTH } from "./map-layout";

export const FOCUS_H = 316;
/** In one column, so the pieces under it still show above the dock. */
export const FOCUS_LIST_H = 226;
export const MINI_H = 62;
/** A piece's height until it has been measured. */
const PIECE_H = 280;
const MAX_WIDTH = 1120;
const MARGIN = 24;
const GAP = 24;
const COLUMN_GAP = 64;
/** Narrower than this, a goal and its piece stand under each other. */
export const SIDE_BY_SIDE = 860;
const PAD_TOP = 28;
const MINI_MIN = 220;
const MINI_MAX = 300;
const MINI_GAP = 14;

/** Goals in focus (`item` is null when one is gone) and every other goal, whatever filter the map had. */
export function arrangedGoals(treeRows, focus) {
  const items = treeRows.flatMap((r) => r.l2s);
  return {
    focus: focus.map((id) => ({ id, item: items.find((i) => i.goal.id === id) ?? null })),
    others: items.filter((i) => !focus.includes(i.goal.id)),
  };
}

/** Puts boxes under each other; returns where the next one would start. */
function stack(rects, entries, { x, y, w }) {
  let at = y;
  for (const [key, h] of entries) {
    rects[key] = { x, y: at, w, h };
    at += h + GAP;
  }
  return at;
}

/**
 * @param {object} o
 * @param {string[]} o.goalIds  every goal, in the order the row shows them
 * @param {string[]} o.focus
 * @param {Array<{key:string, goalId:string|null}>} o.pieces
 * @param {Record<string, number>} o.heights  measured height per piece key
 * @param {number} o.padBottom  room for the agent's dock
 * @param {{left:number, right:number}} [o.room]  what the notes take at the sides
 */
export function layoutArrangement({ width, height, goalIds, focus, pieces, heights, padBottom, room = { left: 0, right: 0 } }) {
  const list = !(width >= MAP_MIN_WIDTH);
  const free = width - room.left - room.right;
  const w = Math.min(MAX_WIDTH, free - 2 * (list ? 16 : MARGIN));
  const mid = room.left + free / 2;
  const left = mid - w / 2;
  const rects = {};
  const links = [];
  const goals = focus.map((id) => [`g:${id}`, list ? FOCUS_LIST_H : FOCUS_H]);
  const boxes = pieces.map((p) => [p.key, heights[p.key] ?? PIECE_H]);
  const others = goalIds.filter((id) => !focus.includes(id));
  let y = PAD_TOP;
  let more = null;

  if (list) {
    y = stack(rects, [...goals, ...boxes], { x: left, y, w });
    for (const id of others) {
      rects[`g:${id}`] = { x: left, y, w, h: MINI_H };
      y += MINI_H + MINI_GAP;
    }
    return { mode: "list", rects, more, links, height: Math.max(height, y + padBottom) };
  }

  if (goals.length > 0 && boxes.length > 0 && w < SIDE_BY_SIDE) {
    y = stack(rects, [...goals, ...boxes], { x: left, y, w });
  } else if (goals.length > 0 && boxes.length > 0) {
    const goalW = Math.round((w - COLUMN_GAP) * 0.35);
    const pieceX = left + goalW + COLUMN_GAP;
    const goalsEnd = stack(rects, goals, { x: left, y, w: goalW });
    const piecesEnd = stack(rects, boxes, { x: pieceX, y, w: w - goalW - COLUMN_GAP });
    y = Math.max(goalsEnd, piecesEnd);
    for (const p of pieces) {
      const from = rects[`g:${p.goalId}`];
      if (!from || !focus.includes(p.goalId)) continue;
      const to = rects[p.key];
      links.push({ from: `g:${p.goalId}`, to: p.key, x1: from.x + from.w, y1: from.y + from.h / 2, x2: to.x, y2: to.y + Math.min(to.h, FOCUS_H) / 2 });
    }
  } else if (goals.length > 0) {
    const goalW = goals.length > 1 ? (w - GAP) / 2 : Math.min(w, 560);
    goals.forEach(([key, h], i) => {
      rects[key] = { x: goals.length > 1 ? left + i * (goalW + GAP) : mid - goalW / 2, y, w: goalW, h };
    });
    y += FOCUS_H + GAP;
  } else {
    const pieceW = Math.min(w, 760);
    y = stack(rects, boxes, { x: mid - pieceW / 2, y, w: pieceW });
  }

  if (others.length > 0) {
    y += GAP / 2;
    const fits = Math.floor((w + MINI_GAP) / (MINI_MIN + MINI_GAP));
    const shown = others.length > fits ? others.slice(0, fits - 1) : others;
    const count = shown.length + (others.length > fits ? 1 : 0);
    const miniW = Math.min(MINI_MAX, (w - (count - 1) * MINI_GAP) / count);
    const start = mid - (count * miniW + (count - 1) * MINI_GAP) / 2;
    const at = (i) => ({ x: start + i * (miniW + MINI_GAP), y, w: miniW, h: MINI_H });
    shown.forEach((id, i) => {
      rects[`g:${id}`] = at(i);
    });
    if (others.length > fits) more = { count: others.length - shown.length, rect: at(count - 1) };
    y += MINI_H + GAP;
  }

  // What the window has to spare goes above and below.
  const down = Math.max(0, (height - padBottom - y) / 2);
  const shift = (r) => ({ ...r, y: r.y + down });
  return {
    mode: "columns",
    rects: Object.fromEntries(Object.entries(rects).map(([key, r]) => [key, shift(r)])),
    more: more && { ...more, rect: shift(more.rect) },
    links: links.map((l) => ({ ...l, y1: l.y1 + down, y2: l.y2 + down })),
    height: Math.max(height, y + padBottom),
  };
}
