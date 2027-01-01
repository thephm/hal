// The only code that writes to the notes folder: the files in Follow-ups, and the
// list tag in a person's note.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isScalar, isSeq, parseDocument, stringify } from "yaml";
import { isList } from "./lists.ts";

export const MAX_TITLE = 200;

/** A file name that Windows, Android and Obsidian links all accept. */
export function fileNameFor(due: string, title: string): string {
  const words = title.replace(/[\\/:*?"<>|#^[\]\p{C}]/gu, " ").replace(/\s+/g, " ").trim();
  const short = [...words].slice(0, 80).join("").replace(/[. ]+$/, "");
  return `${due} ${short}`.trim();
}

export async function addFollowUp(folder: string, person: string, title: string, due: string): Promise<void> {
  const target = join(folder, "Follow-ups");
  await mkdir(target, { recursive: true });
  const text = `---\n${stringify({ tags: ["follow-up"], people: [person], due })}---\n\n# ${title}\n`;
  const name = fileNameFor(due, title);
  for (let n = 1; ; n++) {
    try {
      // "wx" fails rather than replace a note that is already there.
      return await writeFile(join(target, `${name}${n > 1 ? ` ${n}` : ""}.md`), text, { flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}

/** Sets or clears the `done` line and leaves every other character of the note alone. */
export function withDone(text: string, done: string | undefined): string {
  const match = /^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n)(---[ \t]*(?:\r?\n|$))/.exec(text);
  if (!match) throw new Error("The note has no frontmatter");
  const [all, open, fields, newline, close] = match as unknown as [string, string, string, string, string];
  const lines = fields.split(/\r?\n/).filter((line) => !/^done[ \t]*:/.test(line));
  if (done) lines.push(`done: ${done}`);
  return open + lines.join(newline) + newline + close + text.slice(all.length);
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

export function setDone(folder: string, id: string, done: string | undefined): Promise<void> {
  return replaceNote(join(folder, "Follow-ups", `${id}.md`), (text) => withDone(text, done));
}

const listOf = (tag: unknown) => String(tag).trim().replace(/^#/, "").toLowerCase();

/** Puts one list tag in place of any others, or none, and leaves the rest of the note alone. */
export function withList(text: string, list: string | undefined): string {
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
    splice(at(tags)[0], at(tags)[1], [...kept, ...(list ? [list] : [])].join(", "));
  } else if (isSeq(tags) && tags.items.length) {
    const items = tags.items;
    const old = items.flatMap((item, i) => (isScalar(item) && isList(listOf(item.value)) ? [i] : []));
    const lineStart = (i: number) => after.lastIndexOf("\n", at(items[i])[0] - 1) + 1;
    // Last to first, so the earlier positions stay right.
    for (const i of old.toReversed()) {
      const [start, end] = at(items[i]);
      if (list && i === old[0]) splice(start, end, list);
      else if (!tags.flow) {
        const newline = after.indexOf("\n", end);
        if (newline < 0) splice(lineStart(i) - 1, after.length, "");
        else splice(lineStart(i), newline + 1, "");
      } else if (i > 0) splice(at(items[i - 1])[1], end, "");
      else splice(start, items[1] ? at(items[1])[0] : end, "");
    }
    if (list && !old.length) {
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
  if (!same || split(now.tags).filter(isList).join() !== (list ?? "")) throw new Error("Could not change the list safely");
  return text.slice(0, match[1]!.length) + after + text.slice(match[1]!.length + fields.length);
}

export function setList(path: string, list: string | undefined): Promise<void> {
  return replaceNote(path, (text) => withList(text, list));
}
