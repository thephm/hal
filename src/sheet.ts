// Opens the small panels that ask a question at the bottom of the screen. Each is a <dialog> already on
// the page; without this script the same link opens a page that asks the same thing.
export const SHEET_SCRIPT = `addEventListener("click", (e) => {
  const link = e.target.closest("[data-sheet]"), sheet = link && document.getElementById(link.dataset.sheet);
  if (sheet) { e.preventDefault(); e.stopImmediatePropagation(); sheet.showModal(); }
  else if (e.target.matches(".sheet") || e.target.closest(".sheet .cancel")) e.target.closest("dialog").close();
});`;
