// What each browser remembers about how HAL looks: light or dark, the colour, what is left off a page,
// and what opens a note.
// All of it is kept in cookies, so a phone and a computer can differ. Nothing here touches the notes.
import { type Look, lookFrom } from "./look.ts";

/** The first one is used until another is picked. The colours themselves are in style.css. */
export const ACCENTS = { purple: "Purple", blue: "Blue", teal: "Teal", rose: "Rose" } as const;
export type Accent = keyof typeof ACCENTS;
export const isAccent = (word: string): word is Accent => Object.hasOwn(ACCENTS, word);

/** What a person's note opens in. */
export const EDITORS = { obsidian: "Obsidian", app: "My .md app" } as const;
export type Editor = keyof typeof EDITORS;
export const isEditor = (word: string): word is Editor => Object.hasOwn(EDITORS, word);

/** What can be left off, by page. Each name is used in the cookie, so keep it once it is in use. */
export const PARTS = {
  Today: { week: "Dates along the top", touch: "Losing touch", waiting: "Waiting on you", special: "On this day", later: "Coming up" },
  "A person's page": {
    facts: "Last talked, next step and list", skills: "Skills", interests: "Interests", notes: "Notes", talk: "Last time",
    owed: "Follow-up", links: "Connections", work: "Positions", contact: "Contact",
  },
} as const;
type Parts = typeof PARTS;
export type Part = { [P in keyof Parts]: keyof Parts[P] }[keyof Parts];
const ALL = Object.values(PARTS).flatMap((parts) => Object.keys(parts)) as Part[];
export const isPart = (word: string): word is Part => (ALL as string[]).includes(word);

export interface View { look: Look; accent: Accent; hidden: ReadonlySet<Part>; editor: Editor }
export const PLAIN: View = { look: "auto", accent: "purple", hidden: new Set(), editor: "obsidian" };

export function viewFrom(cookies = ""): View {
  const read = (name: string) => new RegExp(`(?:^|;\\s*)${name}=([\\w.]+)`).exec(cookies)?.[1] ?? "";
  const accent = read("accent"), editor = read("editor");
  return { look: lookFrom(cookies), accent: isAccent(accent) ? accent : PLAIN.accent, hidden: new Set(read("hidden").split(".").filter(isPart)), editor: isEditor(editor) ? editor : PLAIN.editor };
}

/** The same view with one part left off, or put back. */
export const withPart = (view: View, part: Part, shown: boolean): View =>
  ({ ...view, hidden: new Set(ALL.filter((each) => each === part ? !shown : view.hidden.has(each))) });

const keep = (name: string, value: string) => `${name}=${value}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`;
export const settingCookies = ({ accent, hidden, editor }: View): string[] => [keep("accent", accent), keep("hidden", [...hidden].join(".")), keep("editor", editor)];
