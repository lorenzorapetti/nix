// The switcher's file cache, as text. Pure: the I/O module reads and writes
// the file. A missing or corrupt file reads as empty, so the switcher
// recovers on its own. Only credential set names and fingerprints reach it,
// never a project environment.

import { projectKey, prSources } from "./git-facts.js";
import { detailKey, prKey } from "./github.js";
import { linkedSources, searchKey } from "./linked-prs.js";
import { pullsOutcomeSet } from "./refresh-plan.js";

/** @typedef {{ pr: object | null, at: number }} PrEntry  pr null: no PR; at: when fetched */
/** @typedef {{ git: Record<string, import("./git-facts.js").GitFacts | null>,
 *   prs: Record<string, PrEntry>, viewer: string | null,
 *   outcomes: Record<string, object>,
 *   prefixes: Record<string, { prefixes: string[], at: number }>,
 *   issues: Record<string, Record<string, { issue: object | null, at: number }>>,
 *   credentials: Record<string, { service: string, key: string }[]>,
 *   details: Record<string, DetailEntry>,
 *   assigned: Record<string, AssignedEntry>,
 *   pulls: Record<string, Record<string, PullsEntry>>,
 *   linked: Record<string, { heads: { repo: object, branch: string }[], at: number }> }} Cache
 *  outcomes: per service and credential set (refresh-plan.js), and `goto`,
 *  the last failed go-to as an older build kept it (now in memory only). prefixes: per credential
 *  set; issues: per credential set and key, issue null: not found.
 *  credentials: each project's credential sets (project-env.js) from its
 *  last capture, so a later open knows its Linear set before capturing.
 *  details: per PR (github.js detailKey), its check links and review app.
 *  assigned: per credential set, the Issues tab's assigned issues.
 *  pulls: per credential set (`gh` for herdr-app's own), then per PR search
 *  and project scope (refresh-plan.js pullsEntry), the Pull requests tab's
 *  PRs. linked: per issue key, the head branches of the PRs a search found
 *  for it (linked-prs.js). */
/** @typedef {{ prs: object[], at: number }} PullsEntry
 *  prs: as the search gave them, newest update first (github.js pullsOf). */
/** @typedef {{ enabled: boolean, issues: object[], at: number }} AssignedEntry
 *  enabled: whether the tracker has issues for the project (a GitHub repo
 *  can turn them off); issues: most recently updated first (github.js
 *  parseAssigned). */
/** @typedef {{ gate: { head: string | null, ci: string | null, deployments: number },
 *   checks: { name: string, state: string, url: string | null }[],
 *   reviewApp: string | null, at: number }} DetailEntry
 *  gate: what the PR looked like when its details were fetched (refresh-plan.js). */

// The sections, each a map by key but `viewer`, a login or null.
const MAPS = [
  "git",
  "prs",
  "outcomes",
  "prefixes",
  "issues",
  "credentials",
  "details",
  "assigned",
  "pulls",
  "linked",
];

/** @returns {Cache} */
export function emptyCache() {
  return { ...Object.fromEntries(MAPS.map((s) => [s, {}])), viewer: null };
}

/** Whether a cache has every section: one an older build left in memory may not.
 *  @param {Cache | null | undefined} cache */
export const isWhole = (cache) =>
  isObject(cache) && "viewer" in cache && MAPS.every((s) => isObject(cache[s]));

/** The file's cache with this copy's entries laid over it, section by section:
 *  what a write does when someone else wrote the file in between.
 *  @param {Cache} theirs @param {Cache} mine @returns {Cache} */
export function mergeCache(theirs, mine) {
  return {
    ...Object.fromEntries(MAPS.map((s) => [s, { ...theirs[s], ...mine[s] }])),
    viewer: mine.viewer ?? theirs.viewer,
  };
}

/** The cache once the worktree in `folder` of the project `project`
 *  (git-facts.js projectKey) is removed: gone from the git facts of every
 *  space of that project, so its row leaves the list before the next git
 *  run. `spaces`: the open ones, for their machines.
 *  @param {Cache} cache @param {{ id: string, machine?: string | null }[]} spaces
 *  @param {string} project @param {string} folder @returns {Cache} */
export function dropWorktree(cache, spaces, project, folder) {
  const git = { ...cache.git };
  for (const sp of spaces) {
    const facts = git[sp.id];
    if (!facts?.worktrees || projectKey(sp, facts) !== project) continue;
    git[sp.id] = { ...facts, worktrees: facts.worktrees.filter((w) => w.path !== folder) };
  }
  return { ...cache, git };
}

/** @param {string | null} text @returns {Cache} */
export function readCache(text) {
  if (text == null) return emptyCache();
  try {
    const data = JSON.parse(text);
    if (!isObject(data) || !isObject(data.git)) return emptyCache();
    const cache = Object.fromEntries(MAPS.map((s) => [s, isObject(data[s]) ? data[s] : {}]));
    return {
      ...cache,
      pulls: unshare(cache.pulls),
      viewer: typeof data.viewer === "string" ? data.viewer : null,
    };
  } catch {
    return emptyCache();
  }
}

/** Entries for spaces that are no longer open are dropped, and so are the
 *  PRs of branches no open space or worktree of its project is on, the details
 *  of PRs none of them points to, and the prefixes, issues and outcomes
 *  of credential sets no open project uses.
 *  @param {Cache} cache @param {string[]} openSpaceIds @returns {string} */
export function writeCache(cache, openSpaceIds) {
  const open = new Set(openSpaceIds);
  const git = Object.fromEntries(Object.entries(cache.git).filter(([id]) => open.has(id)));
  const facts = Object.values(git).filter(Boolean);
  // Each open space's branch and its project's worktrees' (git-facts.js), so
  // a worktree with no space keeps its PR while a space of its project is open.
  // A space's nested checkouts' branches too (git-facts.js prSources).
  const branches = [
    ...facts
      .filter((f) => f.repo)
      .flatMap((f) =>
        [f.branch, ...(f.worktrees ?? []).map((w) => w.branch)].map((b) => [f.repo, b]),
      ),
    ...facts.flatMap((f) => prSources({ ...f, repo: null }).map((s) => [s.repo, s.branch])),
    // And the branches of their issues' PRs (linked-prs.js).
    ...facts.flatMap((f) => linkedSources(f, cache.linked).map((s) => [s.repo, s.branch])),
  ].filter(([, branch]) => branch);
  // The searches of the issue keys an open space carries.
  const keys = new Set(facts.map(searchKey).filter(Boolean));
  const linked = Object.fromEntries(
    Object.entries(cache.linked ?? {}).filter(([key]) => keys.has(key)),
  );
  const live = new Set(branches.map(([repo, branch]) => prKey(repo, branch)));
  const prs = Object.fromEntries(Object.entries(cache.prs ?? {}).filter(([k]) => live.has(k)));
  const pointed = new Set();
  for (const [repo, branch] of branches) {
    const pr = prs[prKey(repo, branch)]?.pr;
    if (pr) pointed.add(detailKey(repo, pr.number));
  }
  const details = Object.fromEntries(
    Object.entries(cache.details ?? {}).filter(([k]) => pointed.has(k)),
  );
  // A project key, and so a Jira or GitHub credential set, ends with the project's git
  // common dir. A Linear credential set stays while an open project uses it.
  const projects = [...new Set(facts.map((f) => f.project))];
  const openProject = (key) => projects.some((p) => key.endsWith(`:${p}`));
  const credentials = Object.fromEntries(
    Object.entries(cache.credentials ?? {}).filter(([k]) => openProject(k)),
  );
  const usedSets = new Set(Object.values(credentials).flatMap((sets) => sets.map((s) => s.key)));
  const openSet = ([set]) =>
    /^(jira|github):/.test(set)
      ? openProject(set)
      : !set.startsWith("linear:") || usedSets.has(set);
  const prefixes = Object.fromEntries(Object.entries(cache.prefixes ?? {}).filter(openSet));
  const issues = Object.fromEntries(Object.entries(cache.issues ?? {}).filter(openSet));
  const assigned = Object.fromEntries(Object.entries(cache.assigned ?? {}).filter(openSet));
  // herdr-app's own gh (`gh`) belongs to no project: its PR searches stay.
  const pulls = Object.fromEntries(Object.entries(cache.pulls ?? {}).filter(openSet));
  // gh's outcome and the last go-to belong to no credential set: they stay.
  // A PR search's outcome goes with its credential set.
  const outcomeKept = ([key]) => openSet([pullsOutcomeSet(key) ?? key]);
  const outcomes = Object.fromEntries(Object.entries(cache.outcomes ?? {}).filter(outcomeKept));
  const viewer = cache.viewer ?? null;
  const text = {
    git,
    prs,
    viewer,
    outcomes,
    prefixes,
    issues,
    credentials,
    details,
    assigned,
    pulls,
    linked,
  };
  return `${JSON.stringify({ ...text, pulls: share(pulls) })}\n`;
}

// herdr-app writes no file over 1 MiB (#195). The PR searches in every
// repository come from one call per GitHub account, so each project of the
// account has the same entry: the file keeps the first credential set's,
// and the others say which set has it, as { same: <set> }.
function share(pulls) {
  const first = new Map();
  return Object.fromEntries(
    Object.entries(pulls).map(([set, entries]) => [
      set,
      Object.fromEntries(
        Object.entries(entries).map(([name, entry]) => {
          const id = `${name}\0${JSON.stringify(entry)}`;
          if (first.has(id)) return [name, { same: first.get(id) }];
          first.set(id, set);
          return [name, entry];
        }),
      ),
    ]),
  );
}

// The PR searches as the file gives them, each { same } replaced by the
// entry it names; one that names nothing there is dropped.
function unshare(pulls) {
  const out = {};
  for (const [set, entries] of Object.entries(pulls)) {
    if (!isObject(entries)) continue;
    out[set] = {};
    for (const [name, entry] of Object.entries(entries)) {
      const kept = typeof entry?.same === "string" ? pulls[entry.same]?.[name] : entry;
      if (isObject(kept) && typeof kept.same !== "string") out[set][name] = kept;
    }
  }
  return out;
}

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
