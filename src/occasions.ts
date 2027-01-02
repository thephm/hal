import { addDays, isDate } from "./dates.ts";
import type { Person } from "./notes.ts";
import { KEEP_AWAY } from "./touch.ts";

export type Kind = "birthday" | "anniversary" | "deathday";
/** `years` is left out when the note doesn't give the year. */
export interface Occasion { person: Person; kind: Kind; years?: number }

const KINDS: Kind[] = ["birthday", "anniversary", "deathday"];

/** Reads "YYYY-MM-DD" or "MM-DD". A month alone ("2001-05") is not a day, so it gives nothing. */
export function monthDay(text: string): { day: string; year?: number } | undefined {
  const match = /^(?:(\d{4})-)?(\d{2}-\d{2})$/.exec(text);
  // 2000 was a leap year, so February 29 works.
  if (!match || !isDate(`${match[1] ?? "2000"}-${match[2]}`)) return undefined;
  return { day: match[2]!, ...(match[1] && { year: Number(match[1]) }) };
}

/** What falls on each of the next `days` days, starting today. */
export function occasions(people: Iterable<Person>, today: string, days: number): Occasion[][] {
  const found: Occasion[][] = Array.from({ length: days }, () => []);
  const slots = new Map<string, number>();
  // Counting back, so that over a whole year today wins over the same date next year.
  for (let n = days - 1; n >= 0; n--) {
    const date = addDays(today, n);
    slots.set(date.slice(5), n);
    // In other years, February 29 is kept on the 28th.
    if (date.endsWith("-02-28") && !isDate(`${date.slice(0, 4)}-02-29`)) slots.set("02-29", n);
  }
  for (const person of people) {
    if (person.tags.some((tag) => KEEP_AWAY.includes(tag))) continue;
    for (const kind of KINDS) {
      const on = monthDay(person[kind]);
      const slot = on && slots.get(on.day);
      if (!on || slot === undefined) continue;
      const years = on.year === undefined ? undefined : Number(addDays(today, slot).slice(0, 4)) - on.year;
      if (years !== undefined && years < 1) continue;
      found[slot]!.push({ person, kind, ...(years !== undefined && { years }) });
    }
  }
  for (const day of found) day.sort((a, b) => a.person.name.localeCompare(b.person.name));
  return found;
}
