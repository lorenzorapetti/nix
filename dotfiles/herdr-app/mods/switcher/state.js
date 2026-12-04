// Switcher state: what a key does. Pure.
//
//   handle(state, key, rows, { sort, actions, place, scopes, lookup }) -> { state, effect }
//   rescope(state, key, row, spaceOf)
//                            -> `state`, on the space of the row a move or a
//                               query selected on the Spaces or Agents tab
//   selects(state, key)      -> whether rescope() can move the scope
//   view(state)              -> the shown list: the view to pass to rows(),
//                               { level: "agents" } for agent-rows.js agentRows(),
//                               { level: "issues" } for issue-rows.js issueRows(), or
//                               { level: "pulls" } for pull-rows.js pullRows()
//   underneath(state, place) -> the state the rows are built from: `state`,
//                               or the one under the actions list
//   listOf(state)            -> the actions list (actions-list.js), or null
//
// Four tabs, state.tab: "spaces", "agents" (the Agents tab, view level
// "agents"), "issues" (the Issues tab, view level "issues") and "pulls" (the
// Pull requests tab, view level "pulls"); tab and shift-tab move through
// them and wrap, the query stays. `rows` is always the shown tab's. Each tab
// has its own selection, state.selected { spaces, agents, issues, pulls }: a
// row key, so it stays on the same row when the rows
// change, and falls back to the first row when that row is gone. The
// expanded view and the worktree list are the Spaces tab's.
//
// state.scope is the project scope the Issues and Pull requests tabs share:
// "project", the selected space's project's assigned issues and its
// repository's pull requests, or "all", every project's issues and every
// repository's pull requests. It goes back to the one the switcher opens
// with, "project" unless told otherwise (initialState), on every open, and
// stays across tab switches. ctrl-t on either tab switches it, when
// handle()'s `scopes` says the shown tab can narrow (a project to scope to,
// one on GitHub for the Pull requests tab), keeping the selection on its
// row when the other scope lists it too; elsewhere, and where the tab can't
// narrow, it does nothing (the tab then shows "all", whatever state.scope
// says). The Pull requests tab never fetches: tabbing onto it and ctrl-t on
// it change only what it reads from the cache.
//
// state.scoped is the id of the space that project scope is of: the one
// initialState is given (the focused space), then the last one selected on
// the Spaces or Agents tab. handle() leaves it; rescope() sets it after a
// move or a query with text on either tab, to the space of the row it
// selects as `spaceOf(row)` gives it, keeping it where that's null. Esc,
// ctrl-o, a tab switch and every other key never change it.
//
// Key lookup: handle()'s `lookup(query, scope, space)` gives the lookup a
// query asks for in the scope state.scope names, of the space state.scoped
// (issue-rows.js lookupSets), or null when it isn't a key. On the Issues
// tab, a new query, tabbing onto it and ctrl-t ask for the lookup of a key
// the query names, { type: "lookup", sets, key }, when it calls any set;
// tabbing onto it and ctrl-t carry it on their load-issues effect as
// `lookup`.
// Effects: { type: "go", space }, { type: "go-agent", terminal, space }
// (enter on an agent row: focus it, record its space), { type: "peek",
// terminal, space } (enter on a sub-agent without a pane: peek it, record its
// parent's space), { type: "set-sort", sort } (ctrl-e on the Agents tab: the
// other of the sidebar's agents sorts (agents-sort.js); handle()'s
// `sort` is the current one, not switcher state), { type: "close" }, { type: "refresh" }
// (forced, ctrl-r), { type: "load-issues" } (tab or shift-tab onto the Issues
// tab, or ctrl-t on it: the tab shows another scope, read from the cache), { type: "open-page", url } (enter in the actions list,
// below, or ctrl-o on an Issues tab row: its issue's page), { type: "notice", text } (a
// footer line until the next key: ctrl-o on an issue with no page),
// { type: "propose", issue, project } (the branch field opened on an issue:
// propose its branch name, branch.js), { type: "remove-stale", space, project } (ctrl-x on
// a stale one: close it, then prune the project's worktrees), { type:
// "close-space", space } (enter in the close field, below: close the root
// space, its checkout stays), { type: "make",
// project, branch, base, issue } (enter in the branch field; issue: the
// field's { key, title }, null on the Spaces tab), { type: "open", folder,
// machine } (a space on a checkout just made, enter on a worktree with no
// space, or enter on an issue row with no space open: its first worktree,
// the first of its `withoutSpace`; on the Issues tab, its row's `target`), { type: "read-warnings", worktree } and { type: "remove-worktree",
// worktree } (the removal field's, below), { type: "none" }. Opening a
// worktree list, going back up and opening the branch field on the Spaces
// tab only change the state.
//
// On the Pull requests tab, enter, or a click on a row, does what the row's
// `target` says (pull-rows.js): "goto" gives { type: "go", space }, "open"
// { type: "open", folder, machine }, "browser" { type: "open-page", url },
// and "create" { type: "create", project, branch, pr, nested? }: make the worktree on the
// PR's branch (pr: { title }, its new space's name is proposed from) in `project` ({ key, label, primary, machine, repo }), no
// branch field, and open a space on it. state.creating is { key, branch }
// while git makes it, null otherwise: every key does nothing then, ctrl-c
// included, until { type: "created", folder, machine } gives { type: "open",
// folder, machine } or { type: "create-failed", error } keeps git's line in
// state.failure for the footer until the next key. ctrl-o gives { type:
// "open-page", url }, the PR's page, on every row.
//
// Keys: "escape", "up"/"ctrl-p", "down"/"ctrl-n", "enter", "ctrl-e" (the
// expanded view), "ctrl-r", "ctrl-x", "ctrl-b", "ctrl-o" (the actions list),
// "ctrl-c" (closes from anywhere, except while git makes or removes a worktree,
// from the branch field or the Pull requests tab),
// "ctrl-t" (the Issues and Pull requests tabs' other project scope),
// "tab"/"shift-tab" (the other tab), { type: "query", text } when the search
// box's text changes, { type: "click", key } on an item of the actions list
// or a row of the Issues or Pull requests tab, and { type: "refreshing", running } when a refresh is seen to run or to have ended.
// The branch field's: { type: "branch", text } when its text changes, "tab"
// (stack on the selected space's branch, or back to origin's default),
// { type: "proposal", key, branch, note } when the branch name proposed for
// the issue `key` comes,
// { type: "made", folder, machine, space } when the worktree is made (space:
// the one already open on it, or null), { type: "make-failed", error }.
//
// state.actions is the actions list (actions-list.js), null on the rows:
// { target, level, selected, query, focused }. ctrl-o opens it on a row with
// an actionsTarget (actions.js), on both tabs: target is { row, space, name },
// the row's key and what it lists the space actions of. While it shows,
// state.query is the list's own query and `query` the one typed before
// ctrl-o, which the rows underneath are still built from, so the selected
// row doesn't move; handle()'s `actions` are the space actions it lists.
// tab, shift-tab, ctrl-e, ctrl-x, ctrl-b and ctrl-o do nothing, ctrl-r
// refreshes, and the rest is the list's: { type: "open-page", url } opens a
// page, and esc, once the query is cleared and the checks left, goes back to
// the rows with their query. initialState()'s `actions`, a space id, opens
// the switcher on that space's list (ctrl-a o): `focused`, target.row null.
// Its row is then wherever handle()'s `place` says (rows.js placeOf), read
// again on every key since the git facts may land after the open, and esc
// goes back to the rows on it.
//
// state.naming is the name field, null unless enter on the list's "Rename
// space" opened it: { space, text, generating, note }. It opens on the
// space's current name, generating, and returns { type: "propose-name",
// space }; { type: "name-proposal", space, name, note } fills it with the
// proposed name once, while it generates, a null name keeping the text and
// `note` saying why for the footer. { type: "name", text } is its text
// changing, which ends `generating`, so a late proposal leaves the name
// typed. Enter, once the proposal is in, returns { type: "rename", space,
// name }, the text trimmed, empty giving the space Herdr's name back, and
// goes back to the rows; esc goes back to the actions list. The rows' and
// the list's keys do nothing in it.
//
// state.field is the branch field, null while searching: { text, project,
// making, base, stackOn, defaultBase, issue, generating, note }, project the
// key of the one its worktree goes in; base, the local branch a new branch
// stacks on, null for origin's default branch; stackOn and defaultBase, the
// selected row's. ctrl-b opens it on the Spaces tab, issue null, on the
// query. On the Issues tab, enter on an issue with no worktree and ctrl-b on
// any issue open it on the row's `issue`, its project the row's
// (issue-rows.js worktreeProject), `generating` until the proposal for it
// comes and fills its text, `note` saying why that proposal is the
// fallback; with no space to stack on, tab does nothing and the branch
// starts from origin's default. Typing in it ends `generating`, so a late
// proposal leaves the name typed. Enter does nothing while it generates, and
// on a name git refuses (branch.js refusal) it says why in state.failure.
// Esc goes back to the list on the same row. state.failure is
// the last make's error, for the footer, until the field's text changes, or
// the last removal's while the removal field stays open.
//
// state.removal is the removal field, null unless ctrl-x opened it on a
// worktree, with a space or without: { worktree, warnings, removing }.
// worktree is the row's { key, project, folder, machine, branch, space },
// branch null when detached, space the one open on it, null for none, closed
// before git removes the folder; warnings, what removing would lose (remove-worktree.js
// removalWarnings), null while being read. ctrl-x returns { type:
// "read-warnings", worktree } and { type: "warnings", worktree, warnings }
// fills them, `worktree` the row key they were read for. Esc keeps the
// worktree; enter, once the warnings are in, sets `removing` and returns
// { type: "remove-worktree", worktree }; every other key does nothing, and
// none does while removing. { type: "removed" } then closes the field;
// { type: "remove-failed", error } keeps it for another enter, with git's
// line in state.failure for the footer until enter or esc.
//
// state.closing is the close field, null unless ctrl-x opened it on a root
// space: { space, name }. It asks in the search box's place, as the removal
// field does. Esc keeps the space; enter closes the field and returns
// { type: "close-space", space }; every other key does nothing.

import { actionsTarget } from "./actions.js";
import { initialList, listKey } from "./actions-list.js";
import { BY_PRIORITY, otherSort } from "./agents-sort.js";
import { refusal } from "./branch.js";

const NONE = { type: "none" };

// The switcher's tabs, in the order tab moves through them.
const TABS = ["spaces", "agents", "issues", "pulls"];
const SCOPES = ["project", "all"];
// The tabs the project scope narrows.
const SCOPED = ["issues", "pulls"];
// The tabs whose selection sets the space they scope to.
const SPACE_TABS = ["spaces", "agents"];
// The keys that move the selection.
const MOVES = ["up", "ctrl-p", "down", "ctrl-n"];
const NO_SELECTION = { spaces: null, agents: null, issues: null, pulls: null };

// The keys of the rows that do nothing while the actions list shows.
const LOCKED = ["tab", "shift-tab", "ctrl-e", "ctrl-x", "ctrl-b", "ctrl-o", "ctrl-t"];

/** The given tab, else Spaces, with the expanded view off and the query
 *  empty every time the switcher opens. `actions`: the id of the space whose
 *  actions list it opens on, on the Spaces tab. `scope`: the Issues and Pull
 *  requests tabs' project scope, "project" or "all", else "project".
 *  `home`: the id of the space it was opened from, whose project's worktree
 *  list the Spaces tab opens on (settle). `scoped`: the id of the space the
 *  Issues and Pull requests tabs scope to until another is selected. */
export function initialState(
  tab = "spaces",
  { actions = null, scope = "project", home = null, scoped = null } = {},
) {
  if (actions) {
    const target = { row: null, space: actions, name: null };
    const list = { target, ...initialList(), focused: true };
    return { ...initialState("spaces", { scoped }), actions: list };
  }
  const shown = TABS.includes(tab) ? tab : "spaces";
  return {
    tab: shown,
    actions: null,
    home: shown === "spaces" ? home : null,
    homed: false,
    selected: NO_SELECTION,
    scope: SCOPES.includes(scope) ? scope : "project",
    scoped,
    project: null,
    expanded: false,
    query: "",
    refreshing: false,
    field: null,
    removal: null,
    closing: null,
    creating: null,
    naming: null,
    failure: null,
  };
}

export function view(state) {
  if (state.tab === "agents") return { level: "agents" };
  if (state.tab === "issues") return { level: "issues" };
  if (state.tab === "pulls") return { level: "pulls" };
  // A query on the worktree list the switcher opened on searches every
  // project, as the root list does: clearing it gives the list back.
  if (state.project && !(state.homed && state.query))
    return { level: "worktrees", project: state.project };
  return state.expanded ? { level: "expanded" } : { level: "root" };
}

/** The switcher opened from a space, on the Spaces tab: `state.home`, that
 *  space's id, waits for its git facts, which a first open's refresh brings.
 *  `home` (rows.js homeOf) is where it opens, null while they aren't in.
 *  Once it's known, the Spaces tab shows that list, `homed`, on its row.
 *  The first key settles it either way: a list doesn't move under a key. */
export function settle(state, home) {
  if (!state.home || !home) return state;
  return {
    ...state,
    home: null,
    project: home.project,
    homed: Boolean(home.project),
    selected: { ...state.selected, spaces: home.selected },
  };
}

/** The state the rows are built from, and the selected row read from: the
 *  state itself, or under the actions list, the rows as they were, with
 *  their own query. The list ctrl-a o opened sits over the focused space's
 *  row, at `place` (rows.js placeOf). */
export function underneath(state, place = null) {
  const list = state.actions;
  if (!list) return state;
  const base = { ...state, actions: null, query: list.query };
  if (!list.focused || !place) return base;
  return {
    ...base,
    tab: "spaces",
    project: place.project,
    homed: false,
    expanded: false,
    selected: { ...base.selected, spaces: place.selected },
  };
}

/** The actions list as actions-list.js takes it, with the query the search
 *  box shows; null on the rows. */
export function listOf(state) {
  const list = state.actions;
  return list && { level: list.level, selected: list.selected, query: state.query };
}

/** Whether ctrl-c closes the switcher: from anywhere, whatever esc would
 *  do first, except while git makes or removes a worktree, since a closed
 *  switcher's tasks stop. */
export const closes = (state) =>
  !state.field?.making && !state.removal?.removing && !state.creating;

/** The shown tab's selected row: `rows` are that tab's. */
export function selectedRow(state, rows) {
  return rows.find((r) => r.key === state.selected[state.tab]) ?? rows[0] ?? null;
}

/** Whether `key`, which gave `state`, can select a row that moves the
 *  scope: a move, or a query with text, on the Spaces or Agents tab. */
export const selects = (state, key) =>
  SPACE_TABS.includes(state.tab) &&
  (MOVES.includes(key) || (key?.type === "query" && key.text !== ""));

/** `state`, the state `key` gave, with state.scoped on `spaceOf(row)`
 *  when the key selected `row` (selects). Kept where spaceOf gives null,
 *  and on any other key. */
export function rescope(state, key, row, spaceOf) {
  if (!selects(state, key)) return state;
  return { ...state, scoped: spaceOf(row) ?? state.scoped };
}

// The shown tab's selection on the row `key`, null for its first row.
const select = (state, key) => ({ ...state, selected: { ...state.selected, [state.tab]: key } });

// The shown tab's selection on the row it shows, its first row while unset,
// so a reorder while it's out of sight (the other tab, the other agents
// sort) can't put another row under it.
const pin = (state, rows) => select(state, selectedRow(state, rows)?.key ?? null);

export function handle(
  state,
  key,
  rows,
  {
    sort = BY_PRIORITY,
    actions = [],
    place = null,
    home = null,
    scopes = false,
    lookup = () => null,
  } = {},
) {
  // The lookup a key query asks for on the Issues tab, or null.
  const lookUp = (s) => {
    if (s.tab !== "issues") return null;
    const found = lookup(s.query, s.scope, s.scoped);
    return found?.sets.length ? { type: "lookup", sets: found.sets, key: found.key } : null;
  };
  // A load-issues effect, with the lookup the query asks for in `s`.
  const load = (s) => {
    const l = lookUp(s);
    return l ? { type: "load-issues", lookup: l } : { type: "load-issues" };
  };
  if (key?.type === "refreshing")
    return { state: { ...state, refreshing: key.running }, effect: NONE };
  if (state.home)
    return handle({ ...settle(state, home), home: null }, key, rows, {
      sort,
      actions,
      place,
      scopes,
      lookup,
    });
  if (key === "ctrl-c") return { state, effect: closes(state) ? { type: "close" } : NONE };
  if (state.naming) return namingKey(state, key, place);
  if (state.actions) return actionsKey(state, key, actions, place);
  if (state.creating) return creatingKey(state, key);
  // A failed make on the Pull requests tab says why until the next key.
  if (state.failure && state.tab === "pulls" && !state.field && !state.removal)
    return handle({ ...state, failure: null }, key, rows, {
      sort,
      actions,
      place,
      scopes,
      lookup,
    });
  // A new query puts the best match, the first row, under both tabs' selection.
  if (key?.type === "query" && !state.removal && !state.closing) {
    const next = { ...state, query: key.text, selected: NO_SELECTION };
    return { state: next, effect: lookUp(next) ?? NONE };
  }
  if (state.closing) return closingKey(state, key);
  if (state.removal || key?.type === "warnings") return removalKey(state, key);
  if (state.field) return fieldKey(state, key);
  if (key === "tab" || key === "shift-tab") {
    const step = key === "tab" ? 1 : -1;
    const next = TABS[(TABS.indexOf(state.tab) + step + TABS.length) % TABS.length];
    const moved = { ...pin(state, rows), tab: next };
    return { state: moved, effect: next === "issues" ? load(moved) : NONE };
  }
  // Every tab's: refresh, move, and Esc clears the query first.
  switch (key) {
    case "ctrl-r":
      // One refresh at a time: never double the calls.
      return { state, effect: state.refreshing ? NONE : { type: "refresh" } };
    case "up":
    case "ctrl-p":
      return { state: move(state, rows, -1), effect: NONE };
    case "down":
    case "ctrl-n":
      return { state: move(state, rows, 1), effect: NONE };
    case "escape":
      if (state.query) return { state: { ...state, query: "" }, effect: NONE };
      break;
    case "ctrl-o":
      if (SCOPED.includes(state.tab)) break;
      return openActions(state, rows);
    case "ctrl-t": {
      if (!SCOPED.includes(state.tab) || !scopes) break;
      const switched = { ...pin(state, rows), scope: state.scope === "all" ? "project" : "all" };
      return { state: switched, effect: state.tab === "issues" ? load(switched) : NONE };
    }
  }
  if (state.tab === "agents") return agentsKey(state, key, rows, sort);
  if (state.tab === "issues") return issuesKey(state, key, rows);
  if (state.tab === "pulls") return pullsKey(state, key, rows);
  switch (key) {
    case "escape":
      if (state.project) {
        // Back on a root space's row: the selected one, else the list's first.
        const roots = rows.filter((r) => r.kind === "space" && r.role === "root");
        const back = roots.find((r) => r.key === state.selected.spaces) ?? roots[0];
        const up = { ...state, project: null, homed: false };
        return { state: select(up, back?.key ?? null), effect: NONE };
      }
      return { state, effect: { type: "close" } };
    case "ctrl-e":
      if (state.project) return { state, effect: NONE };
      return { state: { ...state, expanded: !state.expanded }, effect: NONE };
    case "enter":
      return enter(state, selectedRow(state, rows));
    case "ctrl-x": {
      const row = selectedRow(state, rows);
      if (closesSpace(row))
        return { state: { ...state, closing: { space: row.space, name: row.name } }, effect: NONE };
      if (!removes(row)) return { state, effect: NONE };
      if (row.stale) return { state, effect: removeStale(row) };
      return openRemoval(state, row);
    }
    case "ctrl-b": {
      const project = makeProject(state, selectedRow(state, rows));
      if (!project) return { state, effect: NONE };
      const row = selectedRow(state, rows);
      const field = {
        text: state.query,
        project,
        making: false,
        base: null,
        stackOn: row?.stackOn ?? null,
        defaultBase: row?.defaultBase ?? null,
        issue: null,
        generating: false,
        note: null,
      };
      return { state: { ...state, field, failure: null }, effect: NONE };
    }
    default:
      return { state, effect: NONE };
  }
}

// ctrl-o on a row with space actions to list: the actions list opens on it,
// with an empty query and the rows' own kept for esc. The selection is
// pinned, so the row stays under the list whatever the rows do.
function openActions(state, rows) {
  const row = selectedRow(state, rows);
  const target = actionsTarget(row);
  if (!target) return { state, effect: NONE };
  const list = {
    target: { row: row.key, space: target.space, name: target.name ?? null },
    ...initialList(),
    query: state.query,
    focused: false,
  };
  return { state: { ...pin(state, rows), query: "", actions: list }, effect: NONE };
}

// The actions list takes the keyboard. The rows' keys that would change
// what's underneath do nothing; a query, a move, enter, a click and esc are
// the list's. Leaving it gives the rows back as they were, or on the focused
// space's row for the list ctrl-a o opened.
function actionsKey(state, key, actions, place) {
  if (LOCKED.includes(key)) return { state, effect: NONE };
  if (key === "ctrl-r") return { state, effect: state.refreshing ? NONE : { type: "refresh" } };
  const { list, effect } = listKey(listOf(state), key, actions);
  if (effect.type === "leave") return { state: underneath(state, place), effect: NONE };
  if (effect.type === "rename") {
    const naming = { space: effect.space, text: effect.name ?? "", generating: true, note: null };
    return { state: { ...state, naming }, effect: { type: "propose-name", space: effect.space } };
  }
  return {
    state: {
      ...state,
      query: list.query,
      actions: { ...state.actions, level: list.level, selected: list.selected },
    },
    effect,
  };
}

// The name field takes the keyboard: its text, its proposal, enter and esc.
function namingKey(state, key, place) {
  const n = state.naming;
  const keep = (naming) => ({ state: { ...state, naming }, effect: NONE });
  if (key?.type === "name-proposal") {
    if (!n.generating || key.space !== n.space) return { state, effect: NONE };
    return keep({ ...n, generating: false, text: key.name ?? n.text, note: key.note ?? null });
  }
  if (key?.type === "name") return keep({ ...n, text: key.text, generating: false });
  if (key === "escape") return keep(null);
  if (key !== "enter" || n.generating) return { state, effect: NONE };
  return {
    state: underneath({ ...state, naming: null }, place),
    effect: { type: "rename", space: n.space, name: n.text.trim() },
  };
}

/** Whether the row is a worktree space, wherever it shows. */
const worktreeSpace = (row) =>
  row?.kind === "space" && (row.role === "worktree" || row.role === "orphan");

/** Whether ctrl-x removes the row: a worktree, with a space or without,
 *  through the removal field; a stale worktree space, by closing it and
 *  pruning. */
export const removes = (row) => worktreeSpace(row) || row?.kind === "worktree";

/** Whether ctrl-x closes the row's space: a root space, whose checkout
 *  stays. */
export const closesSpace = (row) => row?.kind === "space" && row.role === "root";

/** The project ctrl-b makes a worktree in: the worktree list's, else the
 *  selected row's; null where there is none. */
export const makeProject = (state, row) => view(state).project ?? row?.project ?? null;

// ctrl-x on a stale worktree space: its checkout is gone, so there is
// nothing to read or remove, only the space to close and git to prune.
const removeStale = (row) => ({ type: "remove-stale", space: row.space, project: row.project });

// ctrl-x on a worktree, with a space or without: the removal field opens on
// it, its warnings still to read.
function openRemoval(state, row) {
  const worktree = {
    key: row.key,
    project: row.project,
    folder: row.folder,
    machine: row.machine ?? null,
    branch: row.branch ?? null,
    space: row.kind === "space" ? row.space : null,
  };
  return {
    state: { ...state, removal: { worktree, warnings: null, removing: false }, failure: null },
    effect: { type: "read-warnings", worktree },
  };
}

// The removal field takes the keyboard: esc keeps the worktree, its warnings
// land when they're read, enter removes it once they're in, and every other
// key does nothing, so the list stays locked on its row. Nothing acts while
// git removes it, until that ends. Warnings read for a field since closed,
// or for another worktree, are dropped.
function removalKey(state, key) {
  const r = state.removal;
  if (!r) return { state, effect: NONE };
  if (r.removing) {
    if (key?.type === "removed")
      return { state: { ...state, removal: null, failure: null }, effect: NONE };
    if (key?.type === "remove-failed")
      return {
        state: { ...state, removal: { ...r, removing: false }, failure: key.error },
        effect: NONE,
      };
    return { state, effect: NONE };
  }
  if (key?.type === "warnings" && key.worktree === r.worktree.key)
    return { state: { ...state, removal: { ...r, warnings: key.warnings } }, effect: NONE };
  if (key === "escape") return { state: { ...state, removal: null, failure: null }, effect: NONE };
  if (key === "enter" && r.warnings)
    return {
      state: { ...state, removal: { ...r, removing: true }, failure: null },
      effect: { type: "remove-worktree", worktree: r.worktree },
    };
  return { state, effect: NONE };
}

// The close field takes the keyboard: esc keeps the space, enter closes
// it, and every other key does nothing, so the list stays on its row.
function closingKey(state, key) {
  if (key === "escape") return { state: { ...state, closing: null }, effect: NONE };
  if (key === "enter")
    return {
      state: { ...state, closing: null },
      effect: { type: "close-space", space: state.closing.space },
    };
  return { state, effect: NONE };
}

// The branch field takes the keyboard: the search keys do nothing in it, and
// nothing does while the worktree is being made, until that ends.
function fieldKey(state, key) {
  const f = state.field;
  const keep = (field, effect = NONE, failure = state.failure) => ({
    state: { ...state, field, failure },
    effect,
  });
  if (f.making) {
    if (key?.type === "make-failed") return keep({ ...f, making: false }, NONE, key.error);
    if (key?.type === "made") {
      const effect = key.space
        ? { type: "go", space: key.space }
        : { type: "open", folder: key.folder, machine: key.machine };
      return { state: { ...state, field: null, failure: null }, effect };
    }
    return { state, effect: NONE };
  }
  if (key?.type === "proposal") return keep(propose(f, key));
  if (key?.type === "branch") return keep({ ...f, text: key.text, generating: false }, NONE, null);
  if (key === "escape") return keep(null, NONE, null);
  if (key === "tab" && f.stackOn) return keep({ ...f, base: f.base ? null : f.stackOn });
  if (key !== "enter" || f.generating) return { state, effect: NONE };
  const branch = f.text.trim();
  if (!branch) return { state, effect: NONE };
  const refused = f.issue ? refusal(branch) : null;
  if (refused) return keep(f, NONE, refused);
  const issue = f.issue ? { key: f.issue.key, title: f.issue.title ?? null } : null;
  const effect = { type: "make", project: f.project, branch, base: f.base, issue };
  return keep({ ...f, making: true }, effect, null);
}

// The proposal for the field's issue, once: a late one for another issue,
// or for a field already filled, changes nothing.
function propose(f, { key, branch, note = null }) {
  if (!f.generating || f.issue?.key !== key) return f;
  return { ...f, generating: false, text: branch, note };
}

function move(state, rows, by) {
  if (!rows.length) return state;
  const at = Math.max(0, rows.indexOf(selectedRow(state, rows)));
  const next = Math.min(rows.length - 1, Math.max(0, at + by));
  return select(state, rows[next].key);
}

// The Agents tab: find an agent and go to it. ctrl-e flips the sidebar's
// sort; it pins the selection's row key, so it stays on its agent. ctrl-x and
// ctrl-b do nothing here.
function agentsKey(state, key, rows, sort) {
  switch (key) {
    case "ctrl-e":
      return { state: pin(state, rows), effect: { type: "set-sort", sort: otherSort(sort) } };
    case "escape":
      return { state, effect: { type: "close" } };
    case "enter": {
      const row = selectedRow(state, rows);
      if (row?.kind !== "agent") return { state, effect: NONE };
      // A sub-agent without a pane has nothing to focus: peek it.
      if (row.pane === false)
        return { state, effect: { type: "peek", terminal: row.address, space: row.space } };
      return { state, effect: { type: "go-agent", terminal: row.address, space: row.space } };
    }
    default:
      return { state, effect: NONE };
  }
}

// The Issues tab: enter, or a click on a row, does what the row's `target`
// says (issue-rows.js); ctrl-b opens the branch field on the issue whatever
// its worktrees; ctrl-o opens its page; esc closes. ctrl-x and ctrl-e have
// nothing to do here.
function issuesKey(state, key, rows) {
  if (key?.type === "click") {
    if (!rows.some((r) => r.key === key.key)) return { state, effect: NONE };
    return issuesKey(select(state, key.key), "enter", rows);
  }
  const row = selectedRow(state, rows);
  switch (key) {
    case "escape":
      return { state, effect: { type: "close" } };
    case "enter": {
      const target = row?.target;
      if (target?.type === "go") return { state, effect: { type: "go", space: target.space } };
      if (target?.type === "open")
        return { state, effect: { type: "open", folder: target.folder, machine: target.machine } };
      if (target?.type === "make") return openIssueField(state, row);
      return { state, effect: NONE };
    }
    case "ctrl-b":
      return row?.kind === "issue" ? openIssueField(state, row) : { state, effect: NONE };
    case "ctrl-o":
      if (row?.kind !== "issue") return { state, effect: NONE };
      if (!row.issue.url)
        return { state, effect: { type: "notice", text: `${row.issue.key} has no page to open` } };
      return { state, effect: { type: "open-page", url: row.issue.url } };
    default:
      return { state, effect: NONE };
  }
}

// The Pull requests tab: enter, or a click on a row, does what the row's
// `target` says (pull-rows.js); ctrl-o opens the PR's page; esc closes.
// ctrl-x, ctrl-b and ctrl-e have nothing to do here: a PR's head branch is
// fixed, so there is no branch field.
function pullsKey(state, key, rows) {
  if (key?.type === "click") {
    if (!rows.some((r) => r.key === key.key)) return { state, effect: NONE };
    return pullsKey(select(state, key.key), "enter", rows);
  }
  const row = selectedRow(state, rows);
  const page = row?.kind === "pull" ? (row.pull?.url ?? row.pr?.url ?? null) : null;
  switch (key) {
    case "escape":
      return { state, effect: { type: "close" } };
    case "ctrl-o":
      return { state, effect: page ? { type: "open-page", url: page } : NONE };
    case "enter": {
      // A PR's row, or a worktree under it.
      const target = row?.target ?? null;
      if (target?.type === "goto") return { state, effect: { type: "go", space: target.spaceId } };
      if (target?.type === "open")
        return { state, effect: { type: "open", folder: target.folder, machine: target.machine } };
      if (target?.type === "browser")
        return { state, effect: { type: "open-page", url: target.url } };
      if (target?.type === "create") {
        const { project, branch, nested = null } = target;
        const creating = { key: row.key, branch };
        const pr = { title: row.title ?? null };
        return {
          state: { ...select(state, row.key), creating, failure: null },
          effect: { type: "create", project, branch, pr, ...(nested && { nested }) },
        };
      }
      return { state, effect: NONE };
    }
    default:
      return { state, effect: NONE };
  }
}

// While git makes a PR's worktree nothing acts, ctrl-c included: a closed
// switcher's tasks stop. The worktree made, a space opens on it; git's
// error stays in the footer until the next key.
function creatingKey(state, key) {
  if (key?.type === "created")
    return {
      state: { ...state, creating: null, failure: null },
      effect: { type: "open", folder: key.folder, machine: key.machine },
    };
  if (key?.type === "create-failed")
    return { state: { ...state, creating: null, failure: key.error }, effect: NONE };
  return { state, effect: NONE };
}

// The branch field on an Issues tab row: empty while its branch name is
// proposed, its worktree in the row's project, from origin's default. The
// selection is pinned, so esc comes back to the same issue.
function openIssueField(state, row) {
  const field = {
    text: "",
    project: row.project,
    making: false,
    base: null,
    stackOn: null,
    defaultBase: row.defaultBase ?? null,
    issue: row.issue,
    generating: true,
    note: null,
  };
  return {
    state: { ...select(state, row.key), field, failure: null },
    effect: { type: "propose", issue: row.issue, project: row.project },
  };
}

function enter(state, row) {
  // A root space on the root list opens its project's worktree list, on
  // itself, when it has worktrees to pick from: only the first root space
  // of a project has, so any other goes straight to its space.
  if (row?.kind === "space" && row.role === "root" && row.worktrees > 0 && !view(state).project) {
    const opened = { ...state, project: row.project, homed: false, query: "" };
    return { state: select(opened, row.key), effect: NONE };
  }
  if (row?.kind === "space") return { state, effect: { type: "go", space: row.space } };
  if (row?.kind === "worktree")
    return { state, effect: { type: "open", folder: row.folder, machine: row.machine } };
  // An issue row lists its spaces most recent first: land where I left off.
  // With no space open, open one on its first worktree: `withoutSpace` is in
  // the order they are drawn under it.
  if (row?.kind === "issue") {
    if (row.spaces.length) return { state, effect: { type: "go", space: row.spaces[0] } };
    const [first] = row.withoutSpace;
    return { state, effect: { type: "open", folder: first.folder, machine: first.machine } };
  }
  return { state, effect: NONE };
}
