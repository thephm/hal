// Reads a folder of Markdown notes laid out the way hal_md does it:
//   People/<slug>/<Name>.md              the person
//   People/<slug>/YYYY-MM-DD[ - x].md    one conversation
// Nothing here writes to the folder; write.ts does that.
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { parseDocument } from "yaml";
import { isDate } from "./dates.ts";
import { slugOf } from "./find.ts";
import { isImage, pictureIn, Pictures } from "./pictures.ts";

export interface Link { name: string; slug?: string; role: string; closeness?: number }
export interface Company { name: string; slug: string }
/** `where` starts with the company's name, and may go on to a department or a city. */
export interface Position { title: string; where: string; when: string; current: boolean; retired: boolean; company?: Company }
export interface Person {
  slug: string;
  /** The note this was read from. */
  path: string;
  /** The image the note links to, then the file it turned out to be. */
  picture: string;
  name: string;
  first: string;
  tags: string[];
  title: string;
  city: string;
  phone: string;
  email: string;
  /** "YYYY-MM-DD", or "MM-DD" when the year isn't known. So are the next two. */
  birthday: string;
  anniversary: string;
  deathday: string;
  skills: string[];
  interests: string[];
  aliases: string[];
  notes: string[];
  lifeEvents: string[];
  links: Link[];
  positions: Position[];
  /** Days that may pass between conversations, from `keep_in_touch`. */
  keepInTouch?: number;
  lastContact?: string;
  /** Losing touch leaves them out before this day; empty when it never was put off. */
  snoozedUntil: string;
  /** The next step, from `followup_title` and `followup_date`. */
  followUp?: FollowUp;
  /** The ones ticked off, which are notes such as "- [x] 2026-12-31: Book coffee". */
  finished: FollowUp[];
  /** The newest conversation file, read only when the person's page opens. */
  lastFile?: string;
}
/** `person` is their slug; `done` is the day it was ticked off, or empty. A finished one is a note, which doesn't say when it was due. */
export interface FollowUp { title: string; person: string; due: string; done: string }
export interface Notes { people: Map<string, Person>; followUps: FollowUp[]; skipped: string[] }

const CONVERSATION = /^(\d{4}-\d{2}-\d{2})(?:\s-\s.*)?\.md$/;
const CLOSENESS: Record<string, number> = { "very-strong": 100, strong: 75, medium: 50, weak: 25 };

type Fields = Record<string, unknown>;

export function parseNote(text: string): { fields: Fields; body: string } {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) return { fields: {}, body: text };
  const fields: unknown = parseDocument(match[1]!, { logLevel: "silent" }).toJS();
  const isMap = fields !== null && typeof fields === "object" && !Array.isArray(fields);
  return { fields: isMap ? (fields as Fields) : {}, body: text.slice(match[0].length) };
}

const one = (value: unknown): string =>
  typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
export const many = (value: unknown): string[] =>
  (Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [value]).map(one).filter(Boolean);

/** Markdown to plain text: links become their words; tags and embeds go. */
export function plain(markdown: string): string {
  return markdown
    .replace(/!\[\[.*?\]\]|!\[.*?\]\(.*?\)/g, "")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(^|\s)#[a-z][\w/-]*/gi, "$1")
    .replace(/[*`]|^>\s?/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function bullets(body: string, heading: string): string[] {
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim().toLowerCase() === `## ${heading}`);
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^##? /.test(line));
  return (end < 0 ? rest : rest.slice(0, end))
    .flatMap((line) => /^[-*] +(.+)$/.exec(line)?.[1]?.trim() ?? []);
}

const hashtags = (text: string): string[] => [...text.matchAll(/(?:^|\s)#([\w-]+)/g)].map((m) => m[1]!.toLowerCase());

function parseLink(line: string): Link | undefined {
  const match = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/.exec(line);
  if (!match) return undefined;
  const tags = hashtags(line);
  const strength = tags.find((tag) => tag in CLOSENESS);
  const words = plain(line.replace(match[0], "")).replace(/^[-–, ]+/, "");
  const role = words || (tags.find((tag) => tag !== strength) ?? "").replace(/-/g, " ");
  return {
    name: basename(match[1]!.trim()),
    role: role && role[0]!.toUpperCase() + role.slice(1),
    ...(strength && { closeness: CLOSENESS[strength] }),
  };
}

function parsePosition(line: string): Position {
  // The first [[link]] is the company; whatever comes before it is the title, commas and all.
  const link = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]+)?\]\]/.exec(line);
  const lead = link ? plain(line.slice(0, link.index)).replace(/(?:\s+(?:at|for|from|with))?[,\s]*$/i, "") : "";
  // Commas inside [[ ]] belong to the name.
  const parts = (link ? line.slice(link.index) : line).split(/,(?![^[]*\]\])/).map(plain).filter(Boolean);
  const title = link ? lead || parts[0]! : parts.shift() ?? "";
  const last = parts.at(-1) ?? "";
  const when = /\d{4}/.test(last) && (parts.length > 1 || !link) ? parts.pop()! : "";
  const current = hashtags(line).includes("current") || /\bto (?:now|present)$/i.test(when);
  return {
    title, where: parts.join(", "), current, retired: hashtags(line).includes("retired"),
    // "2018-09 to #current" and "2018-09 #current" both lose the tag above.
    when: current ? when.replace(/^(\d[\d-]*)(?: to)?$/, "$1 to now") : when,
    ...(link && { company: companyOf(basename(link[1]!.trim())) }),
  };
}

const companyOf = (name: string): Company => ({ name, slug: slugOf(name) });

export function parsePerson(text: string, fileName: string): Person | undefined {
  const { fields, body } = parseNote(text);
  const tags = many(fields.tags).map((tag) => tag.replace(/^#/, "").toLowerCase());
  if (!tags.includes("person")) return undefined;
  const fileTitle = basename(fileName, ".md");
  const name = [one(fields.first_name), one(fields.last_name)].filter(Boolean).join(" ") || fileTitle;
  const keepInTouch = Number(one(fields.keep_in_touch));
  const lastContact = one(fields.last_contact);
  const slug = one(fields.slug) || fileTitle.toLowerCase().replace(/\s+/g, "-");
  const followUp = followUpIn(fields, slug);
  return {
    path: fileName,
    picture: pictureIn(body),
    slug,
    name,
    first: one(fields.first_name) || name.split(" ")[0]!,
    tags,
    title: one(fields.title),
    city: plain(one(fields.city)),
    phone: one(fields.mobile) || one(fields.phone),
    email: one(fields.email),
    birthday: one(fields.birthday),
    anniversary: one(fields.anniversary),
    deathday: one(fields.deathday),
    skills: many(fields.skills),
    interests: many(fields.interests),
    aliases: [...many(fields.aliases), fileTitle],
    notes: bullets(body, "notes").map(plain).filter(Boolean),
    lifeEvents: bullets(body, "life events").map(plain).filter(Boolean),
    links: bullets(body, "people").flatMap((line) => parseLink(line) ?? []),
    positions: bullets(body, "positions").map(parsePosition).filter((p) => p.title),
    snoozedUntil: isDate(one(fields.snoozed_until)) ? one(fields.snoozed_until) : "",
    ...(keepInTouch > 0 && { keepInTouch }),
    ...(isDate(lastContact) && { lastContact }),
    ...(followUp && { followUp }),
    finished: finishedIn(body, slug),
  };
}

/** What a next step without a title is called. */
export const UNTITLED = "Follow up";

/** The one next step for someone. Without a date there is nothing to show it on, so it waits until it has one. */
function followUpIn(fields: Fields, person: string): FollowUp | undefined {
  const due = one(fields.followup_date);
  if (!isDate(due)) return undefined;
  return { title: plain(one(fields.followup_title)) || UNTITLED, person, due, done: "" };
}

const finishedIn = (body: string, person: string): FollowUp[] => bullets(body, "notes").flatMap((line) => {
  const { done, title } = finishedNote(line) ?? {};
  return done && title ? { title: plain(title), person, due: done, done } : [];
});

/** Reads "[x] 2026-12-31: Book coffee". */
export function finishedNote(line: string): { done: string; title: string } | undefined {
  const [, done = "", title = ""] = /^\[x\] (\d{4}-\d{2}-\d{2}): (.+)$/i.exec(line) ?? [];
  return isDate(done) ? { done, title } : undefined;
}

/** Reads "2026-12-31: Likes oak". */
export function datedNote(line: string): { date: string; text: string } | undefined {
  const [, date = "", text = ""] = /^(\d{4}-\d{2}-\d{2}): (.+)$/.exec(line) ?? [];
  return isDate(date) ? { date, text } : undefined;
}

/** The opening words of a conversation, for the person's page. */
export async function readLastConversation(person: Person): Promise<string> {
  if (!person.lastFile) return "";
  const text = await readFile(person.lastFile, "utf8").catch(() => "");
  const words = plain(parseNote(text).body.replace(/^#+ .*$/gm, ""));
  return words.length > 280 ? words.slice(0, 280).replace(/\s+\S*$/, "") + "…" : words;
}

async function list(folder: string) {
  try {
    return await readdir(folder, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

/** Runs `work` over `items` a few at a time, so thousands of notes don't exhaust file handles. */
async function each<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = items.values();
  await Promise.all(Array.from({ length: 32 }, async () => { for (const item of queue) await work(item); }));
}

/** One unreadable note is listed as skipped; it never takes the app down. */
async function readText(path: string, skipped: string[], use: (text: string) => void): Promise<void> {
  try {
    use(await readFile(path, "utf8"));
  } catch {
    skipped.push(path);
  }
}

export const followUpKey = ({ person, title }: FollowUp): string => `${person} ${title}`;

/** Everyone's next step and what was ticked off, soonest first. `wasDue` has the day for the ones ticked off since HAL started. */
export const followUpsOf = (people: Iterable<Person>, wasDue: Map<string, string> = new Map()): FollowUp[] => [...people]
  .flatMap((person) => [...(person.followUp ? [person.followUp] : []), ...person.finished.map((f) => ({ ...f, due: wasDue.get(followUpKey(f)) ?? f.due }))])
  .sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title));

/** What the note says now, which may be newer than what HAL last read. */
export async function rereadFollowUps(person: Person): Promise<void> {
  const { fields, body } = parseNote(await readFile(person.path, "utf8"));
  const followUp = followUpIn(fields, person.slug);
  if (followUp) person.followUp = followUp;
  else delete person.followUp;
  person.finished = finishedIn(body, person.slug);
  person.notes = bullets(body, "notes").map(plain).filter(Boolean);
}

export async function readNotes(folder: string, today: string): Promise<Notes> {
  const notes: Notes = { people: new Map(), followUps: [], skipped: [] };
  const peopleFolder = join(folder, "People");
  const entries = await list(peopleFolder);
  if (!entries.length) throw new Error(`No people found in ${peopleFolder}`);
  const found: Person[] = [];
  const pictures = new Pictures();
  const addPictures = async (path: string, files?: Awaited<ReturnType<typeof list>>): Promise<void> => {
    for (const file of files ?? await list(path)) {
      if (file.isFile() && isImage(file.name)) pictures.add(join(path, file.name));
      else if (file.isDirectory() && file.name.toLowerCase() === "media") await addPictures(join(path, file.name));
    }
  };
  await addPictures(peopleFolder, entries);
  await addPictures(join(folder, "Attachments"));

  await each(entries.filter((entry) => entry.isDirectory() && entry.name.toLowerCase() !== "media"), async (entry) => {
    const path = join(peopleFolder, entry.name);
    const inside = await list(path);
    await addPictures(path, inside);
    const files = inside.filter((file) => file.isFile() && file.name.endsWith(".md")).map((file) => file.name);
    const newest = files
      .filter((file) => { const date = CONVERSATION.exec(file)?.[1]; return date && isDate(date) && date <= today; })
      .sort().at(-1);
    for (const file of files.filter((name) => !CONVERSATION.test(name))) {
      await readText(join(path, file), notes.skipped, (text) => {
        const person = parsePerson(text, file);
        if (!person) return;
        person.path = join(path, file);
        // Folders such as People/others hold many people, so dated files count only in a person's own folder.
        if (newest && person.slug === entry.name) {
          const date = newest.slice(0, 10);
          person.lastFile = join(path, newest);
          if (!person.lastContact || date > person.lastContact) person.lastContact = date;
        }
        found.push(person);
      });
    }
  });

  found.sort((a, b) => a.path.localeCompare(b.path));
  const byName = new Map<string, string>();
  for (const person of found) {
    if (notes.people.has(person.slug)) {
      notes.skipped.push(person.path);
      continue;
    }
    notes.people.set(person.slug, person);
    for (const name of [person.name, ...person.aliases]) {
      const key = name.toLowerCase();
      if (!byName.has(key)) byName.set(key, person.slug);
    }
  }
  for (const person of notes.people.values()) {
    person.picture = pictures.find(person.path, person.picture, person.slug) ?? "";
    for (const link of person.links) {
      const slug = byName.get(link.name.toLowerCase());
      if (slug) link.slug = slug;
    }
  }

  // A name that isn't linked counts as a company once some other note links to it, and a linked person never does.
  const companies = new Map<string, Company>();
  for (const { positions } of notes.people.values()) {
    for (const position of positions) {
      if (!position.company) continue;
      if (byName.has(position.company.name.toLowerCase())) delete position.company;
      else if (!companies.has(position.company.slug)) companies.set(position.company.slug, position.company);
    }
  }
  for (const { positions } of notes.people.values()) {
    for (const position of positions) {
      const known = companies.get(position.company?.slug ?? companyOf(position.where.split(",")[0]!).slug);
      if (known) position.company = known;
    }
  }

  notes.followUps = followUpsOf(notes.people.values());
  return notes;
}
