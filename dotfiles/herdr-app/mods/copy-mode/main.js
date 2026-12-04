// Copy mode: a keyboard selection on the focused terminal, like tmux's
// copy-mode-vi. keys.json opens it as a popup ("ctrl-b y": "mod.open:copy-mode");
// the popup takes the keyboard and drives Herdr's own terminal selection
// (terminal.select / adjust_selection / copy), so nothing leaves the terminal.
//
//   h j k l, arrows   move            0 ^ $, home end   line start / end
//   g / G             top / bottom    ctrl-u ctrl-d, pgup pgdn   page up / down
//   v / V             visual / visual line (again: back to the cursor)
//   y, enter          copy and leave  esc               leave visual, then copy mode
//   q, ctrl-c         leave           a number before a move repeats it (5j)
//
// Outside visual mode the cursor is a one-cell selection, re-anchored after
// every move. Clicking beside the popup leaves copy mode too.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { closeOverlay, focused, notify, props, run, terminals, theme } from "herdr";

const MOVES = {
  h: "left", left: "left",
  l: "right", right: "right",
  j: "down", down: "down",
  k: "up", up: "up",
  "0": "line_start", "^": "line_start", home: "line_start",
  $: "line_end", end: "line_end",
  g: "home", G: "end",
  "ctrl-u": "page_up", "ctrl-b": "page_up", pageup: "page_up",
  "ctrl-d": "page_down", "ctrl-f": "page_down", pagedown: "page_down",
};
// Moves that go somewhere absolute: a count doesn't repeat them.
const ONCE = new Set(["line_start", "line_end", "home", "end"]);
const NAMED = new Set(["escape", "enter", "left", "right", "up", "down", "home", "end", "pageup", "pagedown"]);

export default class CopyMode extends View {
  init(_props, cx) {
    this.mode = "cursor"; // "cursor" | "visual" | "line"
    this.count = "";
    this.done = false;
    this.queue = Promise.resolve();
    this.handle = cx.focus_handle();
    this.handle.focus();
    const p = props() ?? {};
    // herdr-app check opens no overlay: don't touch a real terminal there.
    if (!p.overlay) return;
    this.terminal = p.terminal ?? focused()?.terminal ?? null;
    if (!this.terminal) {
      closeOverlay(p.overlay);
      notify({ title: "Copy mode needs a terminal", body: "Focus a terminal pane first.", level: "warning", timeout: 3000 });
      return;
    }
    run("terminal.select", { terminal: this.terminal, at: "cursor", mode: "cell" });
  }

  selection() {
    const t = terminals().find((t) => t.address === this.terminal || t.id === this.terminal);
    return t?.selection ?? focused()?.selection ?? null;
  }

  // Keys run one at a time, so a held j can't re-anchor from a stale cursor.
  // Each runs in its own task with that task's cx (a key's cx ends with it).
  enqueue(cx, work) {
    const previous = this.queue;
    this.queue = new Promise((resolve) => {
      cx.spawn(async (cx) => {
        await previous;
        try {
          await work(cx);
        } catch (error) {
          notify({ title: "Copy mode", body: String(error?.message ?? error), level: "error", timeout: 4000 });
        }
        resolve();
      });
    });
  }

  // Waits for the selection Herdr reports to differ from before (it updates
  // when a selection command lands), at most ~100 ms.
  async settled(cx, before) {
    for (let i = 0; i < 10; i++) {
      const now = this.selection();
      if (now && JSON.stringify(now) !== before) return now;
      await cx.sleep(10);
    }
    return this.selection();
  }

  async move(cx, direction, times) {
    const terminal = this.terminal;
    const before = JSON.stringify(this.selection());
    for (let i = 0; i < times; i++) run("terminal.adjust_selection", { terminal, direction });
    if (this.mode !== "cursor") return;
    // A cursor is a one-cell selection: start a new one where the end went.
    const sel = await this.settled(cx, before);
    if (sel) run("terminal.select", { terminal, at: sel.end, mode: "cell" });
  }

  visual(mode) {
    const sel = this.selection();
    const at = sel?.end ?? "cursor";
    if (this.mode === mode) {
      this.mode = "cursor";
      run("terminal.select", { terminal: this.terminal, at, mode: "cell" });
    } else {
      this.mode = mode;
      run("terminal.select", { terminal: this.terminal, at, mode: mode === "line" ? "line" : "cell" });
    }
  }

  yank() {
    // In cursor mode there's only the cell under the cursor: copy its line, as Y would.
    if (this.mode === "cursor") {
      const sel = this.selection();
      if (sel) run("terminal.select", { terminal: this.terminal, at: sel.end, mode: "line" });
    }
    run("terminal.copy");
    this.leave();
  }

  leave() {
    if (this.done) return;
    this.done = true;
    if (this.terminal) {
      run("terminal.clear_selection", { terminal: this.terminal });
      run("terminal.scroll", { terminal: this.terminal, to: "bottom" });
    }
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
  }

  // Esc from Herdr or a click beside the popup closes it without leave().
  close() {
    this.leave();
  }

  key(e, cx) {
    const m = e.modifiers ?? {};
    if (m.alt || m.platform) return;
    const k = m.control ? `ctrl-${e.key}` : NAMED.has(e.key) ? e.key : (e.key_char ?? e.key);
    cx.stop_propagation();
    if (!this.terminal || this.done) return;

    if (/^[0-9]$/.test(k) && (k !== "0" || this.count)) {
      this.count += k;
      cx.notify();
      return;
    }
    const times = Math.min(Number(this.count || 1), 500);
    this.count = "";

    const direction = MOVES[k];
    if (direction) {
      this.enqueue(cx, (cx) => this.move(cx, direction, ONCE.has(direction) ? 1 : times));
    } else if (k === "v") {
      this.enqueue(cx, () => this.visual("visual"));
    } else if (k === "V") {
      this.enqueue(cx, () => this.visual("line"));
    } else if (k === "y" || k === "enter") {
      this.enqueue(cx, () => this.yank());
    } else if (k === "escape") {
      if (this.mode === "cursor") this.leave();
      else this.enqueue(cx, () => this.visual(this.mode));
    } else if (k === "q" || k === "ctrl-c") {
      this.leave();
    }
    cx.notify();
  }

  render() {
    const t = theme();
    const label = { cursor: "COPY", visual: "VISUAL", line: "V-LINE" }[this.mode];
    const hint = this.mode === "cursor"
      ? "hjkl move · v/V select · y yank line · q quit"
      : "hjkl move · y yank · esc cancel";
    return h_flex()
      .id("copy-mode")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .px(10)
      .gap(10)
      .items_center()
      .rounded(8)
      .bg(t.popover)
      .text_size(12)
      .child(div().flex_none().px(7).h(20).flex().items_center().rounded(5).bg(t.accent).text_color(t.accent_foreground).font_semibold().text_size(11).child(label))
      .child(div().flex_1().truncate().text_color(t.dim).child(hint))
      .when(Boolean(this.count), (el) => el.child(div().flex_none().font_semibold().text_color(t.foreground).child(this.count)));
  }
}
