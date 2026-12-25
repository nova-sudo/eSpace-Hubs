/**
 * The counter's one line of history: how the periods BEFORE the open one went.
 *
 * The open period is already the big number ("4 / 6+ sessions"), so it is
 * never judged here: an average that counted it read "67% on target" for a
 * quarter still under its target. Returns null when there is no earlier period.
 */

/** "2+" for ≥ 2, "2 or fewer" for ≤ 2: a target in words, no operators. */
export function aimWords(op, value) {
  if (op === "<=") return `${value} or fewer`;
  if (op === "=") return `exactly ${value}`;
  return `${value}+`;
}

/** Round to 2 dp so 0.1 + 0.2 reads 0.3. */
export function tidy(n) {
  return Math.round(n * 100) / 100;
}

const VERB = { "<=": "Stayed at", "=": "Hit" };

/**
 * @param {{start:number,end:number}[]} windows the cycle's periods
 * @param {{ts:number,value:any}[]} entries
 * @param {{op:string,value:number}|null} target
 * @param {[string,string]} words ["quarter", "quarters"]
 */
export function counterHistory({ windows, entries, target, unit = "", words, now = Date.now() }) {
  const logged = entries.filter((e) => Number.isFinite(Number(e.value)));
  const periods = (windows || [])
    .filter((w) => w.end <= now)
    .map((w) => logged.filter((e) => e.ts >= w.start && e.ts < w.end));
  const first = periods.findIndex((p) => p.length > 0);
  if (first < 0) return null;

  const sum = (list) => tidy(list.reduce((s, e) => s + Number(e.value), 0));
  const total = `${sum(logged)}${unit ? ` ${unit}` : ""} in total`;
  if (!Number.isFinite(target?.value)) return total;

  const { op, value } = target;
  // From the first period logged on. An empty one missed a "6+" target, but
  // says nothing about a "3 or fewer" one, so there it isn't counted.
  const counted = periods.slice(first).filter((p) => op !== "<=" || p.length > 0);
  const met = counted.filter((p) => {
    const n = sum(p);
    return op === "<=" ? n <= value : op === "=" ? n === value : n >= value;
  }).length;
  const noun = counted.length === 1 ? words[0] : words[1];
  const aim = `${VERB[op] || "Reached"} ${aimWords(op, value)}${unit ? ` ${unit}` : ""}`;
  return `${aim} in ${met} of ${counted.length} earlier ${op === "<=" ? "logged " : ""}${noun} · ${total}`;
}
