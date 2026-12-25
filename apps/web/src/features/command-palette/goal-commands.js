/** Goals in search: found by title or code, opened, and logged when they are logged by hand. */

/** One word can match a whole objective; the list stays short enough to read. */
export const MAX_GOALS = 8;

/** `goals` are `{ id, code, title, objective, byHand }`; nothing is listed until something is typed. */
export function goalCommands({ goals, query, open }) {
  const tokens = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const [verb, ...rest] = tokens;
  // "log incidents" looks for the goal the rest names; "log" alone lists what can be logged.
  const logging = verb === "log";
  const names = (g) => `${g.title} ${g.code ?? ""}`.toLowerCase();
  const matches = (words) => goals.filter((g) => words.every((t) => names(g).includes(t)));
  // A goal whose own title has the word "log" in it is still found by it.
  const found = logging ? matches(rest).filter((g) => g.byHand) : matches(tokens);
  const exact = found.filter((g) => g.code?.toLowerCase() === (logging ? rest : tokens).join(" "));
  const shown = [...exact, ...found.filter((g) => !exact.includes(g))].slice(0, MAX_GOALS);
  const titled = logging ? matches(tokens).slice(0, MAX_GOALS) : shown;

  return [
    ...(logging ? [] : titled.map((g) => goalCommand(g, open))),
    ...shown.filter((g) => g.byHand).map((g) => ({
      id: `log:${g.id}`,
      category: "Log work",
      label: `Log ${g.title}`,
      sub: g.code,
      run: () => open(g.id, { log: true }),
    })),
    ...(logging ? titled.map((g) => goalCommand(g, open)) : []),
  ];
}

const goalCommand = (g, open) => ({
  id: `goal:${g.id}`,
  category: "Goals",
  label: g.title,
  sub: [g.code, g.objective].filter(Boolean).join(" · "),
  run: () => open(g.id),
});
