import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { addDays, agoText, daysBetween, dueText, format, isDate } from "./dates.ts";
import { FILL_SCRIPT } from "./fill.ts";
import { FIND_SCRIPT, fold, rank, slugOf } from "./find.ts";
import { datedNote, finishedNote } from "./notes.ts";
import type { Company, FollowUp, Notes, Person, Position } from "./notes.ts";
import { LAYER_SCRIPT } from "./layers.ts";
import { LISTS } from "./lists.ts";
import { type Chosen, type Look, nextLook } from "./look.ts";
import { type Kind, monthDay, type Occasion, occasions } from "./occasions.ts";
import { type Accent, ACCENTS, EDITORS, type Part as Shown, PARTS, PLAIN, type View } from "./settings.ts";
import { FORMATS, PRIVATE, SHARE_SCRIPT, shareable } from "./share.ts";
import { SHEET_SCRIPT } from "./sheet.ts";
import { demotion, type Drifting, hasDied, LIMITS, losingTouch } from "./touch.ts";
import { TRAIL_SCRIPT } from "./trail.ts";
import { countTraits, MAX_TRAIT, type Trait, traitKey, TRAITS, traitWords } from "./traits.ts";
import { currentJob, employer, retiredFrom, workText } from "./work.ts";
import { MAX_NOTE, MAX_TITLE } from "./write.ts";

const STYLE = readFileSync(new URL("style.css", import.meta.url), "utf8").replace(/\n/g, "");
const ICON = "data:image/svg+xml," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 54 54"><rect width="54" height="54" rx="12" fill="#0d1920"/><circle cx="27" cy="27" r="16" fill="none" stroke="#2c434f" stroke-width="6"/><path d="M27 11a16 16 0 1 1-16 16" fill="none" stroke="#8fd3ff" stroke-width="6"/></svg>`);

// Ticking something off or changing a list swaps the page in place, so it doesn't jump to the top or
// fill up the Back button. The swiped rows keep their place, and a chosen day is
// always in view. Without this script the same links and forms still work.
const SCRIPT = `{
const $ = (s) => document.querySelector(s), rows = [".week", ".touch"];
const places = () => rows.map((s) => $(s)?.scrollLeft);
const putBack = (at) => rows.forEach((s, i) => { if ($(s) && at[i] != null) $(s).scrollLeft = at[i]; });
const week = $(".week"), day = $(".week [aria-current]");
if (week && day) {
  let at;
  try { at = sessionStorage.week; sessionStorage.removeItem("week"); } catch {}
  week.scrollLeft = at ?? day.offsetLeft - (week.clientWidth - day.offsetWidth) / 2;
}
addEventListener("click", (e) => {
  if (e.target.closest(".week a")) try { sessionStorage.week = $(".week").scrollLeft; } catch {}
});
addEventListener("submit", async (e) => {
  const form = e.target;
  if (!form.matches(".swap")) return;
  e.preventDefault();
  const buttons = () => [...document.querySelectorAll(".swap button:not(.options button)")], n = buttons().indexOf(e.submitter);
  try {
    const answer = await fetch(form.action, { method: "POST", body: new URLSearchParams(new FormData(form, e.submitter)) });
    if (!answer.ok) throw 0;
    const fresh = new DOMParser().parseFromString(await answer.text(), "text/html");
    Object.assign(document.documentElement.dataset, fresh.documentElement.dataset);
    document.querySelectorAll("[name=theme-color]").forEach((m) => m.remove());
    document.head.append(...fresh.querySelectorAll("[name=theme-color]"));
    if (form.matches(".look")) {
      // Only the button changes, so anything half typed stays.
      $(".looks").replaceWith(fresh.querySelector(".looks"));
      dispatchEvent(new Event("resize"));
      return $(".look button").focus({ preventScroll: true });
    }
    if (e.submitter?.name === "remove") {
      // The menu stays open, and a tap on the row puts it back.
      const both = fresh.querySelectorAll(".traits");
      document.querySelectorAll(".traits").forEach((old, i) => {
        const now = both[i], more = now.querySelector("details");
        if (more) more.open = !!old.querySelector("details[open]");
        old.replaceWith(now);
      });
      return e.submitter.dispatchEvent(new Event("removed", { bubbles: true }));
    }
    const swap = () => {
      const at = places(), open = [...document.querySelectorAll("details[open]")].map((d) => d.id).concat(form.dataset.opens ?? []);
      fresh.querySelector(".crumbs")?.replaceWith($(".crumbs"));
      $("main").replaceWith(fresh.querySelector("main"));
      putBack(at);
      document.querySelectorAll("details").forEach((d) => { d.open = open.includes(d.id); });
      (form.closest("dialog") ? null : form.closest(".pick") ? $(".pick summary") : buttons()[n])?.focus({ preventScroll: true });
    };
    // A panel is part of what is swapped, so it fades away rather than vanish.
    if (form.closest("dialog") && document.startViewTransition) await document.startViewTransition(swap).updateCallbackDone;
    else swap();
  } catch {
    // Sending it the plain way leaves out which button was pressed.
    if (e.submitter?.name) form.append(Object.assign(document.createElement("input"), { type: "hidden", name: e.submitter.name, value: e.submitter.value }));
    form.submit();
  }
});
}`;
const SCRIPTS = `${SCRIPT}
${FIND_SCRIPT}
${SHEET_SCRIPT}
${SHARE_SCRIPT}
${FILL_SCRIPT}
${LAYER_SCRIPT}
${TRAIL_SCRIPT}`;
/** Lets the browser run those scripts and no others. */
export const SCRIPT_HASH = `sha256-${createHash("sha256").update(SCRIPTS).digest("base64")}`;

/** Text that is safe to place in the page. Everything not in Html is escaped by `html`. */
class Html {
  readonly text: string;
  constructor(text: string) { this.text = text; }
}
type Part = string | number | Html | undefined | null | false | Part[];

function render(part: Part): string {
  if (part === undefined || part === null || part === false) return "";
  if (part instanceof Html) return part.text;
  if (Array.isArray(part)) return part.map(render).join("");
  return String(part).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
const html = (strings: TemplateStringsArray, ...parts: Part[]): Html =>
  new Html(strings.reduce((out, text, i) => out + render(parts[i - 1]) + text));

const personUrl = (slug: string) => `/person/${encodeURIComponent(slug)}`;

/** The colour around the page in the browser; the same as --ground in style.css. */
const GROUND = { light: "#f3f4f6", dark: "#131416", reading: "#f5ead6" };

const searchBox = (typed = ""): Html =>
  html`<form class="search" role="search" action="/people"><input type="search" name="q" value="${typed}" aria-label="Find someone" placeholder="Find someone" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" autofocus></form>`;

const CROSS = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`;

/** What can be browsed: people by tag, and the year's dates by kind. */
const TAGS: Record<string, string> = { friend: "Friends", family: "Family" };
const DATES: Record<Kind, string> = { birthday: "Birthdays", anniversary: "Anniversaries", deathday: "Death days" };
const MENU_ICONS: Record<string, string> = {
  friend: "M9 4a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7M2.5 20v-1.5a6.5 6.5 0 0 1 13 0V20M15.5 4.3a3.5 3.5 0 0 1 0 6.4M18 13.2a6.5 6.5 0 0 1 3.5 5.3V20",
  family: "M7 3.5a3 3 0 1 0 0 6a3 3 0 1 0 0-6M17 3.5a3 3 0 1 0 0 6a3 3 0 1 0 0-6M12 12.2a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 1 0 0-4.4M2 18v-1a5 5 0 0 1 6-4.9M22 18v-1a5 5 0 0 0-6-4.9M8 21a4 4 0 0 1 8 0",
  birthday: "M4 20.5v-7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7M2.5 20.5h19M4 16q2 2 4 0t4 0t4 0t4 0M8 11.5V8M12 11.5V8M16 11.5V8M8 4.8v.1M12 4.8v.1M16 4.8v.1",
  anniversary: "M8.5 9a5.75 5.75 0 1 0 0 11.5a5.75 5.75 0 1 0 0-11.5M15.5 9a5.75 5.75 0 1 0 0 11.5a5.75 5.75 0 1 0 0-11.5M6.5 3.5h4L8.5 6.5z",
  deathday: "M6 20.5V9.5a6 6 0 0 1 12 0v11M3 20.5h18M12 7.5v7M9.5 10h5",
  settings: "M10.3 5.2L10.5 2.3L13.5 2.3L13.7 5.2L15.6 6.0L17.8 4.1L19.9 6.2L18.0 8.4L18.8 10.3L21.7 10.5L21.7 13.5L18.8 13.7L18.0 15.6L19.9 17.8L17.8 19.9L15.6 18.0L13.7 18.8L13.5 21.7L10.5 21.7L10.3 18.8L8.4 18.0L6.2 19.9L4.1 17.8L6.0 15.6L5.2 13.7L2.3 13.5L2.3 10.5L5.2 10.3L6.0 8.4L4.1 6.2L6.2 4.1L8.4 6.0zM12 8.8a3.2 3.2 0 1 0 0 6.4a3.2 3.2 0 1 0 0-6.4",
};
const menuRow = (url: string, id: string, name: string): Html =>
  html`<li><a class="row" href="${url}"><span class="t">${name}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${MENU_ICONS[id]!}"/></svg></a></li>`;
const browseRows = (base: string, names: Record<string, string>): Html =>
  html`<ul>${Object.entries(names).map(([id, name]) => menuRow(`/${base}/${id}`, id, name))}</ul>`;
const SETTINGS = html`<section class="panel"><ul>${menuRow("/settings", "settings", "Settings")}</ul></section>`;
const BROWSE = html`<section class="panel"><h2>Lists</h2><div class="letters">${LISTS.map((list) => html`<a class="${list.tag}" href="/list/${list.tag}" aria-label="${list.letter} list">${list.letter}</a>`)}</div>${browseRows("list", TAGS)}</section>
<section class="panel"><h2>Coming up</h2>${browseRows("dates", DATES)}</section>
${SETTINGS}`;

const MENU_BUTTON = html`<a class="bars" href="/browse" aria-label="Menu" data-filters><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6.5h16M4 12h16M4 17.5h16"/></svg></a>`;

/** The button in the corner, and the panel that it or a swipe opens. */
const FINDER = html`<a class="find" href="/people" aria-label="Find someone"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13M15.5 15.5L20.5 20.5"/></svg></a>
<dialog class="side finder" aria-label="Find someone"><div><button class="close" aria-label="Close">${CROSS}</button>${searchBox()}<ul class="people"></ul><p class="empty" hidden>Nobody matches that.</p></div></dialog>`;
/** The menu on the left, opened by a swipe or the icon at the top of every page. */
const MENU = html`<dialog class="side filters" aria-label="Menu"><div><button class="close" aria-label="Close">${CROSS}</button><h2>Menu</h2><div class="stack">${BROWSE}</div></div></dialog>`;

function page(title: string, { look, accent }: View, body: Html, panels: Part = [FINDER, MENU]): string {
  const around = look === "auto"
    ? html`<meta name="theme-color" content="${GROUND.light}" media="(prefers-color-scheme:light)"><meta name="theme-color" content="${GROUND.dark}" media="(prefers-color-scheme:dark)">`
    : html`<meta name="theme-color" content="${GROUND[look]}">`;
  return html`<!doctype html><html lang="en" data-look="${look}" data-accent="${accent}"><head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content">${around}<link rel="icon" href="${ICON}"><link rel="preload" href="/fonts/400.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/fonts/600.woff2" as="font" type="font/woff2" crossorigin><style>${new Html(STYLE)}</style></head><body><main>${body}</main>${panels}<script>${new Html(SCRIPTS)}</script></body></html>`.text;
}

const companyUrl = (company: Company) => `/company/${encodeURIComponent(company.slug)}`;
const cityUrl = (city: string) => `/city/${encodeURIComponent(slugOf(city))}`;
const pictureUrl = (person: Person) => `${personUrl(person.slug)}/picture`;

/** Their picture, over initials that show when there is none or it won't load. */
function face(name: string, person?: Person): Html {
  const words = name.split(/\s+/).filter(Boolean);
  const initials = [words[0], words.length > 1 ? words.at(-1) : undefined].map((w) => (w ? [...w][0] : "")).join("");
  return html`<span class="face" aria-hidden="true">${initials.toUpperCase()}${person?.picture && html`<img src="${pictureUrl(person)}" alt="" loading="lazy" decoding="sync">`}</span>`;
}

function dueClass(due: string, today: string): string {
  const days = daysBetween(today, due);
  return days < 0 ? "late" : days === 0 ? "soon" : "";
}

const dueTag = (followUp: FollowUp, today: string) =>
  html`<span class="tag ${dueClass(followUp.due, today)}">${dueText(followUp.due, today)}</span>`;

/** The circle that ticks it off. Once another one is waiting, a finished one can't come back, so its tick is no longer a button. */
const tick = (followUp: FollowUp, notes: Notes, from: string) => followUp.done && notes.people.get(followUp.person)?.followUp ? html`<span class="check"><span>✓</span></span>`
  : html`<form class="swap" method="post" action="${personUrl(followUp.person)}/follow-up/${followUp.done ? "undo" : "done"}"><input type="hidden" name="from" value="${from}"><input type="hidden" name="title" value="${followUp.title}"><button class="check" aria-label="${followUp.done ? "Not done after all" : "Mark done"}: ${followUp.title}"><span>${followUp.done && "✓"}</span></button></form>`;

/** Finished ones stay in place, crossed out, until the day is over. */
const showing = (notes: Notes, today: string) => notes.followUps.filter((f) => !f.done || f.done === today);

function followUpRow(followUp: FollowUp, notes: Notes, today: string, from: string): Html {
  const person = notes.people.get(followUp.person);
  const words = html`<span class="t">${followUp.title}</span><span class="between"><span class="s">${person?.name ?? followUp.person}</span>${dueTag(followUp, today)}</span>`;
  return html`<li><div class="row ${followUp.done && "done"}">${tick(followUp, notes, from)}${person ? html`<a class="grow" href="${personUrl(person.slug)}">${words}</a>` : html`<span class="grow">${words}</span>`}</div></li>`;
}


function occasionText({ person, kind, years }: Occasion): string {
  const count = years && `${years} ${years === 1 ? "year" : "years"}`;
  if (kind === "birthday") return !years ? "Birthday" : hasDied(person) ? `Birthday, born ${count} ago` : `Birthday, turning ${years}`;
  if (kind === "anniversary") return count ? `Anniversary, ${count}` : "Anniversary";
  return count ? `Death day, ${count} ago` : "Death day";
}

const occasionRow = (occasion: Occasion): Html =>
  html`<li><a class="row" href="${personUrl(occasion.person.slug)}">${face(occasion.person.name, occasion.person)}<span class="grow"><span class="t">${occasion.person.name}</span><span class="s">${occasionText(occasion)}</span></span></a></li>`;

/** Enough to swipe through; more would only slow the page down. */
const MAX_TILES = 30;

/** How far ahead the dates go; just past "Next month" on the follow-up form. */
export const DAYS_AHEAD = 35;

const LOOK_ICONS: Record<Chosen, string> = {
  light: "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  dark: "M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z",
  reading: "M12 6.5C10 5 6.5 4.5 3 5v13.5c3.5-.5 7 0 9 1.5 2-1.5 5.5-2 9-1.5V5c-3.5-.5-7 0-9 1.5zM12 6.5V20",
};
const lookButton = (look: Chosen, from: string, only = ""): Html =>
  html`<form class="swap look ${only}" method="post" action="/look"><input type="hidden" name="from" value="${from}"><input type="hidden" name="look" value="${nextLook(look)}"><button aria-label="${look} look. Change to ${nextLook(look)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${LOOK_ICONS[look]}"/></svg></button></form>`;

/** HAL can't tell which side "auto" is showing, so the style sheet picks one of two buttons. */
const lookToggle = (look: Look, from: string): Html =>
  html`<span class="looks">${look === "auto" ? html`${lookButton("light", from, "by-day")}${lookButton("dark", from, "by-night")}` : lookButton(look, from)}</span>`;

/** The first line of every page but Today: the way back, and the look button. */
const HOME = html`<li><a href="/">Home</a></li>`;
/** The trail to this page, and the look button. `pass` is for a page that the trail should leave out, such as a form. */
const topLine = (here: string, view: View, from: string, { pass = false, parent, tool }: { pass?: boolean; parent?: Person; tool?: Html } = {}): Html =>
  html`<div class="top" ${pass && html`data-pass`}>${MENU_BUTTON}<nav aria-label="Where you are"><ol class="crumbs">${HOME}${parent && html`<li><a href="${personUrl(parent.slug)}">${parent.name}</a></li>`}<li aria-current="page">${here}</li></ol></nav>${tool}${lookToggle(view.look, from)}</div>`;

/** Puts off the reminder about someone, not the person: anything you owe them still shows, here and on Today. */
function ignoreForm({ person, days }: Drifting, notes: Notes): Html {
  const owed = notes.followUps.filter((f) => !f.done && f.person === person.slug);
  const lower = demotion(person, days);
  const limit = lower && LIMITS[lower.tag];
  return html`<form class="swap choices" method="post" action="${personUrl(person.slug)}/ignore"><h2>${person.name}</h2>${owed.length > 0 && html`<p class="s">Still waiting on you: ${owed.map((f) => f.title).join(", ")}</p>`}
<button name="for" value="talked">We connected<span class="s">Sets last talked to today</span></button><button name="for" value="week">Remind me in a week</button><button name="for" value="month">Remind me in a month</button>
${lower && html`<button name="for" value="${lower.tag}">Move to the ${lower.letter} list<span class="s">${limit ? `Reminds you after ${limit} days` : "No more reminders"}</span></button>`}</form>`;
}

export function ignorePage(who: Drifting, notes: Notes, view: View = PLAIN): string {
  return page(`Remind me about ${who.person.name}`, view, html`${topLine(who.person.name, view, `${personUrl(who.person.slug)}/ignore`, { pass: true })}${ignoreForm(who, notes)}`, MENU);
}

/** With no `day`, everything waiting; otherwise only what is due that many days from today. */
export function todayPage(notes: Notes, today: string, day?: number, view: View = PLAIN): string {
  const shown = showing(notes, today);
  const from = day === undefined ? "/" : `/?day=${day}`;
  // Anything late still has to be done today, so it counts under today.
  const slot = (followUp: FollowUp) => Math.max(0, daysBetween(today, followUp.due));
  const special = occasions(notes.people.values(), today, DAYS_AHEAD);
  const week = Array.from({ length: DAYS_AHEAD }, (_, n) => {
    const date = addDays(today, n);
    const count = shown.filter((f) => !f.done && slot(f) === n).length;
    const kinds = [...new Set(special[n]!.map(({ kind }) => kind === "deathday" ? "death day" : kind))];
    return html`<a href="${n === 0 ? "/" : `/?day=${n}`}" ${n === (day ?? 0) && html`aria-current="date"`} aria-label="${format(date, { weekday: "long", month: "long", day: "numeric" })}, ${[`${count} due`, ...kinds].join(", ")}"><span class="date">${format(date, { weekday: "short" })}<b>${Number(date.slice(8))}</b></span><i>${kinds.length > 0 && html`<span class="special"></span>`}${Array.from({ length: Math.min(count, 3) }, () => html`<span></span>`)}</i></a>`;
  });

  const drifting = losingTouch(notes.people.values(), today);
  const tiles = drifting.slice(0, MAX_TILES).map(({ person, days, allowed }) => {
    // Red once it has been twice as long as it should, yellow before that.
    const how = days >= allowed * 2 ? "late" : "soon";
    return html`<li><a class="tile ${how}-edge" href="${personUrl(person.slug)}">${face(person.name, person)}<span class="t">${person.name}</span><span class="unseen">Last talked ${agoText(person.lastContact!, today)}</span></a><a class="ignore" href="${personUrl(person.slug)}/ignore" data-sheet="ignore-${person.slug}" aria-label="Put off the reminder about ${person.name}">${CROSS}</a></li>`;
  });

  const waiting = shown.filter((f) => (day === undefined ? slot(f) < 7 : slot(f) === day));
  const onThisDay = special[day ?? 0]!;
  const later = day === undefined ? shown.filter((f) => slot(f) >= 7).slice(0, 5) : [];
  const shows = (part: Shown) => !view.hidden.has(part);
  const empty = day === undefined && Object.keys(PARTS.Today).every((part) => !shows(part as Shown));
  const date = addDays(today, day ?? 0);
  const weekday = format(date, { weekday: "long" });
  const monthDay = format(date, { month: "long", day: "numeric" });
  const title = day === undefined ? "Today" : day === 1 ? "Tomorrow" : weekday;

  return page("HAL", view, html`<header class="day">${MENU_BUTTON}<div><h1>${title}</h1><p class="s">${title === weekday ? monthDay : `${weekday}, ${monthDay}`}</p></div><div class="tools">${day !== undefined && html`<a href="/">Today</a>`}${lookToggle(view.look, from)}</div></header>
${shows("week") && html`<nav class="week" aria-label="Days">${week}</nav>`}
${empty && html`<p class="empty">Everything here is turned off. <a class="company" href="/settings">Settings</a></p>`}
${shows("touch") && day === undefined && tiles.length > 0 && html`<section><h2 class="between">Losing touch<span class="tag">${drifting.length > MAX_TILES ? `${MAX_TILES} of ${drifting.length}` : drifting.length}</span></h2><ul class="touch">${tiles}</ul>${drifting.slice(0, MAX_TILES).map((who) => html`<dialog class="sheet" id="ignore-${who.person.slug}" aria-label="Remind me about ${who.person.name}">${ignoreForm(who, notes)}<button class="cancel">Cancel</button></dialog>`)}</section>`}
<div class="columns">${(shows("waiting") || day !== undefined) && html`<section class="panel"><h2>${day === undefined ? "Waiting on you" : "Follow-ups"}</h2>${waiting.length ? html`<ul>${waiting.map((f) => followUpRow(f, notes, today, from))}</ul>` : html`<p class="empty">Nothing is due.</p>`}</section>`}
<div class="stack">${(shows("special") || day !== undefined) && onThisDay.length > 0 && html`<section class="panel"><h2>On this day</h2><ul>${onThisDay.map(occasionRow)}</ul></section>`}
${shows("later") && later.length > 0 && html`<section class="panel"><h2>Coming up</h2><ul>${later.map((f) => followUpRow(f, notes, today, from))}</ul></section>`}</div></div>`);
}

/** The list someone is on. A tap opens all of them, one under the other, to pick another. */
function listPicker(person: Person): Html {
  const current = LISTS.find((list) => person.tags.includes(list.tag));
  const row = (tag: string, letter: string, name: string, meaning: string) =>
    html`<button class="${tag}" name="list" value="${tag}" aria-pressed="${tag === current?.tag ? "true" : "false"}" aria-label="${name}"><b>${letter}</b><span>${meaning}</span></button>`;
  return html`<details class="tile pick ${current?.tag}" id="lists"><summary aria-label="List: ${current?.letter ?? "none"}. Change it"><span class="s">List<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4l4-4"/></svg></span><span class="t">${current?.letter ?? "?"}</span></summary>
<form class="swap" method="post" action="${personUrl(person.slug)}/list">${LISTS.map((list) => row(list.tag, list.letter, `${list.letter} list`, list.meaning))}
<p class="s">Losing touch reminds you about the A list after ${LIMITS.alist!} days and the B list after ${LIMITS.blist!}.</p></form></details>`;
}

const NOTES_SHOWN = 5;

/** About three lines on a phone. Anything longer is cut there, and opens in place with a tap. */
const LONG_NOTE = 120;

function notesPanel(person: Person): Html {
  // New notes go first, so counting from the last one keeps the same note open when one is added.
  const note = (line: string, i: number) => {
    const was = finishedNote(line), dated = datedNote(line), text = was ? `✓ ${was.title}` : dated?.text ?? line;
    const day = was?.done ?? dated?.date;
    const date = day && html`<span class="s">${format(day, { month: "long", day: "numeric", year: "numeric" })}</span>`;
    return text.length <= LONG_NOTE ? html`<li>${text}${date}</li>`
    : html`<li><details id="note-${person.notes.length - i}"><summary><span>${text}</span></summary>${date}</details></li>`;
  };
  const more = person.notes.slice(NOTES_SHOWN);
  const news = /^(\d{4}-\d{2}-\d{2}):\s*(.+)$/.exec(person.lifeEvents.toSorted().at(-1) ?? "");
  return html`<section class="panel notes"><h2>Notes</h2>
<form class="swap add" method="post" action="${personUrl(person.slug)}/notes"><input name="note" aria-label="Add a note" placeholder="Add a note" maxlength="${MAX_NOTE}" autocomplete="off" required><button>Save</button></form>
<ul>${person.notes.slice(0, NOTES_SHOWN).map(note)}${news && isDate(news[1]!) && html`<li>${news[2]!}<span class="s">${format(news[1]!, { month: "long", year: "numeric" })}</span></li>`}</ul>
${more.length > 0 && html`<details class="more" id="more-notes"><summary>${more.length} more</summary><ul>${more.map((text, i) => note(text, i + NOTES_SHOWN))}</ul></details>`}</section>`;
}

const TRAITS_SHOWN = 8;
const traitUrl = (trait: Trait, name: string) => `/${trait}/${encodeURIComponent(traitKey(name))}`;

const addText = (trait: Trait) => `Add ${trait === "skills" ? "a" : "an"} ${TRAITS[trait].one}`;
const traitForm = (trait: Trait, person: Person): Html =>
  html`<form class="swap add" method="post" action="${personUrl(person.slug)}/${trait}" data-opens="more-${trait}"><input name="name" aria-label="${addText(trait)}" placeholder="${addText(trait)}" maxlength="${MAX_TRAIT}" autocomplete="off" autocapitalize="off" autofocus required><button>Save</button></form>`;

/** Every skill or interest in the notes, A to Z, to add one to a person or remove one of theirs. The menu on their page reads its rows from here. */
export function addTraitPage(trait: Trait, person: Person, notes: Notes, view: View = PLAIN): string {
  const mine = new Set(person[trait].map(traitKey));
  const byName = new Intl.Collator("en");
  const all = [...countTraits(notes.people.values(), trait)].map(([key, { name }]) => ({ key, name, words: traitWords(name) })).sort((a, b) => byName.compare(a.words, b.words));
  const title = addText(trait);
  // Their own come first, so that one of them can be removed without looking through hundreds.
  const rows = [...all.filter(({ key }) => mine.has(key)), ...all.filter(({ key }) => !mine.has(key))];
  return page(title, view, html`${topLine(title, view, `${personUrl(person.slug)}/${trait}`, { pass: true, parent: person })}
<h1>${title}</h1>${traitForm(trait, person)}
<form method="post" action="${personUrl(person.slug)}/${trait}"><ul class="options">${rows.map(({ key, name, words }) => html`<li data-name="${fold(words)}">${mine.has(key) ? html`<span>${words}</span><button class="remove" name="remove" value="${key}" aria-label="Remove ${words}">${CROSS}</button>` : html`<button name="name" value="${name}">${words}</button>`}</li>`)}</ul></form>`, MENU);
}

/** A person's skills or interests. One that someone else has too is a link to everyone with it. */
function traitPanel(trait: Trait, person: Person, notes: Notes): Html {
  const { title } = TRAITS[trait];
  const names = person[trait].filter(traitKey);
  const all = countTraits([...notes.people.values()].filter((p) => p.slug !== person.slug && !hasDied(p)), trait);
  // One or two left over aren't worth a tap.
  const long = names.length > TRAITS_SHOWN + 2;
  const add = addText(trait);
  return html`<section class="panel traits"><h2>${title}</h2>
<ul class="${long && "long"}">${names.map((name) => html`<li>${all.has(traitKey(name)) ? html`<a href="${traitUrl(trait, name)}">${traitWords(name)}</a>` : html`<span>${traitWords(name)}</span>`}</li>`)}
<li class="new"><a href="${personUrl(person.slug)}/${trait}" data-lookup="add-${trait}" aria-label="${add}">Add</a></li></ul>
${long && html`<details class="more" id="more-${trait}"><summary><span>Show all ${names.length}</span><span>Show fewer</span></summary></details>`}</section>
<dialog class="side lookup" id="add-${trait}" aria-label="${add}"><div><button class="close" aria-label="Close">${CROSS}</button>${traitForm(trait, person)}
<form class="swap" method="post" action="${personUrl(person.slug)}/${trait}" data-opens="more-${trait}"><ul class="options"></ul><p class="empty" hidden>Nobody has that yet. Save adds it.</p></form></div></dialog>`;
}

function dayText(date: string): string {
  const on = monthDay(date);
  return on ? format(`2000-${on.day}`, { month: "long", day: "numeric" }) : "";
}

const SHARE_ICON = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.5 2.8a2.7 2.7 0 1 0 0 5.4a2.7 2.7 0 1 0 0-5.4M6 9.3a2.7 2.7 0 1 0 0 5.4a2.7 2.7 0 1 0 0-5.4M17.5 15.8a2.7 2.7 0 1 0 0 5.4a2.7 2.7 0 1 0 0-5.4M8.5 10.7l6.6-3.8M8.5 13.3l6.6 3.8"/></svg>`;

/** Opens the person's own file outside HAL. */
const openLink = (person: Person, opens: string): Part =>
  opens === "app" ? html`<form class="swap" method="post" action="${personUrl(person.slug)}/open"><button class="open">Open file</button></form>`
    : opens && html`<a class="open" href="${opens}">Open file in Obsidian</a>`;

/** Pick what to include and which kind of file. Nothing leaves HAL until the file is downloaded or shared from here. */
export function sharePage(person: Person, view: View = PLAIN): string {
  const url = personUrl(person.slug);
  return page(`Share ${person.name}`, view, html`${topLine("Share", view, `${url}/share`, { pass: true, parent: person })}
<h1 class="short">Share ${person.first}</h1>
<form class="panel stack sharing" action="${url}/share/file">
<fieldset><legend>Format</legend><div class="chips two">${Object.entries(FORMATS).map(([id, { name }]) => html`<label class="chip"><input type="radio" name="as" value="${id}" autocomplete="off" ${id === "vcf" && html`checked`}>${name}</label>`)}</div></fieldset>
<fieldset><legend>Include</legend><ul>${shareable(person).map(({ id, name, sample }) => html`<li><label class="row"><span class="grow"><span class="t">${name}</span><span class="s">${sample}</span></span><input type="checkbox" name="with" value="${id}" autocomplete="off" ${!PRIVATE.has(id) && html`checked`}></label></li>`)}</ul></fieldset>
<div class="end"><a class="drop" href="${url}">Cancel</a><button type="button" class="drop" data-share hidden>Share</button><button class="save">Download</button></div>
</form>`, MENU);
}

/** `opens` is the link that opens the note in Obsidian, or "app" for this computer's own .md app. */
export function personPage(person: Person, notes: Notes, today: string, lastConversation: string, view: View = PLAIN, opens = ""): string {
  const shows = (part: Shown) => !view.hidden.has(part);
  const cities = new Set([...notes.people.values()].map((p) => slugOf(p.city)).filter(Boolean));
  const from = personUrl(person.slug);
  const retired = retiredFrom(person), company = retired ? retired.company : employer(person);
  const followUps = showing(notes, today).filter((f) => f.person === person.slug);
  const next = followUps.find((f) => !f.done);
  const dial = person.phone.replace(/(?!^\+)\D/g, "");
  const email = /^[^\s@]+@[^\s@]+$/.test(person.email) ? person.email : "";
  const mailto = email && `mailto:${encodeURIComponent(email).replace("%40", "@")}`;
  const actions = [
    dial && html`<a href="tel:${dial}">Call</a><a href="sms:${dial}">Text</a>`,
    email && html`<a href="${mailto}">Email</a>`,
    html`<a href="${from}/follow-up">Follow up</a>`,
  ].filter(Boolean) as Html[];
  const facts: [string, string][] = [
    ["Last talked", person.lastContact ? agoText(person.lastContact, today) : "No record"],
    ["Next step", next ? dueText(next.due, today) : "Nothing due"],
  ];
  const contact: [string, Part][] = [
    ["Phone", dial ? html`<a class="link" href="tel:${dial}">${person.phone}</a>` : person.phone],
    ["Email", mailto ? html`<a class="link" href="${mailto}">${person.email}</a>` : person.email],
    ["Birthday", dayText(person.birthday)],
    ["Anniversary", dayText(person.anniversary)],
    ["Death day", dayText(person.deathday)],
  ];
  const known = (pairs: [string, Part][]) => pairs.filter(([, value]) => value);
  const links = person.links.toSorted((a, b) => (b.closeness ?? 0) - (a.closeness ?? 0)).slice(0, 8);

  return page(person.name, view, html`${topLine(person.name, view, from, { tool: html`<a class="bars share" href="${from}/share" aria-label="Share ${person.name}" title="Share ${person.name}">${SHARE_ICON}</a>` })}
<header class="who">${face(person.name, person)}<div><h1>${person.name}</h1><p class="s">${[person.title, company ? html`${retired && (retired.retired ? "retired from " : "retired, ")}<a class="company" href="${companyUrl(company)}">${company.name}</a>` : retired && workText(person), slugOf(person.city) ? html`<a class="company" href="${cityUrl(person.city)}">${person.city}</a>` : person.city].filter(Boolean).map((part, i, all) => [i > 0 && " ", html`<span class="whole-name">${part!}${i < all.length - 1 && ","}</span>`])}</p>${openLink(person, opens)}</div></header>
<div class="actions">${actions}</div>
${shows("facts") && html`<div class="facts">${known(facts).map(([key, value]) => html`<div class="tile"><span class="s">${key}</span><span class="t">${value}</span></div>`)}${listPicker(person)}</div>`}
${shows("skills") && traitPanel("skills", person, notes)}
${shows("interests") && traitPanel("interests", person, notes)}
${person.snoozedUntil > today && html`<form class="swap panel snoozed" method="post" action="${from}/ignore"><input type="hidden" name="from" value="${from}"><p>No reminder until ${dayText(person.snoozedUntil)}</p><button name="for" value="">Undo</button></form>`}
${shows("notes") && notesPanel(person)}
${shows("talk") && lastConversation && html`<section class="panel"><p class="s">Last time</p><p>${lastConversation}</p></section>`}
<div class="columns"><div class="stack">
${shows("owed") && followUps.length > 0 && html`<section class="panel"><h2>Follow-up</h2><ul>${followUps.map((f) => html`<li><div class="row ${f.done && "done"}">${tick(f, notes, from)}<span class="grow t">${f.title}</span>${dueTag(f, today)}</div></li>`)}</ul></section>`}
${shows("links") && links.length > 0 && html`<section class="panel"><h2>People</h2><ul>${links.map((link) => {
    const inside = html`${face(link.name, link.slug ? notes.people.get(link.slug) : undefined)}<span class="grow"><span class="t">${link.name}</span><span class="s">${link.role}</span></span>${link.closeness && html`<span class="bar"><span style="width:${link.closeness}%"></span></span>`}`;
    return html`<li>${link.slug ? html`<a class="tie" href="${personUrl(link.slug)}">${inside}</a>` : html`<div class="tie">${inside}</div>`}</li>`;
  })}</ul></section>`}
</div><div class="stack">
${shows("work") && person.positions.length > 0 && html`<section class="panel"><h2>Positions</h2><ul>${person.positions.map((position) => positionRow(position, cities))}</ul></section>`}
${shows("contact") && known(contact).length > 0 && html`<section class="panel"><h2>Contact</h2><ul>${known(contact).map(([key, value]) => html`<li><div class="row"><span><span class="s">${key}</span>${value}</span></div></li>`)}</ul></section>`}
</div></div>`);
}

export interface Draft { title: string; when: string; date: string; problem?: string }

/** Tells one next step from another, so that only the one you were shown gets replaced. */
export const waitingKey = ({ due, title }: FollowUp): string => `${due} ${title}`;

export function followUpPage(person: Person, today: string, view: View = PLAIN, draft?: Draft): string {
  const url = personUrl(person.slug);
  const choices: [string, string][] = [["Tomorrow", addDays(today, 1)], ["Next week", addDays(today, 7)], ["Next month", addDays(today, 30)]];
  const chosen = choices.some(([, date]) => date === draft?.when) ? draft?.when : choices[0]![1];
  const waiting = person.followUp;
  return page(`Follow up with ${person.name}`, view, html`${topLine("Follow up", view, `${url}/follow-up`, { pass: true, parent: person })}
<h1 class="short">Follow up with ${person.first}</h1>
<form class="panel stack" method="post" action="${url}/follow-up">
${draft?.problem && html`<p class="late" role="alert">${draft.problem}</p>`}
${waiting && html`<p role="${draft && !draft.problem ? "alert" : "note"}">This will replace “${waiting.title}” (${dueText(waiting.due, today)}).</p><input type="hidden" name="replaces" value="${waitingKey(waiting)}">`}
<label class="field">What<input name="title" value="${draft?.title ?? ""}" maxlength="${MAX_TITLE}" placeholder="Lunch to catch up" autocomplete="off" required autofocus></label>
<fieldset><legend>When</legend><div class="chips">${choices.map(([label, date]) => html`<label class="chip"><input type="radio" name="when" value="${date}" ${date === chosen && html`checked`}>${label}</label>`)}</div></fieldset>
<label class="field">Or pick a day<input type="date" name="date" min="${today}" value="${draft?.date ?? ""}"></label>
<div class="end"><a class="drop" href="${url}">Cancel</a><button class="save">${waiting ? "Replace" : "Save follow-up"}</button></div>
</form>`, MENU);
}

/** The whole row opens the company, except a city that someone in your notes lives in, which opens that city. */
function positionRow({ title, where, when, company }: Position, cities: Set<string>): Html {
  const named = !company ? "" : where.startsWith(company.name) ? company.name : where;
  const places = where.slice(named.length).split(", ").map((place, i) =>
    [i > 0 && ", ", cities.has(slugOf(place)) ? html`<a class="company" href="${cityUrl(place)}">${place}</a>` : place]);
  return html`<li><div class="row job"><span><span class="t">${title}</span><span class="s">${company && html`<a class="company whole" href="${companyUrl(company)}">${named}</a>`}${places}</span></span><span class="tag">${when}</span></div></li>`;
}

const everyone = (notes: Notes): Person[] => {
  const byName = new Intl.Collator("en");
  return [...notes.people.values()].sort((a, b) => byName.compare(a.name, b.name));
};
/** A card for one person. The company and the years of `job` show once "More details" is ticked; what they retired from always shows. */
const personCard = (person: Person, title = person.title, job: Partial<Position> | undefined = currentJob(person) ?? { when: retiredFrom(person)?.when }, retired = retiredFrom(person) && workText(person)): Html =>
  html`<li><a class="tile" href="${personUrl(person.slug)}">${face(person.name, person)}<span class="t">${person.name}</span>${[title, ...(retired ? (retired[0]!.toUpperCase() + retired.slice(1)).split(/(?<=^Retired), /) : [])].filter(Boolean).map((line) => html`<span class="s">${line!}</span>`)}${[[job?.company?.name ?? job?.where], [job?.when, "when"]].map(([line, kind]) => line && html`<span class="s detail${kind && ` ${kind}`}">${line}</span>`)}</a></li>`;
const DETAILS = html`<label class="details"><input type="checkbox" autocomplete="off">More details</label>`;
const peoplePanel = (heading: string, people: Html[], none: string, details = people.length > 0): Html =>
  html`<section><div class="between"><h2>${heading} <span class="tag">${people.length}</span></h2>${details && DETAILS}</div>${people.length ? html`<ul class="cards">${people}</ul>` : html`<p class="empty">${none}</p>`}</section>`;

/** Who you know at a company: those there now, then those who have left. */
export function companyPage(slug: string, notes: Notes, view: View = PLAIN): string | undefined {
  let company: Company | undefined;
  const now: Html[] = [], before: Html[] = [];
  for (const person of everyone(notes)) {
    const held = person.positions.filter((p) => p.company?.slug === slug);
    const shown = held.findLast((p) => p.current) ?? held.at(-1);
    if (!shown) continue;
    company ??= shown.company;
    (shown.current && !hasDied(person) ? now : before).push(personCard(person, shown.title, { when: shown.when }, retiredFrom(person) === shown ? "retired" : ""));
  }
  if (!company) return undefined;
  return page(company.name, view, html`${topLine(company.name, view, companyUrl(company))}
<h1>${company.name}</h1>
<div class="columns">${peoplePanel("People", now, "Nobody you know is there now.", true)}${peoplePanel("Alumni", before, "Nobody you know has left.", false)}</div>`);
}

/** Who you know in a city, going by the `city` in their note. */
export function cityPage(slug: string, notes: Notes, view: View = PLAIN): string | undefined {
  const named = slug ? everyone(notes).filter((person) => slugOf(person.city) === slug) : [];
  const city = named[0]?.city;
  if (!city) return undefined;
  const people = named.filter((person) => !hasDied(person)).map((person) => personCard(person));
  return page(city, view, html`${topLine(city, view, cityUrl(city))}
<h1>${city}</h1>
${peoplePanel("People", people, "Nobody you know is there now.")}`);
}

/** Everyone living who has one skill or interest. */
export function traitPage(trait: Trait, name: string, notes: Notes, view: View = PLAIN): string | undefined {
  const key = traitKey(name);
  const people = key ? everyone(notes).filter((person) => !hasDied(person) && person[trait].some((has) => traitKey(has) === key)) : [];
  if (!people.length) return undefined;
  const title = traitWords(people[0]![trait].find((has) => traitKey(has) === key)!);
  return page(title, view, html`${topLine(title, view, traitUrl(trait, name))}
<div><h1>${title}</h1><p class="s">${TRAITS[trait].title}</p></div>
${peoplePanel("People", people.map((person) => personCard(person)), "")}`);
}

/** The people with one tag: a list, or friends or family. */
export function listPage(tag: string, notes: Notes, view: View = PLAIN): string | undefined {
  const list = LISTS.find((list) => list.tag === tag);
  const title = list ? `${list.letter} list` : Object.hasOwn(TAGS, tag) ? TAGS[tag] : undefined;
  if (!title) return undefined;
  const people = everyone(notes).filter((person) => person.tags.includes(tag) && !hasDied(person))
    .map((person) => personCard(person));
  return page(title, view, html`${topLine(title, view, `/list/${tag}`)}
<div><h1>${title}</h1>${list && html`<p class="s">${list.meaning}</p>`}</div>
${peoplePanel("People", people, "Nobody yet.")}`);
}

/** One kind of date for everyone, the next to come first, a year ahead. */
export function datesPage(kind: string, notes: Notes, today: string, view: View = PLAIN): string | undefined {
  if (!Object.hasOwn(DATES, kind)) return undefined;
  const title = DATES[kind as Kind];
  const rows = occasions(notes.people.values(), today, 366).flatMap((day, n) => day.flatMap((occasion) => {
    const { person } = occasion;
    if (occasion.kind !== kind) return [];
    // The page's title already says which kind it is.
    const detail = occasionText(occasion).split(", ")[1] ?? "";
    return html`<li><a class="tile" href="${personUrl(person.slug)}">${face(person.name, person)}<span class="t">${person.name}</span>${detail && html`<span class="s">${detail[0]!.toUpperCase() + detail.slice(1)}</span>`}<span class="tag">${dueText(addDays(today, n), today)}</span></a></li>`;
  }));
  return page(title, view, html`${topLine(title, view, `/dates/${kind}`)}
<h1>${title}</h1>
${rows.length ? html`<ul class="cards">${rows}</ul>` : html`<p class="empty">None in your notes.</p>`}`);
}

export const browsePage = (view: View = PLAIN): string =>
  page("Menu", view, html`${topLine("Menu", view, "/browse")}<h1>Menu</h1>${BROWSE}`, false);

/** The colour, and what to leave off each page. It comes from the menu on the left, so a swipe to the left leaves it. Each tap is saved at once, for this browser only. */
export function settingsPage(view: View = PLAIN): string {
  const colours = (Object.entries(ACCENTS) as [Accent, string][]).map(([id, name]) =>
    html`<button name="accent" value="${id}" aria-pressed="${id === view.accent ? "true" : "false"}"><span class="dot" data-accent="${id}">${id === view.accent && "✓"}</span>${name}</button>`);
  const editors = Object.entries(EDITORS).map(([id, name]) => html`<button name="editor" value="${id}" aria-pressed="${id === view.editor ? "true" : "false"}">${name}</button>`);
  const parts = Object.entries(PARTS).map(([where, names]) =>
    html`<section class="panel"><h2>${where}</h2><ul>${(Object.entries(names) as [Shown, string][]).map(([id, name]) => {
      const shown = !view.hidden.has(id);
      return html`<li><button class="row switch" role="switch" aria-checked="${shown ? "true" : "false"}" name="${shown ? "hide" : "show"}" value="${id}"><span>${name}</span><i></i></button></li>`;
    })}</ul></section>`);
  return page("Settings", view, html`${topLine("Settings", view, "/settings")}
<div><h1>Settings</h1><p class="s">Saved for this phone or computer only.</p></div>
<form class="swap stack" method="post" action="/settings" data-leave><section class="panel"><h2>Colour</h2><div class="colours">${colours}</div></section>
<section class="panel"><h2>Open files in</h2><div class="colours two">${editors}</div><p class="s">A .md app opens only on the computer that runs HAL.</p></section>
<div class="columns">${parts}</div></form>`, MENU);
}

/** Everyone, A to Z. Anyone who doesn't match what was typed is sent hidden, so the box can bring them back. */
export function peoplePage(notes: Notes, typed = "", view: View = PLAIN): string {
  const people = everyone(notes).map((person) => {
    const about = [person.title, workText(person), person.city].filter(Boolean).join(", ");
    const name = fold([...new Set([person.name, ...person.aliases])].join(" ")), more = fold(about);
    return { person, about, name, more, match: rank(name, more, fold(typed)) };
  }).sort((a, b) => a.match - b.match);
  return page("People", view, html`${topLine("People", view, "/people")}
<h1>People</h1>
${searchBox(typed)}
<ul class="people">${people.map(({ person, about, name, more, match }) => html`<li data-name="${name}" data-more="${more}" ${match > 1 && html`hidden`}><a class="tie" href="${personUrl(person.slug)}">${face(person.name, person)}<span class="grow"><span class="t">${person.name}</span><span class="s">${about}</span></span></a></li>`)}</ul><p class="empty" ${people.some(({ match }) => match < 2) && html`hidden`}>Nobody matches that.</p>`, MENU);
}

export const notFoundPage = (view: View = PLAIN): string =>
  page("Not found", view, html`${topLine("Not found", view, "/", { pass: true })}<h1>There is no note for that</h1><p>It may have been renamed or moved.</p>`);
