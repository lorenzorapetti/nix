// Linked pull requests: the PRs a space's issue has, wherever their
// branches are, found by searching GitHub for its issue key. Pure.
//
//   searchKey(facts)            -> the issue key a space's PRs are searched
//                                  by, or null
//   linkedSources(facts, linked) -> [{ repo, branch }]   the branches its
//                                  issue's PRs are on, in its repositories
//   linkedKeys(spaces, git)     -> [{ key, repos }]   every open space's
//                                  search, each key once with every repo
//
// linked  { [key]: { heads: [{ repo, branch }], at } }   the cache's: what the
//         last search for the key found, the PRs' head branches in their
//         repositories (github.js parseLinked)
//
// Jira and Linear link a PR to an issue by the issue key in its title or
// branch, as GitHub's integrations match them. Searching GitHub for the key
// in the space's own repository and its nested ones finds the same PRs,
// whichever tracker the issue is on, with no call to the tracker: a PR
// whose branch has no work checkout, one being reviewed, shows too. Its
// branch then joins the space's PR lookups (git-facts.js prSources), so
// the PR is fetched, cached and drawn like any other.

import { isDefaultBranch, reposOf } from "./git-facts.js";
import { keyWords } from "./issue-keys.js";

/** The first issue-key-shaped word of the space's branch, uppercased: the
 *  word its work checkouts match on too. None on the default branch, nor
 *  for a space with no repository on GitHub to search. */
export function searchKey(facts) {
  if (!facts?.branch || isDefaultBranch(facts) || !reposOf(facts).length) return null;
  return keyWords(facts.branch)[0] ?? null;
}

const sameRepo = (a, b) =>
  `${a.owner}/${a.name}`.toLowerCase() === `${b.owner}/${b.name}`.toLowerCase();

/** The branches the PRs of the space's issue are on, in the repositories
 *  the space has, from the last search for its key.
 *  @returns {{ repo: { owner: string, name: string }, branch: string }[]} */
export function linkedSources(facts, linked) {
  const key = searchKey(facts);
  const heads = key ? (linked?.[key]?.heads ?? []) : [];
  const repos = reposOf(facts);
  return heads
    .map((h) => ({ repo: repos.find((r) => sameRepo(r, h.repo)), branch: h.branch }))
    .filter((h) => h.repo && h.branch);
}

/** The searches the open spaces need: one per issue key, in the order
 *  found, with every repository of the spaces that carry it. */
export function linkedKeys(spaces, git) {
  const byKey = new Map();
  for (const sp of spaces) {
    const facts = git[sp.id];
    const key = searchKey(facts);
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, { key, repos: [] });
    const entry = byKey.get(key);
    for (const r of reposOf(facts))
      if (!entry.repos.some((o) => sameRepo(o, r))) entry.repos.push(r);
  }
  return [...byKey.values()];
}
