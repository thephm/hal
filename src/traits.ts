// Skills and interests: both are lists of hyphenated names in a person's note, such as "optical-networks".
import type { Notes, Person } from "./notes.ts";

export const TRAITS = {
  skills: { title: "Skills", one: "skill" },
  interests: { title: "Interests", one: "interest" },
} as const;
export type Trait = keyof typeof TRAITS;
export const isTrait = (word: string): word is Trait => Object.hasOwn(TRAITS, word);
export const MAX_TRAIT = 60;

/** As hal_md writes them: "Optical Networks" becomes "optical-networks". */
const tidy = (words: string): string =>
  words.toLowerCase().replace(/[[\]{}"`|<>\\]/g, "").trim().replace(/^[#\s-]+|[\s-]+$/g, "").replace(/[\s_-]+/g, "-");

/** Two spellings with the same key are the same thing. Not `slugOf`, which would make C, C++ and C# one skill. */
export const traitKey = (name: string): string => tidy(name).normalize("NFD").replace(/\p{M}/gu, "");

export const traitWords = (name: string): string => {
  const words = name.replace(/-/g, " ");
  return words && words[0]!.toUpperCase() + words.slice(1);
};

/** How many people have each one, under the spelling that was met first. */
export function countTraits(people: Iterable<Person>, trait: Trait): Map<string, { name: string; count: number }> {
  const found = new Map<string, { name: string; count: number }>();
  for (const person of people) for (const key of new Set(person[trait].map(traitKey))) {
    const seen = found.get(key);
    if (seen) seen.count++;
    else if (key) found.set(key, { name: person[trait].find((name) => traitKey(name) === key)!, count: 1 });
  }
  return found;
}

/** What to add for the words typed: commas split them, ones already there are skipped, and other people's spelling is kept. */
export function newTraits(typed: string, person: Person, trait: Trait, notes: Notes): string[] {
  const all = countTraits(notes.people.values(), trait);
  const have = new Set(person[trait].map(traitKey));
  return typed.split(",").flatMap((words) => {
    const key = traitKey(words);
    if (!key || have.has(key)) return [];
    have.add(key);
    return [all.get(key)?.name ?? tidy(words)];
  });
}
