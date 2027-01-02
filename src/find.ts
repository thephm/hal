// Finding someone by typing part of a name, in a panel that swipes in from the right.
// Swiping in from the left, or the icon at the top left, shows the menu instead.
// `fold` and `rank` run on the server for the plain /people page, and are copied into the page for the panel.

/** "Hélène O'Brien-Roy" becomes "helene obrien roy", so nobody has to type accents or punctuation. */
export const fold = (text: string): string =>
  text.normalize("NFD").replace(/[\p{M}'’]/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The name as it goes in an address: "St. John's" becomes "st-johns", however it was typed. */
export const slugOf = (name: string): string => fold(name).replace(/ /g, "-");

/** 0 when every typed word starts a word of the name, 1 when it takes the job or city too, 2 for no match. */
export const rank = (name: string, more: string, typed: string): number => {
  const words = typed.split(" ").filter(Boolean);
  const has = (text: string) => words.every((word) => (" " + text).includes(" " + word));
  return has(name) ? 0 : has(name + " " + more) ? 1 : 2;
};

// A swipe is ignored on the rows that scroll sideways, and on a page that is zoomed in.
// The list is fetched the first time the panel opens, so it costs the other pages nothing.
export const FIND_SCRIPT = `{
const fold = ${fold};
const rank = ${rank};
const panel = document.querySelector(".finder");
const filters = document.querySelector(".filters");
const box = panel?.querySelector("input");
const getRows = async (url, rows) => {
  const answer = await fetch(url);
  if (!answer.ok) throw 0;
  return [...new DOMParser().parseFromString(await answer.text(), "text/html").querySelectorAll(rows)];
};
const filter = (form) => {
  const list = form.parentElement.querySelector(".people"), typed = fold(form.q.value);
  list.all ??= [...list.children];
  const hits = list.all.map((li) => [rank(li.dataset.name, li.dataset.more, typed), li]).filter(([n]) => n < 2).sort((a, b) => a[0] - b[0]);
  // Only the first hundred go on the page, which keeps typing quick with thousands of people.
  list.replaceChildren(...hits.slice(0, 100).map(([, li]) => { li.hidden = false; return li; }));
  const end = list.nextElementSibling;
  end.hidden = hits.length > 0 && hits.length <= 100;
  end.textContent = hits.length ? "Showing 100 of " + hits.length + ". Keep typing to narrow it down." : "Nobody matches that.";
  list.scrollTop = 0;
};
let loading;
const find = () => {
  box.value = "";
  panel.showModal();
  box.focus();
  const list = panel.querySelector(".people");
  if (list.all) return filter(box.form);
  loading ??= getRows("/people", ".people li").then((all) => { list.all = all; filter(box.form); }, () => { location.href = "/people"; });
};
addEventListener("click", (e) => {
  if (panel && e.target.closest(".find")) { e.preventDefault(); e.stopImmediatePropagation(); find(); }
  else if (e.target.closest("[data-lookup]")) { e.preventDefault(); e.stopImmediatePropagation(); lookUp(e.target.closest("[data-lookup]")); }
  else if (filters && e.target.closest("[data-filters]")) { e.preventDefault(); e.stopImmediatePropagation(); filters.showModal(); }
  else if (e.target.matches(".side") || e.target.closest(".side a, .side .close")) e.target.closest(".side").close();
});
// "Add" opens a menu of every skill or interest in the notes, which typing narrows down.
const narrow = (menu) => {
  const list = menu.querySelector(".options"), typed = fold(menu.querySelector("input").value.split(",").at(-1));
  if (!list.all) return;
  const hits = list.all.filter((li) => rank(li.dataset.name, "", typed) === 0);
  // What starts with the typed letters goes above what only has a later word that does.
  list.replaceChildren(...hits.filter((li) => li.dataset.name.startsWith(typed)), ...hits.filter((li) => !li.dataset.name.startsWith(typed)));
  menu.querySelector(".empty").hidden = hits.length > 0;
  list.scrollTop = 0;
};
const lookUp = (link) => {
  const menu = document.getElementById(link.dataset.lookup), list = menu.querySelector(".options");
  menu.querySelector("input").value = "";
  menu.showModal();
  if (list.all) narrow(menu);
  if (list.all && !list.old) return;
  getRows(link.getAttribute("href"), ".options li").then((all) => { list.all = all; list.old = false; narrow(menu); }, () => { location.href = link.href; });
};
addEventListener("removed", ({ target: cross }) => {
  const row = cross.closest("li"), add = document.createElement("button");
  add.name = "name";
  add.value = cross.value;
  add.textContent = row.textContent;
  row.replaceChildren(add);
  add.focus({ preventScroll: true });
  // The next time it opens, the row is back in its place from A to Z.
  row.parentElement.old = true;
});
// A tap anywhere else closes the menu of lists.
addEventListener("click", (e) => {
  if (!e.target.isConnected) return;
  const pick = document.querySelector(".pick[open]");
  if (pick && !pick.contains(e.target)) pick.open = false;
});
addEventListener("input", (e) => {
  if (e.target.form?.matches(".search")) filter(e.target.form);
  else if (e.target.closest(".lookup")) narrow(e.target.closest(".lookup"));
});
addEventListener("submit", (e) => {
  if (!e.target.matches(".search")) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.target.q.value.trim()) e.target.parentElement.querySelector(".people li:not([hidden]) a")?.click();
});
addEventListener("submit", (e) => { if (e.target.closest(".pick")) e.target.closest(".pick").open = false; }, true);
addEventListener("pagehide", () => { panel?.close(); filters?.close(); });
// "More details" stays as it was left, on every page with cards.
const details = () => { const box = document.querySelector(".details input"); try { if (box) box.checked = !!localStorage.details; } catch {} };
details();
addEventListener("pageshow", details);
addEventListener("change", (e) => { if (e.target.closest(".details")) try { e.target.checked ? localStorage.details = 1 : localStorage.removeItem("details"); } catch {} });
let from;
addEventListener("touchstart", (e) => {
  const { clientX: x, clientY: y } = e.touches[0];
  from = e.touches.length === 1 && !e.target.closest(".week,.touch,.crumbs,.sheet,input") && !(visualViewport?.scale > 1.05) && { x, y, at: e.timeStamp };
}, { passive: true });
addEventListener("touchend", (e) => {
  if (!from) return;
  const { clientX, clientY } = e.changedTouches[0], x = clientX - from.x, y = clientY - from.y, slow = e.timeStamp - from.at > 700;
  from = undefined;
  if (slow || Math.abs(x) < 60 || Math.abs(x) < 2 * Math.abs(y)) return;
  const shown = document.querySelector(".side[open]");
  if (shown) { if (x > 0 === (shown !== filters)) shown.close(); return; }
  // Settings came from the left, so a swipe to the left puts it away: back to the page it was opened from.
  if (document.querySelector("[data-leave]")) {
    if (x > 0) return;
    if (history.length > 1) history.back();
    else location.href = "/";
    return;
  }
  if (!panel) return;
  if (x > 0) filters.showModal();
  else find();
});
}`;
