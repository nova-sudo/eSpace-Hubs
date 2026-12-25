/**
 * What a key does inside an open menu: the index to focus, "close", or null
 * when the menu leaves it alone. `at` is the focused item, -1 for none.
 */
export function menuKey(key, at, count) {
  switch (key) {
    case "ArrowDown":
      return (at + 1) % count;
    case "ArrowUp":
      return at <= 0 ? count - 1 : at - 1;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "Escape":
    case "Tab":
      return "close";
    default:
      return null;
  }
}
