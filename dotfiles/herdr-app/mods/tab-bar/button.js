// What the tab bar's Space button says: the focused space's badge and its
// project, untruncated.
//
//   spaceButton(row, facts, home) -> { badge, label } | null
//
// row    the focused space's row (rows.js spaceRowOf), or null with none
// facts  the space's git facts as the cache has them: an object for a git
//        space, null for a standalone one, undefined before they're read
// home   the home folder, for a standalone space in it
//
// A git space shows its project, `owner/name` or, with no GitHub remote, its
// primary checkout's folder name (rows.js projectLabel); a standalone space
// its folder's name; a space whose git facts aren't read yet its own name.

export function spaceButton(row, facts, home) {
  if (!row) return null;
  return { badge: row.badge, label: labelOf(row, facts, home) };
}

function labelOf(row, facts, home) {
  if (facts === undefined) return row.name;
  if (facts) return row.panel.project ?? row.name;
  const folder = (row.panel.where.folder ?? "").replace(/\/+$/, "");
  if (!folder || folder === home.replace(/\/+$/, "")) return "~";
  return folder.split("/").pop();
}
