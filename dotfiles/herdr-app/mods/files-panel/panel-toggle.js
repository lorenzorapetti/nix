// What opening a panel mod does, copied from the tab bar's panel buttons (Herdr's
// tabs mod): the panel showing hides the column, otherwise the panel is
// selected and the column shown. Returns the commands to run, as
// [name, args] pairs, so it stays testable without herdr-app.
// The files-panel copy is the one to edit: `just sync` copies it into
// changes-panel and tab-bar, since herdr-app refuses an import from another
// mod's folder.

/**
 * @param {unknown} root the layout tree, as layout() returns it
 * @param {string[]} enabled the panels the tab bar offers
 * @param {string} id the panel to toggle
 * @returns {[string, Record<string, unknown>][]}
 */
export function panelToggle(root, enabled, id) {
  const panel = find(root, "panel");
  const body = find(root, "panel-body");
  if (!panel || !body || !enabled.includes(id)) return [];
  if (!panel.hidden && body.active === id) return [["layout.hide", { id: "panel" }]];
  return [
    ["layout.select", { stack: "panel-body", child: id }],
    ["layout.show", { id: "panel" }],
  ];
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}
