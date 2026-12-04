// Opens the switcher on the focused space's actions list. Opened by ctrl-a o
// (keys.json) as a 1×1 overlay, it opens the switcher's window with a prop
// saying so and closes itself, drawing nothing: mod.open takes no props, and
// a keys.json entry runs only one command. The switcher picks the focused
// space itself. Keep the window's spec in step with the switcher's mod.json.

import { div, View } from "gpui-kit";
import { closeOverlay, openOverlay, props } from "herdr";

const SWITCHER = { kind: "window", key: "switcher", width: 0.9, height: 0.9 };

export default class SwitcherActions extends View {
  init() {
    const { overlay } = props() ?? {};
    // herdr-app check opens no overlay: open nothing there.
    if (!overlay) return;
    openOverlay({ ...SWITCHER, mod: "switcher", props: { actions: true } });
    closeOverlay(overlay);
  }

  render() {
    return div();
  }
}
