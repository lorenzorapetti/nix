// The Pull requests tab's rows, computed from plain data. Pure.
//
//   pullRows(inputs, scope, query)   -> Row[]
//   pullCount(inputs, scope)         -> how many pull requests the tab lists
//   pullsEmpty(inputs, scope, query) -> the line an empty list says, or null
//                                       while its pull requests are still to
//                                       come
//   pullsShown(inputs, scope)        -> the PR searches the tab shows, as the
//                                       refresh names them: { project, repo,
//                                       set }, the project key or null for
//                                       herdr-app's own gh, the repo or null
//                                       for every repository, the credential
//                                       set (refresh-plan.js pullsSet)
//   manyRepos(inputs, scope)         -> whether the scope spans more than one
//                                       repository
//
// inputs  what the switcher's rows() builds from (rows.js), with `pulls`, the
//         cached PR searches by credential set and entry (cache.js), and
//         `outcomes`, the refresh's (refresh-plan.js)
// scope   the project scope (project-scope.js resolveScope, with onGithub):
//         { space, all }, `space` the selected space. `all` false lists
//         the PRs of the selected space's project's repository and of its
//         nested repositories (git-facts.js Nested), true those of every
//         repository on GitHub. Either way they come from the selected
//         space's project's GitHub account, or herdr-app's own gh when it
//         has no project on GitHub, where the scope is always "all".
//
// The pull requests come from the background refresh's three PR searches
// (github.js PR_TABS), never fetched here. With no query they go in three
// PR groups, Needs My Review, My Pull Requests, then Involved, each newest
// update first; a PR two searches return shows once, in the first group
// that has it. A query gives one list by match score on `#number`, the
// number, the title, the author and the repository, ties in update order,
// with no groups.
//
// A row is shaped like the Issues tab's (issue-rows.js), so the switcher's
// row() and the details panel take it: { kind: "pull", key:
// "pull:<owner/name>#<number>", project, title, pr, spaces, status, badge,
// panel }. `project`, the key of the project its repository is (below), or
// null; `pr`, the Pull request card's facts ({ number, title, url, state,
// additions, deletions, author, created, updated }, state "open" or
// "draft"), with the PR's CI, review, people and labels as rows.js prOf
// gives a space's PR ({ ci, checks, review, decision, threads, reviews,
// requested, mergeable, assignees, labels }) when its search brought them
// (github.js parseAccount `facts`), so the card says what it waits on and
// shows its meters; `spaces`, the ids of
// the spaces on its head branch in every project with its repository, root
// spaces included, live before stale, each most recent first. On top of
// that, the tab's own: `pull`, the PR as the search gives it (github.js
// pullsOf); `everyRepo`, whether the scope spans more than one repository
// (manyRepos), where its second line names the repository; `worktree`, the first of its spaces
// as { name, badge }, or null; `target`, what enter does (below); and
// `group`, the heading it sits under, { key, label, status: null, tone },
// null while searching: agent-rows.js headed() turns the rows into the
// list's entries.
//
// A PR with two or more worktrees, and no browser target, has them under its
// row: its spaces, then its worktrees with no space, the Spaces tab's rows of
// them (rows.js checkoutChild), each with `parent`, the PR row's key, and a
// `target` of its own, { type: "goto", spaceId } or { type: "open", folder,
// machine }. They share its group, and a query keeps the PR when it or one of
// them matches, by its name or title, with only the matching ones under it.
//
// A row's `target`: { type: "goto", spaceId }, the first of its `spaces`;
// else { type: "open", folder, machine }, a checkout of its branch with no
// space, from the cached git facts, in its project; else { type: "create",
// project, branch }, its project { key, label, primary, machine, repo }; or
// { type: "browser", url, reason }, "fork" for a PR from one, "not a
// project" for one whose repository no open space sits in. Its project is
// the selected space's when that has the PR's repository, else the most
// recently focused one that has it. From a project with the PR's repository
// nested in its checkout (workspaceOf), the target is that project's: a
// space of it whose nested checkout is on the branch, else a new worktree of
// it, never a space of the nested repository's own project.

import { projectKey, workCheckouts, worktreesWithoutSpace } from "./git-facts.js";
import { PR_TABS } from "./github.js";
import { onGithub, projectOf } from "./project-scope.js";
import { spaceKey } from "./recent-order.js";
import { pullsEntry, pullsOutcome, pullsSet } from "./refresh-plan.js";
import { checkoutChild, review, rows, search, spaceRowOf } from "./rows.js";

// The PR groups in the order they show, each with its heading's tone.
const GROUPS = [
  { key: "review", tone: "ansi3" },
  { key: "mine", tone: "ansi4" },
  { key: "involved", tone: "dim" },
].map((g) => ({ ...g, label: PR_TABS.find((t) => t.key === g.key).name, status: null }));

export function pullsShown(inputs, scope) {
  const sp = inputs.spaces.find((s) => s.id === scope?.space);
  const project = projectOf(inputs, sp);
  if (!onGithub(project)) return { project: null, repo: null, set: pullsSet(null) };
  return {
    project: project.key,
    repo: scope.all ? null : project.repo,
    set: pullsSet(project.key),
  };
}

/** Whether the scope spans more than one repository: every repository, or
 *  a project with nested repositories on GitHub. Its rows name theirs. */
export function manyRepos(inputs, scope) {
  if (!pullsShown(inputs, scope).repo) return true;
  const sp = inputs.spaces.find((s) => s.id === scope?.space);
  return (projectOf(inputs, sp)?.repos.length ?? 0) > 1;
}

export function pullRows(inputs, scope, query = "") {
  const listed = scopePulls(inputs, scope);
  const rowOf = rowsFor(inputs, scope?.space ?? null, manyRepos(inputs, scope));
  if (!query)
    return listed.flatMap(({ pr, group }) => {
      const { row, under } = rowOf(pr);
      return [row, ...under].map((r) => ({ ...r, group }));
    });
  const byUpdate = [...listed].sort((a, b) => (b.pr.updated ?? 0) - (a.pr.updated ?? 0));
  return search(
    byUpdate.map(({ pr }) => {
      const { row, under } = rowOf(pr);
      return { row, members: under, children: under.map((r) => ({ row: r })) };
    }),
    query,
    (r) =>
      r.parent
        ? [r.name, r.title]
        : [`#${r.pull.number}`, String(r.pull.number), r.pull.title, r.pull.author, r.pull.repo],
  );
}

/** How many pull requests the Pull requests tab lists, as its chip counts them. */
export const pullCount = (inputs, scope) => scopePulls(inputs, scope).length;

/** What the Pull requests tab says in place of an empty list, or null while
 *  there is nothing to say yet: with nothing cached for the account, until
 *  its call lands. A call has landed once its searches are cached, or their
 *  last call failed: the footer then says why. */
export function pullsEmpty(inputs, scope, query = "") {
  const sp = inputs.spaces.find((s) => s.id === scope?.space);
  // Git facts not read yet: the account is still to come.
  if (sp && inputs.git?.[sp.id] === undefined) return null;
  if (query && pullCount(inputs, scope)) return "No pull request matches.";
  const { set, repo } = pullsShown(inputs, scope);
  const landed = GROUPS.every(
    ({ key }) =>
      inputs.pulls?.[set]?.[pullsEntry(key, repo)] ||
      inputs.outcomes?.[pullsOutcome(set, key, repo)]?.failure,
  );
  return landed ? "No pull requests." : null;
}

// Whether the selected space's git facts are still to be read.
const unread = (inputs, scope) =>
  Boolean(scope?.space) &&
  inputs.git?.[scope.space] === undefined &&
  inputs.spaces.some((s) => s.id === scope.space);

// GitHub's owner and repository names ignore case.
const idOf = (pr) => `${(pr.repo ?? "").toLowerCase()}#${pr.number}`;

// The scope's pull requests, [{ pr, group }], in group order, each once,
// each group's newest update first.
function scopePulls(inputs, scope) {
  // Git facts not read yet: the space's project, and so its PRs, are to come.
  if (!scope?.all && unread(inputs, scope)) return [];
  const { set, repo } = pullsShown(inputs, scope);
  const seen = new Set();
  const out = [];
  for (const group of GROUPS) {
    const prs = [...(inputs.pulls?.[set]?.[pullsEntry(group.key, repo)]?.prs ?? [])].sort(
      (a, b) => (b.updated ?? 0) - (a.updated ?? 0),
    );
    for (const pr of prs) {
      if (seen.has(idOf(pr))) continue;
      seen.add(idOf(pr));
      out.push({ pr, group });
    }
  }
  return out;
}

// A remote's URL may not match GitHub's case.
const repoOf = (facts) =>
  facts?.repo ? `${facts.repo.owner}/${facts.repo.name}`.toLowerCase() : null;

// Live spaces before stale ones, each most recently focused first; spaces
// never focused after them, in herdr-app's order.
function byRecentOrder({ spaces, git, recent }) {
  const rank = new Map((recent ?? []).map((key, i) => [key, i]));
  const at = (s) => rank.get(spaceKey(s)) ?? Number.POSITIVE_INFINITY;
  const stale = (s) => Number(Boolean(git[s.id]?.stale));
  return [...spaces].sort((a, b) => stale(a) - stale(b) || at(a) - at(b));
}

// What builds a PR's row: its spaces, its checkouts with no space and its
// project, read once for every row. `scopedId`: the selected space's id;
// `everyRepo`: whether its second line names its repository.
function rowsFor(inputs, scopedId, everyRepo) {
  const git = inputs.git ?? {};
  const spaces = byRecentOrder({ ...inputs, git }).map((sp) => ({ sp, facts: git[sp.id] }));
  const scoped = spaces.filter((m) => m.sp.id === scopedId);
  // A repository's project: the selected space's when it has it, else that
  // of its most recent space.
  const projects = new Map();
  for (const { sp, facts } of [...scoped, ...spaces]) {
    const repo = repoOf(facts);
    if (repo && !projects.has(repo)) projects.set(repo, { sp, facts });
  }
  // A nested repository no space sits in is a project of its own, on the
  // machine of the space that found it: a new worktree comes from its clone.
  for (const { sp, facts } of [...scoped, ...spaces])
    for (const n of facts?.nested ?? []) {
      const repo = repoOf(n);
      if (!repo || projects.has(repo)) continue;
      const home = { project: n.project, primary: n.path, repo: n.repo };
      projects.set(repo, { sp: { machine: sp.machine ?? null }, facts: home });
    }
  const free = worktreesWithoutSpace(inputs.spaces, git);
  // The Spaces tab's rows of the worktrees with no space, by machine and folder.
  const spaceless = new Map(
    rows(inputs, { level: "expanded" })
      .filter((r) => r.kind === "worktree")
      .map((r) => [`${r.machine ?? ""}:${r.folder}`, r]),
  );
  return (pr) => {
    const repo = (pr.repo ?? "").toLowerCase();
    // A space is on the PR's branch itself, or through a work checkout
    // (git-facts.js workCheckouts).
    // From a workspace, only its own spaces count: the nested repository's
    // own spaces on the branch are left to it. A worktree of the workspace is
    // on the PR's branch too (create() makes it on that branch), whatever
    // its nested checkout is on: it may link the primary's.
    const workspace = workspaceOf(scoped, repo);
    const on = spaces.filter(
      (m) =>
        (!workspace || (m.facts && projectKey(m.sp, m.facts) === workspace.key)) &&
        ((workspace && m.facts.branch === pr.branch) ||
          (repoOf(m.facts) === repo && m.facts.branch === pr.branch) ||
          workCheckouts(m.facts).some((c) => repoOf(c) === repo && c.branch === pr.branch)),
    );
    const open = on.map((m) => spaceRowOf(inputs, m.sp.id)).filter(Boolean);
    const home = projects.get(repo);
    const key = workspace?.key ?? (home ? projectKey(home.sp, home.facts) : null);
    const without = key
      ? (free.get(key)?.worktrees ?? [])
          .filter((w) => w.branch === pr.branch)
          .map((w) => ({ folder: w.path, machine: free.get(key).from.sp.machine ?? null }))
      : [];
    const row = pullRow(pr, {
      everyRepo,
      open,
      without,
      home,
      workspace,
      key,
      viewer: inputs.viewer ?? null,
    });
    // Two or more worktrees go under the row; a PR the browser opens has none.
    if (row.target.type === "browser" || open.length + without.length < 2)
      return { row, under: [] };
    const checkouts = without.map((w) => spaceless.get(`${w.machine ?? ""}:${w.folder}`));
    const under = [
      ...open.map((r) => worktreeChild(row, r, { type: "goto", spaceId: r.space })),
      ...checkouts
        .filter(Boolean)
        .map((r) => worktreeChild(row, r, { type: "open", folder: r.folder, machine: r.machine })),
    ];
    return { row, under };
  };
}

// A worktree under its PR's row: the row carries the PR, so one with no
// space goes by its issue's title, else its branch, and none sits in a stack.
const worktreeChild = (parent, r, target) =>
  checkoutChild(
    parent,
    {
      ...r,
      issueRow: null,
      stack: null,
      title: r.kind === "space" ? r.title : (r.issue?.title ?? r.branch ?? r.name),
    },
    target,
  );

// The selected space's project, when the PR's repository is nested in its
// checkout: a new worktree of the PR's goes in a worktree of that project,
// its nested checkout on the PR's branch. `nested`: the nested repository
// to make the worktree of, and `links`, every nested repository of the
// checkout, as { at, path }, the one the PR is in as the new worktree.
function workspaceOf(scoped, repo) {
  const m = scoped[0];
  const n = (m?.facts?.nested ?? []).find((x) => x.at && repoOf(x) === repo);
  if (!n) return null;
  const machine = m.sp.machine ?? null;
  const { facts } = m;
  return {
    key: projectKey(m.sp, facts),
    project: {
      key: projectKey(m.sp, facts),
      label: facts.repo ? `${facts.repo.owner}/${facts.repo.name}` : facts.primary.split("/").pop(),
      primary: facts.primary,
      machine,
      repo: facts.repo,
    },
    nested: {
      at: n.at,
      project: {
        key: projectKey(m.sp, n),
        label: `${n.repo.owner}/${n.repo.name}`,
        primary: n.primary,
        machine,
        repo: n.repo,
      },
      links: facts.nested.filter((x) => x.at).map((x) => ({ at: x.at, path: x.primary })),
    },
  };
}

function targetOf(pr, { open, without, home, workspace, key }) {
  // Origin has no fork's branch to check out.
  if (pr.fork) return { type: "browser", url: pr.url, reason: "fork" };
  if (open.length) return { type: "goto", spaceId: open[0].space };
  if (workspace && without.length) return { type: "open", ...without[0] };
  if (workspace)
    return {
      type: "create",
      project: workspace.project,
      branch: pr.branch,
      nested: workspace.nested,
    };
  if (!home) return { type: "browser", url: pr.url, reason: "not a project" };
  if (without.length) return { type: "open", ...without[0] };
  const { sp, facts } = home;
  const project = {
    key,
    label: `${facts.repo.owner}/${facts.repo.name}`,
    primary: facts.primary,
    machine: sp.machine ?? null,
    repo: facts.repo,
  };
  return { type: "create", project, branch: pr.branch };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// What the Worktrees card says above its list.
function summaryOf(target, worktrees, open) {
  if (target.type === "browser") return "↵ opens it in the browser.";
  if (!worktrees) return "No worktree yet: ↵ makes one.";
  return [plural(worktrees, "worktree"), `${open} open`].join(", ");
}

function pullRow(pr, where) {
  const { everyRepo, open, without, key, viewer } = where;
  const target = targetOf(pr, where);
  const f = pr.facts;
  const card = {
    number: pr.number,
    title: pr.title,
    url: pr.url ?? null,
    state: pr.draft ? "draft" : "open",
    additions: pr.additions ?? null,
    deletions: pr.deletions ?? null,
    author: pr.author ?? null,
    created: pr.created ?? null,
    updated: pr.updated || null,
    ...(f && {
      ci: f.ci,
      checks: f.checks,
      review: review({ ...f, author: pr.author }, viewer),
      decision: f.decision,
      threads: f.threads,
      reviews: f.reviews,
      requested: f.requested,
      mergeable: f.mergeable ?? null,
      assignees: f.assignees ?? [],
      labels: f.labels ?? [],
    }),
  };
  const worktrees = [
    ...open.map((r) => ({
      space: r.space,
      name: r.name,
      status: r.status,
      badge: r.badge ?? null,
      pr: null,
      stack: null,
    })),
    ...without.map((w) => ({
      space: null,
      name: w.folder.split("/").pop(),
      status: null,
      badge: null,
      pr: null,
      stack: null,
    })),
  ];
  return {
    kind: "pull",
    key: `pull:${idOf(pr)}`,
    project: key,
    stackOn: null,
    defaultBase: null,
    title: pr.title,
    pr: card,
    pull: pr,
    spaces: open.map((r) => r.space),
    status: null,
    badge: null,
    target,
    everyRepo,
    worktree: open[0] ? { name: open[0].name, badge: open[0].badge ?? null } : null,
    group: null,
    panel: {
      title: pr.title,
      project: [pr.repo, pr.author && `by ${pr.author}`].filter(Boolean).join(" · "),
      where: { branch: pr.branch },
      summary: summaryOf(target, worktrees.length, open.length),
      worktrees,
    },
  };
}
