import { readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { isIP } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { addDays, isDate, localToday } from "./dates.ts";
import { isList } from "./lists.ts";
import { isLook, lookCookie } from "./look.ts";
import { addItems, addNote, MAX_NOTE, MAX_TITLE, removeItem, setDone, setFollowUp, setList, setSnooze, setTalked, setUndone } from "./write.ts";
import { datedNote, followUpKey, followUpsOf, type Notes, plain,  readLastConversation, readNotes, rereadFollowUps } from "./notes.ts";
import { addTraitPage, browsePage, cityPage, companyPage, datesPage, DAYS_AHEAD, type Draft, followUpPage, waitingKey, ignorePage, listPage, notFoundPage, peoplePage, personPage, sharePage, SCRIPT_HASH, settingsPage, todayPage, traitPage } from "./pages.ts";
import { fileName, isFormat, shareFile } from "./share.ts";
import { smallPicture } from "./pictures.ts";
import { losingTouch } from "./touch.ts";
import { writeSampleNotes } from "./sample.ts";
import { obsidianUrl, openFile, vaultOf } from "./editor.ts";
import { isAccent, isEditor, isPart, settingCookies, viewFrom, withPart } from "./settings.ts";
import { isTrait, MAX_TRAIT, newTraits, type Trait, traitKey } from "./traits.ts";

const REREAD_AFTER = 60_000;
const require = createRequire(import.meta.url);
const FONTS = new Map(["400", "500", "600"].map((weight) =>
  [`/fonts/${weight}.woff2`, readFileSync(require.resolve(`@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-${weight}-normal.woff2`))]));

const HEADERS = {
  "Content-Security-Policy": `default-src 'none'; script-src '${SCRIPT_HASH}'; connect-src 'self'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
  // Not "no-referrer": that would also blank the Origin header that sameOrigin needs.
  "Referrer-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

/** Only answer to localhost or a bare address, so a website can't point its own name at this app and read the notes. */
function knownHost(host = ""): boolean {
  const name = host.replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  return name === "localhost" || isIP(name) !== 0;
}

/** Whether the browser is on the computer that runs HAL. */
const isHere = (request: IncomingMessage): boolean => /^(::1|(::ffff:)?127\..*)$/.test(request.socket.remoteAddress ?? "");

/** Names can hold any letter, but a header can't, so the real one is sent encoded beside a plain stand-in. */
const attachment = (name: string): string =>
  `attachment; filename="${name.replace(/[^ -~]|["\\%]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;

/** Only HAL's own pages may change anything, never a form on some other website. */
function sameOrigin(request: IncomingMessage): boolean {
  const origin = request.headers.origin;
  return origin !== undefined && URL.canParse(origin) && new URL(origin).host === request.headers.host;
}

async function readForm(request: IncomingMessage): Promise<URLSearchParams | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > 8192) return undefined;
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

export async function createApp(folder: string, today: () => string = localToday, open: (path: string) => void = openFile): Promise<Server> {
  let notes: Notes = await readNotes(folder, today());
  let readAt = Date.now();
  const vault = vaultOf(folder);
  let reading = false;
  let edits = 0;
  /** When each follow-up ticked off since HAL started was due, to keep its place and to undo it. */
  const wasDue = new Map<string, string>();
  let writes: Promise<void> = Promise.resolve();

  /** Changes run one at a time, and each ends by gathering the follow-ups again. */
  const change = (work: () => Promise<void>): Promise<void> => {
    const result = writes.then(() => { edits++; return work(); }).finally(async () => {
      edits++;
      notes.followUps = followUpsOf(notes.people.values(), wasDue);
    });
    writes = result.catch(() => {});
    return result;
  };

  /** Answers come from memory at once; a stale copy is re-read in the background for next time. */
  const refresh = () => {
    if (reading || Date.now() - readAt < REREAD_AFTER) return;
    reading = true;
    const before = edits;
    readNotes(folder, today())
      .then((fresh) => {
        // If something was saved meanwhile, this copy may miss it, so leave it for next time.
        if (edits === before) notes = { ...fresh, followUps: followUpsOf(fresh.people.values(), wasDue) };
      })
      .catch((error: unknown) => console.error("Could not re-read the notes:", error))
      .finally(() => { reading = false; readAt = Date.now(); });
  };

  const send = (request: IncomingMessage, response: ServerResponse, status: number, body: string) => {
    const zip = /\bgzip\b/.test(String(request.headers["accept-encoding"]));
    response.writeHead(status, {
      ...HEADERS,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-cache",
      Vary: "Accept-Encoding, Cookie",
      ...(zip && { "Content-Encoding": "gzip" }),
    }).end(zip ? gzipSync(body) : body);
  };

  const post = async (request: IncomingMessage, response: ServerResponse) => {
    if (!sameOrigin(request)) return void response.writeHead(403, HEADERS).end();
    const form = await readForm(request);
    if (!form) return void response.writeHead(413, { ...HEADERS, Connection: "close" }).end();
    const field = (name: string) => (form.get(name) ?? "").replace(/\s+/g, " ").trim();
    const goTo = (url: string) => void response.writeHead(303, { ...HEADERS, Location: url }).end();
    const path = request.url ?? "/";
    const view = viewFrom(request.headers.cookie);
    const from = /^\/(?:\?day=\d{1,2}|people|browse|settings|(?:company|city|list|dates|skills|interests)\/[\w%.~!'()*-]+|person\/[\w%.~!'()*-]+(?:\/(?:follow-up|ignore|skills|interests))?)?$/.exec(form.get("from") ?? "")?.[0] ?? "/";

    if (path === "/look") {
      const chosen = field("look");
      if (!isLook(chosen)) return send(request, response, 404, notFoundPage(view));
      return void response.writeHead(303, { ...HEADERS, Location: from, "Set-Cookie": lookCookie(chosen) }).end();
    }

    if (path === "/settings") {
      const accent = field("accent"), editor = field("editor"), part = field("hide") || field("show");
      if (!isAccent(accent) && !isEditor(editor) && !isPart(part)) return send(request, response, 404, notFoundPage(view));
      const chosen = isPart(part) ? withPart(view, part, !field("hide")) : view;
      return void response.writeHead(303, { ...HEADERS, Location: "/settings", "Set-Cookie": settingCookies({ ...chosen, ...(isAccent(accent) && { accent }), ...(isEditor(editor) && { editor }) }) }).end();
    }

    const slug = /^\/person\/([^/]+)\/follow-up$/.exec(path)?.[1];
    const person = slug ? notes.people.get(safeDecode(slug)) : undefined;
    if (person) {
      const draft: Draft = { title: field("title"), when: field("when"), date: field("date") };
      const due = draft.date || draft.when;
      const problem = !draft.title ? "Say what needs doing."
        : draft.title.length > MAX_TITLE ? `Keep it under ${MAX_TITLE} characters.`
        : !isDate(due) || due < today() ? "Pick today or a later day."
        : undefined;
      if (problem) return send(request, response, 400, followUpPage(person, today(), view, { ...draft, problem }));
      let inTheWay = false;
      await change(async () => {
        await rereadFollowUps(person);
        const open = person.followUp;
        // A double tap sends the form twice; save it once.
        if (open?.due === due && open.title === plain(draft.title)) return;
        // Only the one that the form said it would replace may go.
        inTheWay = open !== undefined && field("replaces") !== waitingKey(open);
        if (inTheWay) return;
        await setFollowUp(person.path, draft.title, due);
        await rereadFollowUps(person);
      });
      if (inTheWay) return send(request, response, 409, followUpPage(person, today(), view, draft));
      return goTo(`/person/${encodeURIComponent(person.slug)}`);
    }

    const opened = /^\/person\/([^/]+)\/open$/.exec(path)?.[1];
    const opening = opened ? notes.people.get(safeDecode(opened)) : undefined;
    if (opening) {
      // It opens on this computer's screen, so a phone can't ask for it.
      if (!isHere(request)) return void response.writeHead(403, HEADERS).end();
      open(opening.path);
      return goTo(`/person/${encodeURIComponent(opening.slug)}`);
    }

    const listed = /^\/person\/([^/]+)\/list$/.exec(path)?.[1];
    const moving = listed ? notes.people.get(safeDecode(listed)) : undefined;
    if (moving) {
      const list = field("list");
      if (!isList(list)) return send(request, response, 404, notFoundPage(view));
      await change(async () => {
        await setList(moving.path, list);
        // Look the person up again: the notes may have been re-read since the request came in.
        const person = notes.people.get(moving.slug);
        if (person) person.tags = [...person.tags.filter((tag) => !isList(tag)), list];
      });
      return goTo(`/person/${encodeURIComponent(moving.slug)}`);
    }

    const ignored = /^\/person\/([^/]+)\/ignore$/.exec(path)?.[1];
    const leaving = ignored ? notes.people.get(safeDecode(ignored)) : undefined;
    if (leaving) {
      const choice = field("for");
      const list = isList(choice) ? choice : undefined;
      if (!list && !["talked", "week", "month", ""].includes(choice)) return send(request, response, 404, notFoundPage(view));
      const talked = choice === "talked" ? today() : undefined;
      const until = choice && !talked && addDays(today(), choice === "week" ? 7 : 30);
      await change(async () => {
        await (list ? setList(leaving.path, list) : talked ? setTalked(leaving.path, talked) : setSnooze(leaving.path, until || undefined));
        const person = notes.people.get(leaving.slug);
        if (person && list) person.tags = [...person.tags.filter((tag) => !isList(tag)), list];
        else if (person) {
          person.snoozedUntil = until || "";
          if (talked) person.lastContact = talked;
        }
      });
      return goTo(from);
    }

    const noted = /^\/person\/([^/]+)\/notes$/.exec(path)?.[1];
    const about = noted ? notes.people.get(safeDecode(noted)) : undefined;
    if (about) {
      const typed = field("note");
      // One that already starts with a day keeps it, for something you write down later.
      const note = datedNote(typed) ? typed : `${today()}: ${typed}`;
      const words = plain(typed) && plain(note);
      if (typed.length > MAX_NOTE) return void response.writeHead(413, HEADERS).end();
      if (words) {
        await change(async () => {
          const person = notes.people.get(about.slug);
          // A double tap sends the form twice; save it once.
          if (!person || person.notes[0] === words) return;
          await addNote(person.path, note);
          person.notes = [words, ...person.notes];
        });
      }
      return goTo(`/person/${encodeURIComponent(about.slug)}`);
    }

    const [, learner, group] = /^\/person\/([^/]+)\/(skills|interests)$/.exec(path) ?? [];
    const learning = learner ? notes.people.get(safeDecode(learner)) : undefined;
    if (learning) {
      const trait = group as Trait;
      const typed = field("name");
      if (typed.length > MAX_TRAIT) return void response.writeHead(413, HEADERS).end();
      await change(async () => {
        const person = notes.people.get(learning.slug);
        const gone = traitKey(field("remove"));
        if (person && gone) {
          await removeItem(person.path, trait, gone);
          person[trait] = person[trait].filter((name) => traitKey(name) !== gone);
          return;
        }
        const added = person ? newTraits(typed, person, trait, notes) : [];
        if (!person || !added.length) return;
        await addItems(person.path, trait, added);
        person[trait] = [...person[trait], ...added];
      });
      return goTo(`/person/${encodeURIComponent(learning.slug)}`);
    }

    const [, encoded, what] = /^\/person\/([^/]+)\/follow-up\/(done|undo)$/.exec(path) ?? [];
    const finishing = encoded ? notes.people.get(safeDecode(encoded)) : undefined;
    if (!finishing) return send(request, response, 404, notFoundPage(view));
    await change(async () => {
      await rereadFollowUps(finishing);
      const title = field("title"), open = finishing.followUp;
      const finished = finishing.finished.find((f) => f.done === today() && f.title === title);
      // The page may be older than the note, so only the one it showed is changed.
      if (what === "done" && open?.title === title) {
        wasDue.set(followUpKey(open), open.due);
        await setDone(finishing.path, today());
      } else if (what === "undo" && finished && !open) await setUndone(finishing.path, today(), title, wasDue.get(followUpKey(finished)) ?? today());
      await rereadFollowUps(finishing);
    });
    goTo(from);
  };

  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    if (!knownHost(request.headers.host)) return void response.writeHead(421, HEADERS).end();
    if (request.method === "POST") return post(request, response);
    if (request.method !== "GET" && request.method !== "HEAD") return void response.writeHead(405, { ...HEADERS, Allow: "GET, HEAD, POST" }).end();
    const [path = "/", query = ""] = (request.url ?? "/").split("?", 2);
    const font = FONTS.get(path);
    if (font) {
      return void response.writeHead(200, { ...HEADERS, "Content-Type": "font/woff2", "Cache-Control": "public, max-age=31536000, immutable" }).end(font);
    }
    refresh();
    const view = viewFrom(request.headers.cookie);
    if (path === "/") {
      const day = Number(new URLSearchParams(query).get("day"));
      const valid = Number.isInteger(day) && day > 0 && day < DAYS_AHEAD;
      return send(request, response, 200, todayPage(notes, today(), valid ? day : undefined, view));
    }
    if (path === "/people") return send(request, response, 200, peoplePage(notes, new URLSearchParams(query).get("q")?.slice(0, 100), view));
    const pictured = /^\/person\/([^/]+)\/picture$/.exec(path)?.[1];
    if (pictured) {
      const file = notes.people.get(safeDecode(pictured))?.picture;
      const image = file && await smallPicture(file).catch(() => undefined);
      if (!image) return void response.writeHead(404, HEADERS).end();
      return void response.writeHead(200, { ...HEADERS, "Content-Type": "image/webp", "Cache-Control": "private, max-age=3600" }).end(image);
    }
    const [, sharing = "", file] = /^\/person\/([^/]+)\/share(\/file)?$/.exec(path) ?? [];
    const shared = notes.people.get(safeDecode(sharing));
    if (shared && !file) return send(request, response, 200, sharePage(shared, view));
    if (shared) {
      const wanted = new URLSearchParams(query), as = wanted.get("as") ?? "";
      if (!isFormat(as)) return send(request, response, 404, notFoundPage(view));
      const { type, data } = await shareFile(shared, as, new Set(wanted.getAll("with")));
      return void response.writeHead(200, { ...HEADERS, "Content-Type": type, "Content-Disposition": attachment(fileName(shared, as)), "Cache-Control": "no-store" }).end(data);
    }
    if (path === "/settings") return send(request, response, 200, settingsPage(view));
    if (path === "/browse") return send(request, response, 200, browsePage(view));
    const [, group, encoded = ""] = /^\/(company|city|list|dates|skills|interests)\/([^/]+)$/.exec(path) ?? [];
    if (group) {
      const name = safeDecode(encoded);
      const found = group === "city" ? cityPage(name, notes, view)
        : isTrait(group) ? traitPage(group, name, notes, view)
        : group === "list" ? listPage(name, notes, view)
        : group === "dates" ? datesPage(name, notes, today(), view)
        : companyPage(name, notes, view);
      return send(request, response, found ? 200 : 404, found ?? notFoundPage(view));
    }
    const ignoring = /^\/person\/([^/]+)\/ignore$/.exec(path)?.[1];
    if (ignoring) {
      const who = losingTouch(notes.people.values(), today()).find(({ person }) => person.slug === safeDecode(ignoring));
      return who ? send(request, response, 200, ignorePage(who, notes, view)) : send(request, response, 404, notFoundPage(view));
    }
    const [, learner, trait = ""] = /^\/person\/([^/]+)\/(skills|interests)$/.exec(path) ?? [];
    const learning = learner ? notes.people.get(safeDecode(learner)) : undefined;
    if (learning && isTrait(trait)) return send(request, response, 200, addTraitPage(trait, learning, notes, view));
    const [, slug, form] = /^\/person\/([^/]+)(\/follow-up)?$/.exec(path) ?? [];
    const person = slug ? notes.people.get(safeDecode(slug)) : undefined;
    if (!person) return send(request, response, 404, notFoundPage(view));
    const here = isHere(request);
    if (form) return send(request, response, 200, followUpPage(person, today(), view));
    send(request, response, 200, personPage(person, notes, today(), await readLastConversation(person), view, here && view.editor === "app" ? "app" : obsidianUrl(person.path, vault, here)));
  };

  return createServer((request, response) => {
    answer(request, response).catch((error: unknown) => {
      console.error(error);
      if (!response.headersSent) response.writeHead(500, HEADERS);
      response.end();
    });
  });
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return "";
  }
}

if (import.meta.main) {
  const host = process.env.HAL_HOST ?? "127.0.0.1";
  const port = Number(process.env.PORT ?? 3000);
  let folder = process.env.HAL_NOTES;
  if (!folder) {
    folder = await mkdtemp(join(tmpdir(), "hal-sample-"));
    await writeSampleNotes(folder, localToday());
    console.log("HAL_NOTES is not set, so everyone you see is made up.");
  }
  const app = await createApp(folder);
  app.listen(port, host, () => console.log(`HAL is at http://${host}:${port}`));
}
