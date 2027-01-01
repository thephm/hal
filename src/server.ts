import { readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { isIP } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { localToday } from "./dates.ts";
import { type Notes, readLastConversation, readNotes } from "./notes.ts";
import { notFoundPage, personPage, todayPage } from "./pages.ts";
import { writeSampleNotes } from "./sample.ts";

const REREAD_AFTER = 60_000;
const require = createRequire(import.meta.url);
const FONTS = new Map(["400", "500", "600"].map((weight) =>
  [`/fonts/${weight}.woff2`, readFileSync(require.resolve(`@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-${weight}-normal.woff2`))]));

const HEADERS = {
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

/** Only answer to localhost or a bare address, so a website can't point its own name at this app and read the notes. */
function knownHost(host = ""): boolean {
  const name = host.replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  return name === "localhost" || isIP(name) !== 0;
}

export async function createApp(folder: string, today: () => string = localToday): Promise<Server> {
  let notes: Notes = await readNotes(folder, today());
  let readAt = Date.now();
  let reading = false;

  /** Answers come from memory at once; a stale copy is re-read in the background for next time. */
  const refresh = () => {
    if (reading || Date.now() - readAt < REREAD_AFTER) return;
    reading = true;
    readNotes(folder, today())
      .then((fresh) => { notes = fresh; })
      .catch((error: unknown) => console.error("Could not re-read the notes:", error))
      .finally(() => { reading = false; readAt = Date.now(); });
  };

  const send = (request: IncomingMessage, response: ServerResponse, status: number, body: string) => {
    const zip = /\bgzip\b/.test(String(request.headers["accept-encoding"]));
    response.writeHead(status, {
      ...HEADERS,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-cache",
      Vary: "Accept-Encoding",
      ...(zip && { "Content-Encoding": "gzip" }),
    }).end(zip ? gzipSync(body) : body);
  };

  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    if (!knownHost(request.headers.host)) return void response.writeHead(421, HEADERS).end();
    if (request.method !== "GET" && request.method !== "HEAD") return void response.writeHead(405, { ...HEADERS, Allow: "GET, HEAD" }).end();
    const [path = "/", query = ""] = (request.url ?? "/").split("?", 2);
    const font = FONTS.get(path);
    if (font) {
      return void response.writeHead(200, { ...HEADERS, "Content-Type": "font/woff2", "Cache-Control": "public, max-age=31536000, immutable" }).end(font);
    }
    refresh();
    if (path === "/") {
      const day = /^[0-6]$/.exec(new URLSearchParams(query).get("day") ?? "")?.[0];
      return send(request, response, 200, todayPage(notes, today(), day === undefined ? undefined : Number(day)));
    }
    const slug = /^\/person\/([^/]+)$/.exec(path)?.[1];
    const person = slug ? notes.people.get(safeDecode(slug)) : undefined;
    if (!person) return send(request, response, 404, notFoundPage());
    send(request, response, 200, personPage(person, notes, today(), await readLastConversation(person)));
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
