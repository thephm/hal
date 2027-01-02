// Skills and interests wrap like words, which can leave half a row empty. This puts them in the order that needs the
// fewest rows. When no other order saves a row, they stay as the note has them.

/**
 * The order to show buttons of these widths in. The last one is "Add", which stays last.
 * `start` is how much of the first row is already taken.
 */
export const fewestRows = (widths: number[], room: number, gap: number, start = 0): number[] => {
  const asIs = widths.map((_, i) => i);
  const count = (order: number[]) => {
    let rows = 1, used = start;
    for (const i of order) {
      if (used > 0 && used + gap + widths[i]! > room) { rows++; used = 0; }
      used += (used > 0 ? gap : 0) + widths[i]!;
    }
    return rows;
  };
  // Widest first, each in the first row with room for it.
  const rows: { used: number; items: number[] }[] = [{ used: start, items: [] }];
  for (const i of asIs.toSorted((a, b) => widths[b]! - widths[a]!)) {
    let row = rows.find(({ used }) => used === 0 || used + gap + widths[i]! <= room);
    if (!row) rows.push(row = { used: 0, items: [] });
    row.used += (row.used > 0 ? gap : 0) + widths[i]!;
    row.items.push(i);
  }
  const add = widths.length - 1;
  const order = rows.toSorted((a, b) => Number(a.items.includes(add)) - Number(b.items.includes(add)))
    .flatMap(({ items }) => items.toSorted((a, b) => a - b));
  return count(order) < count(asIs) ? order : asIs;
};

export const FILL_SCRIPT = `{
const fewestRows = ${fewestRows};
const fill = () => document.querySelectorAll(".traits ul").forEach((list) => {
  const open = !!list.parentElement.querySelector(".more[open]"), key = list.clientWidth + " " + open + " " + document.fonts.status;
  if (!list.clientWidth || list.filled === key) return;
  list.filled = key;
  list.was ??= [...list.children];
  const add = list.was.at(-1), rest = list.was.slice(0, -1), long = list.matches(".long");
  // "Show all" adds to the end, and leaves the ones above where they are.
  const groups = long ? [rest.slice(0, 8), rest.slice(8)] : [rest];
  if (!long || !open) groups[0].push(add);
  else groups[1].push(add);
  const gap = parseFloat(getComputedStyle(list).columnGap), wide = (item) => item.getBoundingClientRect().width, room = list.getBoundingClientRect().width + .1;
  list.append(...list.was);
  let start = 0;
  const sorted = groups.flatMap((group, n) => {
    if (n && !open) return group;
    const order = fewestRows(group.map(wide), room, gap, start).map((i) => group[i]);
    for (const item of order) start = start && start + gap + wide(item) <= room ? start + gap + wide(item) : wide(item);
    return order;
  });
  list.append(...sorted.filter((item) => item !== add), add);
});
fill();
new MutationObserver(fill).observe(document.documentElement, { subtree: true, childList: true });
addEventListener("resize", fill);
addEventListener("toggle", fill, true);
document.fonts.ready.then(fill);
}`;
