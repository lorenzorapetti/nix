// Shows or hides the Changes panel, like the Changes button in the tab bar.
// Opened by mod.open:changes-panel, bound to no key for now, as a 1×1 overlay, it runs the toggle and
// closes itself, drawing nothing: a keys.json entry runs only one command.

import { div, View } from "gpui-kit";
import { closeOverlay, layout, props, run, shared } from "herdr";
import { panelToggle } from "./panel-toggle.js";

const PANEL = "changes";

export default class ChangesPanel extends View {
  init() {
    const { overlay } = props() ?? {};
    // herdr-app check opens no overlay: leave the layout alone there.
    if (!overlay) return;
    const enabled = /** @type {string[]} */ (shared("workspace.panels") ?? ["files", "changes"]);
    for (const [name, args] of panelToggle(layout(), enabled, PANEL)) run(name, args);
    closeOverlay(overlay);
  }

  render() {
    return div();
  }
}
