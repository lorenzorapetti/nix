// Refresh plan: which calls a refresh makes, from what the cache holds. Pure.
//
//   projects(spaces, git, prs, linked)             -> Project[]
//   plan(cache, outcomes, projects, now, { forcedAt, scope, assigned, pulls }) -> Plan
//   onlyCooling(plan)                              -> boolean
//   recordOutcome(outcomes, key, result, now, forced, scope) -> outcomes
//   pullsOutcome(set, tab, repo) / pullsOutcomeSet(key)     a PR search's
//          outcome key, and the credential set it names back
//
// Project  { key, repo: { owner, name } | null, repos, branches: string[], machine,
//          primary, label, clues: Clues[], captured?, sets? }
//          repos: its repo and its nested repositories' on GitHub
//          (git-facts.js reposOf), from the space that names the most;
//          nestedBranches: [{ repo, branch }], the branches its spaces'
//          work checkouts are on, and those the PRs of their issues are
//          on (linked-prs.js linkedSources), whose PRs are looked up too
//          linked: [{ key, repos }], its spaces' issue keys to search
//          GitHub for (linked-prs.js), each with the repositories to search
//          branches: its spaces' and its worktrees with no space's (git-facts.js
//          worktreesWithoutSpace: the ones rows.js draws), default
//          branch left out; clues: what each one's issue key is read from
//          (issue-keys.js); captured: this switcher copy holds
//          the project environment; sets: its credential sets
//          (project-env.js), the Jira one when left out
// Plan     { gh: [{ repo, branches }], details: [{ key, id, gate }], linked: [{ key, repos }],
//          capture: projectKey[], prefixes: [{ set, project }],
//          issues: [{ set, project, keys }], assigned: [{ set, project }],
//          pulls: [{ set, project, tab, repo, key }], forced: key[], cooling: key[] }
//          gh: the one GraphQL query's lookups, [] for no call; details: the
//          PRs the second GraphQL query fetches check links and deployments
//          for (github.js detailsQuery), [] for no call; linked: the issue
//          keys whose PRs a search looks up (github.js linkedQuery), one
//          call for all, each key every ISSUE_TTL, sharing gh's outcome;
//          capture: the
//          projects whose environment a tracker call may need; prefixes and
//          issues: one call each per credential set, made with `project`'s
//          environment; assigned: the Issues tab's assigned issues, one
//          call per credential set (`github:<project>` for a project on
//          GitHub, its Jira one when acli is in its project environment,
//          its Linear one when it has a Linear key), planned only when
//          `assigned` is given: true for every project the plan sees (the
//          refresh of one project), or the keys of the
//          projects to plan them for (the switcher's while its Issues tab
//          shows); pulls: the Pull requests tab's PR searches, one per
//          PR group (github.js PR_TABS), planned only when `pulls` is given:
//          { project, repo }, a project's key (null on a standalone
//          space) and the repo to search, or null for every repository, or a
//          list of them (the refresh job's: every project's, in both repo
//          scopes); each
//          backs off on its own outcome `key` (pullsOutcome), per credential
//          set, PR group and project scope, waits GITHUB_TTL after a search and
//          TRACKER_BACKOFF after a failure; forced: the services and credential sets whose call
//          this plan forces; cooling: the ones a forced refresh couldn't force yet
// outcomes { [key]: Outcome }, key: a service and credential set, `gh` for
//          GitHub, `jira:<project>` for a project's Jira
// Outcome  { at, ok, failure, forced, forcedFor, limit, projects }   at: last
//          call; ok: last success; failure: the last call's, or null; forced:
//          last forced call for every project; forcedFor: { [projectKey]: at },
//          the last forced call for one project, under 30 s old; limit: gh's
//          { remaining, resetAt }; projects: the labels of the projects that
//          used it, for the footer
//
// A refresh runs in passes, linked PRs, then gh, then PR details, then capture, then prefixes,
// then issues, then assigned issues, planning again after each pass with what
// it brought. Assigned issues wait one ASSIGNED_TTL after a fetch,
// GitHub's and the PR searches one GITHUB_TTL after a fetch: the refresh
// (refresh.js) makes one call per GitHub account for all of them. Prefix and issue
// lookups of one credential set share its outcome.
//
// After a failure a tracker or a GitHub account waits TRACKER_BACKOFF, gh GH_BACKOFF. A forced refresh skips TTLs and
// that backoff, but forces a service at most once every 30 s (in between it
// plans as an unforced refresh), and never calls a rate limited one.
// `forcedAt` is the time the refresh was forced, or null (left out) for an
// unforced one: each pass of that refresh forces what it hasn't fetched since.
// `scope` is the project key of a plan for one project (the switcher's, for its footer and its ctrl-r),
// or null (left out) for every project. A refresh for one project cools down
// after a forced call for every project or for that one; a refresh for every
// project only after one for every project, since a call for one project
// didn't fetch the others.
//
// PR details are gated, not timed: an open PR a space points to gets them
// when they were never fetched, when its head commit, CI state or deployment
// count differs from what they were fetched with, or while its CI is
// pending. They share gh's outcome, so they wait while gh backs off or is
// rate limited; a forced refresh doesn't bypass the gate.

import {
  isDefaultBranch,
  projectKey,
  prSources,
  reposOf,
  worktreesWithoutSpace,
} from "./git-facts.js";
import { detailKey, PR_TABS, prKey } from "./github.js";
import { hasCandidate, resolveKey } from "./issue-keys.js";
import { linkedSources, searchKey } from "./linked-prs.js";
import { credentialSets, githubSet, serviceOf } from "./project-env.js";

// Half a tick of the refresh job (refresh-job.js), so every tick looks every
// branch's PR up again, in the one GraphQL query, however long the run
// before it took to land them.
export const PR_TTL = 15_000;
// A failed gh call waits this long, not one PR_TTL.
export const GH_BACKOFF = 2 * 60_000;
// Jira and Linear are called every 2 minutes, for the issues the issue keys
// name and for the assigned issues: on the same tick, so a tracker that
// answers both in one call (io.js TRACKERS both) gets one.
export const ISSUE_TTL = 2 * 60_000;
export const ASSIGNED_TTL = ISSUE_TTL;
// A failed tracker call, or a failed GitHub account call, waits this long.
export const TRACKER_BACKOFF = 5 * 60_000;
export const PREFIX_TTL = 24 * 60 * 60_000;
// A GitHub account's one call (github.js accountArgs) brings its projects'
// assigned issues and PR searches: half a tick of the refresh job, like PR_TTL,
// so every tick makes it. A failed one waits like an assigned issues call.
export const GITHUB_TTL = PR_TTL;
export const COOLDOWN = 30_000;
// gh counts as rate limited below this many points, until resetAt.
const GH_RESERVE = 100;
// Jira and Linear give no Retry-After through herdr-app: a fixed wait.
export const RATE_LIMIT_WAIT = 60_000;

/** The projects the open spaces sit in, with the branches they and the
 *  project's worktrees are on and their issue key clues: one per space, then
 *  one per worktree with no space. A space outside git (standalone) belongs
 *  to none. */
export function projects(spaces, git, prs = {}, linked = {}) {
  const byKey = new Map();
  // A checkout's branch and clue: `name` is its space's, null for a worktree
  // with no space.
  const add = (p, facts, branch, name, stale) => {
    const onDefault = isDefaultBranch({ ...facts, branch });
    if (branch && !onDefault && !p.branches.includes(branch)) p.branches.push(branch);
    const own = facts.repo && branch && !onDefault ? prs[prKey(facts.repo, branch)]?.pr : null;
    // A space's PR may be its nested checkouts' (rows.js prOf).
    const nested = name ? prSources({ ...facts, repo: null }) : [];
    const pr = own ?? nested.map((n) => prs[prKey(n.repo, n.branch)]?.pr).find(Boolean);
    p.clues.push({ prTitle: pr?.title ?? null, branch, name, stale });
  };
  for (const sp of spaces) {
    const facts = git[sp.id];
    if (!facts) continue;
    const key = projectKey(sp, facts);
    if (!byKey.has(key)) {
      byKey.set(key, {
        key,
        repo: facts.repo,
        repos: reposOf(facts),
        branches: [],
        nestedBranches: [],
        linked: [],
        machine: sp.machine ?? null,
        primary: facts.primary,
        label: facts.repo?.name ?? facts.primary.split("/").pop(),
        clues: [],
      });
    }
    const p = byKey.get(key);
    // Facts cached before nested repositories were read have none.
    if (reposOf(facts).length > p.repos.length) p.repos = reposOf(facts);
    for (const n of [...prSources({ ...facts, repo: null }), ...linkedSources(facts, linked)])
      if (!p.nestedBranches.some((o) => o.branch === n.branch && sameRepo(o.repo, n.repo)))
        p.nestedBranches.push(n);
    const issueKey = searchKey(facts);
    if (issueKey) {
      if (!p.linked.some((l) => l.key === issueKey)) p.linked.push({ key: issueKey, repos: [] });
      const l = p.linked.find((o) => o.key === issueKey);
      for (const r of reposOf(facts)) if (!l.repos.some((o) => sameRepo(o, r))) l.repos.push(r);
    }
    add(p, facts, facts.branch, sp.name, Boolean(facts.stale && !facts.root));
  }
  // The worktrees with no space rows.js draws, in its order: none for a
  // project with only worktree spaces open, so none is looked up.
  for (const [key, { from, worktrees }] of worktreesWithoutSpace(spaces, git))
    for (const w of worktrees) add(byKey.get(key), from.facts, w.branch, null, false);
  return [...byKey.values()];
}

/** The outcomes after a call to the service and credential set `key` (`gh`
 *  for GitHub) ended at `now` with `result`: { failure, rateLimit?, projects? },
 *  forced or not, by a refresh for the project `scope` or for every one (null). */
export function recordOutcome(outcomes, key, result, now, forced, scope = null) {
  const before = outcomes[key] ?? {};
  // Only cooldowns still running: the rest would only grow the cache.
  const forcedFor = Object.fromEntries(
    Object.entries(before.forcedFor ?? {}).filter(([, at]) => now - at < COOLDOWN),
  );
  if (forced && scope) forcedFor[scope] = now;
  return {
    ...outcomes,
    [key]: {
      at: now,
      ok: result.failure ? (before.ok ?? null) : now,
      failure: result.failure ?? null,
      forced: forced && !scope ? now : (before.forced ?? null),
      forcedFor,
      limit: result.rateLimit ?? before.limit ?? null,
      projects: result.projects ?? before.projects ?? [],
    },
  };
}

/** The last forced call a refresh for the project `scope`, or for every
 *  project (null), cools down after, or null. */
export function lastForced(o, scope = null) {
  const own = scope ? (o?.forcedFor?.[scope] ?? null) : null;
  const all = o?.forced ?? null;
  return own == null ? all : all == null ? own : Math.max(own, all);
}

const backingOff = (o, ttl, now) => Boolean(o?.failure) && now - o.at < ttl;
/** Whether a refresh forced at `forcedAt` for `scope` comes under 30 s after
 *  the last forced call before it. */
export function cooling(o, forcedAt, scope = null) {
  const last = lastForced(o, scope);
  return last != null && last < forcedAt && forcedAt - last < COOLDOWN;
}
/** When gh's rate limit lifts, or null when it isn't rate limited. */
export function ghLimitedUntil(o, now) {
  const l = o?.limit;
  return l && l.remaining < GH_RESERVE && now < l.resetAt ? l.resetAt : null;
}
/** When a credential set's rate limit lifts, or null. */
export function setLimitedUntil(o, now) {
  const until = o?.failure?.kind === "rate_limited" ? o.at + RATE_LIMIT_WAIT : null;
  return until && now < until ? until : null;
}

export function plan(
  cache,
  outcomes,
  projects,
  now,
  { forcedAt = null, scope = null, assigned = false, pulls = null } = {},
) {
  const out = {
    gh: [],
    details: [],
    linked: [],
    capture: [],
    prefixes: [],
    issues: [],
    assigned: [],
    pulls: [],
    forced: [],
    cooling: [],
  };
  const forcing = { forcedAt, scope };
  ghPlan(cache, outcomes.gh, projects, now, forcing, out);
  trackerPlan(cache, outcomes, projects, now, forcing, out);
  if (assigned) {
    const theirs = assigned === true ? projects : projects.filter((p) => assigned.includes(p.key));
    assignedPlan(cache, outcomes, theirs, now, forcing, out);
  }
  if (pulls) pullsPlan(cache, outcomes, projects, now, forcing, pulls, out);
  return out;
}

/** The credential set a PR search runs with: the project's GitHub, gh run
 *  with its project environment, or `gh`, herdr-app's own, for a standalone
 *  space (null). */
export const pullsSet = (projectKey) => (projectKey ? githubSet(projectKey) : "gh");

/** Where a PR search is cached in its credential set's entries:
 *  `<tab>@<owner>/<name>` in the focused project's scope, `<tab>@all` in
 *  every repository's. */
export const pullsEntry = (tab, repo) => `${tab}@${repo ? `${repo.owner}/${repo.name}` : "all"}`;

/** The outcome a PR search backs off by: `pulls:<entry>:<set>`. Its
 *  service is none (project-env.js serviceOf), so no other tab's footer
 *  reads it; the set comes last, so the cache finds its project. */
export const pullsOutcome = (set, tab, repo) => `pulls:${pullsEntry(tab, repo)}:${set}`;

/** The credential set of a PR search's outcome key (pullsOutcome), or null when
 *  `key` isn't one. An entry has no `:`; a set may. */
export const pullsOutcomeSet = (key) => /^pulls:[^:]*:(.*)$/.exec(key)?.[1] ?? null;

// The PR pass: one search per PR group, made with the project's environment
// (captured first) or herdr-app's on a standalone space. `wanted`: one
// { project, repo }, the project key or null, the repo or null for every
// repository, or a list of them, each search planned once.
function pullsPlan(cache, outcomes, projects, now, forcing, wanted, out) {
  for (const pulls of [wanted].flat())
    pullsPlanFor(cache, outcomes, projects, now, forcing, pulls, out);
}

function pullsPlanFor(cache, outcomes, projects, now, forcing, pulls, out) {
  const { forcedAt } = forcing;
  const set = pullsSet(pulls.project);
  const project = pulls.project ? projects.find((p) => p.key === pulls.project) : null;
  for (const { key: tab } of PR_TABS) {
    const key = pullsOutcome(set, tab, pulls.repo);
    if (out.pulls.some((l) => l.key === key)) continue;
    const o = outcomes[key];
    const s = standing(o, key, TRACKER_BACKOFF, setLimitedUntil(o, now), now, forcing, out);
    if (s === "skip") continue;
    const entry = cache.pulls?.[set]?.[pullsEntry(tab, pulls.repo)];
    const due = !entry || now - entry.at >= GITHUB_TTL || (s === "force" && entry.at < forcedAt);
    if (!due) continue;
    if (pulls.project && !project?.captured) {
      if (!out.capture.includes(pulls.project)) out.capture.push(pulls.project);
      continue;
    }
    out.pulls.push({ set, project: pulls.project, tab, repo: pulls.repo, key });
    if (s === "force") out.forced.push(key);
  }
}

/** The credential sets a project's assigned issues come from: its GitHub
 *  when its origin is on GitHub, and its Jira and its Linear when its last
 *  capture had them (acli on its PATH, a Linear key). */
export const assignedSets = (p) => [
  ...(p.repo ? [githubSet(p.key)] : []),
  ...(p.sets ?? credentialSets(p.key))
    .filter((s) => REVEALED.includes(s.service))
    .map((s) => s.key),
];

// The trackers only a project's environment can reveal it has.
const REVEALED = ["jira", "linear"];

// Assigned issue lookups, one per credential set, made with its project's
// environment: a project not captured yet is captured first. So is one whose
// last capture lacked a tracker only its environment can reveal (acli, a
// Linear key), since it may have it now.
function assignedPlan(cache, outcomes, projects, now, forcing, out) {
  const { forcedAt } = forcing;
  const lookups = new Map();
  for (const p of projects) {
    const known = new Set((p.sets ?? credentialSets(p.key)).map((s) => s.service));
    const unknown = REVEALED.some((t) => !known.has(t));
    if (!p.captured && unknown && !out.capture.includes(p.key)) out.capture.push(p.key);
    for (const set of assignedSets(p)) {
      if (lookups.has(set)) continue;
      const o = outcomes[set];
      const s = standing(o, set, TRACKER_BACKOFF, setLimitedUntil(o, now), now, forcing, out);
      if (s === "skip") continue;
      const entry = cache.assigned?.[set];
      const ttl = serviceOf(set) === "github" ? GITHUB_TTL : ASSIGNED_TTL;
      const due = !entry || now - entry.at >= ttl || (s === "force" && entry.at < forcedAt);
      if (!due) continue;
      if (!p.captured) {
        if (!out.capture.includes(p.key)) out.capture.push(p.key);
        continue;
      }
      lookups.set(set, { set, project: p.key });
      if (s === "force") out.forced.push(set);
    }
  }
  out.assigned = [...lookups.values()];
}

/** Whether a forced refresh's plan only meets cooldowns: something cools
 *  down, and there's nothing to call or capture. ctrl-r then starts nothing. */
export const onlyCooling = (p) =>
  p.cooling.length > 0 &&
  !p.gh.length &&
  !p.details.length &&
  !p.linked.length &&
  !p.capture.length &&
  !p.prefixes.length &&
  !p.issues.length &&
  !p.assigned.length &&
  !p.pulls.length;

// How one service or credential set stands for this plan: skipped (rate
// limited or backing off), forced, or due as usual.
function standing(o, key, ttl, limited, now, { forcedAt, scope }, out) {
  if (limited) return "skip";
  const cool = forcedAt != null && cooling(o, forcedAt, scope);
  if (cool) out.cooling.push(key);
  const force = forcedAt != null && !cool;
  if (!force && backingOff(o, ttl, now)) return "skip";
  return force ? "force" : "due";
}

function ghPlan(cache, o, projects, now, forcing, out) {
  const s = standing(o, "gh", GH_BACKOFF, ghLimitedUntil(o, now), now, forcing, out);
  if (s === "skip") return;
  out.gh = ghLookups(cache, projects, now, s === "force");
  if (s === "force" && out.gh.length) out.forced.push("gh");
  out.details = detailLookups(cache, projects);
  out.linked = linkedLookups(cache, projects, now, s === "force" ? forcing.forcedAt : null);
}

// The issue keys whose search is due, each once with every repository the
// projects carrying it search: never searched, past ISSUE_TTL, or searched
// before this forced refresh.
function linkedLookups(cache, projects, now, forcedAt) {
  const due = new Map();
  for (const p of projects)
    for (const { key, repos } of p.linked ?? []) {
      const entry = cache.linked?.[key];
      const stale =
        !entry || now - entry.at >= ISSUE_TTL || (forcedAt != null && entry.at < forcedAt);
      if (!stale) continue;
      if (!due.has(key)) due.set(key, { key, repos: [] });
      const l = due.get(key);
      for (const r of repos) if (!l.repos.some((o) => sameRepo(o, r))) l.repos.push(r);
    }
  return [...due.values()];
}

const OPEN = new Set(["open", "draft"]);

/** What a PR's details are gated on. */
export const gateOf = (pr) => ({
  head: pr.head ?? null,
  ci: pr.ci ?? null,
  deployments: pr.deployments ?? 0,
});

const sameGate = (a, b) => a?.head === b.head && a?.ci === b.ci && a?.deployments === b.deployments;

// Every branch a project's PRs are looked up for: [{ repo, branch }].
const lookedUp = (p) => [
  ...(p.repo ? p.branches.map((branch) => ({ repo: p.repo, branch })) : []),
  ...(p.nestedBranches ?? []),
];

const sameRepo = (a, b) =>
  `${a.owner}/${a.name}`.toLowerCase() === `${b.owner}/${b.name}`.toLowerCase();

function detailLookups(cache, projects) {
  const due = new Map();
  for (const p of projects) {
    for (const { repo, branch } of lookedUp(p)) {
      const pr = cache.prs[prKey(repo, branch)]?.pr;
      if (!pr?.id || !OPEN.has(pr.state)) continue;
      const key = detailKey(repo, pr.number);
      const gate = gateOf(pr);
      const cached = cache.details?.[key];
      if (cached && sameGate(cached.gate, gate) && pr.ci !== "pending") continue;
      due.set(key, { key, id: pr.id, gate });
    }
  }
  return [...due.values()];
}

function ghLookups(cache, projects, now, force) {
  const due = new Map();
  for (const p of projects) {
    for (const { repo, branch } of lookedUp(p)) {
      const repoKey = `${repo.owner}/${repo.name}`;
      const entry = cache.prs[prKey(repo, branch)];
      if (!force && entry && now - entry.at < PR_TTL) continue;
      if (!due.has(repoKey)) due.set(repoKey, { repo, branches: new Set() });
      due.get(repoKey).branches.add(branch);
    }
  }
  return [...due.values()].map(({ repo, branches }) => ({ repo, branches: [...branches].sort() }));
}

// Capture, prefix and issue lookups. A project with no key-shaped word costs
// nothing; one not captured yet is captured when one of its credential sets
// has a call due; a captured one gets its prefixes, then, with fresh
// prefixes, its issues.
function trackerPlan(cache, outcomes, projects, now, forcing, out) {
  const { forcedAt } = forcing;
  const standings = new Map();
  const standOf = (set) => {
    if (!standings.has(set)) {
      const o = outcomes[set];
      standings.set(
        set,
        standing(o, set, TRACKER_BACKOFF, setLimitedUntil(o, now), now, forcing, out),
      );
    }
    return standings.get(set);
  };
  // Fetched before this forced refresh, or past its TTL.
  const due = (entry, ttl, set) =>
    !entry || now - entry.at >= ttl || (standOf(set) === "force" && entry.at < forcedAt);

  const prefixes = new Map();
  const issues = new Map();
  for (const p of projects) {
    if (!p.clues.some(hasCandidate)) continue;
    const sets = (p.sets ?? credentialSets(p.key))
      .map((s) => s.key)
      .filter((s) => standOf(s) !== "skip");
    const prefixDue = sets.filter((s) => due(cache.prefixes?.[s], PREFIX_TTL, s));
    const known = sets
      .filter((s) => !prefixDue.includes(s) && cache.prefixes?.[s])
      .map((s) => ({ set: s, prefixes: cache.prefixes[s].prefixes }));
    const keysDue = new Map();
    for (const clues of p.clues) {
      const found = resolveKey(clues, known);
      for (const set of found?.sets ?? []) {
        if (!due(cache.issues?.[set]?.[found.key], ISSUE_TTL, set)) continue;
        if (!keysDue.has(set)) keysDue.set(set, new Set());
        keysDue.get(set).add(found.key);
      }
    }
    if (!p.captured) {
      if (prefixDue.length || keysDue.size) out.capture.push(p.key);
      continue;
    }
    for (const set of prefixDue) if (!prefixes.has(set)) prefixes.set(set, { set, project: p.key });
    for (const [set, keys] of keysDue) {
      if (!issues.has(set)) issues.set(set, { set, project: p.key, keys: new Set() });
      for (const k of keys) issues.get(set).keys.add(k);
    }
  }
  out.prefixes = [...prefixes.values()];
  out.issues = [...issues.values()].map((l) => ({ ...l, keys: [...l.keys].sort(keyOrder) }));
  const called = new Set([...prefixes.keys(), ...issues.keys()]);
  for (const set of called) if (standOf(set) === "force") out.forced.push(set);
}

// ABC-2 before ABC-12.
const keyOrder = (a, b) => a.localeCompare(b, "en", { numeric: true });
