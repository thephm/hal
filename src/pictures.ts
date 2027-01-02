// People's pictures. Notes often hold full-size photos, far too big for a phone to load by the
// dozen, so HAL sends a small square copy. The copy is made once and kept in memory, never on disk.
import { stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import sharp from "sharp";

const IMAGE = /\.(?:jpe?g|png|webp|gif)$/i;
export const isImage = (file: string): boolean => IMAGE.test(file);

/** The first image under the person's heading, before the next one: ![[media/jane-doe.jpg|200]] or ![](media/jane-doe.jpg). */
export function pictureIn(body: string): string {
  const top = body.replace(/^\s*# .*$/m, "").split(/^#{1,6} /m)[0]!;
  for (const [, wiki, link] of top.matchAll(/!\[\[([^\]|#]+)[^\]]*\]\]|!\[[^\]]*\]\(\s*<?([^)>]+?)>?(?:\s+"[^"]*")?\s*\)/g)) {
    let target = (wiki ?? link)!.trim();
    try { if (link) target = decodeURIComponent(target); } catch { /* A stray % is part of the name. */ }
    if (isImage(target) && !/^[a-z]+:/i.test(target)) return target;
  }
  return "";
}

/** Finds the file a note means. Only files listed here are ever opened, so a link can't reach outside the notes. */
export class Pictures {
  readonly #paths = new Map<string, string>();
  readonly #names = new Map<string, string[]>();

  add(path: string): void {
    this.#paths.set(path.toLowerCase(), path);
    const name = basename(path).toLowerCase();
    this.#names.set(name, [...(this.#names.get(name) ?? []), path]);
  }

  /** The linked image, or else one named after the person, such as jane-doe.jpg. */
  find(note: string, linked: string, slug: string): string | undefined {
    const own = dirname(note);
    const near = (file: string) => {
      const name = basename(file);
      const same = this.#names.get(name.toLowerCase()) ?? [];
      return this.#paths.get(join(own, file).toLowerCase())
        ?? this.#paths.get(join(own, "media", name).toLowerCase())
        // Obsidian also finds a file by its name alone. Two with one name could be someone else's.
        ?? (same.length === 1 ? same[0] : undefined);
    };
    return (linked && near(linked)) || ["jpg", "jpeg", "png", "webp"].map((type) => near(`${slug}.${type}`)).find(Boolean);
  }
}

/** A bigger copy to send to someone. Every address book and PDF reader can show a JPEG. */
export const sharedPicture = (path: string): Promise<Buffer> =>
  sharp(path).rotate().resize(480, 480, { position: "attention" }).flatten({ background: "#fff" }).jpeg({ quality: 82 }).toBuffer();

const SIZE = 228; // The biggest place a picture shows is 76 points wide, on a screen with three dots to the point.
const small = new Map<string, { made: number; image: Promise<Buffer> }>();

export async function smallPicture(path: string): Promise<Buffer> {
  const { mtimeMs } = await stat(path);
  let copy = small.get(path);
  if (copy?.made !== mtimeMs) {
    const image = sharp(path).rotate().resize(SIZE, SIZE, { position: "attention" }).flatten({ background: "#fff" }).webp({ quality: 78 }).toBuffer();
    copy = { made: mtimeMs, image };
    small.set(path, copy);
  }
  return copy.image;
}
