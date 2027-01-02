// The only code that writes to the notes folder. In a person's note it changes the list tag, the next step
// (`followup_title` and `followup_date`), `snoozed_until`, `last_contact`, added or removed `skills` and `interests`, and new lines under "## Notes".
import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isScalar, isSeq, parseDocument, stringify } from "yaml";
import { isList } from "./lists.ts";
import { bullets, finishedNote, many, parseNote, plain, UNTITLED } from "./notes.ts";
import { type Trait, traitKey } from "./traits.ts";

export const MAX_TITLE = 200;
export const MAX_NOTE = 1000;

type Line = "snoozed_until" | "last_contact" | "followup_title" | "followup_date";

/** Sets one line, such as `last_contact: 2026-12-31`, or takes it out, and leaves every other character of the note alone. */
export function withLine(text: string, field: Line, value: string | undefined): string {
  const match = /^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n)(---[ \t]*(?:\r?\n|$))/.exec(text);
  if (!match) throw new Error("The note has no frontmatter");
  const [all, open, fields, newline, close] = match as unknown as [string, string, string, string, string];
  const named = new RegExp(`^${field}[ \\t]*:`);
  const before = fields.split(/\r?\n/);
  const at = before.findIndex((line) => named.test(line));
  // A value written over several lines has its later ones indented; they go with it.
  let inside = false;
  const lines = before.filter((line) => !(inside = named.test(line) || (inside && /^[ \t]+\S/.test(line))));
  if (value !== undefined) lines.splice(at < 0 ? lines.length : at, 0, `${field}:${value && ` ${value}`}`);
  return open + lines.join(newline) + newline + close + text.slice(all.length);
}

/** Puts a next step in the note, in place of the one there, or empties its two fields. No other field may change. */
export function withFollowUp(text: string, title: string, due: string): string {
  const quoted = title && stringify(title, { lineWidth: 0 }).trimEnd();
  const after = withLine(withLine(text, "followup_title", quoted), "followup_date", due);
  const split = ({ followup_title, followup_date, ...others }: Record<string, unknown>) => JSON.stringify([others, followup_title ?? "", followup_date ?? ""]);
  if (split(parseNote(after).fields) !== split({ ...parseNote(text).fields, followup_title: title, followup_date: due })) {
    throw new Error("Could not save the follow-up safely");
  }
  return after;
}

/** Turns the next step into a checked line at the top of "## Notes", and leaves its two fields empty for the next one. */
export function withDone(text: string, done: string): string {
  const title = String(parseNote(text).fields.followup_title ?? "").replace(/\s+/g, " ").trim() || UNTITLED;
  return withFollowUp(withNote(text, `[x] ${done}: ${title}`), "", "");
}

/** Takes that line out again, and puts the next step back. */
export function withUndone(text: string, done: string, title: string, due: string): string {
  const { body } = parseNote(text);
  const at = bullets(body, "notes").findIndex((line) => { const was = finishedNote(line); return was?.done === done && plain(was.title) === title; });
  if (at < 0) throw new Error("That follow-up isn't in the notes");
  const raw = bullets(body, "notes")[at]!;
  const lines = body.split(/(?<=\n)/);
  const heading = lines.findIndex((line) => line.trim().toLowerCase() === "## notes");
  const gone = lines.findIndex((line, i) => i > heading && /^[-*] +(.+)$/.exec(line.trimEnd())?.[1]?.trim() === raw);
  const after = lines.toSpliced(gone, 1).join("");
  if (gone < 0 || JSON.stringify(bullets(after, "notes")) !== JSON.stringify(bullets(body, "notes").toSpliced(at, 1))) throw new Error("Could not undo safely");
  return withFollowUp(text.slice(0, text.length - body.length) + after, finishedNote(raw)!.title, due);
}

/** Writes beside the note and swaps, so a crash or a sync never sees half of one. */
async function replaceNote(path: string, change: (text: string) => string): Promise<void> {
  const text = change(await readFile(path, "utf8"));
  const draft = join(dirname(path), `.${randomUUID()}.tmp`);
  try {
    await writeFile(draft, text);
    await rename(draft, path);
  } catch (error) {
    await rm(draft, { force: true });
    throw error;
  }
}

export function setFollowUp(path: string, title: string, due: string): Promise<void> {
  return replaceNote(path, (text) => withFollowUp(text, title, due));
}

export function setDone(path: string, done: string): Promise<void> {
  return replaceNote(path, (text) => withDone(text, done));
}

export function setUndone(path: string, done: string, title: string, due: string): Promise<void> {
  return replaceNote(path, (text) => withUndone(text, done, title, due));
}

/** Keeps someone off Losing touch until a day, or puts them back. */
export function setSnooze(path: string, until: string | undefined): Promise<void> {
  return replaceNote(path, (text) => withLine(text, "snoozed_until", until));
}

const listOf = (tag: unknown) => String(tag).trim().replace(/^#/, "").toLowerCase();

/** Puts one list tag in place of any others, and leaves the rest of the note alone. */
export function withList(text: string, list: string): string {
  const match = /^(\uFEFF?---\r?\n)([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) throw new Error("The note has no frontmatter");
  const fields = match[2]!;
  const options = { logLevel: "silent" } as const;
  const before = parseDocument(fields, options);
  const tags = before.get("tags", true);
  let after = fields;
  const splice = (from: number, to: number, words: string) => { after = after.slice(0, from) + words + after.slice(to); };
  const at = (node: unknown) => (node as { range: [number, number, number] }).range;

  if (isScalar(tags)) {
    const kept = String(tags.value).split(",").map((tag) => tag.trim()).filter((tag) => tag && !isList(listOf(tag)));
    splice(at(tags)[0], at(tags)[1], [...kept, list].join(", "));
  } else if (isSeq(tags) && tags.items.length) {
    const items = tags.items;
    const old = items.flatMap((item, i) => (isScalar(item) && isList(listOf(item.value)) ? [i] : []));
    const lineStart = (i: number) => after.lastIndexOf("\n", at(items[i])[0] - 1) + 1;
    // Last to first, so the earlier positions stay right.
    for (const i of old.toReversed()) {
      const [start, end] = at(items[i]);
      if (i === old[0]) splice(start, end, list);
      else if (!tags.flow) {
        const newline = after.indexOf("\n", end);
        if (newline < 0) splice(lineStart(i) - 1, after.length, "");
        else splice(lineStart(i), newline + 1, "");
      } else splice(at(items[i - 1])[1], end, "");
    }
    if (!old.length) {
      const last = items.length - 1;
      const [start, end] = at(items[last]);
      if (tags.flow) splice(end, end, `, ${list}`);
      else {
        const newline = after.includes("\r\n") ? "\r\n" : "\n";
        const line = newline + after.slice(lineStart(last), start) + list;
        const next = after.indexOf(newline, end);
        splice(next < 0 ? after.length : next, next < 0 ? after.length : next, line);
      }
    }
  } else throw new Error("The note has no tags");

  // Read it back: the list must be the only thing that changed.
  const was = before.toJS() as Record<string, unknown>;
  const now = parseDocument(after, options).toJS() as Record<string, unknown>;
  const split = (value: unknown) => (Array.isArray(value) ? value : String(value).split(",")).map(listOf);
  const others = (value: unknown) => split(value).filter((tag) => !isList(tag));
  const same = JSON.stringify({ ...was, tags: others(was.tags) }) === JSON.stringify({ ...now, tags: others(now.tags) });
  if (!same || split(now.tags).filter(isList).join() !== list) throw new Error("Could not change the list safely");
  return text.slice(0, match[1]!.length) + after + text.slice(match[1]!.length + fields.length);
}

export function setList(path: string, list: string): Promise<void> {
  return replaceNote(path, (text) => withList(text, list));
}

/** Adds to the end of a list such as `skills`, however it is written, and leaves the rest of the note alone. */
export function withItem(text: string, field: Trait, item: string): string {
  const match = /^(\uFEFF?---\r?\n)([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) throw new Error("The note has no frontmatter");
  const fields = match[2]!;
  const options = { logLevel: "silent" } as const;
  const before = parseDocument(fields, options);
  const list = before.get(field, true);
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const quoted = stringify(item).trimEnd();
  const put = (from: number, to: number, words: string) => fields.slice(0, from) + words + fields.slice(to);
  const lineEnd = (at: number) => { const end = fields.indexOf(newline, at); return end < 0 ? fields.length : end; };
  const at = (node: unknown) => (node as { range: [number, number, number] }).range;
  const name = new RegExp(`^${field}[ \\t]*:`, "m").exec(fields);
  let after: string;
  if (!name) after = `${fields}${newline}${field}:${newline}  - ${quoted}`;
  else if (isSeq(list) && list.flow) {
    const last = list.items.at(-1);
    const end = last ? at(last)[1] : at(list)[0] + 1;
    after = put(end, end, `${last ? ", " : ""}${quoted}`);
  } else if (isSeq(list)) {
    const [start, end] = at(list.items.at(-1));
    const dash = fields.lastIndexOf("-", start - 1);
    const lead = fields.slice(fields.lastIndexOf("\n", dash) + 1, dash);
    // The template leaves an empty "- "; fill it in.
    if (end === start) after = put(dash + 1, lineEnd(dash), ` ${quoted}`);
    else after = put(lineEnd(end), lineEnd(end), `${newline}${lead}- ${quoted}`);
  } else if (isScalar(list) && typeof list.value === "string" && list.value.trim()) after = put(at(list)[0], at(list)[1], `${list.value}, ${item}`);
  else after = put(lineEnd(name.index), lineEnd(name.index), `${newline}  - ${quoted}`);

  // Read it back: the new one must be the only thing that changed.
  const was = before.toJS() as Record<string, unknown>;
  const now = parseDocument(after, options).toJS() as Record<string, unknown>;
  const same = JSON.stringify({ ...was, [field]: [...many(was[field]), item] }) === JSON.stringify({ ...now, [field]: many(now[field]) });
  if (!same) throw new Error(`Could not add to ${field} safely`);
  return text.slice(0, match[1]!.length) + after + text.slice(match[1]!.length + fields.length);
}

export function addItems(path: string, field: Trait, items: string[]): Promise<void> {
  return replaceNote(path, (text) => items.reduce((note, item) => withItem(note, field, item), text));
}

/** Takes one out of a list such as `skills`, in whatever spelling it has there, and leaves the rest of the note alone. */
export function withoutItem(text: string, field: Trait, key: string): string {
  const match = /^(\uFEFF?---\r?\n)([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) throw new Error("The note has no frontmatter");
  const fields = match[2]!;
  const options = { logLevel: "silent" } as const;
  const before = parseDocument(fields, options);
  const list = before.get(field, true);
  const at = (node: unknown) => (node as { range: [number, number, number] }).range;
  const gone = (item: unknown) => isScalar(item) && traitKey(String(item.value)) === key;
  let after = fields;
  const cut = (from: number, to: number, words = "") => { after = after.slice(0, from) + words + after.slice(to); };
  if (isScalar(list) && list.value !== null) cut(at(list)[0], at(list)[1], String(list.value).split(",").filter((item) => traitKey(item) !== key).join(",").trim());
  else if (isSeq(list)) {
    // Last to first, so the earlier positions stay right.
    for (let i = list.items.length - 1; i >= 0; i--) {
      if (!gone(list.items[i])) continue;
      const [start, end] = at(list.items[i]);
      if (list.flow) {
        const kept = list.items.slice(0, i).some((item) => !gone(item));
        const next = list.items[i + 1];
        if (kept) cut(at(list.items[i - 1])[1], end);
        else cut(start, next ? at(next)[0] : end);
      } else {
        const line = after.lastIndexOf("\n", after.lastIndexOf("-", start - 1)) + 1;
        const newline = after.indexOf("\n", end);
        if (newline < 0) cut(line - (after[line - 2] === "\r" ? 2 : 1), after.length);
        else cut(line, newline + 1);
      }
    }
  }

  // Read it back: that one must be the only thing that changed.
  const was = before.toJS() as Record<string, unknown>;
  const now = parseDocument(after, options).toJS() as Record<string, unknown>;
  const left = many(was[field]).filter((item) => traitKey(item) !== key);
  if (JSON.stringify({ ...was, [field]: left }) !== JSON.stringify({ ...now, [field]: many(now[field]) })) throw new Error(`Could not remove from ${field} safely`);
  return text.slice(0, match[1]!.length) + after + text.slice(match[1]!.length + fields.length);
}

export function removeItem(path: string, field: Trait, key: string): Promise<void> {
  return replaceNote(path, (text) => withoutItem(text, field, key));
}

/** Records that you were in touch, which also ends any wait for a reminder. */
export function setTalked(path: string, date: string): Promise<void> {
  return replaceNote(path, (text) => withLine(withLine(text, "last_contact", date), "snoozed_until", undefined));
}

/** Adds a bullet at the top of "## Notes", or starts that section at the end of the file. */
export function withNote(text: string, note: string): string {
  const { body } = parseNote(text);
  const head = text.slice(0, text.length - body.length);
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = body.split(/\r?\n/);
  const bullet = `- ${note}`;
  const heading = lines.findIndex((line) => line.trim().toLowerCase() === "## notes");
  let after: string;
  if (heading < 0) {
    after = `${body.trimEnd()}${body.trim() ? newline + newline : ""}## Notes${newline}${newline}${bullet}${newline}`;
  } else {
    let at = heading + 1;
    while (at < lines.length && !lines[at]!.trim()) at++;
    const next = lines[at] ?? "";
    // The template leaves an empty bullet; fill it in. Otherwise go above what is there.
    const offset = (line: number) => body.split(/(?<=\n)/).slice(0, line).join("").length;
    if (/^[-*]\s*$/.test(next) && at < lines.length) after = body.slice(0, offset(at)) + bullet + body.slice(offset(at) + next.length);
    else if (/^[-*] /.test(next)) after = body.slice(0, offset(at)) + bullet + newline + body.slice(offset(at));
    else {
      const start = offset(heading) + lines[heading]!.length;
      after = `${body.slice(0, start)}${newline}${newline}${bullet}${body.slice(start) || newline}`;
    }
  }
  const expected = [note, ...bullets(body, "notes")];
  if (JSON.stringify(bullets(after, "notes")) !== JSON.stringify(expected)) throw new Error("Could not add the note safely");
  return head + after;
}

export function addNote(path: string, note: string): Promise<void> {
  return replaceNote(path, (text) => withNote(text, note));
}
