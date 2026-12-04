// Space actions: what the actions list can open for a space, or for a
// worktree with no space. Pure.
//
//   actions(inputs, spaceId) -> Action[]
//   actionsTarget(row)       -> { space, name } | null   what ctrl-o on a row
//                               of the switcher lists the actions of
//   rowActions(inputs, row)  -> Action[]   that target's space actions
//   listed(inputs, target, row) -> { name, actions }   what an open actions
//                               list shows
//   pageUrls({ pr, issue })  -> { pr, checks, issue }   the URLs a details
//                               panel click opens
//
// inputs   what the switcher's rows() builds from (rows.js), with
//          `details`: the cached PR details by detailKey (cache.js)
// Action   { key, title, detail, target }   key: "pr", "checks", "review-app",
//          then "pr:<repo>#<n>" and "review-app:<repo>#<n>" for each other PR
//          of the space (rows.js prsOf), then "issue", "repo", then
//          "tab:<folder>" for each of its work checkouts and
//          "checkout:<repo>#<n>" for each open PR of its issue with no
//          checkout here (linked-prs.js), then "rename", in that order;
//          detail: what it's about, a PR's repository named when the space
//          has several
// target   { url } to open, { checks: Check[] } to pick one from,
//          { rename: { space, name } }: the name field, on the space's
//          current name, { tab: { space, folder, name } }: a new tab in the
//          space, its terminal in the folder, or { checkout: { space, name,
//          branch, project: { primary, machine } } }: the nested repository's
//          checkout of the branch, made when it has none, then a tab there
// Check    { key, name, state, url }   failed first, then cancelled, pending,
//          passed and skipped, then by name; only checks with a link
//
// An action that doesn't apply isn't returned: a space gets only what it can
// open, and renaming; a worktree with no space has no name to change.
//
// A row's target: a space row's space; a project row's most recent root
// space, as if ctrl-o was pressed on it; an agent row's space, a sub-agent's
// being its parent's; a worktree with no space, itself (`space` null), with
// the pull request, issue and repo its row carries. An issue row has none.
// `name` is what the list's title calls it: the space's name, a worktree's
// branch, else its folder name.

import { sameName } from "./details.js";
import { isDefaultBranch, workCheckouts } from "./git-facts.js";
import { detailKey, prKey } from "./github.js";
import { linkedSources } from "./linked-prs.js";
import { spaceLinks } from "./rows.js";

/** The pages a row's pull request and issue open, by the rules the space
 *  actions follow, so the details panel's clicks and the actions list
 *  agree: { pr, checks, issue }, each a URL or null. The checks page is the
 *  pull request's; an issue whose title isn't fetched yet opens nothing. */
export function pageUrls({ pr, issue }) {
  return {
    pr: pr?.url ?? null,
    checks: pr?.url ? `${pr.url}/checks` : null,
    issue: issue?.url && issue.title ? issue.url : null,
  };
}

export const CHECK_STATES = ["failed", "cancelled", "pending", "passed", "skipped"];

export function actions(inputs, spaceId) {
  const links = spaceLinks(inputs, spaceId);
  if (!links) return [];
  const { facts, pr, prs, issue } = links;
  const sp = inputs.spaces.find((s) => s.id === spaceId);
  const name = sp.name;
  const others = prs.filter((p) => p !== pr);
  return [
    ...actionsOf(inputs, {
      pr,
      issue,
      repo: pr?.repo ?? facts?.repo ?? null,
      others: others.map((p) => ({ pr: p, repo: p.repo ?? facts?.repo ?? null })),
    }),
    ...checkoutActions(inputs, sp, facts),
    {
      key: "rename",
      title: "Rename space",
      detail: name,
      target: { rename: { space: spaceId, name } },
    },
  ];
}

export function actionsTarget(row) {
  if (row?.kind === "space" && row.space) return { space: row.space, name: row.name };
  if (row?.kind === "agent" && row.space) return { space: row.space, name: row.spaceName };
  if (row?.kind === "worktree") return { space: null, name: row.branch ?? row.name };
  return null;
}

export function rowActions(inputs, row) {
  const target = actionsTarget(row);
  if (!target) return [];
  if (target.space) return actions(inputs, target.space);
  return actionsOf(inputs, { pr: row.pr, issue: row.issue, repo: row.repo ?? null });
}

/** What the actions list opened on `target` (state.js: { row, space, name })
 *  shows: the space actions, and the name its title says. `row` is the row
 *  under it. The list ctrl-a o opened, with no row key, is the space's own
 *  whatever its row is; any other follows its row, and lists nothing once
 *  that row is gone, under the name it had. */
export function listed(inputs, target, row) {
  if (!target.row) {
    const sp = inputs.spaces.find((s) => s.id === target.space);
    return { name: sp?.name ?? target.name, actions: actions(inputs, target.space) };
  }
  const live = row?.key === target.row ? actionsTarget(row) : null;
  if (!live) return { name: target.name, actions: [] };
  return { name: live.name ?? target.name, actions: rowActions(inputs, row) };
}

// A PR as an action names it: `#12 · title`, its repository's name first
// when the space has several.
const prDetail = (pr, repo, several) =>
  `${several && repo ? `${repo.name} ` : ""}#${pr.number} · ${pr.title}`;

// The actions of a checkout, from its pull request, issue and GitHub repo,
// and `others`: the other PRs of a space, each { pr, repo }, opened from
// after the first one's.
function actionsOf(inputs, { pr, issue, repo, others = [] }) {
  const urls = pageUrls({ pr, issue });
  const details = pr && repo ? inputs.details?.[detailKey(repo, pr.number)] : null;
  const checks = sortChecks((details?.checks ?? []).filter((c) => c.url));
  const several = others.length > 0;
  return [
    urls.pr && {
      key: "pr",
      title: "Open pull request",
      detail: prDetail(pr, repo, several),
      target: { url: urls.pr },
    },
    checks.length > 0 && {
      key: "checks",
      title: "Open CI check",
      detail: counts(checks),
      target: { checks },
    },
    details?.reviewApp && {
      key: "review-app",
      title: "Open review app",
      detail: details.reviewApp,
      target: { url: details.reviewApp },
    },
    ...others.flatMap((o) => otherPrActions(inputs, o)),
    urls.issue && {
      key: "issue",
      title: `Open issue on ${issue.tracker}`,
      detail: `${issue.key} · ${issue.title}`,
      target: { url: urls.issue },
    },
    repo && {
      key: "repo",
      title: "Open repository",
      detail: `${repo.owner}/${repo.name}`,
      target: { url: `https://github.com/${repo.owner}/${repo.name}` },
    },
  ].filter(Boolean);
}

const sameRepo = (a, b) =>
  `${a.owner}/${a.name}`.toLowerCase() === `${b.owner}/${b.name}`.toLowerCase();
const basename = (path) => path.split("/").filter(Boolean).pop() ?? path;

// Where a space's work happens besides its own folder: a new tab in each of
// its work checkouts (git-facts.js workCheckouts) and each nested checkout on
// a branch of its issue's PRs (linked-prs.js); and, for an open PR of its
// issue in a nested repository with no checkout of its branch, one made
// (make-worktree.js makeNestedWorktree), then a tab there.
function checkoutActions(inputs, sp, facts) {
  if (!facts) return [];
  const nested = (facts.nested ?? []).filter((n) => n.repo);
  const checkouts = nested.flatMap((n) => [
    { n, path: n.path, branch: n.branch },
    ...(n.worktrees ?? []).map((w) => ({ n, path: w.path, branch: w.branch })),
  ]);
  const linked = linkedSources(facts, inputs.linked);
  const onLinked = (c) =>
    c.branch &&
    !isDefaultBranch({ branch: c.branch, defaultBranch: c.n.defaultBranch }) &&
    linked.some((l) => l.branch === c.branch && sameRepo(l.repo, c.n.repo));
  const work = [];
  for (const c of [
    ...workCheckouts(facts).map((w) => ({ n: w.nested, path: w.path, branch: w.branch })),
    ...checkouts.filter(onLinked),
  ])
    if (!work.some((o) => o.path === c.path)) work.push(c);
  const tabs = work.map((c) => ({
    key: `tab:${c.path}`,
    title: `New tab in ${c.n.repo.name}`,
    // The folder only when it reads differently from the branch.
    detail: sameName(basename(c.path), c.branch) ? c.branch : `${c.branch} · ${basename(c.path)}`,
    target: { tab: { space: sp.id, folder: c.path, name: c.n.repo.name } },
  }));
  const missing = linked
    .filter((l) => !checkouts.some((c) => c.branch === l.branch && sameRepo(c.n.repo, l.repo)))
    .map((l) => ({
      l,
      pr: inputs.prs?.[prKey(l.repo, l.branch)]?.pr,
      n: nested.find((n) => sameRepo(n.repo, l.repo)),
    }))
    .filter(({ pr, n }) => n && OPEN.has(pr?.state));
  const checkout = missing.map(({ l, pr, n }) => ({
    key: `checkout:${n.repo.owner}/${n.repo.name}#${pr.number}`,
    title: `Check out #${pr.number}`,
    detail: `${n.repo.name} · ${l.branch}`,
    target: {
      checkout: {
        space: sp.id,
        name: n.repo.name,
        branch: l.branch,
        project: { primary: n.primary, machine: sp.machine ?? null },
      },
    },
  }));
  return [...tabs, ...checkout];
}

const OPEN = new Set(["open", "draft"]);

// Another PR of the space: open it, and its review app when it has one.
function otherPrActions(inputs, { pr, repo }) {
  if (!pr.url) return [];
  const id = repo ? `${repo.owner}/${repo.name}#${pr.number}` : `#${pr.number}`;
  const details = repo ? inputs.details?.[detailKey(repo, pr.number)] : null;
  return [
    {
      key: `pr:${id}`,
      title: "Open pull request",
      detail: prDetail(pr, repo, true),
      target: { url: pr.url },
    },
    details?.reviewApp && {
      key: `review-app:${id}`,
      title: "Open review app",
      detail: `${repo.name} #${pr.number} · ${details.reviewApp}`,
      target: { url: details.reviewApp },
    },
  ].filter(Boolean);
}

const rank = (state) => {
  const i = CHECK_STATES.indexOf(state);
  return i < 0 ? CHECK_STATES.length : i;
};

// Two checks can share a name: the key counts them, in the order GitHub gave
// them, so it doesn't change when a check's state does.
function sortChecks(checks) {
  const seen = new Map();
  return checks
    .map((c) => {
      const n = seen.get(c.name) ?? 0;
      seen.set(c.name, n + 1);
      return { key: `check:${c.name}:${n}`, name: c.name, state: c.state, url: c.url };
    })
    .sort((a, b) => rank(a.state) - rank(b.state) || a.name.localeCompare(b.name));
}

// `2 failed, 3 passed`, in the order the checks are listed.
function counts(checks) {
  return CHECK_STATES.map((s) => [s, checks.filter((c) => c.state === s).length])
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `${n} ${s}`)
    .join(", ");
}
