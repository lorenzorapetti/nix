// The status bar: the focused space's work in one line under the panes, in
// the look of Herdr's own (workspace-status): its badge and name, where it
// is, its issue and its pull request on the left, the machine and the agent
// count on the right. What it says is bar.js's; the row is the switcher's
// (rows.js spaceRowOf), drawn with the switcher's marks.
//
// It runs the refresh job, the one background refresh every mod reads
// (switcher/refresh.js): every 30 seconds for every project, one run at a
// time, and at once when a popup's ctrl-r asks for a forced run
// (switcher/refresh-job.js). A run that lands redraws every mod. A failed
// one says nothing here: a service's failure waits in the cache's outcomes,
// an error it stopped on in memory, for the switcher's footer.
//
// It also names a new worktree's space with the AI proposal: the switcher
// closes as that space opens, and herdr-app cancels a closed overlay's
// tasks, so the switcher leaves a request in shared state and this bar,
// always mounted, asks the model and renames the space
// (switcher/naming-requests.js).
//
// `just sync` copies the switcher's modules into ./switcher/: a mod can't
// import from another mod's folder.

import { h_flex } from "gpui-base";
import { div, svg, View } from "gpui-kit";
import { agents, focused, home, notify, run, setShared, shared, spaces, theme } from "herdr";
import { left, right } from "./bar.js";
import { liveInputs } from "./switcher/live-inputs.js";
import {
  badge,
  CHECK,
  icon,
  logo,
  mark,
  PR_STATE,
  prPill,
  REVIEW,
  statusPill,
  tint,
  UNKNOWN_STATE,
} from "./switcher/marks.js";
import { proposeSpaceName } from "./switcher/name-proposal.js";
import { NAMING_KEY, requestState, withoutRequest } from "./switcher/naming-requests.js";
import { openUrl } from "./switcher/open-url.js";
import { Refresher } from "./switcher/refresh.js";
import { begin, EVERY, end, step } from "./switcher/refresh-job.js";
import { spaceRowOf } from "./switcher/rows.js";

// How often the bar looks for the switcher's naming requests: reading a
// shared value, cheap.
const NAMING_EVERY = 1000;

// The requests being asked for, shared by every copy of the bar, so two
// copies don't ask twice.
function naming() {
  globalThis.__sheepdogNaming ??= new Set();
  return globalThis.__sheepdogNaming;
}

export default class StatusBar extends View {
  init(_props, cx) {
    this.refresher = new Refresher();
    this.mem = this.refresher.mem;
    // This copy's mark on the runs it starts (refresh-job.js).
    this.owner = Symbol("refresh job");
    // The first run starts from a timer, and render starts none before it:
    // one started from init or from the first render, while herdr-app
    // creates the bar's block, never sees its first await settle (fs.exists,
    // in the git pass). From a timer, an instant later, it lands in
    // milliseconds, as do the ones later renders start.
    this.started = false;
    // A run render asked for, waiting for its timer (render).
    this.deferred = false;
    cx.timer.after(0, (cx) => {
      this.started = true;
      this.refresh(cx);
    });
    cx.timer.every(EVERY, (cx) => this.refresh(cx));
    cx.timer.every(NAMING_EVERY, (cx) => this.nameNewSpaces(cx));
  }

  // The switcher's requests to name a new worktree's space: each asks the
  // model once (name-proposal.js keeps the answer) and renames its space
  // when it's open and still unnamed. A request past its time, whose space
  // was named by hand, or with no proposal is dropped; one whose space
  // hasn't opened yet waits for the next tick.
  nameNewSpaces(cx) {
    const requests = shared(NAMING_KEY);
    if (!requests || !Object.keys(requests).length) return;
    const drop = (key) => setShared(NAMING_KEY, withoutRequest(shared(NAMING_KEY), key));
    const asking = naming();
    for (const [key, request] of Object.entries(requests)) {
      const state = requestState(request, spaces(), Date.now());
      if (state === "expired" || state === "named") drop(key);
      if (typeof state === "string" || asking.has(key)) continue;
      asking.add(key);
      cx.spawn(async () => {
        try {
          const { name } = await proposeSpaceName(request.folder, request.links);
          if (!name) return drop(key);
          const now = requestState(request, spaces(), Date.now());
          if (typeof now !== "object") return;
          run("space.rename", { id: now.space, name });
          drop(key);
        } catch (e) {
          drop(key);
          console.log(`sheepdog: space not named: ${e?.message ?? e}`);
        } finally {
          asking.delete(key);
        }
      });
    }
  }

  // Its slot goes mid-run: the run's task stops, so its mark goes too.
  close() {
    if (this.mem.job?.owner === this.owner) this.mem.job = null;
  }

  // Just after init, on every tick, and when a render sees a popup's
  // request: a run, unless one is in flight (refresh-job.js step).
  refresh(cx) {
    const at = Date.now();
    if (step(this.mem, at) !== "run") return;
    const request = begin(this.mem, this.owner, at);
    cx.spawn(async (cx) => {
      let failure = null;
      try {
        await this.refresher.run(cx, request);
      } catch (e) {
        failure = e;
        console.log(`sheepdog: refresh stopped: ${e?.stack ?? e}`);
      }
      // A run taken as gone that settles after all leaves the next one be.
      if (!end(this.mem, this.owner, at)) return;
      const before = this.mem.failure;
      this.mem.failure = failure
        ? { at: Date.now(), message: String(failure?.message ?? failure) }
        : null;
      // A popup that asked waits for a word, and so does a failure that
      // came or went: a run that changed nothing redraws nothing else.
      if (request || Boolean(before) !== Boolean(failure)) this.refresher.refreshed();
    });
  }

  render(cx) {
    const id = focused()?.space ?? null;
    // A popup's ctrl-r set a request and redrew every mod: its run starts
    // from a timer, never from render itself, where a run never sees its
    // first await settle.
    if (
      this.started &&
      !this.deferred &&
      this.mem.request &&
      step(this.mem, Date.now()) === "run"
    ) {
      this.deferred = true;
      cx.timer.after(0, (cx) => {
        this.deferred = false;
        this.refresh(cx);
      });
    }
    const t = theme();
    const space = spaces().find((sp) => sp.id === id) ?? null;
    const row = space ? spaceRowOf(liveInputs(this.mem.cache), id) : null;
    const l = left(row, home());
    const r = right(space, agents());
    return h_flex()
      .size_full()
      .px(14)
      .gap(16)
      .items_center()
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(11.8)
      .text_color(t.muted)
      .when(Boolean(l), (el) => el.children(this.work(t, l)))
      .child(div().flex_1())
      .child(
        label(
          svg(`mods/workspace-chrome/${r.remote ? "server" : "monitor"}.svg`).size(13),
          r.machine,
        ),
      )
      .child(
        clickable(
          h_flex()
            .gap(6)
            .items_center()
            .child(div().size(6).rounded(3).bg(t.dim))
            .child(r.agents)
            .when(r.needs > 0, (el) =>
              el.child(div().text_color(t.blocked).child(`· ${r.needs} needs you`)),
            ),
          "agents",
          "Open the switcher on its agents",
          () => run("mod.open", { name: "switcher-agents" }),
        ),
      );
  }

  // The left side's groups: name, where it is, issue, pull request.
  work(t, l) {
    const name = clickable(
      h_flex()
        .gap(6)
        .items_center()
        .child(badge(t, l.badge, 15))
        .child(div().text_color(t.foreground).child(l.name))
        .when(l.stale, (el) => el.child(div().child("stale"))),
      "name",
      "Open the switcher",
      () => run("mod.open", { name: "switcher" }),
    );
    const where = l.where.map((w) =>
      label(icon(t, w.icon, t.muted, 13), w.struck ? div().line_through().child(w.text) : w.text),
    );
    return [name, ...where, l.issue && this.issue(t, l.issue), l.pr && this.pr(t, l.pr)].filter(
      Boolean,
    );
  }

  issue(t, issue) {
    return clickable(
      h_flex()
        .gap(6)
        .items_center()
        .child(logo(t, issue.tracker, 13))
        .child(issue.key)
        .when(Boolean(issue.status), (el) => el.child(statusPill(t, issue, 10.5))),
      "issue",
      issue.open?.label,
      issue.open && ((cx) => open(issue.open, cx)),
    );
  }

  pr(t, pr) {
    const [, c] = PR_STATE[pr.state] ?? UNKNOWN_STATE;
    return h_flex()
      .gap(6)
      .items_center()
      .child(
        clickable(
          h_flex()
            .gap(6)
            .items_center()
            .child(logo(t, "GitHub", 13))
            .child(
              div()
                .text_color(pr.state ? tint(t, c) : t.muted)
                .child(`#${pr.number}`),
            )
            .when(Boolean(pr.state), (el) => el.child(prPill(t, pr, 10.5))),
          "pr",
          pr.open?.label,
          pr.open && ((cx) => open(pr.open, cx)),
        ),
      )
      .when(Boolean(CHECK[pr.ci]), (el) =>
        el.child(
          clickable(
            mark(t, CHECK[pr.ci], 12),
            "checks",
            pr.checks?.label,
            pr.checks && ((cx) => open(pr.checks, cx)),
          ),
        ),
      )
      .when(Boolean(REVIEW[pr.review]), (el) => el.child(mark(t, REVIEW[pr.review], 12)))
      .when(pr.more > 0, (el) => el.child(div().text_color(t.muted).child(`+${pr.more}`)));
  }
}

const label = (glyph, text) => h_flex().gap(6).items_center().child(glyph).child(text);

// A part a click opens: a pointer and a tooltip, nothing else about its look
// changes. With nowhere to go it takes no click.
function clickable(el, id, tooltip, onClick) {
  if (!onClick) return el;
  return el
    .id(id)
    .cursor_pointer()
    .tooltip(tooltip)
    .on_click((_e, cx) => onClick(cx));
}

// Opens the cached URL, without a refresh first; a failure posts a toast.
function open(target, cx) {
  cx.spawn(async () => {
    const failure = await openUrl(target.url);
    if (failure) notify({ title: "Not opened", body: failure, level: "error" });
  });
}
