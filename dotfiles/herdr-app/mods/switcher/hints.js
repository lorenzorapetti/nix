// The switcher's key hints, the footer's last line. Pure.
//
//   keyHints(view, query, { row, field, removal, creating, naming, sort, list, scope })  -> [{ key, label }]
//
// view   state.js view(): the level, "root", "expanded", "worktrees",
//        "agents" (the Agents tab), "issues" (the Issues tab) or "pulls" (the
//        Pull requests tab)
// row    the selected row, or null; field: state.field, null while searching;
//        removal: state.removal, the removal field, null unless open;
//        creating: state.creating, null unless git makes a PR's worktree,
//        when no key does anything and no hint shows; naming: state.naming,
//        the name field, null unless open: ↵ renames once its proposal is in
// sort   the sidebar's agents sort (agents-sort.js): ^E gives the other
// list   the actions list's view (actions-list.js listView), null on the
//        rows: while it shows, the hints are its own
// scope  the Issues or Pull requests tab's project scope shown, "project" or "all", for ^T
//        to name the other; null where ctrl-t switches none
// key    what the keycap shows; label, what the key does
//
// The worktree list has no ^E hint: ctrl-e does nothing there. ↵ goes to a
// space there, and opens one on a worktree with no space, or on an issue row
// with no space open. ctrl-p and
// ctrl-n go unlisted, ↑↓ covers them. ^X and ^B show only where they work,
// and ^O on every row ctrl-o lists the space actions of, whether or not it
// has any right now;
// in the branch field, tab names the base it would switch to. On the
// Issues tab ↵ names what the selected row's target does (issue-rows.js),
// and ^B and ^O show on an issue's row; in the branch field ↵ shows once
// the issue's proposal is in. On the Pull requests tab ↵ names what the
// selected row's target does (pull-rows.js), and ^O, which opens the PR's
// page, shows on a PR's row.

import { actionsTarget } from "./actions.js";
import { listHints } from "./actions-list.js";
import { BY_PRIORITY, BY_SPACE } from "./agents-sort.js";
import { closesSpace, removes } from "./state.js";

/** What a new branch starts from when it stacks on nothing. */
export const defaultName = (field) => field.defaultBase ?? "origin's default";

// Enter opens a space on a worktree with no space, and on an issue row with
// no space open.
const opensSpace = (row) =>
  row?.kind === "worktree" || (row?.kind === "issue" && row.spaces.length === 0);

// What enter does on an Issues tab row, by its target's type.
const ISSUE_ENTER = { go: "go", open: "open", make: "make worktree" };

// What enter does on a Pull requests tab row, by its target's type: a space
// on a checkout with none counts as going there.
const PULL_ENTER = { goto: "go", open: "go", create: "make worktree", browser: "browser" };

// ^T names the other project scope; none where ctrl-t switches none.
const scopeHint = (scope) =>
  scope ? [{ key: "^T", label: scope === "all" ? "this project" : "every project" }] : [];

// ctrl-c closes from anywhere: shown where esc does something else first.
const CLOSE = { key: "^C", label: "close" };

export function keyHints(
  v,
  query,
  {
    row = null,
    field = null,
    removal = null,
    closing = null,
    creating = null,
    naming = null,
    sort = BY_PRIORITY,
    list = null,
    scope = null,
  } = {},
) {
  if (naming)
    return [
      ...(naming.generating ? [] : [{ key: "↵", label: "rename" }]),
      { key: "esc", label: "back" },
    ];
  if (list) return listHints(list, query);
  if (creating) return [];
  const actions = actionsTarget(row) ? [{ key: "^O", label: "actions" }] : [];
  if (closing)
    return [
      { key: "↵", label: "close" },
      { key: "esc", label: "keep" },
    ];
  if (removal)
    return [
      { key: "↵", label: "remove" },
      { key: "esc", label: "keep" },
    ];
  if (field)
    return [
      ...(field.generating ? [] : [{ key: "↵", label: "make" }]),
      ...(field.stackOn
        ? [{ key: "tab", label: `from ${field.base ? defaultName(field) : field.stackOn}` }]
        : []),
      { key: "esc", label: "back" },
    ];
  if (v.level === "agents")
    return [
      { key: "↑↓", label: "move" },
      { key: "↵", label: "go" },
      { key: "tab", label: "issues" },
      { key: "^E", label: sort === BY_SPACE ? "by priority" : "by space" },
      ...actions,
      ...(query ? [CLOSE] : []),
      { key: "esc", label: query ? "clear" : "close" },
    ];
  if (v.level === "issues")
    return [
      { key: "↑↓", label: "move" },
      ...(row?.target ? [{ key: "↵", label: ISSUE_ENTER[row.target.type] }] : []),
      ...(row?.kind === "issue"
        ? [
            { key: "^B", label: "branch" },
            { key: "^O", label: "browser" },
          ]
        : []),
      ...scopeHint(scope),
      { key: "tab", label: "pull requests" },
      { key: "^R", label: "refresh" },
      ...(query ? [CLOSE] : []),
      { key: "esc", label: query ? "clear" : "close" },
    ];
  if (v.level === "pulls")
    return [
      { key: "↑↓", label: "move" },
      ...(PULL_ENTER[row?.target?.type] ? [{ key: "↵", label: PULL_ENTER[row.target.type] }] : []),
      ...(row?.kind === "pull" ? [{ key: "^O", label: "browser" }] : []),
      ...scopeHint(scope),
      { key: "tab", label: "spaces" },
      { key: "^R", label: "refresh" },
      ...(query ? [CLOSE] : []),
      { key: "esc", label: query ? "clear" : "close" },
    ];
  const worktrees = v.level === "worktrees";
  return [
    { key: "↑↓", label: "move" },
    { key: "↵", label: worktrees && !opensSpace(row) ? "go" : "open" },
    ...(worktrees ? [] : [{ key: "^E", label: v.level === "expanded" ? "collapse" : "expand" }]),
    { key: "tab", label: "agents" },
    ...(removes(row) ? [{ key: "^X", label: "remove" }] : []),
    ...(closesSpace(row) ? [{ key: "^X", label: "close" }] : []),
    ...(worktrees || row?.project ? [{ key: "^B", label: "new worktree" }] : []),
    ...actions,
    { key: "^R", label: "refresh" },
    ...(query || worktrees ? [CLOSE] : []),
    { key: "esc", label: query ? "clear" : worktrees ? "back" : "close" },
  ];
}
