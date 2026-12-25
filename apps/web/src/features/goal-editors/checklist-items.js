/** Put a removed checklist item back where it was, in the list as it is now. */
export function restoreItem(items, item, index) {
  if (items.some((it) => it.id === item.id)) return items;
  const next = [...items];
  next.splice(Math.min(index, next.length), 0, item);
  return next;
}
