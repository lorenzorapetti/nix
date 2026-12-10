// The tab bar: Herdr's own (the shipped sheet-tabs mod) with a button for the
// Space panel last on the right, after the window's buttons when it draws
// them. It extends the shipped one rather than cloning it (ADR 0005): the
// herdr-sheepdog activation copies the installed sheet-tabs/main.js here as
// tabs-base.js (and the sidebar.js it imports), and this class
// overrides only what the Space panel needs, calling super for the rest.
//
// The button shows the focused space's badge and its project (button.js). A
// click on it, or the command `tab-bar.space` (keys.json binds ctrl-a w),
// shows the column on the Space panel, hides it when the Space panel shows,
// or switches to it from another panel (panel-toggle.js). The choice is
// remembered per space with Files' and Changes', through the shipped
// syncPanel; `workspace.panels` is left alone, so herdr-nvim's Files toggle
// and the shipped Files and Changes buttons behave as before.
//
// `just sync` copies the switcher's modules into ./switcher/ and
// files-panel's panel-toggle.js here: a mod can't import from another mod's
// folder.

import { h_flex } from "gpui-base";
import { div, svg } from "gpui-kit";
import { focused, home, layout, nextCommand, notify, run, shared, theme } from "herdr";
import { spaceButton } from "./button.js";
import { panelToggle } from "./panel-toggle.js";
import { liveInputs } from "./switcher/live-inputs.js";
import { badge } from "./switcher/marks.js";
import { memory } from "./switcher/refresh.js";
import { spaceRowOf } from "./switcher/rows.js";
import Tabs from "./tabs-base.js";

const SPACE = "space";
// sheet-tabs' TAB_HEIGHT, which it doesn't export.
const TAB_HEIGHT = 35;

// The panels the shipped tab bar offers, plus the Space panel.
const withSpace = () => [
  .../** @type {string[]} */ (shared("workspace.panels") ?? ["files", "changes"]),
  SPACE,
];

export default class TabBar extends Tabs {
  init(props, cx) {
    if (typeof super.init === "function") super.init(props, cx);
    this.mem = memory();
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === SPACE) toggle();
        cx.notify();
      }
    });
  }

  // The Space panel is remembered per space like Files and Changes: the
  // shipped tab bar restores only a panel it's told it offers.
  syncPanel(space, panel, body, enabled, cx) {
    if (typeof super.syncPanel !== "function") return;
    super.syncPanel(space, panel, body, enabled.includes(SPACE) ? enabled : [...enabled, SPACE], cx);
  }

  // The shipped bar, then the Space button: beside it, never inside it.
  render(cx) {
    const bar = super.render(cx);
    const t = theme();
    const id = focused()?.space ?? null;
    const inputs = liveInputs(this.mem.cache);
    const b = id ? spaceButton(spaceRowOf(inputs, id), inputs.git[id], home()) : null;
    const root = /** @type {any} */ (layout());
    const panel = find(root, "panel");
    const body = find(root, "panel-body");
    const on = Boolean(panel && !panel.hidden && body?.active === SPACE);
    // Sized and aligned like sheet-tabs' Files and Changes buttons: the row's
    // controls sit at the bottom, in a strip as tall as a tab.
    return bar.child(
      h_flex()
        .h(TAB_HEIGHT)
        .self_end()
        .flex_none()
        .items_center()
        .child(
          h_flex()
            .id("panel-space")
            .h(28)
            .px(9)
            .gap(6)
            .flex_none()
            .items_center()
            .rounded(7)
            .text_size(12.5)
            .accessibility_label("Space")
            .when(on, (el) => el.bg(t.selected))
            .text_color(on ? t.foreground : t.muted)
            .hover((s) => s.bg(t.hover))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click(() => toggle())
            .child(b ? badge(t, b.badge, 14) : svg("mods/workspace-chrome/monitor.svg").size(14))
            .child(
              div()
                .whitespace_nowrap()
                .child(b?.label ?? "Space"),
            ),
        ),
    );
  }
}

// A failed step posts a toast instead of throwing: a throw would end the
// command loop, and ctrl-a w would stop working until the mod reloads.
function toggle() {
  try {
    for (const [name, args] of panelToggle(layout(), withSpace(), SPACE)) run(name, args);
  } catch (e) {
    notify({ title: "Space panel not toggled", body: String(e?.message ?? e), level: "error" });
  }
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}
