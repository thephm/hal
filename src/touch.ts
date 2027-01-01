import { daysBetween } from "./dates.ts";
import type { Person } from "./notes.ts";

// How many days may pass before someone counts as drifting away. A person's own
// `keep_in_touch` wins; otherwise the closest of their tags decides, and nobody
// else is ever listed.
export const BY_TAG: [string, number][] = [["family", 30], ["alist", 45], ["friend", 60], ["blist", 120]];
/** People HAL never brings up on its own. */
export const KEEP_AWAY = ["avoid", "arch-nemesis", "dislike", "flist", "ex"];
export const hasDied = (person: Person): boolean => person.deathday !== "" || person.tags.includes("deceased");

export interface Drifting { person: Person; days: number; allowed: number }

export function losingTouch(people: Iterable<Person>, today: string): Drifting[] {
  const drifting: Drifting[] = [];
  for (const person of people) {
    if (!person.lastContact || hasDied(person) || person.tags.some((tag) => KEEP_AWAY.includes(tag))) continue;
    const allowed = person.keepInTouch ?? BY_TAG.find(([tag]) => person.tags.includes(tag))?.[1];
    if (!allowed) continue;
    const days = daysBetween(person.lastContact, today);
    if (days > allowed) drifting.push({ person, days, allowed });
  }
  return drifting.sort((a, b) => b.days / b.allowed - a.days / a.allowed || a.person.name.localeCompare(b.person.name));
}
