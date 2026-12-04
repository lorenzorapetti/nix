// The Issues tab's rows, computed from plain data. Pure.
//
//   issueRows(inputs, scope, query)   -> Row[]
//   issueCount(inputs, scope)         -> how many issues the tab lists
//   issuesEmpty(inputs, scope, query) -> the line an empty list says, or null
//                                        while its issues are still to come
//   worktreeProject(projects, keys)    -> the key of the project an issue
//                                        several projects return sits on,
//                                        and its new worktree goes in
//   queryKey(query)                    -> the issue key the whole query is,
//                                        as the tracker writes it, or null
//   lookupSets(inputs, scope, query)   -> the key lookup a query asks for,
//                                        or null when it isn't a key (below)
//
// inputs  what the switcher's rows() builds from (rows.js), with `assigned`:
//         the cached assigned issues by credential set, `prefixes`, the
//         cached issue prefixes by credential set (cache.js), and
//         `lookups`: the issues found by key lookup by credential set,
//         [Assigned] each, assigned or not
// scope   { space, all }: the project scope (project-scope.js
//         resolveScope). `space`, the selected space (the focused one until
//         another is selected), null for none; `all` false lists its
//         project's assigned issues (none for a space outside git), true
//         every project's with an open space
//
// The assigned issues of the scope's credential sets (refresh-plan.js
// assignedSets) make one list, whatever their tracker. An issue several
// projects return shows once: a credential set they share (one Linear key)
// returns the same issues, and two projects' Jira sets logged in to the same
// site as the same user too, told apart by the issue's page, which names its
// site and key. It sits on the selected project when that one returned it,
// else on the most recently focused of them. With no query they go in status
// groups: in progress first, then to do, triage and backlog, and GitHub's
// "Open" last; within a type by workflow position when every group of the
// type has one, else by the status updated last; each group's issues most
// recently updated first. A status group gathers issues by status name, so two trackers'
// "In Progress" make one. A query gives one list by match score on the key,
// the title, the tracker's name and the project's, with no groups. A
// looked-up issue joins it only while the query is its key, and the issue
// the query names comes first.
//
// Key lookup: a query that is an issue key, `<prefix>-<number>` on Jira
// and Linear or `#<number>` on GitHub, is looked up whoever it's assigned
// to. lookupSets says where: { key, sets, why }, `sets` the credential
// sets to call, [{ set, project, where }] (`project` the key of the
// project whose environment calls it, `where` its tracker and project as
// the footer names them), and `why` the footer's line when the lookup
// calls none, else null. `ABC-123` goes to every Jira and Linear set in
// scope whose cached prefixes have `ABC`, and to any with none cached yet;
// `#123` to the selected project's GitHub only, in both scopes. A set whose
// assigned issues already hold the key gets no call.
//
// A row is shaped like the Spaces tab's issue row (rows.js), so the
// switcher's row() and the details panel take it: { kind: "issue", key:
// "issue:<set>:<issue key>", project, title, issue, prs, spaces,
// withoutSpace, status, badge, panel }, with the worktrees carrying its key
// found among the Spaces tab's own rows of every project that returned it:
// `spaces`, the ids of its worktree spaces, live before stale, each most
// recent first, and `withoutSpace`, its worktrees with no space. On top of
// that, the Issues tab's own: `target`, what enter does on it (below);
// `set`, its credential set; `logo`, its
// tracker's name (marks.js logo); `epic`; `projectName`
// and `projectLabel`, its project's name and owner/name, and
// `everyProject`, whether the scope is every project, where its second line
// names that project; `tone` and `icon`,
// its status's colour (the `#rrggbb` the tracker gives it, else a theme
// colour's name) and status icon (its type, "done", or null for none);
// `worktree`, the first of its `spaces` as { name, badge }, or null; and
// `group`, the heading it sits under, { key, label, status: null, tone },
// null while searching: agent-rows.js headed() turns the rows into the
// list's entries.
//
// An issue with two or more worktrees has them under its row, in its
// Worktrees card's order: the Spaces tab's rows of them (checkoutChild),
// each with `issueRow` and `parent`, the issue row's key, a worktree
// with no space titled by its PR, and a `target` of its own, { type:
// "go", space } or { type: "open", folder, machine }. They share its
// group, and a query keeps the issue when it or one of them matches, by
// its name or title, with only the matching ones under it.
//
// A row's `target`: { type: "go", space }, the first of its `spaces`, the
// most recent; else { type: "open", folder, machine }, its first worktree
// with no space; else { type: "make" }, no worktree yet: the branch field.
// state.js maps it to an effect without knowing trackers.

import { githubKey, resolveKey } from "./issue-keys.js";
import { iconOf, toneOf } from "./issue-look.js";
import { githubSet, serviceOf, TRACKER_NAMES } from "./project-env.js";
import { projectOf } from "./project-scope.js";
import { spaceKey } from "./recent-order.js";
import { assignedSets } from "./refresh-plan.js";
import { checkoutChild, mostUrgent, rows, search } from "./rows.js";

export function issueRows(inputs, scope, query = "") {
  const projects = projectsOf(inputs, scope);
  const named = queryKey(query);
  const { issues, prefixes } = scopeIssues(inputs, projects, named);
  const checkouts = checkoutsOf(inputs, projects);
  const list = issues.map((i) => {
    const worktrees = worktreesOf(i, prefixes, checkouts);
    const row = issueRow(i, Boolean(scope?.all), worktrees);
    const under = worktrees.length > 1 ? worktrees.map((r) => worktreeChild(row, r)) : [];
    return { issue: i, row, members: under, children: under.map((r) => ({ row: r })) };
  });
  if (!query) return statusGroups(list);
  // Each issue with its worktrees under it, the one the query names first.
  const blocks = [];
  for (const r of search(list, query, fieldsOf))
    if (r.parent) blocks.at(-1).push(r);
    else blocks.push([r]);
  return [
    ...blocks.filter(([r]) => r.issue.key === named),
    ...blocks.filter(([r]) => r.issue.key !== named),
  ].flat();
}

// What a query is matched against: an issue's key, title, tracker and
// project, a worktree's name and title.
const fieldsOf = (r) =>
  r.parent ? [r.name, r.title] : [r.issue.key, r.issue.title, r.logo, r.projectLabel];

// A worktree under its issue's row, as the Spaces tab draws one under an
// issue row: it reads from its PR, and one with no space goes by its PR's
// title. Enter goes to its space, or opens one on it.
const worktreeChild = (parent, r) =>
  checkoutChild(
    parent,
    {
      ...r,
      issueRow: parent.key,
      title: r.kind === "space" ? r.title : (r.pr?.title ?? r.branch ?? r.name),
    },
    r.kind === "space"
      ? { type: "go", space: r.space }
      : { type: "open", folder: r.folder, machine: r.machine },
  );

// A whole query that is an issue key: `<prefix>-<number>` on Jira and Linear,
// `#<number>` on GitHub.
const KEY_QUERY = /^([A-Za-z][A-Za-z0-9]*-\d+|#\d+)$/;

export function queryKey(query) {
  const m = KEY_QUERY.exec((query ?? "").trim());
  return m ? m[1].toUpperCase() : null;
}

export function lookupSets(inputs, scope, query) {
  const key = queryKey(query);
  if (!key) return null;
  const holds = (set) => (inputs.assigned?.[set]?.issues ?? []).some((i) => i.key === key);
  const where = (set, project) => `${project.name}'s ${TRACKER_NAMES[serviceOf(set)]}`;
  const call = ([set, project]) => ({ set, project: project.key, where: where(set, project) });
  if (key.startsWith("#")) {
    const selected = projectOf(
      inputs,
      inputs.spaces.find((s) => s.id === scope?.space),
    );
    if (!selected?.repo) {
      const whose = selected ? `${selected.name} isn't on GitHub` : "no selected project on GitHub";
      return { key, sets: [], why: `${key} not looked up: ${whose}.` };
    }
    const set = githubSet(selected.key);
    return { key, sets: holds(set) ? [] : [call([set, selected])], why: null };
  }
  const prefix = key.replace(/-\d+$/, "");
  const prefixesOf = (set) => inputs.prefixes?.[set]?.prefixes ?? null;
  const knows = (set) => Boolean(prefixesOf(set)?.some((p) => p.toUpperCase() === prefix));
  const own = prefixedSets(inputs, projectsOf(inputs, scope));
  const candidates = own.filter(([set]) => !prefixesOf(set) || knows(set));
  if (candidates.length)
    return { key, sets: candidates.filter(([set]) => !holds(set)).map(call), why: null };
  const elsewhere = scope?.all
    ? null
    : prefixedSets(inputs, projectsOf(inputs, { ...scope, all: true })).find(
        ([set]) => !own.some(([s]) => s === set) && knows(set),
      );
  const why = elsewhere
    ? `${prefix} is on ${elsewhere[1].name}'s tracker: ^T for every project`
    : `No tracker has ${prefix}.`;
  return { key, sets: [], why };
}

// The Jira and Linear credential sets of `projects`, each once, with the
// first of them that has it: [[set, project]].
function prefixedSets(inputs, projects) {
  const bySet = new Map();
  for (const project of projects)
    for (const set of setsOf(inputs, project))
      if (serviceOf(set) !== "github" && !bySet.has(set)) bySet.set(set, project);
  return [...bySet];
}

/** The project of `projects`, in projectsOf's order (the selected one
 *  first, then the most recently focused), that an issue returned by the
 *  projects `keys` sits on: the selected one when it shares the issue's
 *  credential set, else the most recently focused of them. The branch field
 *  makes the issue's new worktree there. Null when none of them is in
 *  `projects`. */
export function worktreeProject(projects, keys) {
  return projects.find((p) => keys.includes(p.key))?.key ?? null;
}

/** How many issues the Issues tab lists, as its chip counts them. */
export const issueCount = (inputs, scope) =>
  scopeIssues(inputs, projectsOf(inputs, scope)).issues.length;

/** What the Issues tab says in place of an empty list, or null while there
 *  is nothing to say yet: a credential set with nothing cached, whose
 *  assigned issues pass hasn't landed, shows no rows and no "No issues
 *  assigned" either. A pass has landed once its issues are cached, or its
 *  credential set's last call failed: the footer then says why. */
export function issuesEmpty(inputs, scope, query = "") {
  // Git facts not read yet: the projects are still to come.
  const pending = (sp) => inputs.git?.[sp.id] === undefined;
  const sp = inputs.spaces.find((s) => s.id === scope?.space);
  if (!scope?.all && sp && pending(sp)) return null;
  const projects = projectsOf(inputs, scope);
  // Every project's: the ones found so far, since a space on a machine that
  // can't be reached may never get its facts.
  if (scope?.all && !projects.length && inputs.spaces.some(pending)) return null;
  if (!projects.length)
    return scope?.all
      ? "No project: no open space is in a git checkout."
      : "No project: the selected space isn't in a git checkout.";
  if (query && issueCount(inputs, scope)) return "No issue matches.";
  const sets = [...new Set(projects.flatMap((p) => setsOf(inputs, p)))];
  if (!sets.length)
    return scope?.all
      ? "No tracker on any project."
      : `No tracker on ${projects[0].name}: ^T for every project.`;
  const landed = sets.every((set) => inputs.assigned?.[set] || inputs.outcomes?.[set]?.failure);
  return landed ? "No issues assigned." : null;
}

// The scope's projects: the selected one's, or every project with an open
// space, the selected one first, then the most recently focused first.
function projectsOf(inputs, scope) {
  const selected = projectOf(
    inputs,
    inputs.spaces.find((s) => s.id === scope?.space),
  );
  if (!scope?.all) return selected ? [selected] : [];
  const rank = new Map((inputs.recent ?? []).map((key, i) => [key, i]));
  const byKey = new Map();
  inputs.spaces.forEach((sp, order) => {
    const p = projectOf(inputs, sp);
    if (!p) return;
    const at = rank.get(spaceKey(sp)) ?? Number.POSITIVE_INFINITY;
    const known = byKey.get(p.key);
    if (!known) byKey.set(p.key, { project: p, at, order });
    else known.at = Math.min(known.at, at);
  });
  const first = (p) => (p.project.key === selected?.key ? 0 : 1);
  return [...byKey.values()]
    .sort((a, b) => first(a) - first(b) || a.at - b.at || a.order - b.order)
    .map((p) => p.project);
}

// The credential sets the project's assigned issues come from, as the
// refresh plans them.
const setsOf = (inputs, project) =>
  assignedSets({ ...project, sets: inputs.credentials?.[project.key] });

// What tells two projects' copies of an issue apart: its page, which names
// its tracker's site and its key, else its credential set and key.
const identity = (issue) => issue.url ?? `${issue.set}:${issue.key}`;

// The assigned issues of `projects` (projectsOf), every tracker's, and
// the issues looked up by the key `named` (none for null), `lookedUp`, each
// once, most recently updated first, each with its credential set, its tracker, its status's
// tone and icon, the project it sits on (worktreeProject) and `projects`, the keys of every project that did. A tracker with
// issues switched off lists none. `prefixes`: by credential set, the
// prefixes of its issues' keys.
function scopeIssues(inputs, projects, named = null) {
  const byIdentity = new Map();
  const prefixes = new Map();
  for (const project of projects)
    for (const set of setsOf(inputs, project)) {
      const entry = inputs.assigned?.[set];
      const listed = entry?.enabled ? (entry.issues ?? []) : [];
      const looked = named
        ? (inputs.lookups?.[set] ?? [])
            .filter((i) => i.key === named)
            .map((i) => ({ ...i, lookedUp: true }))
        : [];
      const service = serviceOf(set);
      for (const issue of [...listed, ...looked]) {
        if (!prefixes.has(set)) prefixes.set(set, new Set());
        prefixes.get(set).add(issue.key.replace(/-\d+$/, ""));
        const id = identity({ ...issue, set });
        const known = byIdentity.get(id);
        if (known) {
          if (!issue.lookedUp) known.lookedUp = false;
          if (!known.projects.includes(project.key)) known.projects.push(project.key);
          if (!known.sets.includes(set)) known.sets.push(set);
          continue;
        }
        byIdentity.set(id, {
          ...issue,
          lookedUp: Boolean(issue.lookedUp),
          set,
          service,
          tone: toneOf(service, issue),
          icon: iconOf(issue),
          projects: [project.key],
          sets: [set],
        });
      }
    }
  const byKey = new Map(projects.map((p) => [p.key, p]));
  const issues = [...byIdentity.values()]
    .map((i) => ({ ...i, project: byKey.get(worktreeProject(projects, i.projects)) }))
    .sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0));
  return { issues, prefixes };
}

// The worktrees of `projects` as the Spaces tab lists them: their worktree
// spaces, most recent first, live before stale, then their worktrees with no
// space.
function checkoutsOf(inputs, projects) {
  const keys = new Set(projects.map((p) => p.key));
  const list = rows(inputs, { level: "expanded" }).filter(
    (r) => keys.has(r.project) && (r.kind === "space" || r.kind === "worktree"),
  );
  const byId = new Map(inputs.spaces.map((sp) => [sp.id, sp]));
  const rank = new Map((inputs.recent ?? []).map((key, i) => [key, i]));
  const at = (r) => rank.get(spaceKey(byId.get(r.space))) ?? Number.POSITIVE_INFINITY;
  const spaces = list
    .filter((r) => r.kind === "space")
    .sort((a, b) => a.stale - b.stale || at(a) - at(b));
  return [...spaces, ...list.filter((r) => r.kind === "worktree")];
}

// What a checkout's issue key is read from, as the Spaces tab reads it.
const cluesOf = (r) => ({
  prTitle: r.pr?.title ?? null,
  branch: r.branch,
  name: r.name,
  stale: Boolean(r.stale),
});

// The checkouts of the projects that returned the issue carrying its key:
// `#<number>` on GitHub; on Jira and Linear the key the Spaces tab gave the
// checkout, else one whose prefix an issue listed from the same credential
// set has, so a key reads right before the prefix pass ran.
function worktreesOf(issue, prefixes, checkouts) {
  const own = checkouts.filter((r) => issue.projects.includes(r.project));
  if (issue.service === "github") return own.filter((r) => githubKey(cluesOf(r)) === issue.key);
  const known = issue.sets.map((set) => ({ set, prefixes: [...(prefixes.get(set) ?? [])] }));
  return own.filter((r) => (r.issue?.key ?? resolveKey(cluesOf(r), known)?.key) === issue.key);
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function issueRow(i, everyProject, worktrees) {
  const project = i.project;
  const open = worktrees.filter((r) => r.kind === "space");
  const prs = worktrees.filter((r) => r.pr).length;
  const free = worktrees.find((r) => r.kind === "worktree");
  const issue = {
    key: i.key,
    title: i.title ?? null,
    status: i.status ?? null,
    category: i.category ?? null,
    url: i.url ?? null,
    tracker: TRACKER_NAMES[i.service],
    icon: i.icon ?? null,
    tone: i.tone ?? null,
    priority: i.priority ?? null,
    epic: i.epic ?? null,
    type: i.type ?? null,
    assignee: i.assignee ?? null,
    author: i.author ?? null,
    labels: i.labels ?? [],
    updated: i.updated || null,
  };
  return {
    kind: "issue",
    // A GitHub key is only unique in its repo, and a project's assigned
    // issues come from its nested repositories too: its URL isn't.
    key: `issue:${i.set}:${i.service === "github" ? (i.url ?? i.key) : i.key}`,
    project: project.key,
    stackOn: null,
    defaultBase: worktrees[0]?.defaultBase ?? null,
    title: i.title ?? i.key,
    issue,
    pr: null,
    prs,
    spaces: open.map((r) => r.space),
    withoutSpace: worktrees
      .filter((r) => r.kind === "worktree")
      .map((r) => ({ folder: r.folder, machine: r.machine })),
    status: mostUrgent(open.map((r) => r.status)),
    badge: open[0]?.badge ?? null,
    target: open[0]
      ? { type: "go", space: open[0].space }
      : free
        ? { type: "open", folder: free.folder, machine: free.machine }
        : { type: "make" },
    set: i.set,
    logo: issue.tracker,
    epic: i.epic ?? null,
    projectName: project.name,
    projectLabel: project.label,
    everyProject,
    tone: i.tone,
    icon: i.icon,
    worktree: open[0] ? { name: open[0].name, badge: open[0].badge } : null,
    group: null,
    panel: {
      title: i.title ?? i.key,
      project: [project.label, i.epic].filter(Boolean).join(" · "),
      summary: worktrees.length
        ? [plural(worktrees.length, "worktree"), `${open.length} open`, plural(prs, "PR")].join(
            ", ",
          )
        : "No worktree yet: ↵ makes one.",
      issue,
      worktrees: worktrees.map((r) => ({
        space: r.space ?? null,
        name: r.name,
        status: r.status,
        badge: r.badge ?? null,
        pr: r.pr,
        stack: r.stack ?? null,
      })),
    },
  };
}

// In progress first, then to do, triage and backlog; a status of no known
// type last.
const TYPE_ORDER = ["started", "todo", "triage", "backlog"];
const typeRank = (type) => {
  const rank = TYPE_ORDER.indexOf(type);
  return rank < 0 ? TYPE_ORDER.length : rank;
};

// The rows of `list`, [{ issue, row, children }] in update order, gathered
// by status name, each with its group and its worktrees under it. Groups come by status type; within a type, by
// workflow position when every group of the type has one, else (or on a tie)
// by their status's first appearance. A group takes its tone from its first
// issue, and its type and position from its first issue that has a workflow:
// GitHub has none, so a group of GitHub issues alone, "Open", goes last.
function statusGroups(list) {
  const byStatus = new Map();
  for (const { issue, row, children } of list) {
    const status = issue.status ?? "";
    if (!byStatus.has(status))
      byStatus.set(status, {
        group: {
          key: `status:${status}`,
          label: status || "No status",
          status: null,
          tone: issue.tone,
        },
        type: null,
        position: null,
        appearance: byStatus.size,
        rows: [],
      });
    const g = byStatus.get(status);
    if (g.type === null && issue.service !== "github") {
      g.type = issue.statusType ?? null;
      g.position = issue.statusPosition ?? null;
    }
    g.rows.push([row, ...children.map((c) => c.row)]);
  }
  const groups = [...byStatus.values()];
  const positioned = new Set(
    TYPE_ORDER.filter((t) => groups.every((g) => g.type !== t || g.position !== null)),
  );
  return groups
    .sort(
      (a, b) =>
        typeRank(a.type) - typeRank(b.type) ||
        (positioned.has(a.type) ? a.position - b.position : 0) ||
        a.appearance - b.appearance,
    )
    .flatMap((g) => g.rows.flat().map((row) => ({ ...row, group: g.group })));
}
