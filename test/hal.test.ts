import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { addDays, agoText, daysBetween, dueText, isDate } from "../src/dates.ts";
import { withDone, withFollowUp, withItem, withLine, withUndone, withList, withNote, withoutItem } from "../src/write.ts";
import { fewestRows } from "../src/fill.ts";
import { fold, rank } from "../src/find.ts";
import { parseNote, parsePerson, plain, readNotes } from "../src/notes.ts";
import { listPage, todayPage } from "../src/pages.ts";
import { writeSampleNotes } from "../src/sample.ts";
import { nextLook } from "../src/look.ts";
import { monthDay, occasions } from "../src/occasions.ts";
import { obsidianUrl, vaultOf } from "../src/editor.ts";
import { createApp } from "../src/server.ts";
import { fileName, shareable, shareFile } from "../src/share.ts";
import { pictureIn } from "../src/pictures.ts";
import { demotion, losingTouch } from "../src/touch.ts";
import { type Spot, trailTo } from "../src/trail.ts";

const TODAY = "2026-12-31";
let folder: string;
let app: Server;
const opened: string[] = [];

before(async () => {
  folder = await mkdtemp(join(tmpdir(), "hal-test-"));
  await writeSampleNotes(folder, TODAY);
  const odd = join(folder, "People", "others");
  await mkdir(odd);
  await writeFile(join(odd, "Mallory Script.md"), `---
tags: [person, friend]
first_name: <script>alert(1)</script>
slug: mallory
mobile: 'javascript:alert(1)'
email: '"><b>@example.com'
last_contact: 2026-01-01
---
## Notes
- <img src=x onerror=alert(1)>
`);
  await writeFile(join(odd, "Broken.md"), "---\ntags: [person\nfirst_name: : x\n---\n");
  await writeFile(join(odd, "2026-12-30.md"), "---\ntags: [chat]\n---\nNot about anyone in particular.");
  app = await createApp(folder, () => TODAY, (path) => { opened.push(path); });
  await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
});
after(async () => {
  app.close();
  await rm(folder, { recursive: true });
});

function get(path: string, headers: Record<string, string> = {}, method = "GET", send = "") {
  return new Promise<{ status: number; body: string; headers: NodeJS.Dict<string | string[]> }>((resolve, reject) => {
    request({ port: (app.address() as AddressInfo).port, host: "127.0.0.1", path, headers, method }, (response) => {
      let body = "";
      response.setEncoding("utf8").on("data", (chunk) => (body += chunk)).on("end", () => resolve({ status: response.statusCode!, body, headers: response.headers }));
    }).on("error", reject).end(send);
  });
}

const post = (path: string, fields: Record<string, string>, headers: Record<string, string> = {}) => {
  const host = `127.0.0.1:${(app.address() as AddressInfo).port}`;
  return get(path, { host, origin: `http://${host}`, ...headers }, "POST", new URLSearchParams(fields).toString());
};
const LUC = () => join(folder, "People", "luc-tremblay", "Luc Tremblay.md");

test("dates", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(daysBetween("2026-03-07", "2026-03-09"), 2);
  assert.ok(!isDate("2026-02-30"));
  assert.ok(!isDate("2026-13-01"));
  assert.deepEqual(["2026-12-28", "2026-12-30", TODAY, "2027-01-01", "2027-01-03", "2027-01-12"].map((d) => dueText(d, TODAY)),
    ["3 days late", "1 day late", "Today", "Tomorrow", "Sunday", "Jan 12"]);
  assert.deepEqual([0, 1, 13, 14, 69, 70, 729, 800].map((n) => agoText(addDays(TODAY, -n), TODAY)),
    ["Today", "Yesterday", "13 days ago", "2 weeks ago", "9 weeks ago", "2 months ago", "23 months ago", "2 years ago"]);
});

test("reads a person written the way hal_md writes one", () => {
  const person = parsePerson(`---\r
tags:\r
  - person\r
  - friend\r
aliases: \r
  - \r
first_name: Bikini\r
last_name: Bottom\r
slug: bikini-bottom\r
---\r
\r
# Bikini Bottom\r
\r
## People\r
\r
- [[Patrick Star|Patrick]] - met at work #friend #very-strong\r
- \r
\r
## Positions\r
\r
- Fry Cook, [[Krab, Inc.]], [[Bikini Bottom]], 1990 to 1993 #quit\r
`, "Bikini Bottom.md");
  assert.ok(person);
  assert.equal(person.name, "Bikini Bottom");
  assert.deepEqual(person.aliases, ["Bikini Bottom"]);
  assert.deepEqual(person.links, [{ name: "Patrick Star", role: "Met at work", closeness: 100 }]);
  assert.deepEqual(person.positions, [{ title: "Fry Cook", where: "Krab, Inc., Bikini Bottom", when: "1990 to 1993", current: false, retired: false, company: { name: "Krab, Inc.", slug: "krab-inc" } }]);
});

test("ignores notes that aren't people and follow-ups without a date", () => {
  assert.equal(parsePerson("---\ntags: [place]\n---\n", "Paris.md"), undefined);
  assert.equal(parsePerson("no frontmatter", "x.md"), undefined);
  assert.deepEqual(parseNote("---\n- a\n---\nhi"), { fields: {}, body: "hi" });
  const followUp = (extra: string) => parsePerson(`---\ntags: [person]\nslug: a\n${extra}\n---\n`, "A.md")!.followUp;
  assert.deepEqual(followUp("followup_title: Call [[A]]\nfollowup_date: 2026-12-31"), { title: "Call A", person: "a", due: TODAY, done: "" });
  assert.equal(followUp("followup_title:\nfollowup_date:"), undefined);
  assert.equal(followUp("followup_date: 2026-12-31")?.title, "Follow up");
  assert.equal(followUp("followup_title: Call\nfollowup_date: soon"), undefined);
});

test("plain text keeps C# and drops Markdown", () => {
  assert.equal(plain("**Knows** C# and [[x/y|Go]] ![[a.md]] #current [site](http://a.b)"), "Knows C# and Go site");
});

test("the newest conversation sets when you last talked, except in a shared folder", async () => {
  const notes = await readNotes(folder, TODAY);
  // The broken note still counts as a person: a typo in one field should not hide someone.
  assert.equal(notes.people.size, 19);
  assert.equal(notes.people.get("fiona-obrien")?.lastContact, addDays(TODAY, -9));
  assert.equal(notes.people.get("mallory")?.lastContact, "2026-01-01");
  assert.equal(notes.people.get("fiona-obrien")?.links[0]?.slug, "sofia-marchetti");
});

test("losing touch follows keep_in_touch, then tags, and leaves some people out", () => {
  const person = (slug: string, tags: string, days: number, more = "") =>
    parsePerson(`---\ntags: [person, ${tags}]\nslug: ${slug}\nlast_contact: ${addDays(TODAY, -days)}\n${more}\n---\n`, `${slug}.md`)!;
  const people = [
    person("ok", "friend", 60), person("late", "friend", 61), person("own", "friend", 40, "keep_in_touch: 10"),
    person("untagged", "colleague", 900), person("gone", "friend, deceased", 900), person("ex", "ex, friend", 900),
  ];
  assert.deepEqual(losingTouch(people, TODAY).map((d) => d.person.slug), ["own", "late"]);
});

test("Today shows follow-ups and people, and can show one day", async () => {
  const all = await get("/");
  assert.equal(all.status, 200);
  assert.match(all.body, /Losing touch/);
  assert.match(all.body, /Last talked \d+ (days|weeks|months) ago</);
  assert.match(all.body, /3 days late/);
  assert.match(all.body, /Coming up/);
  const monday = await get("/?day=4");
  assert.match(monday.body, /<h1>Monday<\/h1><p class="s">January 4</);
  assert.match(monday.body, /<a href="\/">Today<\/a>/);
  assert.doesNotMatch(monday.body, /Losing touch/);
  assert.match((await get("/?day=1")).body, /<h1>Tomorrow<\/h1><p class="s">Friday, January 1</);
  assert.match(all.body, /<h1>Today<\/h1><p class="s">Thursday, December 31</);
  assert.match((await get("/?day=34")).body, /February 3/);
  assert.match(monday.body, /Introduce Priya/);
  assert.doesNotMatch(monday.body, /Send the one-pager/);
  assert.match((await get("/?day=2")).body, /Nothing is due/);
  for (const day of ["0", "35", "99", "-1", "1.5", "x"]) assert.match((await get(`/?day=${day}`)).body, /Waiting on you/, day);
});

test("birthdays, anniversaries and death days fall on their own day", () => {
  const person = (slug: string, fields: string, tags = "friend") =>
    parsePerson(`---\ntags: [person, ${tags}]\nslug: ${slug}\n${fields}\n---\n`, `${slug}.md`)!;
  const on = (people: Parameters<typeof occasions>[0], today = TODAY) =>
    occasions(people, today, 35).flatMap((day, n) => day.map((o) => [n, o.person.slug, o.kind, o.years]));
  assert.deepEqual(on([
    person("a", "birthday: 1981-01-02\nanniversary: 12-31"), person("b", "deathday: 2020-02-03"), person("c", "birthday: 1981-02-04"),
    person("month-only", "birthday: 2001-01"), person("unborn", "birthday: 2027-01-01"), person("wrong", "birthday: soon\nanniversary: 2026-13-01"),
    person("f", "birthday: 01-01", "flist"), person("gone", "birthday: '01-01'", "friend, deceased"),
  ]), [[0, "a", "anniversary", undefined], [1, "gone", "birthday", undefined], [2, "a", "birthday", 46], [34, "b", "deathday", 7]]);
  const leap = [person("leap", "birthday: 2000-02-29")];
  assert.deepEqual(on(leap, "2027-02-27"), [[1, "leap", "birthday", 27]]);
  assert.deepEqual(on(leap, "2028-02-27"), [[2, "leap", "birthday", 28]]);
  assert.equal(monthDay("2001-02-29"), undefined);
});

test("Today and each day show what falls on it", async () => {
  const today = (await get("/")).body;
  assert.match(today, /Sofia Marchetti<\/span><span class="s">Birthday, turning 38</);
  assert.match(today, /December 31, 2 due, birthday"/);
  assert.match(today, /January 3, 1 due, death day"/);
  assert.doesNotMatch(today, /Anniversary, 12 years|Arthur Bell/);
  assert.match((await get("/?day=1")).body, /Desmond Okafor<\/span><span class="s">Anniversary, 12 years</);
  const sunday = (await get("/?day=3")).body;
  // Kept apart from the things to do, and below them, so those never move.
  assert.match(sunday, /<h2>Follow-ups<\/h2>.*Send the one-pager.*<h2>On this day<\/h2><ul><li>.*Arthur Bell/s);
  assert.doesNotMatch((await get("/?day=2")).body, /On this day/);
  assert.match(sunday, /Arthur Bell<\/span><span class="s">Death day, 2 years ago</);
  assert.match((await get("/?day=5")).body, /Luc Tremblay<\/span><span class="s">Birthday</);
  assert.match((await get("/person/arthur-bell")).body, /Death day<\/span>January 3</);
});

test("the look is remembered, and only known looks are taken", async () => {
  const at = (path: string, cookie = "") => get(path, { cookie });
  assert.match((await at("/")).body, /<html lang="en" data-look="auto" data-accent="purple">/);
  for (const path of ["/", "/person/fiona-obrien", "/person/fiona-obrien/follow-up", "/nope"]) {
    assert.match((await at(path, "a=b; look=reading")).body, /data-look="reading"/, path);
  }
  assert.match((await at("/", "look=dark")).body, /name="look" value="reading"><button aria-label="dark look/);
  assert.match((await at("/", 'look="><script>')).body, /data-look="auto"/);
  const chosen = await post("/look", { look: "light", from: "/?day=3" });
  assert.equal(chosen.headers.location, "/?day=3");
  assert.match(String(chosen.headers["set-cookie"]), /^look=light; Path=\/;.*HttpOnly/);
  assert.equal((await post("/look", { look: "pink" })).status, 404);
  assert.deepEqual((["light", "dark", "reading"] as const).map(nextLook), ["dark", "reading", "light"]);
  assert.equal((await post("/look", { look: "dark", from: "https://evil.example" })).headers.location, "/");
  assert.equal((await post("/look", { look: "dark" }, { origin: "http://evil.example" })).status, 403);
});

test("a person's page has what to know before a call", async () => {
  const { status, body } = await get("/person/fiona-obrien");
  assert.equal(status, 200);
  for (const text of ["Fiona O&#39;Brien", "9 days ago", "Prefers a phone call", "twelve customers", ">613-555-0116</a>", 'href="mailto:fiona-obrien@example.com">fiona-obrien@example.com</a>', "tel:6135550116", "October 2", 'href="/person/sofia-marchetti"']) {
    assert.ok(body.includes(text), text);
  }
});

test("note contents are never treated as HTML", async () => {
  for (const path of ["/", "/person/mallory"]) {
    const { body } = await get(path);
    assert.equal(body.split("<script").length, 2, "only HAL's own script");
    assert.doesNotMatch(body, /<img src=x|<b>@|href="javascript:/);
  }
});

test("answers only what it should", async () => {
  for (const path of ["/person/nobody", "/person/%E0%A4%A", "/person/..%2F..%2Fetc", "/nope"]) assert.equal((await get(path)).status, 404, path);
  assert.equal((await get("/", {}, "PUT")).status, 405);
  assert.equal((await get("/", { host: "evil.example" })).status, 421);
  assert.equal((await get("/", { host: "192.168.1.20:3000" })).status, 200);
  const font = await get("/fonts/400.woff2");
  assert.equal(font.status, 200);
  assert.match(String(font.headers["cache-control"]), /immutable/);
});

test("a follow-up changes only its own lines in the note", () => {
  const note = "---\r\ntags: [person] # mine\r\nlast_contact:\r\ncity: Ottawa\r\n---\r\n\r\n# Call\r\nlast_contact: not this\r\n";
  const set = withLine(note, "last_contact", TODAY);
  assert.equal(set, note.replace("last_contact:\r\n", "last_contact: 2026-12-31\r\n"));
  assert.equal(withLine(set, "last_contact", undefined), note.replace("last_contact:\r\n", ""));
  assert.throws(() => withLine("no frontmatter", "last_contact", TODAY));

  const lunch = withFollowUp(note, "Lunch", "2027-01-05");
  assert.equal(lunch, note.replace("Ottawa\r\n", "Ottawa\r\nfollowup_title: Lunch\r\nfollowup_date: 2027-01-05\r\n"));
  const done = withDone(lunch, TODAY);
  assert.match(done, /\r\nfollowup_title:\r\nfollowup_date:\r\n---/);
  assert.match(done, /\r\n## Notes\r\n\r\n- \[x\] 2026-12-31: Lunch\r\n$/);
  assert.equal(withUndone(done, TODAY, "Lunch", "2027-01-05"), `${lunch}\r\n## Notes\r\n\r\n`);
  assert.throws(() => withUndone(done, TODAY, "Dinner", "2027-01-05"));
  // Links and punctuation survive there and back.
  const busy = withFollowUp("---\ntags: [person]\n---\n\n## Notes\n\n- [x] 2026-12-31: Old\n- Other\n", "Call: [[Patrick Star]] #1", TODAY);
  const ticked = withDone(busy, TODAY);
  assert.match(ticked, /## Notes\n\n- \[x\] 2026-12-31: Call: \[\[Patrick Star\]\] #1\n- \[x\] 2026-12-31: Old\n- Other\n$/);
  assert.equal(withUndone(ticked, TODAY, "Call: Patrick Star #1", TODAY), busy);

  const folded = "---\ntags: [person]\nfollowup_title: >-\n  Ask about\n  the boat\nfollowup_date: 2026-01-01\ncity: Ottawa\n---\n";
  for (const title of ["Lunch: #1, \"maybe\"", "- yes", "null", "2026-12-31", "'", "[[Luc]] & co", "x ".repeat(100).trim()]) {
    const { fields } = parseNote(withFollowUp(folded, title, TODAY));
    assert.deepEqual(fields, { tags: ["person"], followup_title: title, followup_date: TODAY, city: "Ottawa" });
  }
});

test("a follow-up can be added, ticked off, brought back and replaced", async () => {
  const before = await readFile(LUC(), "utf8");
  const url = "/person/luc-tremblay/follow-up";
  const fields = { title: "Lunch: <b>catch up</b>", when: "2027-01-01", date: "" };
  const added = await post(url, fields);
  assert.equal(added.status, 303);
  assert.equal(added.headers.location, "/person/luc-tremblay");
  const original = await readFile(LUC(), "utf8");
  assert.equal(original.replace(/followup_title: .*\nfollowup_date: 2027-01-01\n/, ""), before);
  assert.equal((await post(url, fields)).status, 303, "a double tap is not a second one");
  assert.match((await get("/")).body, /Lunch: &#60;b&#62;catch up/);

  const title = fields.title;
  await post(`${url}/done`, { title: "Something else" });
  assert.equal(await readFile(LUC(), "utf8"), original, "a stale page can't tick off another one");
  const done = await post(`${url}/done`, { title, from: "/?day=1" });
  assert.equal(done.headers.location, "/?day=1");
  const after = (await get(String(done.headers.location))).body;
  assert.match(after, /class="row done">.*Not done after all: Lunch/);
  assert.doesNotMatch(after, /Mark done: Lunch/);
  const finished = await readFile(LUC(), "utf8");
  assert.match(finished, /\nfollowup_title:\nfollowup_date:\n/);
  assert.match(finished, /\n## Notes\n\n- \[x\] 2026-12-31: Lunch: <b>catch up<\/b>\n- /);
  assert.match((await get("/person/luc-tremblay")).body, /<li>✓ Lunch: &#60;b&#62;catch up&#60;\/b&#62;<span class="s">December 31, 2026/);
  await post(`${url}/done`, { title });
  assert.equal(await readFile(LUC(), "utf8"), finished, "a double tap adds one note");

  const undone = await post(`${url}/undo`, { title, from: "https://evil.example" });
  assert.equal(undone.headers.location, "/");
  assert.match((await get("/")).body, /Mark done: Lunch/);
  assert.equal(await readFile(LUC(), "utf8"), original);

  // One is waiting, so a form that didn't say so saves nothing and asks.
  const other = { title: "Send the map", when: "2027-01-07" };
  const asked = await post(url, other);
  assert.equal(asked.status, 409);
  assert.match(asked.body, /role="alert">This will replace “Lunch: &#60;b&#62;.*value="Send the map"/s);
  assert.equal(await readFile(LUC(), "utf8"), original);
  // Someone changed it in Obsidian since the form was opened.
  await writeFile(LUC(), original.replace("followup_date: 2027-01-01", "followup_date: 2027-01-02"));
  assert.equal((await post(url, { ...other, replaces: "2027-01-01 Lunch: <b>catch up</b>" })).status, 409);
  assert.equal((await post(url, { ...other, replaces: "2027-01-02 Lunch: <b>catch up</b>" })).status, 303);
  assert.match(await readFile(LUC(), "utf8"), /\nfollowup_title: Send the map\nfollowup_date: 2027-01-07\n/);

  // A finished one makes way without asking.
  await post(`${url}/done`, { title: "Send the map" });
  assert.doesNotMatch((await get(url)).body, /will replace/);
  assert.equal((await post(url, { title: "Ski day", when: "2027-01-07" })).status, 303);
  const next = await readFile(LUC(), "utf8");
  assert.match(next, /\nfollowup_title: Ski day\nfollowup_date: 2027-01-07\n[^]*- \[x\] 2026-12-31: Send the map\n/);
  // With another one waiting, the finished one can't come back over it.
  assert.doesNotMatch((await get("/person/luc-tremblay")).body, /Not done after all/);
  await post(`${url}/undo`, { title: "Send the map" });
  assert.equal(await readFile(LUC(), "utf8"), next);
  assert.ok((await readdir(join(folder, "People", "luc-tremblay"))).every((name) => !name.endsWith(".tmp")), "no drafts left behind");
  await writeFile(LUC(), before);
});

test("bad or foreign forms change nothing", async () => {
  const before = await readFile(LUC(), "utf8");
  const url = "/person/luc-tremblay/follow-up";
  const good = { title: "x", when: TODAY };
  for (const fields of [{ title: " ", when: TODAY }, { title: "x", when: "2026-12-30" }, { title: "x" }, { title: "x".repeat(201), when: TODAY }] as Record<string, string>[]) {
    const { status, body } = await post(url, fields);
    assert.equal(status, 400);
    assert.match(body, /role="alert"/);
  }
  for (const origin of ["http://evil.example", "null", ""]) assert.equal((await post(url, good, { origin })).status, 403, origin);
  assert.equal((await post(url, { ...good, title: "x".repeat(9000) })).status, 413);
  await post(`${url}/done`, { title: "" });
  await post(`${url}/undo`, { title: "" });
  assert.equal((await post("/person/..%2Ffiona-obrien/follow-up/done", {})).status, 404);
  assert.equal((await post("/person/nobody/follow-up", good)).status, 404);
  assert.equal(await readFile(LUC(), "utf8"), before);
});

test("a finished follow-up stays crossed out until the next day", () => {
  const followUp = { title: "Call A", person: "a", due: TODAY, done: TODAY };
  const notes = { people: new Map(), followUps: [followUp], skipped: [] };
  assert.match(todayPage(notes, TODAY), /row done/);
  assert.match(todayPage(notes, TODAY), /December 31, 0 due/);
  assert.doesNotMatch(todayPage(notes, addDays(TODAY, 1)), /Call A/);
});

test("Losing touch lists everyone up to a limit, and says how many there are", () => {
  const people = new Map(Array.from({ length: 40 }, (_, i) =>
    [`p${i}`, parsePerson(`---\ntags: [person, friend]\nslug: p${i}\nlast_contact: 2026-01-01\n---\n`, `p${i}.md`)!]));
  const body = todayPage({ people, followUps: [], skipped: [] }, TODAY);
  assert.equal(body.match(/class="tile /g)?.length, 30);
  assert.match(body, /30 of 40/);
});

test("changing a list touches only that tag", () => {
  const wrap = (tags: string, nl = "\n") => ["---", "first_name: A", ...tags.split("\n"), "birthday: 05-14 # keep", "---", "", "#alist is not a tag here", ""].join(nl);
  const block = "tags:\n  - person\n  - blist\n  - friend";
  const cases: [string, string, string][] = [
    [block, "alist", "tags:\n  - person\n  - alist\n  - friend"],
    ["tags:\n  - blist\n  - person\n  - alist\n  - friend", "clist", "tags:\n  - clist\n  - person\n  - friend"],
    ["tags:\n- person\n- friend", "clist", "tags:\n- person\n- friend\n- clist"],
    ["tags: [person, blist, friend]", "flist", "tags: [person, flist, friend]"],
    ["tags: [alist, blist, person]", "clist", "tags: [clist, person]"],
    ["tags: [person, alist, friend, blist]", "clist", "tags: [person, clist, friend]"],
    ["tags: [person]", "alist", "tags: [person, alist]"],
    ["tags: person, blist", "alist", "tags: person, alist"],
    ["tags: [person, \"#blist\"]", "alist", "tags: [person, alist]"],
  ];
  for (const [from, list, to] of cases) for (const nl of ["\n", "\r\n"]) assert.equal(withList(wrap(from, nl), list), wrap(to, nl), `${from} to ${list}`);
  // The tags may also be the last field.
  assert.equal(withList("---\na: 1\ntags:\n  - alist\n  - person\n  - blist\n---\nhi", "clist"), "---\na: 1\ntags:\n  - clist\n  - person\n---\nhi");
  assert.equal(withList("---\ntags:\n  - person\n---\nhi", "alist"), "---\ntags:\n  - person\n  - alist\n---\nhi");
  assert.throws(() => withList("---\na: 1\n---\n", "alist"));
});

test("someone can be moved between lists, and off Losing touch", async () => {
  const path = join(folder, "People", "henry-whitlock", "Henry Whitlock.md");
  const original = await readFile(path, "utf8");
  assert.match((await get("/")).body, /aria-label="Put off the reminder about Henry Whitlock"/);
  assert.match((await get("/person/henry-whitlock")).body, /aria-label="List: B. Change it"[^]*aria-pressed="true" aria-label="B list"/);
  const moved = await post("/person/henry-whitlock/list", { list: "flist" });
  assert.equal(moved.headers.location, "/person/henry-whitlock");
  assert.match((await get("/person/henry-whitlock")).body, /aria-pressed="true" aria-label="F list"/);
  assert.doesNotMatch((await get("/")).body, /aria-label="Put off the reminder about Henry Whitlock"/);
  assert.equal(await readFile(path, "utf8"), original.replace("- blist", "- flist"));
  // Nobody has chosen one for Kenji yet.
  assert.match((await get("/person/kenji-watanabe")).body, /aria-label="List: none. Change it"[^]*?<span class="t">\?<\/span>/);
  // Everyone is on a list, so there is no way to take someone off them all.
  for (const list of ["", "friend"]) assert.equal((await post("/person/henry-whitlock/list", { list })).status, 404);
  assert.equal((await post("/person/henry-whitlock/list", { list: "alist" }, { origin: "http://evil.example" })).status, 403);
  await post("/person/henry-whitlock/list", { list: "blist" });
  assert.deepEqual((await readdir(join(folder, "People", "henry-whitlock"))).filter((name) => !name.endsWith(".md") && name !== "media"), []);
});

test("a new note goes at the top of Notes and leaves the rest alone", () => {
  const head = "---\ntags: [person]\n---\n\n# A\n\n";
  const cases: [string, string][] = [
    ["## Notes\n\n- old\n- older\n\n## Communications\n\n![[a/2026-01-01.md]]", "## Notes\n\n- new\n- old\n- older\n\n## Communications\n\n![[a/2026-01-01.md]]"],
    ["## Notes\n\n-", "## Notes\n\n- new"],
    ["## Notes\n\n- \n", "## Notes\n\n- new\n"],
    ["## Notes\n\nSome words.\n", "## Notes\n\n- new\n\nSome words.\n"],
    ["## Notes", "## Notes\n\n- new\n"],
    ["## Notes\n\n## Communications\n", "## Notes\n\n- new\n\n## Communications\n"],
    ["## Bio\n\nWords", "## Bio\n\nWords\n\n## Notes\n\n- new\n"],
  ];
  for (const [from, to] of cases) for (const nl of ["\n", "\r\n"]) {
    const lines = (text: string) => (head + text).replace(/\n/g, nl);
    assert.equal(withNote(lines(from), "new"), lines(to), JSON.stringify(from));
  }
});

test("a note can be added from a person's page", async () => {
  const path = join(folder, "People", "walter-kowalski", "Walter Kowalski.md");
  const original = await readFile(path, "utf8");
  for (let tap = 0; tap < 2; tap++) assert.equal((await post("/person/walter-kowalski/notes", { note: " Likes <b>oak</b>\n# not a heading " })).headers.location, "/person/walter-kowalski");
  assert.equal(await readFile(path, "utf8"), `${original.trimEnd()}\n\n## Notes\n\n- ${TODAY}: Likes <b>oak</b> # not a heading\n`);
  assert.match((await get("/person/walter-kowalski")).body, /<li>Likes &#60;b&#62;oak.*?<span class="s">December 31, 2026</);
  await post("/person/walter-kowalski/notes", { note: "  " });
  assert.equal((await post("/person/walter-kowalski/notes", { note: "x".repeat(1001) })).status, 413);
  assert.equal((await post("/person/walter-kowalski/notes", { note: "x" }, { origin: "http://evil.example" })).status, 403);
  assert.equal((await readFile(path, "utf8")).match(/^- .*Likes/gm)?.length, 1);
  // A day you type yourself is kept.
  await post("/person/walter-kowalski/notes", { note: "2026-12-24: Called about the boat" });
  assert.match(await readFile(path, "utf8"), /## Notes\n\n- 2026-12-24: Called about the boat\n- 2026-12-31: Likes/);
});

test("finding someone: accents and punctuation don't matter, and names come before jobs", async () => {
  assert.equal(fold("Hélène O'Brien-Roy"), "helene obrien roy");
  assert.deepEqual(["", "hel", "roy hel", "elene", "ott", "roy ott", "zed"].map((typed) => rank("helene obrien roy", "engineer ottawa", typed)), [0, 0, 0, 2, 1, 1, 2]);
  const shown = (body: string) => [...body.matchAll(/<li data-name="[^"]*" data-more="[^"]*" ><a class="tie" href="\/person\/([^"]+)"/g)].map((m) => m[1]);
  const all = await get("/people");
  assert.equal(all.status, 200);
  assert.equal(shown(all.body).length, 19);
  assert.doesNotMatch(all.body, /<script>alert/);
  assert.deepEqual(shown((await get("/people?q=OBRIEN%20fi")).body), ["fiona-obrien"]);
  const none = await get("/people?q=zzz");
  assert.equal(shown(none.body).length, 0);
  assert.match(none.body, /<p class="empty" >Nobody matches/);
  assert.match((await get("/")).body, /<a class="find" href="\/people"/);
  const form = (await get("/person/fiona-obrien/follow-up")).body;
  assert.doesNotMatch(form, /class="(find|side finder)"/);
  for (const page of [form, (await get("/")).body, (await get("/nope")).body, (await get("/settings")).body]) {
    assert.match(page, /<a class="bars" href="\/browse" aria-label="Menu" data-filters>[^]*<dialog class="side filters"/);
  }
});

test("a picture is the first image under the heading, and nothing outside the notes can be one", () => {
  assert.equal(pictureIn("# Jane Doe\n\n![[media/jane-doe.jpg]]\n\n## Notes\n"), "media/jane-doe.jpg");
  assert.equal(pictureIn("# Jane\n\n![[jane.PNG|200]] ![[other.jpg]]"), "jane.PNG");
  assert.equal(pictureIn("# Jane\n![Jane](media/jane%20doe.jpeg \"At home\")"), "media/jane doe.jpeg");
  assert.equal(pictureIn("# Jane\n![](https://example.com/a.jpg)\n![[2024-01-02.md]]"), "");
  assert.equal(pictureIn("# Jane\n\n## Notes\n![[receipt.jpg]]"), "");
});

test("pictures are found by link or slug, and sent small", async () => {
  const own = await mkdtemp(join(tmpdir(), "hal-pictures-"));
  const others = join(own, "People", "others");
  await mkdir(join(others, "media"), { recursive: true });
  const photo = await readFile(join(folder, "People", "marguerite-chen", "media", "marguerite-chen.jpg"));
  const add = (slug: string, link: string) => writeFile(join(others, `${slug}.md`), `---\ntags: [person]\nslug: ${slug}\n---\n# X\n\n${link}\n`);
  await add("linked", "![[portrait.jpg]]");
  await add("named", "");
  await add("escape", "![[../../../secret.jpg]]");
  await add("none", "![[gone.jpg]]");
  await writeFile(join(others, "media", "portrait.jpg"), photo);
  await writeFile(join(others, "media", "named.JPEG"), photo);
  await writeFile(join(own, "secret.jpg"), photo);
  const { people } = await readNotes(own, TODAY);
  assert.deepEqual(["linked", "named", "escape", "none"].map((slug) => people.get(slug)!.picture),
    [join(others, "media", "portrait.jpg"), join(others, "media", "named.JPEG"), "", ""]);
  await rm(own, { recursive: true });

  const sent = await get("/person/marguerite-chen/picture");
  assert.equal(sent.status, 200);
  assert.equal(sent.headers["content-type"], "image/webp");
  assert.match((await get("/person/marguerite-chen")).body, /<img src="\/person\/marguerite-chen\/picture"/);
  assert.equal((await get("/person/mallory/picture")).status, 404);
});

test("a reminder can be put off, or someone moved down a list", async () => {
  const who = (tags: string, more = "") => parsePerson(`---\ntags: [person, ${tags}]\n${more}\n---\n`, "a.md")!;
  assert.deepEqual([who("friend"), who("friend"), who("alist"), who("blist, friend"), who("family"), who("friend", "keep_in_touch: 9")]
    .map((person, i) => demotion(person, [90, 130, 50, 130, 50, 50][i]!)?.tag), ["blist", "clist", "blist", "clist", undefined, undefined]);

  const path = join(folder, "People", "gareth-pugh", "Gareth Pugh.md");
  const original = await readFile(path, "utf8");
  const listed = async () => /aria-label="Put off the reminder about Gareth Pugh"/.test((await get("/")).body);
  assert.ok(await listed());
  assert.match((await get("/person/gareth-pugh/ignore")).body, /value="clist">Move to the C list/);
  assert.match((await get("/person/henry-whitlock/ignore")).body, /Still waiting on you: Send the one-pager/);
  assert.equal((await post("/person/gareth-pugh/ignore", { for: "week" })).headers.location, "/");
  assert.ok(!await listed());
  assert.equal(await readFile(path, "utf8"), original.replace("\n---\n\n#", "\nsnoozed_until: 2027-01-07\n---\n\n#"));
  assert.match((await get("/person/gareth-pugh")).body, /No reminder until January 7/);
  const { people } = await readNotes(folder, TODAY);
  const back = (day: string) => losingTouch(people.values(), day).some(({ person }) => person.slug === "gareth-pugh");
  assert.deepEqual([back("2027-01-06"), back("2027-01-07")], [false, true]);

  await post("/person/gareth-pugh/ignore", { for: "", from: "/person/gareth-pugh" });
  assert.equal(await readFile(path, "utf8"), original);
  assert.ok(await listed());
  await post("/person/gareth-pugh/ignore", { for: "clist" });
  assert.ok(!await listed());
  assert.equal((await post("/person/gareth-pugh/ignore", { for: "year" })).status, 404);
  await writeFile(path, original);
});

test("settings: the colour, and what each page shows", async () => {
  const at = (path: string, cookie = "") => get(path, { cookie });
  const settings = (await at("/settings", "accent=teal; hidden=skills.nonsense.week")).body;
  assert.match(settings, /data-accent="teal"/);
  assert.match(settings, /value="teal" aria-pressed="true"/);
  assert.match(settings, /aria-checked="false" name="show" value="skills"/);
  assert.match(settings, /aria-checked="true" name="hide" value="interests"/);
  assert.match((await at("/", 'accent="><script>')).body, /data-accent="purple"/);
  assert.match(settings, /data-leave/);
  assert.match((await at("/browse")).body, /href="\/settings"><span class="t">Settings<\/span><svg/);

  const chosen = (sent: Record<string, string>, cookie = "") => post("/settings", sent, { cookie });
  const set = async (sent: Record<string, string>, cookie = "") => ((await chosen(sent, cookie)).headers["set-cookie"] as string[]).map((c) => c.split(";")[0]);
  assert.deepEqual(await set({ accent: "blue" }, "hidden=skills"), ["accent=blue", "hidden=skills", "editor=obsidian"]);
  assert.deepEqual(await set({ hide: "week" }, "accent=rose; hidden=skills"), ["accent=rose", "hidden=week.skills", "editor=obsidian"]);
  assert.deepEqual(await set({ show: "skills" }, "hidden=skills"), ["accent=purple", "hidden=", "editor=obsidian"]);
  assert.deepEqual(await set({ editor: "app" }, "accent=rose; hidden=skills"), ["accent=rose", "hidden=skills", "editor=app"]);
  for (const wrong of [{ accent: "pink" }, { hide: "constructor" }, { editor: "notepad" }, {}]) assert.equal((await chosen(wrong as Record<string, string>)).status, 404);

  const today = (await at("/")).body, person = (await at("/person/ingrid-solberg")).body;
  const parts: [string, string, RegExp][] = [
    ["/", "week", /<nav class="week"/], ["/", "touch", /<ul class="touch"/], ["/", "waiting", /<h2>Waiting on you/],
    ["/person/ingrid-solberg", "facts", /<div class="facts"/], ["/person/ingrid-solberg", "skills", /<h2>Skills/], ["/person/ingrid-solberg", "interests", /<h2>Interests/],
    ["/person/ingrid-solberg", "notes", /<h2>Notes/], ["/person/ingrid-solberg", "work", /<h2>Positions/], ["/person/ingrid-solberg", "contact", /<h2>Contact/],
  ];
  for (const [path, part, there] of parts) {
    assert.match(path === "/" ? today : person, there, part);
    assert.doesNotMatch((await at(path, `hidden=${part}`)).body, there, part);
  }
  // A day picked from the dates still shows what is on it.
  assert.match((await at("/?day=1", "hidden=waiting.special")).body, /<h2>Follow-ups/);
  assert.match((await at("/", "hidden=week.touch.waiting.special.later")).body, /Everything here is turned off/);
});

test("every page can change the look, and comes back to itself", async () => {
  for (const from of ["/", "/?day=1", "/people", "/person/fiona-obrien", "/person/fiona-obrien/follow-up", "/person/fiona-obrien/skills"]) {
    assert.match((await get(from)).body, /action="\/look"/, from);
    assert.equal((await post("/look", { look: "dark", from })).headers.location, from);
  }
});

test("positions: the company is the first link, and only #current or \"to now\" means still there", () => {
  const read = (line: string) => parsePerson(`---\ntags: [person]\n---\n## Positions\n- ${line}\n`, "A.md")!.positions[0]!;
  const brief = (line: string) => { const p = read(line); return [p.title, p.where, p.when, p.current, p.company?.slug]; };
  assert.deepEqual(brief("BA, Arts, [[Arts University]], 2001"), ["BA, Arts", "Arts University", "2001", false, "arts-university"]);
  assert.deepEqual(brief("Member (Volunteer), [[Orgs/Café Board|the board]], 2018-09 to #current"), ["Member (Volunteer)", "the board", "2018-09 to now", true, "cafe-board"]);
  assert.deepEqual(brief("Cook at [[Acme]] #current #promoted"), ["Cook", "Acme", "", true, "acme"]);
  assert.deepEqual(brief("Cook, Acme, 2001 to 2004"), ["Cook", "Acme", "2001 to 2004", false, undefined]);
  assert.deepEqual(brief("Cook, 2001"), ["Cook", "", "2001", false, undefined]);
  assert.equal(read("[[Acme]]").title, "Acme");
});

test("a company page lists who is there now, then alumni", async () => {
  const names = (html: string) => [...html.matchAll(/href="\/person\/([^"]+)"/g)].map((m) => m[1]);
  const person = (await get("/person/priya-raman")).body;
  assert.match(person, /<a class="company" href="\/company\/monolith-telecom">Monolith Telecom<\/a>/);
  assert.match(person, /<a class="company whole" href="\/company\/clavius-consulting">Clavius Consulting<\/a>, <a class="company" href="\/city\/ottawa">Ottawa<\/a>/);
  const [now, before] = (await get("/company/monolith-telecom")).body.split(">Alumni ");
  assert.equal(names(now!).length, 14);
  assert.deepEqual(names(before!), ["arthur-bell", "gareth-pugh", "helene-gagnon"]);
  const clavius = await get("/company/clavius-consulting");
  assert.match(clavius.body, /Nobody you know is there now/);
  assert.deepEqual(names(clavius.body), ["amara-diallo", "priya-raman", "tomas-reyes"]);
  assert.equal((await get("/company/nowhere")).status, 404);
  assert.equal((await post("/look", { look: "dark", from: "/company/clavius-consulting" })).headers.location, "/company/clavius-consulting");
});

test("someone retired shows the company they retired from", async () => {
  assert.match((await get("/person/gareth-pugh")).body, /retired from <a class="company" href="\/company\/monolith-telecom">Monolith Telecom<\/a>/);
  assert.match((await get("/interests/fishing")).body, /<span class="s">Retired from Monolith Telecom<\/span><span class="s detail when">2011 to 2025<\/span>/);
  assert.match((await get("/company/monolith-telecom")).body, /Gareth Pugh<\/span><span class="s">Field Technician<\/span><span class="s">Retired<\/span>/);
  assert.match((await get("/people")).body, /Field Technician, retired from Monolith Telecom, St. John&#39;s/);
  assert.match((await get("/person/helene-gagnon")).body, /retired, <a class="company"/);
  // The tag may be on the person instead, and someone working again isn't retired.
  const card = (tags: string, positions: string) => {
    const person = parsePerson(`---\ntags: [person, ${tags}, alist]\nslug: a\n---\n## Positions\n${positions}\n`, "A.md")!;
    return /<\/span><span class="t">.*?<\/a>/.exec(listPage("alist", { people: new Map([["a", person]]), followUps: [], skipped: [] })!)![0].match(/Retired(?:<\/span><span class="s">)?[^<]*/)?.[0];
  };
  assert.equal(card("retired", "- Cook, [[Acme]], 1990 to 1993"), "Retired</span><span class=\"s\">Acme");
  assert.equal(card("retired", "- Cook, [[Acme]], 1990 to 1993 #retired"), "Retired from Acme");
  assert.equal(card("retired", ""), "Retired");
  assert.equal(card("friend", "- Cook, [[Acme]], 1990 to 1993 #retired\n- Guide, [[Parks]], 1994 #current"), undefined);
  assert.equal(card("friend", "- Cook, [[Acme]], 1990 to 1993"), undefined);
});

test("a city page lists the people there", async () => {
  assert.match((await get("/person/gareth-pugh")).body, /<a class="company" href="\/city\/st-johns">St. John&#39;s<\/a>/);
  const names = (html: string) => [...html.matchAll(/class="tile" href="\/person\/([^"]+)"/g)].map((m) => m[1]);
  const montreal = await get("/city/montreal");
  assert.match(montreal.body, /<h1>Montréal<\/h1>/);
  assert.deepEqual(names(montreal.body), ["amara-diallo", "luc-tremblay"]);
  // The company, then the years, for "More details" to show.
  assert.match(montreal.body, /Business Analyst<\/span><span class="s detail">Monolith Telecom<\/span><span class="s detail when">2015 to now<\/span>/);
  // Arthur Bell lived in Ottawa too.
  assert.deepEqual(names((await get("/city/ottawa")).body), ["marguerite-chen", "priya-raman"]);
  assert.equal((await get("/city/nowhere")).status, 404);
  assert.equal((await post("/look", { look: "dark", from: "/city/ottawa" })).headers.location, "/city/ottawa");
});

test("lists and dates can be browsed", async () => {
  const names = (html: string) => [...html.matchAll(/<li><a class="(?:tile|row)" href="\/person\/([^"]+)"/g)].map((m) => m[1]);
  const list = (await get("/list/alist")).body;
  assert.match(list, /<h1>A list<\/h1>/);
  assert.deepEqual(names(list), ["fiona-obrien", "ingrid-solberg", "luc-tremblay", "oluwaseun-adeyemi", "rosa-delgado"]);
  assert.ok(!names((await get("/list/friend")).body).includes("arthur-bell"));
  const birthdays = (await get("/dates/birthday")).body;
  // Sofia's is today, Luc's in five days; the others are in May and October.
  assert.deepEqual(names(birthdays), ["sofia-marchetti", "luc-tremblay", "priya-raman", "fiona-obrien"]);
  assert.match(birthdays, /Turning 38<.*?>Today</);
  assert.deepEqual(names((await get("/dates/deathday")).body), ["arthur-bell"]);
  for (const path of ["/list/person", "/list/constructor", "/dates/constructor", "/dates/wedding"]) assert.equal((await get(path)).status, 404, path);
  for (const path of ["/browse", "/", "/people"]) assert.equal((await get(path)).status, 200);
  for (const from of ["/browse", "/list/alist", "/dates/birthday"]) assert.equal((await post("/look", { look: "dark", from })).headers.location, from);
});

test("saying you connected sets last_contact and ends the reminder", async () => {
  const path = join(folder, "People", "ingrid-solberg", "Ingrid Solberg.md");
  const original = await readFile(path, "utf8");
  await post("/person/ingrid-solberg/ignore", { for: "week" });
  assert.equal((await post("/person/ingrid-solberg/ignore", { for: "talked" })).headers.location, "/");
  assert.equal(await readFile(path, "utf8"), original.replace("\n---\n\n#", "\nlast_contact: 2026-12-31\n---\n\n#"));
  const page = (await get("/person/ingrid-solberg")).body;
  assert.match(page, /Last talked<\/span><span class="t">Today</);
  assert.doesNotMatch(page, /No reminder until/);
  assert.doesNotMatch((await get("/")).body, /reminder about Ingrid/);
  assert.equal((await readNotes(folder, TODAY)).people.get("ingrid-solberg")!.lastContact, TODAY);
  await writeFile(path, original);
});

test("the trail holds the pages you came through, each once", () => {
  const at = (left: Spot | undefined, url: string, pass = false): Spot =>
    ({ url, name: url, n: left ? left.n + 1 : 0, pass, trail: trailTo(left, url) });
  const behind = (spot: Spot) => spot.trail.map((stop) => stop.url);
  const ann = at(at(undefined, "/?day=3"), "/person/ann");
  const city = at(ann, "/city/ottawa");
  const ben = at(city, "/person/ben");
  assert.deepEqual(behind(ben), ["/?day=3", "/person/ann", "/city/ottawa"]);
  assert.deepEqual(behind(at(ben, "/city/ottawa")), ["/?day=3", "/person/ann"]);
  // A form is never in the trail, and saving it leaves the person's own trail as it was.
  const form = at(ben, "/person/ben/follow-up", true);
  assert.equal(behind(form).at(-1), "/person/ben");
  assert.deepEqual(behind(at(at(form, "/person/ben/follow-up", true), "/person/ben")), behind(ben));
  assert.equal(behind(at(form, "/person/cy")).at(-1), "/person/ben");
  assert.deepEqual(behind(at(ben, "/person/ben")), behind(ben));
  assert.deepEqual(behind(at(ben, "/")), []);
  // Anything picked from a side panel starts again at Home, so lists never pile up behind each other.
  const today = at(undefined, "/");
  const list = { ...at(today, "/list/blist"), trail: trailTo(today, "/list/blist", true) };
  assert.deepEqual(trailTo(list, "/list/alist", true).map((stop) => stop.url), ["/"]);
  assert.deepEqual(trailTo(at(list, "/person/ann"), "/list/blist", true).map((stop) => stop.url), ["/"]);
  assert.deepEqual(trailTo(ben, "/list/alist", true), []);
});

test("adding a skill touches only that list, however it is written", () => {
  const wrap = (fields: string, nl: string) => ["---", ...fields.split("\n"), "---", "", "skills: not here", ""].join(nl);
  const cases: [string, string][] = [
    ["a: 1\nskills:\n  - php\n  - css # keep\nb: 05-14 # keep", "a: 1\nskills:\n  - php\n  - css # keep\n  - c#\nb: 05-14 # keep"],
    ["skills:\n- php\nb: 1", "skills:\n- php\n- c#\nb: 1"],
    ["skills:\n  - \ninterests:\n  - ", "skills:\n  - c#\ninterests:\n  - "],
    ["skills:\n  -\nb: 1", "skills:\n  - c#\nb: 1"],
    ["skills: [php, css]", "skills: [php, css, c#]"],
    ["skills: []\nb: 1", "skills: [c#]\nb: 1"],
    ["skills: php, css\nb: 1", "skills: php, css, c#\nb: 1"],
    ["skills:\nb: 1", "skills:\n  - c#\nb: 1"],
    ["skills: ", "skills: \n  - c#"],
    ["b: 1", "b: 1\nskills:\n  - c#"],
  ];
  for (const [from, to] of cases) for (const nl of ["\n", "\r\n"]) assert.equal(withItem(wrap(from, nl), "skills", "c#"), wrap(to, nl), from);
  // Words that YAML would read as something else are quoted.
  assert.match(withItem("---\nskills:\n  - php\n---\n", "skills", "yes"), /- "?yes"?\n/);
  assert.match(withItem("---\nskills:\n  - php\n---\n", "skills", "2024"), /- "2024"\n/);
  assert.throws(() => withItem("no frontmatter", "skills", "php"));
});

test("removing a skill changes nothing else in the note", () => {
  const note = (fields: string, nl: string) => `---\n${fields}\n---\n# X\n- php\n`.replaceAll("\n", nl);
  const cases: [string, string][] = [
    ["skills:\n  - php # old\n  - sql\nslug: x", "skills:\n  - sql\nslug: x"],
    ["slug: x\nskills:\n  - sql\n  - PHP", "slug: x\nskills:\n  - sql"],
    ["skills:\n- php\nslug: x", "skills:\nslug: x"],
    ["slug: x\nskills:\n  - php", "slug: x\nskills:"],
    ["skills:\n  - php\n  - sql\n  - Php\ninterests:\n  - php", "skills:\n  - sql\ninterests:\n  - php"],
    ["skills: [php, sql]\nslug: x", "skills: [sql]\nslug: x"],
    ["skills: [sql, \"php\", css]", "skills: [sql, css]"],
    ["skills: [sql, php]", "skills: [sql]"],
    ["skills: [php, php, sql, php]", "skills: [sql]"],
    ["skills: [php]", "skills: []"],
    ["skills: sql, php, css", "skills: sql, css"],
    ["skills: php, sql", "skills: sql"],
    ["skills:\n  - optical-networks\n  - sql", "skills:\n  - optical-networks\n  - sql"],
    ["slug: x", "slug: x"],
    ["skills:\ninterests:\n  - php", "skills:\ninterests:\n  - php"],
    ["skills: PHP\nslug: x", "skills: \nslug: x"],
  ];
  for (const [from, to] of cases) for (const nl of ["\n", "\r\n"]) assert.equal(withoutItem(note(from, nl), "skills", "php"), note(to, nl), from);
  assert.throws(() => withoutItem("no frontmatter", "skills", "php"));
});

test("skills and interests: shared ones are links, and more can be added", async () => {
  const path = join(folder, "People", "ingrid-solberg", "Ingrid Solberg.md");
  const original = await readFile(path, "utf8");
  let page = (await get("/person/ingrid-solberg")).body;
  assert.doesNotMatch(page, /Good at|>Likes</);
  assert.match(page, /Show all 13/);
  assert.match(page, /<a href="\/interests\/sailing">Sailing<\/a>/);
  assert.match(page, /<span>Typescript<\/span>/);
  // Arthur has died, so mentoring isn't shared with anyone to ask.
  assert.match(page, /<span>Mentoring<\/span>/);
  const sailing = (await get("/interests/sailing")).body;
  assert.match(sailing, /<h1>Sailing<\/h1>/);
  assert.match(sailing, /ingrid-solberg/);
  assert.match(sailing, /henry-whitlock/);
  for (const gone of ["/skills/sailing", "/skills/constructor", "/interests/%20"]) assert.equal((await get(gone)).status, 404, gone);
  assert.equal((await post("/look", { look: "dark", from: "/interests/sailing" })).headers.location, "/interests/sailing");

  // The menu behind Add: everything in the notes, A to Z, and what she has already can't be picked.
  assert.match(page, /href="\/person\/ingrid-solberg\/interests" data-lookup="add-interests"/);
  const menu = (await get("/person/ingrid-solberg/interests")).body;
  assert.deepEqual([...menu.matchAll(/<button class="remove" name="remove" value="([^"]+)" aria-label="Remove [^"]+"/g)].map((m) => m[1]).includes("sailing"), true);
  assert.ok(menu.lastIndexOf('name="remove"') < menu.indexOf('name="name" value='), "her own come first");
  const choices = [...menu.matchAll(/<button name="name" value="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(choices.includes("chess") && choices.includes("hockey") && !choices.includes("sailing"));
  assert.deepEqual(choices, choices.toSorted());
  assert.equal((await get("/person/nobody/interests")).status, 404);

  for (let tap = 0; tap < 2; tap++) assert.equal((await post("/person/ingrid-solberg/skills", { name: " Optical Networks, C++, PHP" })).headers.location, "/person/ingrid-solberg");
  await post("/person/ingrid-solberg/interests", { name: "Chess" });
  assert.equal(await readFile(path, "utf8"), original
    .replace("  - facilitation\n", "  - facilitation\n  - optical-networks\n  - c++\n")
    .replace("  - sailing\n", "  - sailing\n  - chess\n"));
  page = (await get("/person/ingrid-solberg")).body;
  assert.match(page, /<a href="\/skills\/optical-networks">Optical networks<\/a>/);
  assert.match((await get("/interests/chess")).body, /oluwaseun-adeyemi/);
  assert.equal((await get("/skills/c%2B%2B")).status, 200);
  // The cross takes one out again, and nothing else.
  const added = await readFile(path, "utf8");
  for (let tap = 0; tap < 2; tap++) assert.equal((await post("/person/ingrid-solberg/skills", { remove: "optical-networks" })).headers.location, "/person/ingrid-solberg");
  assert.equal(await readFile(path, "utf8"), added.replace("  - optical-networks\n", ""));
  assert.doesNotMatch((await get("/person/ingrid-solberg")).body, /Optical networks/);
  await post("/person/ingrid-solberg/skills", { name: "optical networks" });
  await post("/person/ingrid-solberg/skills", { remove: "c++" });
  await post("/person/ingrid-solberg/skills", { name: "c++" });
  assert.equal((await get("/skills/c")).status, 404);
  assert.equal((await post("/person/ingrid-solberg/skills", { name: "x".repeat(61) })).status, 413);
  await writeFile(path, original);
});

test("a long note opens in place", async () => {
  const page = (await get("/person/ingrid-solberg")).body;
  assert.match(page, /<li><details id="note-2"><summary><span>Worked with her[^<]*eleven\.<\/span><\/summary><\/details><\/li><li>Prefers a call/);
});

test("a note opens in Obsidian, or in this computer's own app", async () => {
  const path = join(folder, "People", "fiona-obrien", "Fiona O'Brien.md");
  const url = "/person/fiona-obrien";
  assert.ok((await get(url)).body.includes(`<a class="open" href="obsidian://open?path=${encodeURIComponent(path).replace("'", "&#39;")}"`));
  const app = (await get(url, { cookie: "editor=app" })).body;
  assert.match(app, /action="\/person\/fiona-obrien\/open"><button class="open">Open file</);
  assert.doesNotMatch(app, /obsidian:/);

  assert.equal((await post(`${url}/open`, {})).headers.location, url);
  assert.deepEqual(opened, [path]);
  assert.equal((await post(`${url}/open`, {}, { origin: "http://evil.example" })).status, 403);
  assert.equal((await post("/person/..%2Fx/open", {})).status, 404);
  assert.equal(opened.length, 1);

  // A phone gets the vault's name instead of a path on this computer.
  assert.equal(vaultOf(join(folder, "People")), undefined);
  const vault = await mkdtemp(join(tmpdir(), "My notes & more "));
  await mkdir(join(vault, ".obsidian"));
  await mkdir(join(vault, "People"));
  assert.equal(vaultOf(join(vault, "People")), vault);
  const away = new URL(obsidianUrl(join(vault, "People", "a b", "Zoë #1.md"), vault, false));
  assert.deepEqual([...away.searchParams], [["vault", vault.slice(tmpdir().length + 1)], ["file", "People/a b/Zoë #1"]]);
  assert.equal(obsidianUrl(path, undefined, false), "");
  await rm(vault, { recursive: true });
});

test("sharing a person sends only what was ticked", async () => {
  const url = "/person/fiona-obrien", file = (as: string, ...ids: string[]) => get(`${url}/share/file?as=${as}${ids.map((id) => `&with=${id}`).join("")}`);
  const form = (await get(`${url}/share`)).body;
  assert.match((await get(url)).body, /href="\/person\/fiona-obrien\/share"/);
  assert.match(form, /value="vcf" autocomplete="off" checked/);
  assert.equal(form.match(/type="radio"[^>]* checked/g)?.length, 1);
  assert.match(form, /value="phone" autocomplete="off" checked/);
  assert.match(form, /value="notes" autocomplete="off" >/);
  assert.match(form, /value="followups" autocomplete="off" >/);

  const bare = await file("txt");
  assert.equal(bare.body, "Fiona O'Brien\n");
  assert.match(String(bare.headers["content-disposition"]), /^attachment; filename="Fiona O'Brien.txt"; filename\*=UTF-8''Fiona%20O%27Brien.txt$/);
  assert.equal(bare.headers["cache-control"], "no-store");

  const text = (await file("txt", "phone", "skills", "nonsense")).body;
  assert.match(text, /^Fiona O'Brien\n[\d-]+\n\nSkills\n- /);
  assert.doesNotMatch(text, /Notes|Follow-ups|Email|Job/);
  assert.match((await file("txt", "job", "birthday")).body, /^Fiona O'Brien\nProduct Manager, Monolith Telecom\nBirthday: /);
// Markdown follows the template, and reads back as the same person.
  const everything = ["job", "city", "phone", "email", "birthday", "skills", "interests", "work", "connections", "notes", "followups"];
  const was = (await readNotes(folder, TODAY)).people.get("fiona-obrien")!;
  const again = parsePerson((await file("md", ...everything)).body, "Fiona O'Brien.md")!;
  const same = ({ name, first, slug, title, city, phone, email, birthday, skills, interests, notes, positions, followUp, finished }: typeof was) =>
    ({ name, first, slug, title, city, phone, email, birthday, skills, interests, notes, positions, followUp, finished });
  assert.deepEqual(same(again), same(was));
  assert.deepEqual(again.links.map(({ name, role }) => [name, role]), was.links.map(({ name, role }) => [name, role]));
  assert.deepEqual(again.tags, ["person"]);
  assert.equal((await file("md", "email")).body, `---
tags:
  - person
first_name: Fiona
last_name: O'Brien
aliases:
  -
slug: fiona-obrien
birthday:
title:
skills:
  -
interests:
  -
organizations:
  -
url:
email: fiona-obrien@example.com
mobile:
phone:
x_id:
linkedin_id:
city:
province:
country:
followup_title:
followup_date:
---

# Fiona O'Brien

## Bio

>

## References

1.

## Life Events

-

## People

-

## Positions

-

## Notes

-
`);

  const card = (await file("vcf", "picture", "job", "email", "birthday", "interests")).body;
  assert.match(card, /^BEGIN:VCARD\r\nVERSION:3.0\r\nN:O'Brien;Fiona;;;\r\nFN:Fiona O'Brien\r\n/);
  assert.match(card, /\r\nEMAIL;TYPE=INTERNET:\S+\r\n/);
  assert.match(card, /\r\nPHOTO;ENCODING=b;TYPE=JPEG:\/9j\//);
  assert.match(card, /END:VCARD\r\n$/);
  assert.doesNotMatch(card, /TEL|Notes/);
  assert.ok(card.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));

  assert.match((await file("pdf", "picture", "phone", "notes")).body, /^%PDF-/);
  assert.equal((await file("exe")).status, 404);
  assert.equal((await get("/person/nobody/share")).status, 404);
});

test("odd names and letters survive in a shared file", async () => {
  const person = parsePerson(`---
tags: [person]
first_name: Zoë
last_name: Łukasz-Nguyễn
title: "Director; R&D, Europe"
birthday: 03-09
followup_title: Lunch
followup_date: 2027-02-01
---
# Zoë
## Notes
- [x] 2026-12-31: Book coffee
- ${"Długa notatka żółć ".repeat(12)}
- Met 日本 👍
`, "Zoë: a/b.md")!;
  const all = new Set(shareable(person).map(({ id }) => id));
  const card = String((await shareFile(person, "vcf", all)).data);
  assert.ok(card.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));
  const whole = card.replace(/\r\n /g, "");
  assert.match(whole, /\r\nN:Łukasz-Nguyễn;Zoë;;;\r\n/);
  assert.match(whole, /\r\nTITLE:Director\\; R&D\\, Europe\r\n/);
  assert.match(whole, /\r\nBDAY:--03-09\r\n/);
  assert.match(whole, /Met 日本 👍/);
  const notes = String((await shareFile(person, "txt", new Set(["notes"]))).data);
  assert.doesNotMatch(notes, /Book coffee|Lunch/);
  assert.match(String((await shareFile(person, "txt", new Set(["followups"]))).data), /- Lunch, due .*\n- Book coffee, done /);
  assert.equal(fileName({ ...person, name: "A/B: C?" }, "pdf"), "A B C.pdf");
  assert.match((await shareFile(person, "pdf", all)).data.toString("latin1"), /^%PDF-/);
});

test("skills are put in the order that takes the fewest rows", () => {
  // Negotiation, Sales, Customer research, Data, Code review, Add: three rows as they come, two when rearranged.
  assert.deepEqual(fewestRows([103, 53, 158, 50, 109, 47], 297, 6), [2, 4, 0, 1, 3, 5]);
  // Nothing to gain, so nothing moves.
  assert.deepEqual(fewestRows([60, 100, 47], 297, 6), [0, 1, 2]);
  assert.deepEqual(fewestRows([250, 250, 100, 47], 297, 6), [0, 1, 2, 3]);
  // Add is always last, and one that is wider than the row still gets a place.
  const order = fewestRows([40, 200, 400, 90, 200, 90, 47], 297, 6);
  assert.equal(order.at(-1), 6);
  assert.deepEqual(order.toSorted((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(fewestRows([47], 297, 6), [0]);
});
