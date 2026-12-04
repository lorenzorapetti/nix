// Opens the switcher on its Issues tab, on the focused project's scope.
// Opened by ctrl-a i (keys.json) as a 1×1 overlay, it opens the switcher's
// window with the tab and the scope as props and closes itself, drawing
// nothing: mod.open takes no props, and a keys.json entry runs only one
// command. On a standalone space, or with no focused space, the switcher
// has no project to scope to and shows every project. Keep the window's
// spec in step with the switcher's mod.json.

import { div, View } from "gpui-kit";
import { closeOverlay, openOverlay, props } from "herdr";

const SWITCHER = { kind: "window", key: "switcher", width: 0.9, height: 0.9 };

export default class SwitcherIssues extends View {
  init() {
    const { overlay } = props() ?? {};
    // herdr-app check opens no overlay: open nothing there.
    if (!overlay) return;
    openOverlay({ ...SWITCHER, mod: "switcher", props: { tab: "issues", scope: "project" } });
    closeOverlay(overlay);
  }

  render() {
    return div();
  }
}
