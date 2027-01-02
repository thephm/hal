import { daysBetween } from "./dates.ts";
import { LISTS } from "./lists.ts";
import type { Person } from "./notes.ts";

// How many days may pass before someone counts as drifting away. A person's own
// `keep_in_touch` wins, then family, then the list they're on, then friend. Nobody else is
// listed, so moving a friend to the C list stops the reminders.
export const LIMITS: Record<string, number> = { family: 30, alist: 45, blist: 120, friend: 60 };

function limitFor(person: Person, list = LISTS.find(({ tag }) => person.tags.includes(tag))?.tag): number | undefined {
  if (person.keepInTouch) return person.keepInTouch;
  const tag = person.tags.includes("family") ? "family" : list ?? (person.tags.includes("friend") ? "friend" : "");
  return LIMITS[tag];
}

/** The next list down that would take them off Losing touch today; C has no reminders at all. */
export function demotion(person: Person, days: number) {
  const now = LISTS.findIndex(({ tag }) => person.tags.includes(tag));
  return LISTS.slice(now < 0 ? 1 : now + 1, 3).find(({ tag }) => days <= (limitFor(person, tag) ?? Infinity));
}

/** People HAL never brings up on its own. */
export const KEEP_AWAY = ["avoid", "arch-nemesis", "dislike", "flist", "ex"];
export const hasDied = (person: Person): boolean => person.deathday !== "" || person.tags.includes("deceased");

export interface Drifting { person: Person; days: number; allowed: number }

export function losingTouch(people: Iterable<Person>, today: string): Drifting[] {
  const drifting: Drifting[] = [];
  for (const person of people) {
    if (!person.lastContact || hasDied(person) || person.tags.some((tag) => KEEP_AWAY.includes(tag))) continue;
    const allowed = limitFor(person);
    if (!allowed || person.snoozedUntil > today) continue;
    const days = daysBetween(person.lastContact, today);
    if (days > allowed) drifting.push({ person, days, allowed });
  }
  return drifting.sort((a, b) => b.days / b.allowed - a.days / a.allowed || a.person.name.localeCompare(b.person.name));
}
