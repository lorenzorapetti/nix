// What the popups share beyond their rules: footer lines, keycaps, a row's
// branch icon, and the herdr-app calls that go to a space, open one, open a
// page, make a worktree and force a refresh. Untested glue, like io.js.
//
// The calls take the popup they act for, `popup`, and use what it holds:
//   notice      the footer's own line, { level, text } or null, set on failure
//   goneTo      the space gone to, for close() to write to the recent order
//   refresher   its Refresher (refresh.js)
//   countdown   the timer that redraws the footer's wait lines

import { h_flex } from "gpui-base";
import { div, svg } from "gpui-kit";
import { closeOverlay, props, run, spaces } from "herdr";
import { counting } from "./footer.js";
import { makeWorktree } from "./make-worktree.js";
import { openUrl } from "./open-url.js";
import { busy } from "./refresh-job.js";

// Footer messages: an icon and a colour per level.
const LEVEL = {
  error: ["✕", (t) => t.ansi1],
  warning: ["▲", (t) => t.ansi3],
  info: ["●", (t) => t.dim],
};

/** A footer line, { level, text }: the level's icon, or a spinner while a
 *  refresh runs, then the text, in the level's colour. */
export function footerLine(t, m) {
  const icon =
    m.text === "refreshing…"
      ? svg("mods/workspace-chrome/spinner.svg").size(11).text_color(t.dim).spin(900)
      : div().w(11).flex_none().text_color(LEVEL[m.level][1](t)).child(LEVEL[m.level][0]);
  return h_flex()
    .gap(6)
    .items_center()
    .text_color(LEVEL[m.level][1](t))
    .child(icon)
    .child(div().truncate().child(m.text));
}

/** A key hint: the key on a keycap, then what it does. */
export const keycap = (t, { key, label }) =>
  h_flex()
    .flex_none()
    .gap(5)
    .items_center()
    .child(
      div()
        .px(5)
        .rounded(4)
        .border_1()
        .border_color(t.border)
        .bg(t.background)
        .text_size(10.5)
        .text_color(t.foreground)
        .child(key),
    )
    .child(label);

// What Enter does on a row, at a glance: a branch in the accent colour for a
// space to go to, dimmed for a checkout to open a space on, none for a new
// worktree or the browser. The column keeps its width either way.
const BRANCH_TONE = { goto: (t) => t.accent, open: (t) => t.dim };

/** A row's branch icon for its `target` ({ type }). */
export function branchIcon(t, target) {
  const tone = BRANCH_TONE[target?.type];
  const cell = div().w(14).flex_none();
  return tone
    ? cell.child(svg("mods/workspace-chrome/git-branch.svg").size(14).text_color(tone(t)))
    : cell;
}

/** Goes to the space `id` and closes the popup; fetches nothing and moves no
 *  branch. */
export function goTo(popup, id) {
  const space = spaces().find((sp) => sp.id === id);
  if (!space) {
    popup.notice = { level: "error", text: "go-to failed: the space is gone" };
    return;
  }
  try {
    run("space.select", { id });
    popup.goneTo = id;
    closeOverlay(props().overlay);
  } catch (e) {
    popup.notice = { level: "error", text: `go-to failed: ${space.name}: ${e}` };
  }
}

/** A space on a checkout with none, unnamed with a shell, like herdr's own
 *  worktree spaces, on the project's machine; fetches nothing and moves no
 *  branch. The popup closes unless told to stay. */
export function openSpace(popup, folder, machine, { close = true } = {}) {
  try {
    run("space.new", machine ? { folder, machine } : { folder });
    if (close) closeOverlay(props().overlay);
  } catch (e) {
    popup.notice = { level: "error", text: `space not opened: ${e}` };
  }
}

/** A page in the browser; the popup closes once it opens, and a failure
 *  stays in the footer. */
export function openPage(popup, url, cx) {
  cx.spawn(async (cx) => {
    const failure = await openUrl(url);
    if (!failure) {
      closeOverlay(props().overlay);
      return;
    }
    popup.notice = { level: "error", text: failure };
    cx.notify();
  });
}

/** The branch's worktree on the project's machine, fetched and
 *  fast-forwarded (make-worktree.js), then a space on it; git's first line in
 *  the footer when it fails, the popup open. A local branch that has diverged
 *  from origin's lands on the space with the popup open, its note in the
 *  footer. `then(outcome, cx)` runs before the redraw, with "failed" when no
 *  space opened, "noted" when the popup stays for the note, "opened" when it
 *  closed. */
export function makeSpace(popup, project, branch, cx, then = () => {}) {
  popup.notice = { level: "info", text: `making ${branch}…` };
  cx.spawn(async (cx) => {
    const made = await makeWorktree(project, branch);
    let outcome = "failed";
    if (made.error) popup.notice = { level: "error", text: `worktree not made: ${made.error}` };
    else {
      popup.notice = null;
      openSpace(popup, made.folder, project.machine, { close: !made.note });
      if (!popup.notice) outcome = made.note ? "noted" : "opened";
      if (outcome === "noted") popup.notice = { level: "warning", text: made.note };
    }
    then(outcome, cx);
    cx.notify();
  });
}

/** ctrl-r: asks the refresh job for a run forced now, unless every service
 *  it would call still cools down from the last one and nothing else is
 *  due. Either way the footer's `wait Ns` lines count down. */
export function forceRefresh(popup, cx) {
  const forcedAt = popup.refresher.force();
  countDown(popup, cx);
  if (forcedAt != null) popup.refresher.ask(forcedAt);
}

/** Whether the footer says `refreshing…`: a run is in flight, or the
 *  popup's ctrl-r waits for one. */
export const refreshing = (popup) => busy(popup.mem, Date.now());

// One timer redraws the footer each second while a wait line shows, and
// ends with the last one.
function countDown(popup, cx) {
  if (popup.countdown && !popup.countdown.is_done()) return;
  popup.countdown = cx.timer.every(1000, (cx) => {
    cx.notify();
    const status = popup.refresher.status(refreshing(popup));
    if (counting(popup.refresher.outcomes(), status, Date.now())) return;
    popup.countdown?.cancel();
    popup.countdown = null;
  });
}

/** Scrolls the popup's list when the selection moves, just enough to show
 *  the selected row; moving up onto a group's first row shows its heading
 *  too, so the top of the list can come back into view. `entries`: the
 *  list's, `{ item }` for a row, no item for a heading; `popup.scroll`: the
 *  list's scroll handle; `popup.followed`: { key, index }, the row it last
 *  followed. */
export function keepInView(popup, entries, selected) {
  const index = entries.findIndex((e) => e.item === selected);
  const key = selected?.key ?? null;
  if (key === popup.followed.key && index === popup.followed.index) return;
  const up = index < popup.followed.index || popup.followed.index < 0;
  popup.followed = { key, index };
  if (index < 0) return;
  const heading = index > 0 && !entries[index - 1].item;
  popup.scroll.scroll_to_item(heading && up ? index - 1 : index);
}
