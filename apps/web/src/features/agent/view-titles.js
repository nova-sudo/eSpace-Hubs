/** The words alone, so a full stop or a capital doesn't make a title look new. */
const words = (title) => (title ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";

/** A part's own title, or null when it only says the view's title again. Pure. */
export const ownTitle = (title, viewTitle) => (title && words(title) !== words(viewTitle) ? title : null);
