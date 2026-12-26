/**
 * Where everything on the goals map goes. Pure: no React, no DOM.
 *
 * The agent's logo sits in the middle. Objectives stand in a column on each
 * side of it, their goals in a column further out. Objectives are dealt in
 * reading order to whichever side is shorter, so both sides stay balanced and
 * a cycle with one objective works as well as one with eight.
 *
 * Every objective owns a block as tall as its goals; blocks never overlap.
 * When the blocks fit, the space left over is spread between them. When they
 * don't, cards switch to their compact height, and past that the map grows
 * taller than the stage and scrolls. `grow` makes every card taller, for text
 * that is drawn larger than the design's. Under `MAP_MIN_WIDTH` there is no room
 * for four columns beside the logo, so the caller shows a list instead.
 *
 * Notes take the place of a side's goals (`folded`): those goals go into their
 * objective and everything else stays exactly where it was.
 */

/** Narrowest stage the four columns and the clear centre fit in. */
export const MAP_MIN_WIDTH = 1100;

/** Clear width around the logo and its caption. */
const CENTRE_GAP = 212;
/** What stays clear at the top and the bottom, for the header and the bar. The same, so the rows are as far from the logo above it as below. */
export const MAP_PAD = 124;
/** How far from the logo's middle a connector starts (half the logo + air). */
const LOGO_REACH = 60;

const HEIGHTS = {
  comfortable: { goal: 146, objective: 100, goalGap: 16, blockGap: 28 },
  compact: { goal: 112, objective: 100, goalGap: 12, blockGap: 22 },
};

const grown = (h, by) => ({ ...h, goal: h.goal + by, objective: h.objective + by });

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

/** Column widths and their x positions for a stage this wide. */
export function mapColumns(width) {
  const margin = clamp(width * 0.02, 16, 36);
  const goalW = Math.round(clamp(width * 0.19, 214, 320));
  const objectiveW = Math.round(clamp(width * 0.164, 170, 280));
  // The columns hug the logo on a very wide screen instead of drifting off.
  const gap = clamp((width - 2 * margin - 2 * goalW - 2 * objectiveW - CENTRE_GAP) / 4, 24, 96);
  const mid = width / 2;
  const inner = CENTRE_GAP / 2 + gap * 0.5;
  const leftObjective = mid - inner - objectiveW;
  const leftGoal = leftObjective - gap - goalW;
  return {
    goalW,
    objectiveW,
    left: { objective: leftObjective, goal: leftGoal },
    right: { objective: mid + inner, goal: mid + inner + objectiveW + gap },
  };
}

const blockHeight = (n, h) => Math.max(h.objective, n > 0 ? n * h.goal + (n - 1) * h.goalGap : 0);

/** Deal objectives to the shorter side, in reading order; a tie goes left. */
export function dealSides(objectives, h = HEIGHTS.comfortable) {
  const sides = { left: [], right: [] };
  const tall = { left: 0, right: 0 };
  for (const o of objectives) {
    const side = tall.left <= tall.right ? "left" : "right";
    sides[side].push(o);
    tall[side] += blockHeight(o.goalIds.length, h) + h.blockGap;
  }
  return sides;
}

const sideHeight = (list, h) =>
  list.reduce((sum, o) => sum + blockHeight(o.goalIds.length, h), 0) + Math.max(0, list.length - 1) * h.blockGap;

/**
 * @param {object} o
 * @param {Array<{id:string, goalIds:string[]}>} o.objectives
 * @param {number} o.width   the stage, in px
 * @param {number} o.height
 * @param {number} [o.padTop]
 * @param {number} [o.padBottom]  room for a bar at the bottom of the stage
 * @param {number} [o.grow]       extra height for every card, in px
 * @param {{left:boolean, right:boolean}} [o.folded]  sides whose goals make way for notes
 * @returns {{ mode:"map"|"list", compact?:boolean, width:number, height:number, cards:Array, links:Array }}
 *   cards `{ key, kind, id, objectiveId, side, x, y, w, h, folded? }`;
 *   links `{ key, kind, id, objectiveId, x1, y1, x2, y2, folded? }`. A "root" link has
 *   no start: it begins at the logo, which stays put while the map scrolls
 *   (see `rootStart`).
 */
export function layoutGoalsMap({ objectives = [], width, height, padTop = MAP_PAD, padBottom = MAP_PAD, grow = 0, folded = {} }) {
  if (!(width >= MAP_MIN_WIDTH)) return { mode: "list", width, height, cards: [], links: [] };

  const room = height - padTop - padBottom;
  const fits = (h) => {
    const s = dealSides(objectives, h);
    return Math.max(sideHeight(s.left, h), sideHeight(s.right, h)) <= room;
  };
  const compact = !fits(grown(HEIGHTS.comfortable, grow));
  const h = grown(compact ? HEIGHTS.compact : HEIGHTS.comfortable, grow);
  const sides = dealSides(objectives, h);
  // An objective on its own is there to be read: it goes to the free side, and
  // with none its goals take the empty inner column, straight from the logo.
  const alone = objectives.length === 1;
  if (alone && folded.left && !folded.right) [sides.left, sides.right] = [[], sides.left];
  const across = alone && Boolean(folded.left && folded.right);
  const cols = mapColumns(width);
  const inside = Math.max(room, sideHeight(sides.left, h), sideHeight(sides.right, h));

  const cards = [];
  const links = [];
  for (const side of ["left", "right"]) {
    const list = sides[side];
    // What is left over goes around the blocks: half a share at each end.
    const spare = (inside - sideHeight(list, h)) / Math.max(1, list.length);
    let y = padTop + spare / 2;
    const isLeft = side === "left";
    const away = Boolean(folded[side]) && !across;
    for (const o of list) {
      const tall = blockHeight(o.goalIds.length, h);
      const middle = y + tall / 2;
      const objective = {
        key: `o:${o.id}`, kind: "objective", id: o.id, objectiveId: o.id, side,
        x: cols[side].objective, y: middle - h.objective / 2, w: cols.objectiveW, h: h.objective,
      };
      cards.push(objective);
      const innerEdge = isLeft ? objective.x + objective.w : objective.x;
      const outerEdge = isLeft ? objective.x : objective.x + objective.w;
      links.push({ key: `root:${o.id}`, kind: "root", id: o.id, objectiveId: o.id, side, x2: innerEdge, y2: middle });

      const n = o.goalIds.length;
      let gy = middle - (n * h.goal + Math.max(0, n - 1) * h.goalGap) / 2;
      for (const id of o.goalIds) {
        const place = across ? { side: "right", x: cols.right.objective, w: cols.objectiveW } : { side, x: cols[side].goal, w: cols.goalW };
        const goal = { key: `g:${id}`, kind: "goal", id, objectiveId: o.id, ...place, y: gy, h: h.goal, ...(away && { folded: true }) };
        cards.push(goal);
        const link = { key: `goal:${id}`, id, objectiveId: o.id, side: goal.side, y2: gy + h.goal / 2, ...(away && { folded: true }) };
        links.push(across ? { ...link, kind: "root", x2: goal.x } : { ...link, kind: "goal", x1: outerEdge, y1: middle, x2: isLeft ? goal.x + goal.w : goal.x });
        gy += h.goal + h.goalGap;
      }
      y += tall + spare + h.blockGap;
    }
  }
  return { mode: "map", compact, width, height: Math.max(height, inside + padTop + padBottom), cards, links };
}

/** Where a root link leaves the logo, given the logo's middle in map space. */
export function rootStart(link, centre) {
  return {
    x: centre.x + (link.side === "left" ? -LOGO_REACH : LOGO_REACH),
    y: centre.y + (link.y2 < centre.y ? -14 : 14),
  };
}

/** The elbow between two points: leaves level, bends once halfway, lands level. */
export function elbow(x1, y1, x2, y2) {
  const mid = Math.round(((x1 + x2) / 2) * 10) / 10;
  return `M${x1} ${y1} C ${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`;
}
