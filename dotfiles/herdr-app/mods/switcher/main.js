// The switcher: find a space or an agent and go to it, on the Spaces and
// Agents tabs, see the selected space's project's assigned issues on the
// Issues tab, or its repository's pull requests on the Pull requests tab (tab
// and shift-tab), and every project's issues or every repository's pull
// requests after ctrl-t. Opened on ctrl-a s, on ctrl-a a by the
// switcher-agents mod, or on ctrl-a o by the switcher-actions mod, as a
// window overlay (mod.json). Rows come from the cache the status bar's
// refresh job keeps (refresh.js): the switcher fetches nothing but a key
// lookup, and ctrl-r asks the job for a forced run. ctrl-o shows the selected
// row's space actions in place of the rows, the actions list
// (actions-list.js). The rules live in the pure modules (rows, agent rows,
// issue rows, state, git facts, refresh plan, issue keys, project
// environment, github, jira, linear, cache, branch); io.js, popup.js and
// proposal.js touch the machine. ctrl-x opens the removal field on a
// worktree, with a space or without (remove-worktree.js); ctrl-b makes one
// the way the Issues and Pull requests tabs do (make-worktree.js). On the
// Issues tab, enter and ctrl-b open the branch field on an issue with a
// branch name proposed in the project's convention (proposal.js), and ctrl-o
// opens its page. On the Pull requests tab, enter goes to a PR's space, opens
// one on its checkout, makes its worktree with no branch field, or opens its
// page, and ctrl-o opens its page. "Rename space" in the actions list opens
// the name field on a name proposed by a model (name-proposal.js).

import {
  h_flex,
  Input,
  InputState,
  Scrollbar,
  VirtualListScrollHandle,
  v_flex,
  v_virtual_list,
} from "gpui-base";
import { div, svg, View } from "gpui-kit";
import {
  appHome,
  closeOverlay,
  exec,
  focused,
  home,
  notify,
  props,
  readTextFile,
  run,
  setShared,
  spaces,
  theme,
  watchFolder,
} from "herdr";
import { listed } from "./actions.js";
import { listEmpty, listView } from "./actions-list.js";
import { agentCount, agentRows, headed, parseStamps, statusAge } from "./agent-rows.js";
import { fallbackProposal } from "./branch.js";
import { dropWorktree } from "./cache.js";
import { detailsPanel } from "./details-panel.js";
import { fieldFailure, lookupMessages, messages } from "./footer.js";
import { defaultName, keyHints } from "./hints.js";
import { checkoutsOf, loadRecent, readRemovalWarnings, recordFocus, removeWorktree } from "./io.js";
import { issueCount, issueRows, issuesEmpty, lookupSets } from "./issue-rows.js";
import { liveInputs } from "./live-inputs.js";
import { linkNested, makeNestedWorktree, makeWorktree } from "./make-worktree.js";
import {
  badge,
  glyph,
  logoBadge,
  mark,
  morePrs,
  PR_STATE,
  prIcons,
  programIcon,
  runningIcons,
  agentTally,
  stackChip,
  statusIcon,
  statusPill,
  toneColor,
  worktreeGlyph,
} from "./marks.js";
import { proposeSpaceName, requestSpaceName } from "./name-proposal.js";
import { openUrl } from "./open-url.js";
import { footerLine, forceRefresh, keepInView, keycap, refreshing } from "./popup.js";
import { onGithub, resolveScope, scopedSpace, spaceOfRow } from "./project-scope.js";
import { proposeBranch } from "./proposal.js";
import { pullCount, pullRows, pullsEmpty, pullsShown } from "./pull-rows.js";
import { Refresher } from "./refresh.js";
import { removalQuestion } from "./remove-worktree.js";
import {
  ageOf,
  homeOf,
  placeOf,
  projectCheckout,
  projectTitle,
  rows,
  spaceLine,
  spaceLinks,
  spaceOnBranch,
} from "./rows.js";
import {
  handle,
  initialState,
  listOf,
  rescope,
  selectedRow,
  selects,
  settle,
  underneath,
  view,
} from "./state.js";
import { gitFailure } from "./worktree.js";

// Tab, shift-tab, ctrl-e, ctrl-x, ctrl-b, ctrl-o, ctrl-t and ctrl-c come as
// actions instead (see init).
const KEYS = { escape: "escape", up: "up", down: "down" };
const REMOVAL_KEYS = { ...KEYS, enter: "enter" };
// With ctrl held; every other printable key goes to the search box.
const CTRL_KEYS = { p: "ctrl-p", n: "ctrl-n", r: "ctrl-r" };
// The keys the app or the search box would take for themselves (tab moves
// the keyboard, ctrl-x cuts, ctrl-e moves to the line's end, ctrl-o would be
// the box's, ctrl-c copies, ctrl-t may be bound elsewhere in the app), as
// actions.
const ACTIONS = {
  tab: "switcher_tab",
  "shift-tab": "switcher_shift_tab",
  "ctrl-e": "switcher_expand",
  "ctrl-x": "switcher_remove",
  "ctrl-b": "switcher_branch",
  "ctrl-o": "switcher_actions",
  "ctrl-t": "switcher_scope",
  "ctrl-c": "switcher_close",
};

// The actions list: a glyph and a theme color per space action and per check
// state.
const ACTION_MARK = {
  pr: ["#", "ansi2"],
  checks: ["✓", "ansi4"],
  "review-app": ["◎", "ansi5"],
  issue: ["◇", "ansi3"],
  repo: ["⌂", "muted"],
  rename: ["✎", "muted"],
  tab: ["❯", "ansi6"],
  checkout: ["⎇", "ansi2"],
};
const CHECK_MARK = {
  failed: ["✕", "ansi1"],
  cancelled: ["⊘", "muted"],
  pending: ["●", "ansi3"],
  passed: ["✓", "ansi2"],
  skipped: ["–", "dim"],
};

// The sidebar's stamps by address, from its storage file: `store.json` only,
// a `store-<hash>.json` is an overlay copy's. Missing or unparsable: null.
async function readStamps(path) {
  try {
    return parseStamps(await readTextFile(path));
  } catch {
    return null;
  }
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// A key lookup waits this long after the last keystroke.
const LOOKUP_DELAY = 400;

// The Agents tab's list: an agent's two-line row and one-line row, each in
// a slot a little taller, and a group heading's, the first one without the
// space above it.
const AGENT_ROW = 44;
// The Spaces tab's row, two lines, in a slot as much taller.
const SPACE_ROW = 44;
const AGENT_LINE = 30;
const SLOT_GAP = 2;
const headingHeight = (index) => (index ? 32 : 24);
// By space: a space's heading, two lines, over its agents' one-line rows.
const spaceHeadingHeight = (index) => (index ? 46 : 38);
// A parent's sub-agents, as the row's right side counts them.
const subagentCount = (n) => `${n} sub`;
// A dimmed fact at a row's right end: a machine, a count, a status time.
const dimFact = (t, text) => div().flex_none().text_size(11).text_color(t.dim).child(text);

// The removal field's warnings (remove-worktree.js), by level: red for what
// is lost, yellow for what is kept but only here, dim for nothing.
const WARNING_COLOR = { error: (t) => t.ansi1, warning: (t) => t.ansi3, clean: (t) => t.dim };

export default class Switcher extends View {
  init(_props, cx) {
    // The space it was opened from: the Spaces tab opens on it, and the
    // Issues and Pull requests tabs scope to it until another space is
    // selected on the Spaces or Agents tab (state.scoped).
    this.from = focused()?.space ?? null;
    // On the Issues tab the footer speaks for the project scope it shows,
    // and ctrl-r forces that scope's assigned issues; on the Pull requests
    // tab the footer adds its searches' failure, and ctrl-r forces them.
    this.refresher = new Refresher({
      assigned: () => (this.state.tab === "issues" ? this.assignedScope() : null),
      pulls: () => (this.state.tab === "pulls" ? this.pullsWanted() : null),
    });
    this.mem = this.refresher.mem;
    // The switcher-agents mod opens the switcher on the Agents tab, the
    // switcher-issues and switcher-pulls mods on the Issues and Pull
    // requests tabs with their project scope, and the switcher-actions mod
    // on the focused space's actions list: with no focused space, on the
    // rows. The Spaces tab opens on the focused space's project (settle).
    const opened = props() ?? {};
    this.state = initialState(opened.tab, {
      actions: opened.actions ? (focused()?.space ?? null) : null,
      scope: opened.scope,
      home: this.from,
      scoped: this.from,
    });
    this.handle = cx.focus_handle();
    this.input = InputState.new({
      placeholder: "Search spaces, agents, issues and pull requests…",
    });
    // The Agents tab's list scroll, moved to keep the selected agent on
    // screen (popup.js keepInView), and the row it last followed.
    this.scroll = VirtualListScrollHandle.new();
    this.followed = { key: null, index: -1 };
    // The Spaces tab's list scroll, kept apart so each tab keeps its place.
    this.spacesList = {
      scroll: VirtualListScrollHandle.new(),
      followed: { key: null, index: -1 },
    };
    // The Issues tab's and the Pull requests tab's, the same way.
    this.issuesList = {
      scroll: VirtualListScrollHandle.new(),
      followed: { key: null, index: -1 },
    };
    this.pullsList = {
      scroll: VirtualListScrollHandle.new(),
      followed: { key: null, index: -1 },
    };
    // The Issues tab's key lookups while the switcher is open, by
    // `<set> <key>`: { status: "pending" | "found" | "missing" | "failed",
    // issue, failure }.
    this.lookups = new Map();
    // The query lives in the switcher state; the search box edits it.
    this.input.on("change", (_e, cx) => {
      const text = this.input.value();
      if (text !== this.state.query) this.press({ type: "query", text }, cx);
    });
    this.input.on("submit", (_e, cx) => this.press("enter", cx));
    // The branch field's box: its text lives in the switcher state too.
    this.branchInput = InputState.new({ placeholder: "Branch name" });
    this.inField = false;
    // The removal field has no box: follow() tracks it the same way.
    this.inRemoval = false;
    this.branchInput.on("change", (_e, cx) => {
      const text = this.branchInput.value();
      if (this.state.field && text !== this.state.field.text)
        this.press({ type: "branch", text }, cx);
    });
    this.branchInput.on("submit", (_e, cx) => this.press("enter", cx));
    // The name field's box, the same way.
    this.nameInput = InputState.new({ placeholder: "Space name" });
    this.inNaming = false;
    this.nameInput.on("change", (_e, cx) => {
      const text = this.nameInput.value();
      if (this.state.naming && text !== this.state.naming.text)
        this.press({ type: "name", text }, cx);
    });
    this.nameInput.on("submit", (_e, cx) => this.press("enter", cx));
    // Tab is the app's (it moves the keyboard to the next tab stop before our
    // key handler sees it), and the search box's bindings come before ours:
    // a binding of our own, deeper in, comes first. One call each: a list is
    // refused whole when one entry is.
    for (const [keystroke, action] of Object.entries(ACTIONS))
      for (const context of ["Switcher", "Switcher > Input"]) {
        try {
          cx.bind_keys([{ keystroke, action, context }]);
        } catch {}
      }
    // A window doesn't take the keyboard by itself.
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    // The space it was opened from counts too: it may have been reached from
    // the sidebar or a ctrl-a jump, which nothing else records.
    const from = this.from;
    cx.spawn(async (cx) => {
      await loadRecent();
      cx.notify();
      if (from) await recordFocus(from);
    });
    cx.spawn(async (cx) => this.opened(cx)); // The sidebar's status stamps: read now and whenever its data folder
    // changes, never on render, which would race the sidebar's own write.
    const dir = `${appHome()}/data/agents`;
    cx.spawn(async (cx) => {
      for (;;) {
        const changed = watchFolder(dir).catch(() => null);
        this.stamps = await readStamps(`${dir}/store.json`);
        cx.notify();
        if (!(await changed)) return;
      }
    });
    // Status times move while the switcher stays open, like the sidebar's.
    this.ticker = cx.timer.every(30_000, (cx) => cx.notify());
  }

  // The space gone to is written to the recent order here, in one try: a
  // closing copy's tasks stop, and herdr-app gives close() 250 ms to finish
  // what it starts. The memory has it already.
  async close() {
    this.countdown?.cancel();
    this.ticker?.cancel();
    if (this.goneTo) await recordFocus(this.goneTo, { tries: 1 });
  }

  // On open: the cache file, when no refresh read it into memory yet, and
  // the last failed go-to, which shows on this open, then it's said. It's
  // kept in memory; a cache file from an older build may hold one too.
  async opened(cx) {
    try {
      await this.refresher.load(cx);
    } catch (e) {
      console.log(`sheepdog: cache not read: ${e?.stack ?? e}`);
      return;
    }
    this.lastGoto = this.mem.gotoFailure ?? this.mem.cache.outcomes.goto ?? null;
    this.mem.gotoFailure = null;
    delete this.mem.cache.outcomes.goto;
    cx.notify();
  }

  // The Issues tab's project scope (issue-rows.js): the project of the
  // selected space (state.scoped), or every project's after ctrl-t, and
  // always with no project to scope to.
  // Read from the git facts alone by default: the footer asks for it on
  // every render.
  issuesScope(inputs = { spaces: spaces(), git: this.mem.cache?.git ?? {} }) {
    return resolveScope(inputs, this.scoped(inputs), this.state.scope);
  }

  // The Pull requests tab's project scope (pull-rows.js): the Issues tab's,
  // narrowed only to a project on GitHub.
  pullsScope(inputs = { spaces: spaces(), git: this.mem.cache?.git ?? {} }) {
    return resolveScope(inputs, this.scoped(inputs), this.state.scope, onGithub);
  }

  // The selected space (state.scoped), or the focused one once it's closed.
  scoped(inputs) {
    return scopedSpace(inputs, this.state.scoped, this.from);
  }

  // The shown tab's project scope: the Pull requests tab's on it, else the
  // Issues tab's.
  tabScope(inputs) {
    return this.state.tab === "pulls" ? this.pullsScope(inputs) : this.issuesScope(inputs);
  }

  // The PR searches the Pull requests tab shows (refresh.js), as the refresh
  // names them.
  pullsWanted() {
    const inputs = { spaces: spaces(), git: this.mem.cache?.git ?? {} };
    const { project, repo } = pullsShown(inputs, this.pullsScope(inputs));
    return { project, repo };
  }

  // Whose assigned issues the Issues tab shows (refresh.js): the selected
  // space's project's, or every project's (null).
  assignedScope() {
    const scope = this.issuesScope();
    return { space: scope.all ? null : scope.space };
  }

  // With the issues the key lookups found, by credential set.
  inputs() {
    const lookups = {};
    for (const [id, l] of this.lookups) {
      if (!l.issue) continue;
      const set = id.slice(0, id.lastIndexOf(" "));
      lookups[set] ??= [];
      lookups[set].push(l.issue);
    }
    return { ...liveInputs(this.mem.cache, { stamps: this.stamps ?? null }), lookups };
  }

  // The key lookup `query` asks for in the Issues tab's scope `wanted`
  // ("project" or "all") of `space`, or null (issue-rows.js lookupSets).
  lookupFor(inputs, query, wanted = this.state.scope, space = this.state.scoped) {
    const scoped = scopedSpace(inputs, space, this.from);
    return lookupSets(inputs, resolveScope(inputs, scoped, wanted), query);
  }

  // The issue a key query names, assigned or not, from each credential set
  // the lookup calls, in parallel, with its project's environment, once the
  // typing settles; kept while the switcher is open. A failed lookup says why
  // in the footer and is tried again on the next query naming it. Reads
  // only.
  lookUp({ sets, key }, cx) {
    const id = (s) => `${s.set} ${key}`;
    const due = (s) => (this.lookups.get(id(s))?.status ?? "failed") === "failed";
    if (!sets.some(due)) return;
    this.lookupTimer?.cancel();
    this.lookupTimer = cx.timer.after(LOOKUP_DELAY, (cx) => {
      if (this.state.tab !== "issues" || !this.mem.cache) return;
      const wanted = this.lookupFor(this.inputs(), this.state.query);
      if (wanted?.key !== key) return;
      const projects = this.refresher.projects(null);
      for (const s of wanted.sets.filter(due)) {
        const project = projects.find((p) => p.key === s.project);
        if (!project) continue;
        this.lookups.set(id(s), { status: "pending", issue: null, failure: null });
        cx.spawn(async (cx) => {
          let out;
          try {
            out = await this.refresher.lookup(project, s.set, key);
          } catch (e) {
            out = { issue: null, failure: { message: String(e?.message ?? e) } };
          }
          const status = out.failure ? "failed" : out.issue ? "found" : "missing";
          this.lookups.set(id(s), { status, issue: out.issue ?? null, failure: out.failure });
          cx.notify();
        });
      }
      cx.notify();
    });
  }

  // What shows: the view, its rows and the selected one, and `shown`, the
  // actions list over them, null on the rows: { name, actions, view }. Under
  // the list the rows are the ones it was opened on (state.js underneath);
  // the list ctrl-a o opened sits over the focused space's row, `place`,
  // read from the facts at hand each time: the git facts of a first open
  // land with the refresh. `home`, where the Spaces tab opens until the
  // first key (state.js settle), is read the same way.
  // `scope`: the shown tab's project scope as it shows (tabScope), of the
  // selected space, state.scoped.
  scene(inputs = this.inputs()) {
    const scope = this.tabScope(inputs);
    const open = this.state.actions;
    const place = open?.focused ? placeOf(inputs, open.target.space) : null;
    const home = this.state.home ? homeOf(inputs, this.state.home) : null;
    const base = underneath(settle(this.state, home), place);
    const v = view(base);
    const list =
      v.level === "agents"
        ? agentRows(inputs, base.query)
        : v.level === "issues"
          ? issueRows(inputs, scope, base.query)
          : v.level === "pulls"
            ? pullRows(inputs, scope, base.query)
            : rows(inputs, v, base.query);
    const sel = selectedRow(base, list);
    if (!open) return { v, list, sel, place, home, scope, shown: null };
    const of = listed(inputs, open.target, sel);
    return {
      v,
      list,
      sel,
      place,
      home,
      scope,
      shown: { ...of, view: listView(listOf(this.state), of.actions) },
    };
  }

  // Where the list is: the project of a worktree list, or the expanded view.
  title(v, inputs) {
    if (v.level === "expanded") return "All worktree spaces";
    return v.level === "worktrees" ? projectTitle(inputs, v.project) : null;
  }

  press(key, cx) {
    const inputs = this.inputs();
    const { list, place, home, scope, shown } = this.scene(inputs);
    // ctrl-r does nothing while a refresh runs (state.js).
    const running = refreshing(this);
    if (running !== this.state.refreshing)
      this.state = handle(this.state, { type: "refreshing", running }, []).state;
    const { state, effect } = handle(this.state, key, list, {
      sort: inputs.sort,
      actions: shown?.actions ?? [],
      place,
      home,
      scopes: scope.switchable,
      lookup: (query, wanted, space) => this.lookupFor(inputs, query, wanted, space),
    });
    this.state = state;
    // A move or a query on the Spaces or Agents tab moves the Issues and
    // Pull requests tabs' scope to the space of the row it selects (state.js
    // rescope). The state is assigned first: scene() reads the new one.
    if (selects(state, key))
      this.state = rescope(state, key, this.scene(inputs).sel, (row) => spaceOfRow(inputs, row));
    // A move, the query or a tab change drops a failed open's line.
    // A proposal landing is no key of mine: it leaves them.
    if (key?.type !== "proposal" && key?.type !== "name-proposal") {
      this.openFailure = null;
      this.pageFailure = null;
      this.notice = null;
    }
    // Esc can clear the query: the search box follows.
    if (this.input.value() !== state.query) this.input.set_value(state.query);
    if (effect.type === "close") closeOverlay(props().overlay);
    else if (effect.type === "go") this.go(effect.space);
    else if (effect.type === "go-agent") this.goAgent(effect);
    else if (effect.type === "peek") this.goAgent(effect, "terminal.peek");
    else if (effect.type === "set-sort") setShared("agents.sort", effect.sort);
    else if (effect.type === "refresh") forceRefresh(this, cx);
    else if (effect.type === "lookup") this.lookUp(effect, cx);
    else if (effect.type === "load-issues" && effect.lookup) this.lookUp(effect.lookup, cx);
    else if (effect.type === "remove-stale") this.removeStale(effect, cx);
    else if (effect.type === "close-space") this.closeSpace(effect.space);
    else if (effect.type === "make") this.make(effect, cx);
    else if (effect.type === "create") this.create(effect, cx);
    else if (effect.type === "open") this.open(effect);
    else if (effect.type === "open-page") this.openPage(effect.url, cx);
    else if (effect.type === "new-tab") this.newTab(effect);
    else if (effect.type === "checkout-pr") this.checkoutPr(effect, cx);
    else if (effect.type === "read-warnings") this.readWarnings(effect.worktree, cx);
    else if (effect.type === "remove-worktree") this.removeFromField(effect.worktree, cx);
    else if (effect.type === "propose") this.propose(effect, cx);
    else if (effect.type === "propose-name") this.proposeName(effect.space, cx);
    else if (effect.type === "rename") this.rename(effect);
    else if (effect.type === "notice") this.notice = { level: "warning", text: effect.text };
    this.follow(key);
    cx.notify();
  }

  // The keyboard follows the mode: the branch field opens on the query, or
  // empty on an issue until its proposal fills it, Esc gives the search box
  // back. The removal field has no box to type in: the switcher itself takes
  // the keyboard, so no key reaches the search box.
  follow(key) {
    const field = this.state.field;
    if (field && !this.inField) {
      this.inField = true;
      this.branchInput.set_value(field.text);
      this.branchInput.focus();
    } else if (!field && this.inField) {
      this.inField = false;
      this.input.focus();
    } else if (field && key?.type === "proposal" && this.branchInput.value() !== field.text) {
      this.branchInput.set_value(field.text);
    }
    const naming = this.state.naming;
    if (naming && !this.inNaming) {
      this.inNaming = true;
      this.nameInput.set_value(naming.text);
      this.nameInput.focus();
    } else if (!naming && this.inNaming) {
      this.inNaming = false;
      this.input.focus();
    } else if (naming && key?.type === "name-proposal" && this.nameInput.value() !== naming.text) {
      this.nameInput.set_value(naming.text);
    }
    // The close field takes the keyboard the same way.
    const removal = Boolean(this.state.removal || this.state.closing);
    if (removal && !this.inRemoval) this.handle.focus();
    else if (!removal && this.inRemoval) this.input.focus();
    this.inRemoval = removal;
  }

  // What removing the worktree would lose, read on its machine
  // (remove-worktree.js). It comes back as a key, for the removal field.
  readWarnings(worktree, cx) {
    cx.spawn(async (cx) => {
      const { warnings } = await readRemovalWarnings(worktree);
      this.press({ type: "warnings", worktree: worktree.key, warnings }, cx);
    });
  }

  // The worktree, removed from its project's primary checkout
  // (remove-worktree.js): its space closes first, the way Herdr's own
  // dialog does it, then the folder goes; the branch stays. The outcome
  // comes back as a key: the field closes, or the footer shows git's line.
  // A space already closed by a failed try stays closed. A removed one
  // leaves the cached git facts at once, so its row doesn't wait for the
  // next git run.
  removeFromField(worktree, cx) {
    const checkout = projectCheckout(this.inputs(), worktree.project);
    if (worktree.space && spaces().some((sp) => sp.id === worktree.space)) {
      try {
        run("space.close", { id: worktree.space, confirmed: true });
      } catch (e) {
        this.press({ type: "remove-failed", error: String(e?.message ?? e) }, cx);
        return;
      }
    }
    cx.spawn(async (cx) => {
      const { error } = checkout
        ? await removeWorktree(checkout, worktree)
        : { error: "no open space of its project" };
      if (error) return this.press({ type: "remove-failed", error }, cx);
      Object.assign(
        this.mem.cache,
        dropWorktree(this.mem.cache, spaces(), worktree.project, worktree.folder),
      );
      this.press({ type: "removed" }, cx);
      await this.refresher.save();
    });
  }

  // A stale worktree space: Herdr's dialog blocks on a checkout that's gone,
  // so the space closes the way Herdr asks for, then git forgets the
  // checkout. The switcher stays until the prune ends: a closed one's tasks
  // stop.
  // Enter in the close field: the root space closes, its checkout stays.
  // The field already asked, so Herdr doesn't, and the switcher stays open.
  closeSpace(space) {
    try {
      run("space.close", { id: space, confirmed: true });
    } catch (e) {
      notify({ title: "Space not closed", body: String(e?.message ?? e), level: "error" });
    }
  }

  removeStale({ space, project }, cx) {
    const checkout = projectCheckout(this.inputs(), project);
    try {
      run("space.close", { id: space });
    } catch (e) {
      notify({ title: "Space not closed", body: String(e?.message ?? e), level: "error" });
    }
    cx.spawn(async () => {
      const failure = checkout ? await prune(checkout) : "no open space of its project";
      if (failure) notify({ title: "Worktrees not pruned", body: failure, level: "error" });
      closeOverlay(props().overlay);
    });
  }

  // The branch's worktree in the field's project (make-worktree.js), unless
  // a space of it already sits on that branch. The outcome comes back as a
  // key: the field shows git's error, or the switcher goes there. The new
  // space is named with the AI proposal once it lands: the status bar does
  // it (naming-requests.js), since this overlay's tasks stop as it closes.
  make({ project, branch, base, issue = null }, cx) {
    const inputs = this.inputs();
    const checkout = projectCheckout(inputs, project);
    const open = spaceOnBranch(inputs, project, branch);
    cx.spawn(async (cx) => {
      if (open) return this.press({ type: "made", space: open }, cx);
      if (!checkout)
        return this.press({ type: "make-failed", error: "no open space of its project" }, cx);
      const made = await makeWorktree(checkout, branch, base);
      if (made.error) return this.press({ type: "make-failed", error: made.error }, cx);
      if (made.note) notify({ title: "Worktree made", body: made.note, level: "warning" });
      requestSpaceName(made.folder, checkout.machine, { issue, branch });
      this.press({ type: "made", folder: made.folder, machine: checkout.machine, space: null }, cx);
    });
  }

  // A pull request's worktree, on its head branch in the project its row
  // names (pull-rows.js targetOf), with no branch field (make-worktree.js).
  // The outcome comes back as a key: a space opens on it, or the footer
  // shows git's error. A local branch that has diverged from origin's says
  // so, as the branch field's make does. The new space is named as make's.
  // A PR of a repository nested in the project (`nested`, pull-rows.js
  // workspaceOf) gets its nested repository's checkout of the branch first,
  // and the new worktree links it where the project's checkout has it.
  create({ project, branch, pr = null, nested = null }, cx) {
    cx.spawn(async (cx) => {
      const inner = nested ? await makeNestedWorktree(nested, branch) : null;
      if (inner?.error) return this.press({ type: "create-failed", error: inner.error }, cx);
      if (inner?.note) notify({ title: "Worktree made", body: inner.note, level: "warning" });
      // A checkout of the project already on the branch (one made before,
      // whose space the rows don't know of yet) is used as it is, and a
      // space already on it is gone to.
      const there = (await checkoutsOf(project)).find((c) => c.branch === branch);
      const machine = project.machine ?? null;
      const sitting =
        there &&
        spaces().find((sp) => sp.folder === there.path && (sp.machine ?? null) === machine);
      if (sitting) return this.go(sitting.id);
      const made = there ? { folder: there.path, note: null } : await makeWorktree(project, branch);
      if (made.error) return this.press({ type: "create-failed", error: made.error }, cx);
      if (made.note) notify({ title: "Worktree made", body: made.note, level: "warning" });
      const linked = inner
        ? await linkNested(made.folder, project.machine ?? null, nested, inner.folder)
        : null;
      if (linked?.error)
        notify({ title: `${nested.at} not linked`, body: linked.error, level: "warning" });
      requestSpaceName(made.folder, project.machine ?? null, { pr, branch });
      this.press({ type: "created", folder: made.folder, machine: project.machine ?? null }, cx);
    });
  }

  // The branch name to propose for the issue, in its project's convention
  // (proposal.js), read on the project's machine; it comes back as a key. The
  // gh login is the cache's. With no open space of the project, the
  // fallback, saying why.
  propose({ issue, project }, cx) {
    const login = this.mem.cache?.viewer ?? null;
    const checkout = projectCheckout(this.inputs(), project);
    const asked = { key: issue.key, title: issue.title ?? "" };
    cx.spawn(async (cx) => {
      let proposal;
      try {
        proposal = checkout
          ? await proposeBranch({ key: project, ...checkout }, asked, login)
          : fallbackProposal({ login, issue: asked }, "no open space of its project");
      } catch (e) {
        proposal = fallbackProposal({ login, issue: asked }, String(e?.message ?? e));
      }
      this.press({ type: "proposal", key: issue.key, ...proposal }, cx);
    });
  }

  // The name to propose for the space, from its issue's title, else its
  // PR's, else its branch (name-proposal.js); it comes back as a key.
  proposeName(space, cx) {
    const links = spaceLinks(this.inputs(), space);
    const branch = links?.facts?.branch ?? null;
    const subject = {
      issue: links?.issue ? { key: links.issue.key, title: links.issue.title ?? null } : null,
      pr: links?.pr ? { title: links.pr.title } : null,
      // The default branch says nothing about the work.
      branch: branch && branch !== links.facts.defaultBranch ? branch : null,
    };
    cx.spawn(async (cx) => {
      let proposal;
      try {
        proposal = await proposeSpaceName(space, subject);
      } catch (e) {
        proposal = { name: null, note: String(e?.message ?? e) };
      }
      this.press({ type: "name-proposal", space, ...proposal }, cx);
    });
  }

  // The name field's name, or Herdr's own back for an empty one. The
  // switcher stays, its rows showing the new name; a failure says why in
  // the footer until the next key.
  rename({ space, name }) {
    try {
      run("space.rename", { id: space, name });
    } catch (e) {
      this.notice = { level: "error", text: `not renamed: ${String(e?.message ?? e)}` };
    }
  }

  // A plain space on the checkout just made, unnamed so the sidebar nests it
  // under its project, on the project's machine.
  // The window is gone when opening fails (the folder of a worktree with no
  // space may have gone since the last git run): the failure waits in memory
  // for the next open's footer, like a go-to's, and is said nowhere else.
  // With no machine named, space.new run from a key opens on the focused
  // space's machine: the empty string says this computer.
  open({ folder, machine }) {
    closeOverlay(props().overlay);
    try {
      run("space.new", { folder, machine: machine ?? "" });
    } catch (e) {
      const message = `${folder}: ${String(e?.message ?? e)}`;
      this.mem.gotoFailure = { at: Date.now(), failure: { message } };
    }
  }

  // How the refresh stands, as the footer reads it.
  refreshState() {
    return this.refresher.status(refreshing(this));
  }

  // Close first, then go. What close() needs is set before it can run; the
  // window is gone when the go-to fails, so the failure waits in memory for
  // the next open's footer.
  go(id) {
    const space = spaces().find((sp) => sp.id === id);
    const fail = (message) => {
      this.goneTo = null;
      this.mem.gotoFailure = { at: Date.now(), failure: { message } };
    };
    if (space) this.goneTo = id;
    else fail("the space is gone");
    closeOverlay(props().overlay);
    if (!space) return;
    try {
      run("space.select", { id });
    } catch (e) {
      fail(`${space.name}: ${e}`);
    }
  }

  // Close first, the window stays over the agent otherwise, then focus it:
  // its space, tab and pane. Its space goes to the recent order like a
  // go-to's; a failure waits in memory for the next open's footer. A
  // sub-agent without a pane has nothing to focus: `terminal.peek` shows it
  // over the tab, and its parent's space is the one recorded.
  goAgent({ terminal, space }, command = "agent.focus") {
    this.goneTo = space;
    closeOverlay(props().overlay);
    try {
      run(command, { terminal });
    } catch (e) {
      this.goneTo = null;
      this.mem.gotoFailure = { at: Date.now(), failure: { message: `${terminal}: ${e}` } };
    }
  }

  // A click in the details panel. A page opens in the browser and the
  // switcher closes; when it doesn't open, the switcher stays with the
  // reason in its footer until the next key, and only on the row `key` it
  // was clicked on. A tab is gone to, in any space, like a go-to: its space goes
  // to the recent order, and a failure waits for the next open's footer.
  openFromPanel(target, cx, key) {
    this.openFailure = null;
    if (target.tab) {
      this.goneTo = target.space;
      closeOverlay(props().overlay);
      try {
        run("tab.select", { id: target.tab });
      } catch (e) {
        this.goneTo = null;
        this.mem.gotoFailure = { at: Date.now(), failure: { message: `${target.label}: ${e}` } };
      }
      return;
    }
    cx.spawn(async (cx) => {
      const failure = await openUrl(target.url);
      if (!failure) return closeOverlay(props().overlay);
      this.openFailure = { key, failure };
      cx.notify();
    });
  }

  // A tab in a space, its terminal in `folder`, from the actions list: the
  // switcher closes; a failure waits for the next open's footer.
  newTab({ space, folder, name }) {
    closeOverlay(props().overlay);
    try {
      run("tab.new", { space, folder, name });
    } catch (e) {
      this.mem.gotoFailure = { at: Date.now(), failure: { message: `${name}: ${e}` } };
    }
  }

  // A PR's branch checked out in its nested repository (make-worktree.js
  // makeNestedWorktree: the checkout it has, else a new worktree), then a tab
  // there. While git works the switcher stays; git's error stays in its
  // footer until the next key.
  checkoutPr({ space, name, branch, project }, cx) {
    this.pageFailure = null;
    cx.spawn(async (cx) => {
      const made = await makeNestedWorktree({ project }, branch);
      if (made.error) {
        this.pageFailure = made.error;
        cx.notify();
        return;
      }
      this.newTab({ space, folder: made.folder, name });
    });
  }

  // A page, from the actions list or ctrl-o on an issue: the switcher closes once
  // it opens; when it doesn't, it stays with the reason in its footer until
  // the next key.
  openPage(url, cx) {
    cx.spawn(async (cx) => {
      const failure = await openUrl(url);
      if (!failure) return closeOverlay(props().overlay);
      this.pageFailure = failure;
      cx.notify();
    });
  }

  // The list on the left, the selected row's details beside it (#17, variant
  // B), the key hints below both. The actions list takes the rows' place,
  // its title the worktree list's; the details stay on the row underneath.
  render() {
    const t = theme();
    const inputs = this.inputs();
    const { v, list, sel, scope, shown } = this.scene(inputs);
    const title = shown
      ? `${shown.view.level === "checks" ? "CI checks" : "Actions"} · ${shown.name ?? "this space"}`
      : this.title(v, inputs);
    const onAgents = v.level === "agents";
    return v_flex()
      .id("switcher")
      .track_focus(this.handle)
      .key_context("Switcher")
      .on_action(ACTIONS.tab, (_e, cx) => this.press("tab", cx))
      .on_action(ACTIONS["shift-tab"], (_e, cx) => this.press("shift-tab", cx))
      .on_action(ACTIONS["ctrl-e"], (_e, cx) => this.press("ctrl-e", cx))
      .on_action(ACTIONS["ctrl-x"], (_e, cx) => this.press("ctrl-x", cx))
      .on_action(ACTIONS["ctrl-b"], (_e, cx) => this.press("ctrl-b", cx))
      .on_action(ACTIONS["ctrl-o"], (_e, cx) => this.press("ctrl-o", cx))
      .on_action(ACTIONS["ctrl-t"], (_e, cx) => this.press("ctrl-t", cx))
      .on_action(ACTIONS["ctrl-c"], (_e, cx) => this.press("ctrl-c", cx))
      .size_full()
      .bg(t.popover)
      .text_size(13)
      .text_color(t.foreground)
      .on_key_down((e, cx) => {
        const m = e.modifiers;
        if (m.alt || m.platform) return;
        // Enter is the search box's and the branch field's to submit; the
        // removal field has neither, so it comes here.
        const keys = this.state.removal || this.state.closing ? REMOVAL_KEYS : KEYS;
        const key = m.control ? CTRL_KEYS[e.key] : keys[e.key];
        if (!key) return;
        cx.stop_propagation();
        this.press(key, cx);
      })
      .child(
        h_flex()
          .flex_1()
          .min_h(0)
          .child(
            v_flex()
              .w_3_5()
              .flex_none()
              .h_full()
              .p(12)
              .gap(8)
              .border_r_1()
              .border_color(t.border)
              .child(
                this.state.closing
                  ? this.closeBox(t, this.state.closing)
                  : this.state.removal
                    ? this.removalBox(t, this.state.removal)
                    : this.state.naming
                      ? this.nameBox(t, this.state.naming)
                      : this.state.field
                        ? this.branchBox(t, this.state.field)
                        : this.searchBox(t, v, scope),
              )
              .child(this.tabBar(t, inputs))
              .when(Boolean(title), (el) =>
                el.child(div().px(10).text_size(12).font_semibold().text_color(t.dim).child(title)),
              )
              .child(
                shown
                  ? this.actionsList(t, shown)
                  : onAgents
                    ? this.agentList(t, list, sel)
                    : v.level === "issues"
                      ? this.issueList(t, list, sel, v, inputs, scope)
                      : v.level === "pulls"
                        ? this.pullList(t, list, sel, v, inputs, scope)
                        : this.spaceList(t, list, sel, v),
              ),
          )
          .child(
            div()
              .flex_1()
              .min_w(0)
              .h_full()
              .bg(t.surface)
              .child(
                detailsPanel(t, sel, (target, cx) => this.openFromPanel(target, cx, sel?.key)),
              ),
          ),
      )
      .child(this.footer(t, v, sel, inputs, shown, scope));
  }

  // The actions list, in the rows' place: the row's space actions, or the CI
  // check action's checks, narrowed by the search box; a line when the row
  // has nothing to open, or the query matches none.
  actionsList(t, shown) {
    if (!shown.actions.length)
      return div()
        .px(10)
        .py(6)
        .text_color(t.dim)
        .child(`Nothing to open for ${shown.name ?? "this space"}.`);
    const empty = listEmpty(shown.view);
    if (empty) return div().px(10).py(6).text_color(t.dim).child(empty);
    const { level, items, selected } = shown.view;
    return v_flex()
      .id("switcher-actions")
      .flex_1()
      .min_h(0)
      .gap(2)
      .overflow_y_scrollbar()
      .children(
        items.map((item) =>
          level === "checks"
            ? this.checkRow(t, item, item === selected)
            : this.actionRow(t, item, item === selected),
        ),
      );
  }

  // A line of the actions list: a click opens it, like enter.
  actionLine(t, key, on) {
    return h_flex()
      .id(key)
      .h(40)
      .flex_none()
      .px(10)
      .gap(10)
      .items_center()
      .rounded(7)
      .when(on, (el) => el.bg(t.selected))
      .hover((s) => (on ? s : s.bg(t.hover)))
      .on_click((_e, cx) => this.press({ type: "click", key }, cx));
  }

  actionMark(t, [mark, color]) {
    return div()
      .w(18)
      .flex_none()
      .text_size(14)
      .text_color(t[color] ?? t.dim)
      .child(mark);
  }

  // The title, then what it's about, dimmed.
  actionRow(t, a, on) {
    return (
      this.actionLine(t, a.key, on)
        // Another PR's actions, `pr:<repo>#<n>`, take the first one's mark.
        .child(this.actionMark(t, ACTION_MARK[a.key.split(":")[0]] ?? ["•", "dim"]))
        .child(div().flex_none().font_semibold().child(a.title))
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(a.detail))
        .when(Boolean(a.target.checks), (el) => el.child(div().text_color(t.dim).child("›")))
    );
  }

  checkRow(t, c, on) {
    const mark = CHECK_MARK[c.state] ?? CHECK_MARK.pending;
    return this.actionLine(t, c.key, on)
      .child(this.actionMark(t, mark))
      .child(div().flex_1().min_w(0).truncate().child(c.name))
      .child(
        div()
          .flex_none()
          .text_color(t[mark[1]] ?? t.dim)
          .child(c.state),
      );
  }

  // On the Issues and Pull requests tabs, the project scope at its right
  // (project-scope.js): the selected space's project's name and `all`, the
  // shown one highlighted, then ^T; only `all` where the tab can't narrow.
  searchBox(t, v, scope) {
    return h_flex()
      .h(36)
      .flex_none()
      .px(10)
      .gap(8)
      .items_center()
      .rounded(8)
      .border_1()
      .border_color(t.accent)
      .bg(t.background)
      .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
      .child(Input.new(this.input).flex_1().h_full().text_size(13).text_color(t.foreground))
      .when(v.level === "issues" || v.level === "pulls", (el) =>
        el.child(this.scopeSegments(t, scope)),
      );
  }

  scopeSegments(t, { name, all }) {
    const segment = (label, on) =>
      div()
        .flex_none()
        .max_w(160)
        .truncate()
        .px(6)
        .rounded(4)
        .when(on, (el) => el.bg(t.selected).text_color(t.foreground))
        .when(!on, (el) => el.text_color(t.dim))
        .child(label);
    return h_flex()
      .flex_none()
      .gap(4)
      .items_center()
      .text_size(12)
      .when(Boolean(name), (el) =>
        el.child(segment(name, !all)).child(div().text_color(t.border).child("│")),
      )
      .child(segment("all", all))
      .when(Boolean(name), (el) =>
        el.child(
          div()
            .ml(4)
            .px(5)
            .rounded(4)
            .border_1()
            .border_color(t.border)
            .text_size(10.5)
            .text_color(t.dim)
            .child("^T"),
        ),
      );
  }

  // The search box's place while the branch field is open: the issue's key
  // when it's an issue's, the branch, what a new one starts from, and a
  // spinner while its name is proposed or its worktree is being made.
  branchBox(t, field) {
    const busy = (text) => (el) =>
      el
        .child(svg("mods/workspace-chrome/spinner.svg").size(13).text_color(t.dim).spin(900))
        .child(div().flex_none().text_size(12).text_color(t.dim).child(text));
    return h_flex()
      .h(36)
      .flex_none()
      .px(10)
      .gap(8)
      .items_center()
      .rounded(8)
      .border_1()
      .border_color(t.accent)
      .bg(t.background)
      .child(svg("mods/workspace-chrome/git-branch.svg").size(15).text_color(t.dim))
      .when(Boolean(field.issue), (el) =>
        el.child(div().flex_none().text_size(12).text_color(t.dim).child(field.issue.key)),
      )
      .child(Input.new(this.branchInput).flex_1().h_full().text_size(13).text_color(t.foreground))
      .child(
        div()
          .flex_none()
          .text_size(12)
          .text_color(field.base ? t.accent : t.dim)
          .child(`from ${field.base ?? defaultName(field)}`),
      )
      .when(Boolean(field.generating), busy("proposing…"))
      .when(field.making, busy("making…"));
  }

  // The search box's place while the name field is open: the name, and a
  // spinner while it's proposed.
  nameBox(t, naming) {
    return h_flex()
      .h(36)
      .flex_none()
      .px(10)
      .gap(8)
      .items_center()
      .rounded(8)
      .border_1()
      .border_color(t.accent)
      .bg(t.background)
      .child(svg("mods/workspace-chrome/square-pen.svg").size(15).text_color(t.dim))
      .child(Input.new(this.nameInput).flex_1().h_full().text_size(13).text_color(t.foreground))
      .when(naming.generating, (el) =>
        el
          .child(svg("mods/workspace-chrome/spinner.svg").size(13).text_color(t.dim).spin(900))
          .child(div().flex_none().text_size(12).text_color(t.dim).child("proposing…")),
      );
  }

  // The search box's place while the removal field is open: the question,
  // then a spinner while the warnings are read, then the warnings, worst
  // first, then a spinner and `removing…` while git removes the worktree.
  removalBox(t, removal) {
    const { worktree, warnings, removing } = removal;
    const spinner = () =>
      svg("mods/workspace-chrome/spinner.svg").size(13).flex_none().text_color(t.dim).spin(900);
    return h_flex()
      .h(36)
      .flex_none()
      .px(10)
      .gap(8)
      .items_center()
      .rounded(8)
      .border_1()
      .border_color(t.ansi1)
      .bg(t.background)
      .child(svg("mods/workspace-chrome/x.svg").size(15).flex_none().text_color(t.ansi1))
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_color(t.foreground)
          .child(removalQuestion(worktree.folder)),
      )
      .when(!warnings, (el) => el.child(spinner()))
      .when(removing, (el) =>
        el
          .child(spinner())
          .child(div().flex_none().text_size(12).text_color(t.dim).child("removing…")),
      )
      .when(Boolean(warnings) && !removing, (el) =>
        el.child(
          h_flex()
            .flex_none()
            .gap(8)
            .text_size(12)
            .children(
              warnings.map((w) => div().text_color(WARNING_COLOR[w.level](t)).child(w.text)),
            ),
        ),
      );
  }

  // The search box's place while the close field is open: the question,
  // then that the checkout stays.
  closeBox(t, closing) {
    return h_flex()
      .h(36)
      .flex_none()
      .px(10)
      .gap(8)
      .items_center()
      .rounded(8)
      .border_1()
      .border_color(t.ansi1)
      .bg(t.background)
      .child(svg("mods/workspace-chrome/x.svg").size(15).flex_none().text_color(t.ansi1))
      .child(
        div().flex_1().min_w(0).truncate().text_color(t.foreground).child(`Close ${closing.name}?`),
      )
      .child(div().flex_none().text_size(12).text_color(t.dim).child("checkout kept"));
  }

  // The Spaces, Agents, Issues and Pull requests chips with their counts,
  // each tab's own scope, of the selected space, the shown one highlighted.
  tabBar(t, inputs) {
    const chip = (tab, label) =>
      div()
        .id(`tab-${tab}`)
        .flex_none()
        .px(8)
        .py(2)
        .rounded(6)
        .when(this.state.tab === tab, (el) => el.bg(t.selected).text_color(t.foreground))
        .when(this.state.tab !== tab, (el) => el.text_color(t.dim))
        .child(label);
    return h_flex()
      .flex_none()
      .px(10)
      .gap(8)
      .items_center()
      .text_size(12)
      .child(chip("spaces", `Spaces ${inputs.spaces.length}`))
      .child(chip("agents", `Agents ${agentCount(inputs)}`))
      .child(chip("issues", `Issues ${issueCount(inputs, this.issuesScope(inputs))}`))
      .child(chip("pulls", `Pull requests ${pullCount(inputs, this.pullsScope(inputs))}`));
  }

  // The Spaces tab's list, scrolled to keep the selected row in view.
  spaceList(t, list, sel, v) {
    const entries = list.map((item) => ({ item }));
    keepInView(this.spacesList, entries, sel);
    return v_flex()
      .flex_1()
      .min_h(0)
      .relative()
      .child(
        v_virtual_list(
          "switcher-list",
          list.length,
          list.map(() => SPACE_ROW + SLOT_GAP),
          (index) => list[index].key,
          (range) => list.slice(range.start, range.end).map((r) => this.row(t, r, r === sel, v)),
        )
          .size_full()
          .track_scroll(this.spacesList.scroll),
      )
      .child(Scrollbar.vertical("switcher-list").absolute().inset_0());
  }

  // The Agents tab's list: each group's heading, then its agents
  // (agent-rows.js headed()), scrolled to keep the selected agent in view.
  agentList(t, list, sel) {
    if (!list.length)
      return div()
        .px(10)
        .py(6)
        .text_color(t.dim)
        .child(this.state.query ? "No agent matches." : "No agent running.");
    const entries = headed(list).map((e, index) =>
      e.item ? this.agentEntry(t, e.item, e.item === sel) : this.headingEntry(t, e.heading, index),
    );
    return this.headedList("switcher-agents", this, entries, sel);
  }

  // The Issues tab's list: each status group's heading, then its issues
  // (agent-rows.js headed()), each drawn like a row of the Spaces tab; a
  // click on one does what enter does. Empty,
  // it says why, or nothing while its issues are still to come: the footer
  // then says `refreshing…`.
  issueList(t, list, sel, v, inputs, scope) {
    if (!list.length) {
      const line = issuesEmpty(inputs, scope, this.state.query);
      return div()
        .px(10)
        .py(6)
        .text_color(t.dim)
        .child(line ?? "");
    }
    const entries = headed(list).map((e, index) =>
      e.item
        ? {
            key: e.item.key,
            item: e.item,
            size: SPACE_ROW + SLOT_GAP,
            draw: () => this.row(t, e.item, e.item === sel, v),
          }
        : this.headingEntry(t, e.heading, index),
    );
    const click = (key, cx) => {
      if (list.some((r) => r.key === key)) this.press({ type: "click", key }, cx);
    };
    return this.headedList("switcher-issues", this.issuesList, entries, sel, click);
  }

  // The Pull requests tab's list: each PR group's heading, then its pull
  // requests (agent-rows.js headed()), each drawn like a row of the Spaces
  // tab; a click selects one. Empty, it says why, or `refreshing…` while
  // its pull requests are still to come.
  pullList(t, list, sel, v, inputs, scope) {
    if (!list.length)
      return div()
        .px(10)
        .py(6)
        .text_color(t.dim)
        .child(pullsEmpty(inputs, scope, this.state.query) ?? "refreshing…");
    const entries = headed(list).map((e, index) =>
      e.item
        ? {
            key: e.item.key,
            item: e.item,
            size: SPACE_ROW + SLOT_GAP,
            draw: () => this.row(t, e.item, e.item === sel, v),
          }
        : this.headingEntry(t, e.heading, index),
    );
    const click = (key, cx) => {
      if (list.some((r) => r.key === key)) this.press({ type: "click", key }, cx);
    };
    return this.headedList("switcher-pulls", this.pullsList, entries, sel, click);
  }

  // A list of rows under their group headings, scrolled to keep the selected
  // row in view. `place`: the list's { scroll, followed } (popup.js keepInView);
  // `click(key, cx)`, what a click on an entry does, if anything.
  headedList(id, place, entries, sel, click = null) {
    keepInView(place, entries, sel);
    return v_flex()
      .flex_1()
      .min_h(0)
      .relative()
      .child(
        v_virtual_list(
          id,
          entries.length,
          entries.map((e) => e.size),
          (index) => entries[index].key,
          (range) => entries.slice(range.start, range.end).map((e) => e.draw()),
        )
          .size_full()
          .track_scroll(place.scroll)
          .when(Boolean(click), (el) => el.on_item_click(click)),
      )
      .child(Scrollbar.vertical(id).absolute().inset_0());
  }

  // By space, each space's agents go one line each under its heading; by
  // priority an agent gets two lines, its sub-agents one each under it.
  agentEntry(t, item, on) {
    const bySpace = Boolean(item.group?.space);
    const line = bySpace || item.depth > 0;
    return {
      key: item.key,
      item,
      size: (line ? AGENT_LINE : AGENT_ROW) + SLOT_GAP,
      draw: () =>
        line ? this.agentLine(t, item, on, bySpace ? 38 : 10) : this.agentRow(t, item, on),
    };
  }

  headingEntry(t, heading, index) {
    const bySpace = Boolean(heading.space);
    return {
      key: `group-${index}`,
      size: bySpace ? spaceHeadingHeight(index) : headingHeight(index),
      draw: () =>
        bySpace ? this.spaceHeading(t, heading, index) : this.groupHeading(t, heading, index),
    };
  }

  // A group's name in its status colour, an issue status's in its tone, and
  // its count, then a rule.
  groupHeading(t, group, index) {
    return h_flex()
      .id(`group-${index}`)
      .h(headingHeight(index))
      .w_full()
      .flex_none()
      .px(10)
      .pt(index ? 10 : 2)
      .pb(2)
      .gap(8)
      .items_center()
      .text_size(11)
      .font_semibold()
      .child(
        div()
          .flex_none()
          .text_color(group.tone ? toneColor(t, group.tone) : (t[group.status] ?? t.dim))
          .child(group.label.toUpperCase()),
      )
      .child(div().flex_none().text_color(t.dim).child(String(group.count)))
      .child(div().flex_1().h(1).bg(t.border));
  }

  // By space: the space's badge, its title over the dimmed space name, issue
  // key and branch, and its agents' count; the issue's status and the PR on
  // the right.
  spaceHeading(t, group, index) {
    const facts = [group.name, group.issue?.key, group.branch].filter(Boolean).join(" · ");
    return h_flex()
      .id(`group-${index}`)
      .h(spaceHeadingHeight(index))
      .w_full()
      .flex_none()
      .px(10)
      .pt(index ? 8 : 0)
      .gap(8)
      .items_center()
      .child(badge(t, group.badge, 20))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(div().min_w(0).truncate().font_semibold().child(group.label))
              .child(div().flex_none().text_size(11).text_color(t.dim).child(String(group.count))),
          )
          .when(Boolean(facts), (el) =>
            el.child(div().text_size(11.5).text_color(t.dim).truncate().child(facts)),
          ),
      )
      .when(Boolean(group.issue?.status), (el) => el.child(statusPill(t, group.issue)))
      .when(Boolean(group.pr), (el) => el.child(prIcons(t, group.pr)));
  }

  // One line, under its space's heading by space or under its parent's two
  // lines by priority (`inset`): status, program icon and the agent's detail,
  // a dimmed `on <machine>` for a remote one, its sub-agent count and status
  // time on the right. A sub-agent goes further in the deeper it is,
  // `no pane · peek` when Enter peeks it.
  agentLine(t, r, on, inset) {
    return h_flex()
      .id(r.key)
      .h(AGENT_LINE)
      .w_full()
      .flex_none()
      .pl(inset + 18 * r.depth)
      .pr(10)
      .gap(8)
      .items_center()
      .rounded(7)
      .when(on, (el) => el.bg(t.selected))
      .when(r.depth > 0, (el) => el.child(dimFact(t, "└")))
      .child(glyph(t, r.status))
      .child(programIcon(t, r.program, 13))
      .child(div().flex_1().min_w(0).truncate().child(r.detail))
      .when(!r.depth && Boolean(r.machine), (el) => el.child(dimFact(t, `on ${r.machine}`)))
      .when(r.pane === false, (el) => el.child(dimFact(t, "no pane · peek")))
      .when(Boolean(r.subagents), (el) => el.child(dimFact(t, subagentCount(r.subagents))))
      .when(r.statusFor != null, (el) => el.child(dimFact(t, statusAge(r.statusFor))));
  }

  // Two lines: status, the space's badge, program icon and the agent's
  // detail, then the dimmed space, issue key and branch; the issue's
  // status, the PR and the status time on the right. A sub-agent shows here
  // while searching, `no pane · peek` when Enter peeks it.
  agentRow(t, r, on) {
    const facts = [r.spaceName, r.issue?.key, r.branch, r.machine && `on ${r.machine}`]
      .filter(Boolean)
      .join(" · ");
    return h_flex()
      .id(r.key)
      .h(AGENT_ROW)
      .w_full()
      .flex_none()
      .px(10)
      .gap(10)
      .items_center()
      .rounded(7)
      .when(on, (el) => el.bg(t.selected))
      .child(glyph(t, r.status))
      .child(badge(t, r.badge, 22))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(programIcon(t, r.program, 13))
              .child(div().flex_1().min_w(0).truncate().child(r.detail)),
          )
          .when(Boolean(facts), (el) =>
            el.child(div().text_size(11.5).text_color(t.dim).truncate().child(facts)),
          ),
      )
      .when(r.pane === false, (el) => el.child(dimFact(t, "no pane · peek")))
      .when(Boolean(r.subagents), (el) => el.child(dimFact(t, subagentCount(r.subagents))))
      .when(Boolean(r.issue?.status), (el) => el.child(statusPill(t, r.issue)))
      .when(Boolean(r.pr), (el) => el.child(prIcons(t, r.pr, 12, morePrs(r))))
      .when(r.statusFor != null, (el) => el.child(dimFact(t, statusAge(r.statusFor))));
  }

  // Two lines: agent status, badge, title, then dimmed branch and machine.
  row(t, r, on, v) {
    // Worktree spaces, issue rows and worktrees with no space sit under their
    // project's first root space in the expanded view, and an issue's
    // worktrees under its issue row.
    const under = r.role === "worktree" || r.kind === "issue" || r.kind === "worktree";
    const indent = (v.level === "expanded" && under ? 20 : 0) + (r.issueRow || r.parent ? 20 : 0);
    const line = h_flex()
      .id(r.key)
      .h(SPACE_ROW)
      .w_full()
      .flex_none()
      .pr(10)
      .pl(10)
      .gap(10)
      .items_center()
      .rounded(7)
      .when(on, (el) => el.bg(t.selected));
    const sub = (text) => div().text_size(11.5).text_color(t.dim).truncate().child(text);
    const dim = (text) => div().flex_none().text_size(12).text_color(t.dim).child(text);
    if (r.kind === "issue" && r.logo) {
      // An issue's row on the Issues tab: its status icon where a space has
      // its agent status, its tracker's logo for a badge, then its key and
      // epic, and its project in the every-project scope; on the right its
      // worktree space's badge, when it has one.
      return line
        .child(statusIcon(t, r.icon, r.tone, 12))
        .child(logoBadge(t, r.logo, 22))
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .child(div().truncate().child(r.title))
            .child(
              sub(
                [r.issue.key, r.epic, r.everyProject && r.projectName].filter(Boolean).join(" · "),
              ),
            ),
        )
        .when(Boolean(r.worktree), (el) => el.child(badge(t, r.worktree.badge, 16)));
    }
    if (r.kind === "pull") {
      // A pull request's row on the Pull requests tab: its state where a
      // space has its agent status, GitHub's logo for a badge, then
      // `#number · author`, its repository in the every-repository scope,
      // and draft and fork; on the right its worktree space, when it has
      // one, its lines added and removed, and how long ago it was updated.
      const p = r.pull;
      const facts = [
        `#${p.number}`,
        p.author,
        r.everyRepo && p.repo?.split("/").pop(),
        p.draft && "draft",
        p.fork && "fork",
      ]
        .filter(Boolean)
        .join(" · ");
      return line
        .child(mark(t, PR_STATE[r.pr.state], 12))
        .child(logoBadge(t, "GitHub", 22))
        .child(v_flex().flex_1().min_w(0).child(div().truncate().child(r.title)).child(sub(facts)))
        .when(Boolean(r.worktree), (el) =>
          el.child(
            h_flex()
              .flex_none()
              .max_w(180)
              .gap(6)
              .items_center()
              .child(badge(t, r.worktree.badge, 16))
              .child(
                div().min_w(0).truncate().text_size(12).text_color(t.dim).child(r.worktree.name),
              ),
          ),
        )
        .child(
          h_flex()
            .flex_none()
            .gap(4)
            .text_size(11.5)
            .child(div().text_color(t.ansi2).child(`+${p.additions}`))
            .child(div().text_color(t.ansi1).child(`−${p.deletions}`)),
        )
        .child(dim(ageOf(Date.now() - p.updated)));
    }
    if (r.kind === "issue") {
      // Its worktrees, how many of them have a space open, and their PRs.
      const counts = [
        plural(r.spaces.length + r.withoutSpace.length, "worktree"),
        `${r.spaces.length} open`,
        plural(r.prs, "PR"),
      ].join(" · ");
      return line
        .child(glyph(t, r.status))
        .when(indent > 0, (el) => el.child(div().w(indent).flex_none()))
        .child(div().w(22).flex_none().text_size(15).text_color(t.dim).child("◇"))
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .child(div().font_semibold().truncate().child(r.title))
            .child(sub(`${r.issue.key} · ${counts}`)),
        )
        .when(Boolean(r.issue.status), (el) => el.child(statusPill(t, r.issue)));
    }
    if (r.kind === "worktree") {
      // A worktree with no space: dimmed, the branch glyph for a badge, then
      // its issue key, branch and machine; on the right its issue's status,
      // its PR, and how long ago its last commit was. Under an issue row, the
      // issue row already carries the key and the status.
      const facts = [
        !r.issueRow && r.issue?.key,
        r.branch ?? "detached",
        r.machine && `on ${r.machine}`,
      ]
        .filter(Boolean)
        .join(" · ");
      return line
        .child(glyph(t, null))
        .when(indent > 0, (el) => el.child(div().w(indent).flex_none()))
        .child(worktreeGlyph(t, 22))
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .child(div().truncate().text_color(t.muted).child(r.title))
            .child(sub(facts)),
        )
        .when(Boolean(r.issue?.status) && !r.issueRow, (el) => el.child(statusPill(t, r.issue)))
        .when(Boolean(r.stack), (el) => el.child(stackChip(t, r.stack)))
        .when(Boolean(r.pr), (el) => el.child(prIcons(t, r.pr, 12, morePrs(r))))
        .when(Boolean(r.age), (el) => el.child(dim(r.age)));
    }
    const subtitle = spaceLine(r, home());
    const tag = { orphan: "orphan worktree", root: "root" }[r.role] ?? "";
    return (
      line
        .child(glyph(t, r.status))
        .when(indent > 0, (el) => el.child(div().w(indent).flex_none()))
        .child(badge(t, r.badge, 22))
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .child(
              div()
                .truncate()
                .when(r.stale, (d) => d.text_color(t.muted))
                .when(r.role === "root" || r.role === "standalone", (d) => d.font_semibold())
                .child(r.title ?? r.name),
            )
            .when(Boolean(subtitle), (el) => el.child(sub(subtitle))),
        )
        .when(r.stale, (el) => el.child(dim("stale").line_through()))
        .when(r.running?.length > 0, (el) => el.child(runningIcons(t, r.key, r.running)))
        // Under an issue row, the issue row already carries the status.
        .when(Boolean(r.issue?.status) && !r.issueRow, (el) => el.child(statusPill(t, r.issue)))
        .when(Boolean(r.stack), (el) => el.child(stackChip(t, r.stack)))
        .when(Boolean(r.pr), (el) => el.child(prIcons(t, r.pr, 12, morePrs(r))))
        .when(r.agents > 0, (el) => el.child(agentTally(t, r.agents)))
        .child(dim(tag))
    );
  }

  // One line per message, coloured by level, above the key hints.
  footer(t, v, sel, inputs, shown, tabScope) {
    const { query, field, removal, closing, creating, naming } = this.state;
    // The project scope shown, for ^T to name the other; null where ctrl-t
    // switches none.
    const scoped = v.level === "issues" || v.level === "pulls";
    const scope = scoped && tabScope.switchable ? (tabScope.all ? "all" : "project") : null;
    const outcomes = { ...this.refresher.outcomes(), goto: this.lastGoto ?? undefined };
    const lines = messages(outcomes, this.refreshState(), Date.now());
    const failed = fieldFailure(this.state);
    if (failed) lines.push(failed);
    // A pull request's worktree in the making.
    if (creating) lines.push({ level: "info", text: `making ${creating.branch}…` });
    // A failed open shows on the row it was clicked on only.
    if (this.openFailure && this.openFailure.key === sel?.key)
      lines.unshift({ level: "error", text: `not opened: ${this.openFailure.failure}` });
    // A page that didn't open: a space action's, or an issue's.
    if (this.pageFailure)
      lines.unshift({ level: "error", text: `open failed: ${this.pageFailure}` });
    // Why ctrl-o opened nothing on an issue.
    if (this.notice) lines.unshift(this.notice);
    // Why the branch field's proposal is the fallback.
    if (field?.note) lines.push({ level: "warning", text: field.note });
    // Why the name field kept the current name.
    if (naming?.note) lines.push({ level: "warning", text: `Current name kept: ${naming.note}` });
    // How the Issues tab's key lookup stands.
    if (v.level === "issues" && !field && !shown)
      lines.push(...lookupMessages(this.lookupFor(inputs, query), this.lookups));
    return v_flex()
      .flex_none()
      .px(14)
      .py(8)
      .gap(4)
      .border_t_1()
      .border_color(t.border)
      .text_size(11.5)
      .text_color(t.dim)
      .children(lines.map((m) => footerLine(t, m)))
      .child(
        h_flex()
          .gap(12)
          .items_center()
          .children(
            keyHints(v, query, {
              row: sel,
              field,
              removal,
              closing,
              creating,
              naming,
              sort: inputs.sort,
              list: shown?.view ?? null,
              scope,
            }).map((h) => keycap(t, h)),
          ),
      );
  }
}

// Forgets the project's checkouts that are gone; git's first line when that
// fails, else null.
async function prune({ primary, machine }) {
  try {
    const r = await exec("git", ["worktree", "prune"], { cwd: primary, on: machine });
    return r.code === 0 ? null : gitFailure(r);
  } catch (e) {
    return String(e?.message ?? e);
  }
}
