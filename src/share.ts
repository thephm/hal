// Makes a file about one person to give to someone else, holding only what was ticked.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { stringify } from "yaml";
import { format } from "./dates.ts";
import { finishedNote, type Person } from "./notes.ts";
import { monthDay } from "./occasions.ts";
import { sharedPicture } from "./pictures.ts";
import { traitWords } from "./traits.ts";
import { employer, workText } from "./work.ts";

export const FORMATS = {
  vcf: { name: "VCF", type: "text/vcard; charset=utf-8" },
  txt: { name: "Text", type: "text/plain; charset=utf-8" },
  md: { name: "Markdown", type: "text/markdown; charset=utf-8" },
  pdf: { name: "PDF", type: "application/pdf" },
} as const;
export type Format = keyof typeof FORMATS;
export const isFormat = (word: string): word is Format => Object.hasOwn(FORMATS, word);

/** What starts out unticked. */
export const PRIVATE: ReadonlySet<string> = new Set(["notes", "followups"]);

/** One thing that can be ticked: a single value, or a list under its own heading. */
interface Piece { id: string; name: string; lines: string[]; list?: boolean }

const wholeDay = (date: string): string => {
  const on = monthDay(date);
  return on ? format(`${on.year ?? 2000}-${on.day}`, { month: "long", day: "numeric", ...(on.year && { year: "numeric" }) }) : "";
};
const capital = (text: string): string => text && text[0]!.toUpperCase() + text.slice(1);
const joined = (...parts: (string | undefined | false)[]): string => parts.filter(Boolean).join(", ");

/** A ticked-off follow-up is kept among the notes, but it is shared as a follow-up. */
function pieces(person: Person): Piece[] {
  const { followUp } = person;
  const one = (id: string, name: string, value: string): Piece => ({ id, name, lines: [value].filter(Boolean) });
  const list = (id: string, name: string, lines: string[]): Piece => ({ id, name, lines, list: true });
  return [
    one("job", "Job", joined(person.title, capital(workText(person) ?? ""))),
    one("city", "City", person.city),
    one("phone", "Phone", person.phone),
    one("email", "Email", person.email),
    one("birthday", "Birthday", wholeDay(person.birthday)),
    one("anniversary", "Anniversary", wholeDay(person.anniversary)),
    one("deathday", "Death day", wholeDay(person.deathday)),
    list("skills", "Skills", person.skills.map(traitWords).filter(Boolean)),
    list("interests", "Interests", person.interests.map(traitWords).filter(Boolean)),
    list("work", "Positions", person.positions.map((p) => joined(p.title, p.where, p.when))),
    list("connections", "Connections", person.links.map((link) => joined(link.name, link.role))),
    list("notes", "Notes", person.notes.filter((line) => !finishedNote(line))),
    list("followups", "Follow-ups", [
      ...(followUp ? [`${followUp.title}, due ${wholeDay(followUp.due)}`] : []),
      ...person.finished.map((f) => `${f.title}, done ${wholeDay(f.done)}`),
    ]),
  ].filter((piece) => piece.lines.length > 0);
}

/** What can be ticked for this person, with a taste of each. Only what their note has. */
export const shareable = (person: Person): { id: string; name: string; sample: string }[] => [
  ...(person.picture ? [{ id: "picture", name: "Picture", sample: "" }] : []),
  ...pieces(person).map(({ id, name, lines }) => ({ id, name, sample: lines.join("; ").slice(0, 120) })),
];

export const fileName = (person: Person, as: Format): string =>
  `${person.name.replace(/[\\/:*?"<>|\p{Cc}\s]+/gu, " ").replace(/^[. ]+|[. ]+$/g, "") || "person"}.${as}`;

/** Dates need a word to say what they are. A job, city, number or address speaks for itself. */
const LABELLED: ReadonlySet<string> = new Set(["birthday", "anniversary", "deathday"]);

function asText(name: string, chosen: Piece[]): string {
  const facts = chosen.filter((p) => !p.list).map((p) => LABELLED.has(p.id) ? `${p.name}: ${p.lines[0]}` : p.lines[0]!);
  const lists = chosen.filter((p) => p.list).map((p) => `${p.name}\n${p.lines.map((line) => `- ${line}`).join("\n")}`);
  return [[name, ...facts].join("\n"), ...lists].join("\n\n") + "\n";
}

/**
 * A person note laid out as hal_md's templates/Person.md, so it can go straight into another folder of notes.
 * Whatever wasn't ticked, or HAL doesn't read, stays as empty as the template has it.
 */
function asMarkdown(person: Person, chosen: Piece[]): string {
  const has = new Set(chosen.map(({ id }) => id));
  const value = (text: string | undefined) => text ? ` ${stringify(text, { lineWidth: 0 }).trimEnd()}` : "";
  const one = (field: string, text?: string | false) => `${field}:${value(text || "")}`;
  const list = (field: string, items: string[]) => [`${field}:`, ...(items.length ? items : [""]).map((item) => `  -${value(item)}`)];
  const section = (heading: string, lines: string[], none = "-") => `## ${heading}\n\n${lines.map((line) => `- ${line}`).join("\n") || none}`;
  const { first, last } = names(person), company = has.has("job") && employer(person);
  const followUp = has.has("followups") && person.followUp;
  const positions = person.positions.map((p) => {
    const where = p.company && p.where.startsWith(p.company.name) ? `[[${p.company.name}]]${p.where.slice(p.company.name.length)}` : p.where;
    return [joined(p.title, where, p.current ? p.when.replace(/ to now$/, " to") : p.when), p.current && "#current", p.retired && "#retired"].filter(Boolean).join(" ");
  });
  return ["---",
    "tags:", "  - person",
    one("first_name", first), one("last_name", last),
    ...list("aliases", []),
    one("slug", person.slug),
    one("birthday", has.has("birthday") && person.birthday),
    ...(["anniversary", "deathday"] as const).filter((day) => has.has(day)).map((day) => one(day, person[day])),
    one("title", has.has("job") && person.title),
    ...list("skills", has.has("skills") ? person.skills : []),
    ...list("interests", has.has("interests") ? person.interests : []),
    ...list("organizations", company ? [company.slug] : []),
    "url:",
    one("email", has.has("email") && person.email),
    one("mobile", has.has("phone") && person.phone),
    "phone:", "x_id:", "linkedin_id:",
    one("city", has.has("city") && person.city),
    "province:", "country:",
    one("followup_title", followUp && followUp.title), one("followup_date", followUp && followUp.due),
    "---\n",
  ].join("\n") + "\n" + [
    `# ${person.name}`,
    "## Bio\n\n>", "## References\n\n1.",
    section("Life Events", []),
    section("People", has.has("connections") ? person.links.map((link) => `[[${link.name}]]${link.role && ` - ${link.role}`}`) : []),
    section("Positions", has.has("work") ? positions : []),
    section("Notes", person.notes.filter((line) => has.has(finishedNote(line) ? "followups" : "notes"))),
  ].join("\n\n") + "\n";
}

/** The name in the two parts that address books and notes keep it in. */
function names({ name, first }: Person): { first: string; last: string } {
  return name.startsWith(`${first} `) ? { first, last: name.slice(first.length + 1) } : { first: name, last: "" };
}

/** Lines hold at most 75 bytes; the rest goes on, after a space, on the next. A letter is never cut in two. */
function foldLine(line: string): string {
  let out = "", room = 75;
  for (const letter of line) {
    const size = Buffer.byteLength(letter);
    if (size > room) { out += "\r\n "; room = 74; }
    out += letter;
    room -= size;
  }
  return out;
}

/** Version 3.0, which every phone and address book reads: https://www.rfc-editor.org/rfc/rfc2426 */
function asCard(person: Person, chosen: Piece[], picture?: Buffer): string {
  const has = new Set(chosen.map(({ id }) => id));
  const safe = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
  const born = has.has("birthday") && monthDay(person.birthday);
  const { first, last } = names(person);
  // A card has no place of its own for these.
  const rest = chosen.filter((p) => p.list || (LABELLED.has(p.id) && p.id !== "birthday") || (p.id === "job" && !employer(person)))
    .map((p) => p.list ? `${p.name}:\n${p.lines.map((line) => `- ${line}`).join("\n")}` : `${p.name}: ${p.lines[0]}`);
  return [
    "BEGIN:VCARD", "VERSION:3.0",
    `N:${safe(last)};${safe(first)};;;`,
    `FN:${safe(person.name)}`,
    has.has("job") && person.title && `TITLE:${safe(person.title)}`,
    has.has("job") && employer(person) && `ORG:${safe(employer(person)!.name)}`,
    has.has("phone") && `TEL;TYPE=CELL:${safe(person.phone)}`,
    has.has("email") && `EMAIL;TYPE=INTERNET:${safe(person.email)}`,
    has.has("city") && `ADR;TYPE=HOME:;;;${safe(person.city)};;;`,
    // Two dashes stand for a year that isn't known, which Android and Apple both write.
    born && `BDAY:${born.year ?? "-"}-${born.day}`,
    rest.length > 0 && `NOTE:${safe(rest.join("\n\n"))}`,
    picture && `PHOTO;ENCODING=b;TYPE=JPEG:${picture.toString("base64")}`,
    "END:VCARD",
  ].filter((line) => line !== false && line !== "" && line !== undefined).map((line) => foldLine(line as string) + "\r\n").join("");
}

const require = createRequire(import.meta.url);
async function asPdf(name: string, chosen: Piece[], picture?: Buffer): Promise<Buffer> {
  // Loaded only when a PDF is asked for, so HAL starts as fast as before.
  const { default: PDFDocument } = await import("pdfkit");
  const doc = new PDFDocument({ size: "LETTER", margin: 56, info: { Title: name } });
  const made = new Promise<Buffer>((done, fail) => {
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk)).on("end", () => done(Buffer.concat(chunks))).on("error", fail);
  });
  // The fonts the pages use hold one alphabet each, and can't go in a PDF. These have Latin, Greek and Cyrillic together.
  for (const weight of ["Regular", "SemiBold"]) doc.registerFont(weight, await readFile(require.resolve(`@ibm/plex-sans/fonts/complete/woff/IBMPlexSans-${weight}.woff`)));
  const write = (text: string, size: number, weight = 400, colour = "#1b1e22", options: PDFKit.Mixins.TextOptions = {}) =>
    doc.font(weight === 400 ? "Regular" : "SemiBold").fontSize(size).fillColor(colour).text(text.normalize("NFC").replace(/\p{Extended_Pictographic}\uFE0F?/gu, ""), options);

  const { left, top } = doc.page.margins, wide = doc.page.width - left * 2, FACE = 84, GAP = 18;
  const beside = picture ? FACE + GAP : 0;
  if (picture) doc.save().circle(left + FACE / 2, top + FACE / 2, FACE / 2).clip().image(picture, left, top, { width: FACE }).restore();
  doc.x = left + beside;
  doc.y = top;
  const job = chosen.find(({ id }) => id === "job");
  write(name, 24, 600, undefined, { width: wide - beside });
  if (job) write(job.lines[0]!, 12, 400, "#5a626b", { width: wide - beside });
  doc.x = left;
  doc.y = Math.max(doc.y + 16, picture ? top + FACE + 20 : 0);

  for (const { name: label, lines } of chosen.filter((p) => !p.list && p !== job)) {
    // Both halves of a line must land on the same page.
    if (doc.y > doc.page.height - 90) doc.addPage();
    const y = doc.y;
    write(label, 11, 400, "#5a626b", { width: 90 });
    doc.x = left + 96;
    doc.y = y;
    write(lines[0]!, 11, 400, undefined, { width: wide - 96 });
    doc.x = left;
    doc.y += 4;
  }
  for (const { name: heading, lines } of chosen.filter((p) => p.list)) {
    if (doc.y > doc.page.height - 120) doc.addPage();
    doc.y += 12;
    write(heading, 14, 600);
    doc.y += 2;
    for (const line of lines) {
      if (doc.y > doc.page.height - 75) doc.addPage();
      const y = doc.y;
      write("•", 11);
      doc.x = left + 14;
      doc.y = y;
      write(line, 11, 400, undefined, { width: wide - 14 });
      doc.x = left;
      doc.y += 3;
    }
  }
  doc.end();
  return made;
}

/** `wanted` holds the ids that were ticked; anything unknown is left out. */
export async function shareFile(person: Person, as: Format, wanted: ReadonlySet<string>): Promise<{ type: string; data: string | Buffer }> {
  const chosen = pieces(person).filter(({ id }) => wanted.has(id));
  const picture = wanted.has("picture") && person.picture && (as === "vcf" || as === "pdf")
    ? await sharedPicture(person.picture).catch(() => undefined) : undefined;
  const data = as === "vcf" ? asCard(person, chosen, picture)
    : as === "pdf" ? await asPdf(person.name, chosen, picture)
    : as === "md" ? asMarkdown(person, chosen) : asText(person.name, chosen);
  return { type: FORMATS[as].type, data };
}

/** Shows a Share button for the kinds of file this browser can hand to another app. Text goes as words, ready to paste in a message. */
export const SHARE_SCRIPT = `{
const form = document.querySelector(".sharing"), button = form?.querySelector("[data-share]");
if (button && navigator.canShare) {
  const words = () => ["txt", "md"].includes(form.as.value);
  const ready = (data, type) => words() ? { text: data } : { files: [new File([data], document.querySelector("h1").textContent.replace(/^Share /, "") + "." + form.as.value, { type })] };
  const look = () => { button.hidden = !navigator.canShare(ready(words() ? "x" : new Blob(["x"]), form.as.value === "pdf" ? "application/pdf" : "text/vcard")); };
  form.addEventListener("change", look);
  look();
  button.onclick = async () => {
    try {
      const answer = await fetch(form.action + "?" + new URLSearchParams(new FormData(form)));
      if (!answer.ok) throw 0;
      await navigator.share(ready(words() ? await answer.text() : await answer.blob(), "application/pdf"));
    } catch (error) {
      if (error?.name !== "AbortError") form.requestSubmit();
    }
  };
}
}`;
