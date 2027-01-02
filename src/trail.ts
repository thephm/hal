// The trail at the top of a page, such as Home > Monolith Telecom > Amara Diallo: the pages you came through, each a link.
// A page can't know that by itself, so a script fills it in. With the script off there is only Home and the page itself.

/** A page you passed through. `key` is its place in the browser's own history; `n` counts pages, for a browser without keys. */
export interface Stop { url: string; name: string; n: number; key?: string }
/** `pass` marks a page nobody goes back to, such as a form. */
export interface Spot extends Stop { trail: Stop[]; pass: boolean }

/**
 * The pages behind you on arriving at `url` from `left`. Coming to a page that is already in the trail goes back up to it.
 * A `jump` is a page picked from a side panel: it has nothing to do with the page you were on, so its trail starts again at Home.
 */
export const trailTo = (left: Spot | undefined, url: string, jump = false): Stop[] => {
  if (!left || /^\/(\?|$)/.test(url)) return [];
  const { trail, pass, ...stop } = left;
  const route = pass ? trail : [...trail, stop];
  if (jump) return route.filter((seen) => seen.url === "/");
  const at = route.findIndex((seen) => seen.url === url);
  return at < 0 ? route.slice(-50) : route.slice(0, at);
};

/**
 * Puts the trail between Home and the page itself. Long names shorten to fit. When that would leave too little of them,
 * the oldest steps fold into a "…" that shows the whole trail, which then scrolls sideways.
 */
export const CRUMBS_SCRIPT = `const fillCrumbs = (trail) => {
  const list = document.querySelector(".crumbs");
  if (!list) return;
  const steps = trail.filter((stop) => stop.url !== "/").map((stop) => {
    const step = document.createElement("li"), link = document.createElement("a");
    link.href = stop.url;
    link.textContent = stop.name;
    step.append(link);
    return step;
  });
  list.replaceChildren(list.firstElementChild, ...steps, list.lastElementChild);
  const cramped = () => steps.some((step) => !step.hidden && step.firstChild.clientWidth < Math.min(76, step.firstChild.scrollWidth));
  const more = document.createElement("li"), all = document.createElement("button");
  all.type = "button";
  all.textContent = "…";
  all.ariaLabel = "Show the whole trail";
  const unfold = () => { more.remove(); steps.forEach((step) => { step.hidden = false; }); };
  all.onclick = () => { unfold(); list.classList.add("unfolded"); steps[0].firstChild.focus(); };
  more.append(all);
  const fold = () => {
    if (list.classList.contains("unfolded")) return;
    unfold();
    if (cramped()) list.firstElementChild.after(more);
    for (const step of steps) if (cramped()) step.hidden = true;
  };
  fold();
  // Again once the phone is turned or the letters change size.
  onresize = fold;
};`;

// Each page keeps its trail in the browser's history, so the phone's own Back button and the trail always agree.
// A page kept by the browser is loaded again if something has changed since, or after a minute.
export const TRAIL_SCRIPT = `try {
const trailTo = ${trailTo};
${CRUMBS_SCRIPT}
const url = location.pathname + location.search;
const keep = () => { history.replaceState(me, ""); sessionStorage.trail = JSON.stringify(me); };
const old = () => Date.now() - me.at > 60000 || sessionStorage.changed > me.at;
const again = () => { me.at = Date.now(); keep(); location.reload(); };
let me = history.state;
const jump = sessionStorage.jump === url;
sessionStorage.removeItem("jump");
if (me) delete me.panel;
if (me?.trail) {
  if (performance.getEntriesByType("navigation")[0]?.type === "back_forward" && old()) again();
  else keep();
} else {
  const left = document.referrer.startsWith(location.origin + "/") && sessionStorage.trail ? JSON.parse(sessionStorage.trail) : undefined;
  me = {
    url, name: document.querySelector("h1").textContent, pass: !!document.querySelector("[data-pass]"),
    key: window.navigation?.currentEntry?.key, n: left ? left.n + (left.url === url ? 0 : 1) : 0, at: Date.now(), trail: trailTo(left, url, jump),
  };
  keep();
}
fillCrumbs(me.trail);
addEventListener("pageshow", (e) => { if (e.persisted) old() ? again() : keep(); });
addEventListener("submit", (e) => { if (!e.target.matches(".search")) sessionStorage.changed = Date.now(); }, true);
addEventListener("click", (e) => {
  const link = e.target.closest(".crumbs a,.drop");
  if (!link || e.ctrlKey || e.metaKey || e.shiftKey) return;
  // Going back in the browser's history returns to the same place on the page.
  const stop = me.trail.find((stop) => stop.url === link.getAttribute("href"));
  // The browser keeps only the last 50 pages. One that is gone is opened afresh, as any link.
  const back = window.navigation ? navigation.currentEntry.index - navigation.entries().find((entry) => entry.key === stop?.key)?.index : me.n - stop?.n;
  if (back > 0 && back < history.length) { e.preventDefault(); history.go(-back); }
});
} catch {}`;
