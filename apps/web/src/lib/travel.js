/**
 * Cards that slide from where they last stood to where they stand now, when a
 * page rearranges. A card is an element with the data attribute `attr`, whose
 * value names it. With reduced motion nothing moves.
 */

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const cards = (root, attr) => [...root.querySelectorAll(`[${attr}]`)].map((el) => [el, el.getAttribute(attr)]);

/** Where each card stands in the window: name → rect. */
export const measureCards = (root, attr) => new Map(cards(root, attr).map(([el, name]) => [name, el.getBoundingClientRect()]));

/** Slide the cards from their places in `from` (measureCards) to where they are; a card that wasn't there fades in. */
export function travelCards(root, attr, from) {
  if (reduced()) return;
  // A slide still under way would give its own place, not where the card stands.
  for (const [el] of cards(root, attr)) for (const a of el.getAnimations()) if (a.id === "travel") a.cancel();
  // All read before the first one moves.
  const now = cards(root, attr).map(([el, name]) => [el, from.get(name), el.getBoundingClientRect()]);
  for (const [el, a, b] of now) {
    const timing = { duration: 700, easing: "cubic-bezier(0.16, 1, 0.3, 1)", id: "travel" };
    if (!a || !b.width || !b.height) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], timing);
      continue;
    }
    el.animate(
      [
        { transformOrigin: "0 0", transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})` },
        { transformOrigin: "0 0", transform: "none" },
      ],
      timing,
    );
  }
}
