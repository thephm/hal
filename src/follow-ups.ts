// The only code that writes to the notes folder, and only to Follow-ups.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stringify } from "yaml";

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

export async function setDone(folder: string, id: string, done: string | undefined): Promise<void> {
  const path = join(folder, "Follow-ups", `${id}.md`);
  const text = withDone(await readFile(path, "utf8"), done);
  // Write beside it and swap, so a crash or a sync never sees half a note.
  const draft = join(folder, "Follow-ups", `.${randomUUID()}.tmp`);
  try {
    await writeFile(draft, text);
    await rename(draft, path);
  } catch (error) {
    await rm(draft, { force: true });
    throw error;
  }
}
