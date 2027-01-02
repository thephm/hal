// Made-up people, written as real Markdown notes so the app reads them exactly
// as it would read anyone's. Dates are relative to today, so the sample never goes stale.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { stringify } from "yaml";
import { addDays } from "./dates.ts";

/** A yearly date that is always `inDays` days from today; `years` counts up to it. */
type Yearly = [kind: "birthday" | "anniversary" | "deathday", inDays: number, years?: number];

interface Sample {
  first: string; last: string; title: string; city: string; tags: string[]; since: number; retired?: number; dept: string;
  skills: string[]; interests?: string[]; birthday?: string; keepInTouch?: number; yearly?: Yearly;
  talked: number; said: string; service: "call" | "chat" | "email";
  notes?: string[]; event?: [daysAgo: number, what: string]; past?: string;
  people: string[];
}

const PEOPLE: Sample[] = [
  { first: "Marguerite", last: "Chen", title: "Director, Programs", city: "Ottawa", dept: "Executive", since: 2007, tags: ["blist", "my-manager"], skills: ["portfolio-management"], talked: 6, service: "call", said: "Went over the spring plan. Marguerite wants one page on each program before the board meets.", notes: ["Reads email before 7 in the morning and rarely after."], people: ["[[Fiona O'Brien]] #direct-report #strong", "[[Henry Whitlock]] #coworker #strong", "[[Priya Raman]] #direct-report #medium"] },
  { first: "Desmond", last: "Okafor", title: "Project Manager", city: "Toronto", dept: "Project Office", since: 2008, tags: ["blist", "colleague"], skills: ["scheduling", "facilitation"], interests: ["cycling", "hockey"], yearly: ["anniversary", 1, 12], keepInTouch: 30, talked: 12, service: "chat", said: "The Elm Street permit is still with the city. Desmond will call them again on Friday.", people: ["[[Priya Raman]] #coworker #strong", "[[Marguerite Chen]] #manager #medium", "[[Amara Diallo]] #direct-report #medium"] },
  { first: "Priya", last: "Raman", title: "Project Manager", city: "Ottawa", dept: "Project Office", since: 2009, tags: ["clist", "friend"], skills: ["facilitation"], birthday: "05-14", talked: 20, service: "call", said: "Priya is thinking about a course in Montréal this spring and asked who else has taken it.", past: "Consultant, [[Clavius Consulting]], [[Ottawa]], 2001 to 2005", people: ["[[Desmond Okafor]] #coworker #strong", "[[Amara Diallo]] #coworker #medium"] },
  { first: "Luc", last: "Tremblay", title: "Network Engineer", city: "Montréal", dept: "Engineering", since: 2010, tags: ["alist", "friend"], skills: ["optical-networks"], interests: ["hockey", "cross-country skiing"], yearly: ["birthday", 5], talked: 78, service: "chat", said: "Luc signed up for the long race again and wants company on the training weekends.", notes: ["Training for a ski marathon every winter. Ask how it's going."], people: ["[[Tomás Reyes]] #friend #very-strong", "[[Ingrid Solberg]] #direct-report #medium", "[[Walter Kowalski]] #neighbour #medium"] },
  { first: "Ingrid", last: "Solberg", title: "Software Developer", city: "Halifax", dept: "Engineering", since: 2011, tags: ["alist", "friend"], skills: ["typescript", "php", "python", "sql", "css", "accessibility", "code-review", "git", "docker", "test-automation", "technical-writing", "mentoring", "facilitation"], interests: ["sailing"], notes: ["Worked with her on the billing move. She likes to see the whole plan before the first meeting, asks the questions nobody else does, and writes everything down. Her sister runs a bakery in Lunenburg, and she spends most of August there helping out. Good person to ask about hiring, since she built the Halifax team from two people to eleven.", "Prefers a call in the morning."], talked: 96, service: "call", said: "Ingrid was between two houses near the harbour and hoped to hear back within the week.", event: [96, "House hunting near the harbour"], people: ["[[Sofia Marchetti]] #friend #very-strong", "[[Luc Tremblay]] #manager #medium"] },
  { first: "Tomás", last: "Reyes", title: "Test Lead", city: "Calgary", dept: "Engineering", since: 2012, tags: ["clist", "colleague"], skills: ["test-automation"], talked: 150, service: "email", said: "Sent over the checklist we used last year.", past: "Consultant, [[Clavius Consulting]], [[Calgary]], 2001 to 2005", people: ["[[Luc Tremblay]] #friend #very-strong"] },
  { first: "Fiona", last: "O'Brien", title: "Product Manager", city: "Toronto", dept: "Marketing", since: 2013, tags: ["alist", "colleague"], skills: ["pricing", "customer-research"], interests: ["jazz"], birthday: "1981-10-02", talked: 9, service: "call", said: "Fiona has twelve customers who might join the pilot and wants help cutting the list to five. Her daughter starts university in the fall.", notes: ["Prefers a phone call to a long email thread.", "Her daughter Maeve is choosing a university."], event: [40, "Moved to a new place in the east end"], people: ["[[Sofia Marchetti]] #direct-report #strong", "[[Marguerite Chen]] #manager #strong", "[[Henry Whitlock]] #coworker #weak"] },
  { first: "Walter", last: "Kowalski", title: "Operations Lead", city: "Winnipeg", dept: "Operations", since: 2014, tags: ["blist"], skills: ["incident-response"], interests: ["woodworking"], talked: 24, service: "chat", said: "The backup power units didn't arrive. Walter has a quote from a second supplier and wants a second opinion.", people: ["[[Luc Tremblay]] #neighbour #medium", "[[Marguerite Chen]] #manager #medium"] },
  { first: "Amara", last: "Diallo", title: "Business Analyst", city: "Montréal", dept: "Project Office", since: 2015, tags: ["blist"], skills: ["process-mapping"], talked: 33, service: "email", said: "Amara shared the interview notes and asked for comments.", past: "Consultant, [[Clavius Consulting]], [[Montréal]], 2003 to 2005", people: ["[[Desmond Okafor]] #manager #medium", "[[Priya Raman]] #coworker #medium"] },
  { first: "Henry", last: "Whitlock", title: "Vice President, Sales", city: "Vancouver", dept: "Sales", since: 2016, tags: ["blist"], skills: ["negotiation"], interests: ["sailing"], talked: 171, service: "call", said: "Henry offered to introduce two people in Victoria once the one-pager is ready.", people: ["[[Marguerite Chen]] #coworker #strong", "[[Fiona O'Brien]] #coworker #weak"] },
  { first: "Sofia", last: "Marchetti", title: "Designer", city: "Toronto", dept: "Marketing", since: 2017, tags: ["blist", "friend"], skills: ["interaction-design"], interests: ["ceramics"], yearly: ["birthday", 0, 38], talked: 15, service: "chat", said: "Sofia has a show in the spring and will send the date.", people: ["[[Ingrid Solberg]] #friend #very-strong", "[[Fiona O'Brien]] #manager #strong"] },
  { first: "Oluwaseun", last: "Adeyemi", title: "Architect", city: "Edmonton", dept: "Engineering", since: 2018, tags: ["alist", "friend"], skills: ["systems-design"], interests: ["chess"], talked: 88, service: "chat", said: "Oluwaseun is mentoring two new graduates and asked for book suggestions.", people: ["[[Ingrid Solberg]] #coworker #medium"] },
  { first: "Hélène", last: "Gagnon", title: "Recruiter", city: "Québec", dept: "People", since: 2019, retired: 2026, tags: ["blist", "retired"], skills: ["interviewing"], talked: 160, service: "email", said: "Hélène asked how the networking team was getting on without her.", people: ["[[Marguerite Chen]] #coworker #weak"] },
  { first: "Kenji", last: "Watanabe", title: "Data Analyst", city: "Victoria", dept: "Finance", since: 2020, tags: ["friend"], skills: ["forecasting"], interests: ["gardening"], talked: 75, service: "call", said: "Kenji finished the greenhouse and offered tomato seedlings.", people: ["[[Henry Whitlock]] #friend #strong"] },
  { first: "Rosa", last: "Delgado", title: "Trainer", city: "Regina", dept: "People", since: 2014, tags: ["alist"], skills: ["workshops"], interests: ["choir"], talked: 54, service: "chat", said: "Rosa is writing a new course and wants someone to try the first lesson.", people: ["[[Hélène Gagnon]] #coworker #medium"] },
  { first: "Gareth", last: "Pugh", title: "Field Technician", city: "St. John's", dept: "Operations", since: 2011, retired: 2025, tags: ["blist", "friend"], skills: ["fibre-splicing"], interests: ["fishing"], talked: 130, service: "call", said: "Gareth was waiting on a shoulder operation and hoped to be back out fishing by the fall.", people: ["[[Walter Kowalski]] #manager #strong"] },
  { first: "Arthur", last: "Bell", title: "Engineering Manager", city: "Ottawa", dept: "Engineering", since: 2007, tags: ["clist", "friend", "deceased"], skills: ["mentoring"], interests: ["birdwatching"], yearly: ["deathday", 3, 2], talked: 740, service: "call", said: "Arthur told the story about the first switch they ever installed.", notes: ["Taught half the team how to splice fibre."], people: ["[[Luc Tremblay]] #friend #strong"] },
];

const FOLLOW_UPS: [person: string, title: string, due: number][] = [
  ["walter-kowalski", "Look over the power supplier quote", -3],
  ["fiona-obrien", "Call about the pilot customer list", 0],
  ["desmond-okafor", "Ask how the permit call went", 1],
  ["henry-whitlock", "Send the one-pager", 3],
  ["priya-raman", "Introduce Priya to someone who took the course", 4],
  ["sofia-marchetti", "Get tickets for Sofia's show", 12],
];

function yearlyDate([, inDays, years]: Yearly, today: string): string {
  const date = addDays(today, inDays);
  return years === undefined ? date.slice(5) : `${Number(date.slice(0, 4)) - years}${date.slice(4)}`;
}

/** Someone standing against the sky, for the made-up people. About one in three has no picture, as in real notes. */
export async function samplePicture(n: number): Promise<Buffer | undefined> {
  if (n % 3 === 2) return undefined;
  const hue = (n * 67) % 360, x = 300 + ((n * 37) % 60) - 30, wide = 92 + ((n * 13) % 16);
  const sky = (lightness: number, turn: number) => `hsl(${(hue + turn) % 360} 52% ${lightness}%)`;
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="750"><defs><linearGradient id="a" x2="0" y2="1"><stop offset="0" stop-color="${sky(38, 0)}"/><stop offset=".7" stop-color="${sky(80, 50)}"/></linearGradient><filter id="b"><feGaussianBlur stdDeviation="2.5"/></filter><filter id="c"><feGaussianBlur stdDeviation="9"/></filter></defs>
<rect width="600" height="750" fill="url(#a)"/><circle cx="${(n * 131) % 500 + 50}" cy="400" r="70" fill="#fff6dc" opacity=".75" filter="url(#c)"/><path d="M0 560q150-90 300-30t300-50v270H0z" fill="${sky(34, 20)}" filter="url(#c)"/>
<g fill="${sky(13, 10)}" filter="url(#b)"><ellipse cx="${x}" cy="320" rx="${wide}" ry="${wide + 26}"/><path d="M${x - 42} 400h84v70q160 20 190 280H${x - 232}q30-260 190-280z"/></g></svg>`)).jpeg({ quality: 82 }).toBuffer();
}

const slugOf = (first: string, last: string) =>
  `${first}-${last}`.normalize("NFD").replace(/[^a-zA-Z-]/g, "").toLowerCase();
const note = (fields: object, body: string) => `---\n${stringify(fields)}---\n\n${body}\n`;
const section = (heading: string, lines: string[]) =>
  lines.length ? `\n\n## ${heading}\n\n${lines.map((line) => `- ${line}`).join("\n")}` : "";

export async function writeSampleNotes(folder: string, today: string): Promise<void> {
  await mkdir(join(folder, "Follow-ups"), { recursive: true });
  await Promise.all(PEOPLE.map(async (p, i) => {
    const slug = slugOf(p.first, p.last);
    const own = join(folder, "People", slug);
    await mkdir(own, { recursive: true });
    const fields = {
      tags: ["person", ...p.tags], first_name: p.first, last_name: p.last, slug, title: p.title, skills: p.skills,
      ...(p.interests && { interests: p.interests }), ...(p.birthday && { birthday: p.birthday }),
      ...(p.yearly && { [p.yearly[0]]: yearlyDate(p.yearly, today) }),
      ...(p.keepInTouch && { keep_in_touch: p.keepInTouch }),
      // 555-01xx numbers and example.com are reserved for fiction.
      mobile: `613-555-01${String(i + 10)}`, email: `${slug}@example.com`, city: p.city,
    };
    const picture = await samplePicture(i);
    if (picture) {
      await mkdir(join(own, "media"));
      await writeFile(join(own, "media", `${slug}.jpg`), picture);
    }
    const body = `# ${p.first} ${p.last}${picture ? `\n\n![[media/${slug}.jpg]]` : ""}`
      + section("Life Events", p.event ? [`${addDays(today, -p.event[0])}: ${p.event[1]}`] : [])
      + section("People", p.people)
      + section("Positions", [`${p.title.replace(", ", " of ")}, [[Monolith Telecom]], ${p.dept}, ${p.retired ? `${p.since} to ${p.retired}${p.tags.includes("retired") ? "" : " #retired"}` : p.yearly?.[0] === "deathday" ? `${p.since} to 2024` : `${p.since} to now #current`}`, ...(p.past ? [p.past] : [])])
      + section("Notes", p.notes ?? []);
    await writeFile(join(own, `${p.first} ${p.last}.md`), note(fields, body));
    const date = addDays(today, -p.talked);
    await writeFile(join(own, `${date}.md`), note({ tags: [p.service], people: [slug], date }, p.said));
  }));
  await Promise.all(FOLLOW_UPS.map(([person, title, due]) =>
    writeFile(join(folder, "Follow-ups", `${title}.md`), note({ tags: ["follow-up"], people: [person], due: addDays(today, due) }, `# ${title}`))));
}
