// The Back link names the page you came from, and goes there: the link itself can't know that, so a script fills it in.
// With the script off, the link goes to Today (or, on a form, to the person).

/** A page you passed through. `n` counts pages within the browser's own history. */
export interface Stop { url: string; name: string; n: number }
/** `pass` marks a page nobody goes back to, such as a form. */
export interface Spot extends Stop { trail: Stop[]; pass: boolean }

/** The pages behind you on arriving at `url` from `left`; `returning` when it was the Back link that led there. */
export const trailTo = (left: Spot | undefined, url: string, returning = false): Stop[] => {
  if (!left || /^\/(\?|$)/.test(url)) return [];
  if (returning) return left.trail.slice(0, -1);
  const { trail, pass, ...stop } = left;
  if (pass) return trail.at(-1)?.url === url ? trail.slice(0, -1) : trail;
  return stop.url === url ? trail : [...trail, stop].slice(-50);
};

// Each page keeps its trail in the browser's history, so the phone's own Back button and this link always agree.
// A page kept by the browser is loaded again if something has changed since, or after a minute.
export const TRAIL_SCRIPT = `try {
const trailTo = ${trailTo};
const url = location.pathname + location.search, back = document.querySelector(".top .back");
const keep = () => { history.replaceState(me, ""); sessionStorage.trail = JSON.stringify(me); };
const old = () => Date.now() - me.at > 60000 || sessionStorage.changed > me.at;
const again = () => { me.at = Date.now(); keep(); location.reload(); };
let me = history.state;
if (me?.trail) {
  if (performance.getEntriesByType("navigation")[0]?.type === "back_forward" && old()) again();
  else keep();
} else {
  const left = document.referrer.startsWith(location.origin + "/") && sessionStorage.trail ? JSON.parse(sessionStorage.trail) : undefined;
  me = {
    url, name: document.querySelector("h1").textContent, pass: !!document.querySelector("[data-pass]"),
    n: left ? left.n + 1 : 0, at: Date.now(), trail: trailTo(left, url, left?.returning),
  };
  keep();
}
const last = me.trail.at(-1);
if (back && last) { back.href = last.url; back.textContent = "Back to " + last.name; }
addEventListener("pageshow", (e) => { if (e.persisted) old() ? again() : keep(); });
addEventListener("submit", (e) => { if (!e.target.matches(".search")) sessionStorage.changed = Date.now(); }, true);
addEventListener("click", (e) => {
  if (!last || !e.target.closest(".top .back") || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (history.length > me.n - last.n) { e.preventDefault(); history.go(last.n - me.n); }
  else sessionStorage.trail = JSON.stringify({ ...me, returning: true });
});
} catch {}`;
