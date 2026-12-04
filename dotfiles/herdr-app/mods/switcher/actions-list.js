// The actions list: the selected row's space actions, shown in place of the
// switcher's rows, and what a key does in it. Pure.
//
//   initialList()                 -> list
//   listView(list, actions)       -> { level, items, selected }
//   listKey(list, key, actions)   -> { list, effect }
//   listHints(view, query)        -> [{ key, label }]
//   listEmpty(view)               -> the line an empty level shows, or null
//
// list     { level, selected, query }
// actions  the row's space actions (actions.js)
// level    "actions", or "checks": the CI check action's checks
// items    what the level lists, narrowed and ordered by the query
//
// The selection is an item key, so it stays on the same item when the list
// updates, and falls back to the first item when that item is gone.
// Effects: { type: "open-page", url } (`open` is the switcher's, for a space
// on a folder), { type: "rename", space, name } (enter on "Rename space": the
// name field, on the space's current name), { type: "new-tab", space, folder,
// name } (a tab in a work checkout), { type: "checkout-pr", space, name,
// branch, project } (a nested checkout of a PR's branch, then a tab there), { type: "leave" } (esc on the actions with no query: back to
// the rows), { type: "none" }.
//
// Keys: "escape", "up"/"ctrl-p", "down"/"ctrl-n", "enter",
// { type: "query", text } when the search box's text changes, and
// { type: "click", key } on an item.
//
// Hints: enter lists the checks of an action with more than one, renames
// on "Rename space", and opens anything else. ctrl-p and ctrl-n go unlisted, ↑↓ covers them.

import { score } from "./fuzzy.js";

const NONE = { type: "none" };

/** The actions, with an empty query, every time the list opens. */
export function initialList() {
  return { level: "actions", selected: null, query: "" };
}

export function listView(list, actions) {
  const ci = actions.find((a) => a.key === "checks");
  // The checks' action can go with a refresh: back to the actions then.
  const level = list.level === "checks" && ci ? "checks" : "actions";
  const items = search(level === "checks" ? ci.target.checks : actions, list.query, level);
  return {
    level,
    items,
    selected: items.find((i) => i.key === list.selected) ?? items[0] ?? null,
  };
}

export function listKey(list, key, actions) {
  // A new query puts the best match, the first item, under the selection.
  if (key?.type === "query")
    return { list: { ...list, query: key.text, selected: null }, effect: NONE };
  const v = listView(list, actions);
  if (key?.type === "click") {
    if (!v.items.some((i) => i.key === key.key)) return { list, effect: NONE };
    return listKey({ ...list, level: v.level, selected: key.key }, "enter", actions);
  }
  switch (key) {
    case "escape":
      if (list.query) return { list: { ...list, query: "" }, effect: NONE };
      if (v.level === "checks")
        return { list: { ...list, level: "actions", selected: "checks" }, effect: NONE };
      return { list, effect: { type: "leave" } };
    case "up":
    case "ctrl-p":
      return { list: move(list, v, -1), effect: NONE };
    case "down":
    case "ctrl-n":
      return { list: move(list, v, 1), effect: NONE };
    case "enter":
      return enter(list, v.selected);
    default:
      return { list, effect: NONE };
  }
}

export function listHints(v, query) {
  return [
    { key: "↑↓", label: "move" },
    { key: "↵", label: enterLabel(v.selected) },
    { key: "^R", label: "refresh" },
    { key: "^C", label: "close" },
    { key: "esc", label: query ? "clear" : "back" },
  ];
}

const enterLabel = (item) =>
  item?.target?.rename
    ? "rename"
    : item?.target?.checkout
      ? "check out"
      : item?.target?.checks?.length > 1
        ? "checks"
        : "open";

/** What shows in the items' place when the query leaves none. */
export function listEmpty(v) {
  if (v.items.length) return null;
  return v.level === "checks" ? "No check matches." : "No action matches.";
}

function move(list, v, by) {
  if (!v.items.length) return list;
  const at = Math.max(0, v.items.indexOf(v.selected));
  const next = Math.min(v.items.length - 1, Math.max(0, at + by));
  return { ...list, level: v.level, selected: v.items[next].key };
}

function enter(list, item) {
  if (!item) return { list, effect: NONE };
  if (item.url) return { list, effect: { type: "open-page", url: item.url } };
  if (item.target?.url) return { list, effect: { type: "open-page", url: item.target.url } };
  if (item.target?.rename) return { list, effect: { type: "rename", ...item.target.rename } };
  if (item.target?.tab) return { list, effect: { type: "new-tab", ...item.target.tab } };
  if (item.target?.checkout)
    return { list, effect: { type: "checkout-pr", ...item.target.checkout } };
  const checks = item.target?.checks ?? [];
  // A list of one isn't worth a second level.
  if (checks.length === 1) return { list, effect: { type: "open-page", url: checks[0].url } };
  if (!checks.length) return { list, effect: NONE };
  return { list: { ...list, level: "checks", query: "", selected: null }, effect: NONE };
}

// Best match first; the sort is stable, so equal scores keep the order. An
// empty query keeps everything, in order.
function search(items, query, level) {
  if (!query) return items;
  const fields = (i) => (level === "checks" ? [i.name, i.state] : [i.title, i.detail]);
  return items
    .map((item) => ({ item, score: score(query, fields(item)) }))
    .filter((m) => m.score !== null)
    .sort((a, b) => b.score - a.score)
    .map((m) => m.item);
}
