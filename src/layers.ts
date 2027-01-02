// The phone's Back button closes an open panel before it leaves the page. Opening a panel adds a step to the
// browser's history, which Back then uses up; closing it any other way takes that step out again.
export const LAYER_SCRIPT = `{
const pick = () => document.querySelector(".pick[open]");
const shown = () => document.querySelector("dialog[open]") ?? pick();
const shut = (layer) => layer?.close ? layer.close() : layer && (layer.open = false);
let added = false;
if (history.state?.panel) history.back();
new MutationObserver(() => {
  // A panel that opens over the menu of lists takes its place, along with its step.
  if (shown()?.close) shut(pick());
  if (!!shown() === added) return;
  added = !added;
  if (added) history.pushState({ ...history.state, panel: true }, "");
  else history.back();
}).observe(document.documentElement, { subtree: true, childList: true, attributeFilter: ["open"] });
addEventListener("popstate", () => {
  if (!added) return;
  added = false;
  shut(shown());
});
addEventListener("click", (e) => {
  const link = e.target.closest("dialog[open] a[href]");
  if (!link || !added || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  e.stopPropagation();
  // The next page takes the panel's step, so Back from there comes straight to this page.
  if (link.href !== location.href) {
    added = false;
    try { if (link.closest(".side")) sessionStorage.jump = link.pathname + link.search; } catch {}
    location.replace(link.href);
  }
  shut(shown());
}, true);
}`;
