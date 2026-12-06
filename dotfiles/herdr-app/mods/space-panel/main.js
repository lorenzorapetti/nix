// The Space panel: the focused space in full, in the panel column beside
// Files and Changes. It is the switcher's details panel (details-panel.js)
// for the focused space's row (rows.js spaceRowOf), so it follows focus and
// shows nothing with no space focused.
//
// It reads the cache the status bar's refresh keeps in memory and runs no
// refresh of its own: a refresh that lands redraws every mod (refresh.js
// REFRESHED). A 30-second timer redraws it so the Tabs card's ages advance.
//
// A click opens the cached page in the browser, a failure posting a toast
// with the reason, or goes to a tab, in any space.
//
// With props { part: "button" } it is instead the button that shows and hides
// it: the focused space's badge, its project on hover. The personal layout
// puts the panel in its own column, `space-column`, beside T3's panel, whose
// pages T3 picks per space.
//
// `just sync` copies the switcher's modules into ./switcher/ and tab-bar's
// button.js here: a mod can't import from another mod's folder.

import { h_flex, v_flex } from "gpui-base";
import { svg, View } from "gpui-kit";
import { focused, home, layout, notify, props, run, theme } from "herdr";
import { spaceButton } from "./button.js";
import { detailsPanel } from "./switcher/details-panel.js";
import { liveInputs } from "./switcher/live-inputs.js";
import { openUrl } from "./switcher/open-url.js";
import { memory } from "./switcher/refresh.js";
import { spaceRowOf } from "./switcher/rows.js";
import { badge } from "./switcher/marks.js";

const COLUMN = "space-column";

const AGES_EVERY = 30_000;

export default class SpacePanel extends View {
  init(_props, cx) {
    this.mem = memory();
    cx.timer.every(AGES_EVERY, (cx) => cx.notify());
  }

  render() {
    const t = theme();
    const id = focused()?.space ?? null;
    if (props()?.part === "button") return this.button(t, id);
    const row = id ? spaceRowOf(liveInputs(this.mem.cache), id) : null;
    return v_flex()
      .size_full()
      .bg(t.chrome)
      .child(detailsPanel(t, row, (target, cx) => open(target, cx)));
  }

  button(t, id) {
    const inputs = liveInputs(this.mem.cache);
    const b = id ? spaceButton(spaceRowOf(inputs, id), inputs.git[id], home()) : null;
    const on = find(layout(), COLUMN)?.hidden === false;
    return h_flex().size_full().items_center().justify_center().child(
      h_flex()
        .id("panel-space")
        .size(24)
        .flex_none()
        .items_center()
        .justify_center()
        .rounded(6)
        .bg(on ? t.selected : t.chrome)
        .text_color(on ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover))
        .tooltip(b?.label ?? "Space")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => toggle())
        .child(b ? badge(t, b.badge, 14) : svg("mods/workspace-chrome/monitor.svg").size(14)),
    );
  }
}

// A failed toggle posts a toast instead of throwing.
function toggle() {
  try {
    run("layout.toggle", { id: COLUMN });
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

// A tab is gone to, across spaces; a page opens the cached URL, without a
// refresh first, and a failure posts a toast.
function open(target, cx) {
  if (target.tab) {
    run("tab.select", { id: target.tab });
    return;
  }
  cx.spawn(async () => {
    const failure = await openUrl(target.url);
    if (failure) notify({ title: "Not opened", body: failure, level: "error" });
  });
}
