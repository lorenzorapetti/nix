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
// `just sync` copies the switcher's modules into ./switcher/: a mod can't
// import from another mod's folder.

import { v_flex } from "gpui-base";
import { View } from "gpui-kit";
import { focused, notify, run, theme } from "herdr";
import { detailsPanel } from "./switcher/details-panel.js";
import { liveInputs } from "./switcher/live-inputs.js";
import { openUrl } from "./switcher/open-url.js";
import { memory } from "./switcher/refresh.js";
import { spaceRowOf } from "./switcher/rows.js";

const AGES_EVERY = 30_000;

export default class SpacePanel extends View {
  init(_props, cx) {
    this.mem = memory();
    cx.timer.every(AGES_EVERY, (cx) => cx.notify());
  }

  render() {
    const t = theme();
    const id = focused()?.space ?? null;
    const row = id ? spaceRowOf(liveInputs(this.mem.cache), id) : null;
    return v_flex()
      .size_full()
      .bg(t.chrome)
      .child(detailsPanel(t, row, (target, cx) => open(target, cx)));
  }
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
