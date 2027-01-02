// Where someone works now, or what they retired from.
import type { Company, Person, Position } from "./notes.ts";

export const currentJob = (person: Person) => person.positions.findLast((p) => p.current && p.company) ?? person.positions.findLast((p) => p.current);
export const employer = (person: Person): Company | undefined => currentJob(person)?.company;
/** The job someone retired from: the one marked #retired, or the last one for a person tagged `retired`. Anyone working again isn't retired. */
export const retiredFrom = (person: Person): Partial<Position> | undefined => currentJob(person) ? undefined
  : person.positions.findLast((p) => p.retired) ?? (person.tags.includes("retired") ? person.positions.findLast((p) => p.company) ?? {} : undefined);
/** "Monolith Telecom", or "retired, Monolith Telecom". It says "retired from" only when that position is marked #retired. */
export const workText = (person: Person): string | undefined => {
  const retired = retiredFrom(person), place = retired?.company?.name ?? retired?.where;
  return retired ? `retired${place ? `${retired.retired ? " from" : ","} ${place}` : ""}` : employer(person)?.name;
};
