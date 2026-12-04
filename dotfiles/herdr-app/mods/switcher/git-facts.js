// Git facts: what git says about the checkout a space sits in. Pure: takes
// the text of five git commands, returns data.
//
//   revParse      git rev-parse --path-format=absolute --show-toplevel --git-common-dir
//   originHead    git symbolic-ref refs/remotes/origin/HEAD   ("" when unset)
//   originUrl     git remote get-url origin                   ("" when no origin)
//   worktreeList  git worktree list --porcelain
//   lastCommits   git log --no-walk --format='%H %ct' over every worktree's HEAD
//   nested        for each `.git` found up to 3 folders inside the checkout
//                 (io.js GIT): NESTED_RECORD, then its rev-parse, origin
//                 HEAD, origin URL, branch, folder in the checkout and
//                 worktree list, each after NESTED_FIELD (undefined when
//                 not read)
//
// projectKey(space, facts) names the project a space's checkout belongs to.
// worktreesWithoutSpace(spaces, git) gives each project's worktrees with no
// space, for the rows and for the refresh plan's lookups. workCheckouts(facts)
// gives the nested checkouts and worktrees a space works in, whose PRs are
// the space's.

/** @typedef {{ owner: string, name: string }} Repo */
/** @typedef {{ path: string, branch: string | null, committedAt: number | null }} Worktree
 *  A linked worktree of the project. branch null: detached; committedAt: its
 *  last commit, ms since the epoch, null when its branch ref is gone. */
/** @typedef {{ project: string, checkout: string, primary: string, root: boolean,
 *   branch: string | null, defaultBranch: string | null, repo: Repo | null,
 *   stale: boolean, worktrees?: Worktree[], nested?: Nested[] }} GitFacts
 *  worktrees: the project's linked worktrees, this checkout's own included,
 *  without the primary checkout and the ones git marks prunable. Facts cached
 *  by a build from before them have none: not read yet. nested: the
 *  project's nested repositories; none when not read. */
/** @typedef {{ path: string, project: string, primary: string, at: string | null,
 *   branch: string | null, repo: Repo | null, defaultBranch: string | null,
 *   worktrees?: { path: string, branch: string | null }[] }} Nested
 *  A nested repository: a git repository up to 3 folders inside a checkout,
 *  followed through symlinks. path: the toplevel of its checkout there;
 *  project: its git common dir, as a space opened there would have it;
 *  primary: its primary checkout; at: where it sits in the checkout, as
 *  `projects/<name>`; branch: its checkout's, null when detached;
 *  worktrees: its linked worktrees, wherever they are, without its primary
 *  checkout and the ones git marks prunable, none when not read. */
/** @typedef {{ repo: Repo, branch: string, path: string, nested: Nested }} WorkCheckout
 *  A checkout of a nested repository a space works in (workCheckouts). */

import { keyWords } from "./issue-keys.js";

/** What separates the nested repositories in the git output, and each one's
 *  fields. */
export const NESTED_RECORD = "@@sheepdog-nested@@";
export const NESTED_FIELD = "@@sheepdog-field@@";

/** @param {{ revParse: string, originHead: string, originUrl: string, worktreeList: string,
 *   lastCommits?: string, nested?: string }} out
 *  @returns {GitFacts} */
export function gitFacts({
  revParse,
  originHead,
  originUrl,
  worktreeList,
  lastCommits = "",
  nested,
}) {
  const [checkout, project] = revParse.trim().split("\n");
  const worktrees = parseWorktrees(worktreeList);
  const primary = worktrees[0]?.path ?? checkout;
  const mine = worktrees.find((w) => w.path === checkout);
  // One line per commit, `<hash> <seconds>`; a HEAD of all zeros has none.
  const committed = new Map(
    lastCommits
      .split("\n")
      .map((line) => line.trim().split(" "))
      .filter(([hash, seconds]) => hash && seconds)
      .map(([hash, seconds]) => [hash, Number(seconds) * 1000]),
  );
  return {
    project,
    checkout,
    primary,
    root: checkout === primary,
    branch: mine?.branch ?? null,
    defaultBranch: defaultBranchOf(originHead),
    repo: githubRepo(originUrl.trim()),
    stale: Boolean(mine && (mine.prunable || (mine.branch && mine.unborn))),
    worktrees: worktrees
      .slice(1)
      .filter((w) => !w.prunable)
      .map((w) => ({ path: w.path, branch: w.branch, committedAt: committed.get(w.head) ?? null })),
    ...(nested !== undefined && { nested: parseNested(nested, project) }),
  };
}

const defaultBranchOf = (originHead) =>
  originHead.trim().replace(/^refs\/remotes\/origin\//, "") || null;

/** The nested repositories in the git output's last section, in the order
 *  found, each once by its common dir, the project's own (one of its linked
 *  worktrees) left out.
 *  @param {string} text @param {string} own the project's common dir
 *  @returns {Nested[]} */
export function parseNested(text, own) {
  const byProject = new Map();
  for (const record of text.split(`${NESTED_RECORD}\n`).slice(1)) {
    const [revParse = "", originHead = "", originUrl = "", branch = "", at = "", worktreeList] =
      record.split(`${NESTED_FIELD}\n`);
    const [path, project] = revParse.trim().split("\n");
    if (!path || !project || project === own || byProject.has(project)) continue;
    byProject.set(project, {
      path,
      project,
      primary: project.endsWith("/.git") ? project.slice(0, -5) : path,
      at: at.trim() || null,
      branch: branch.trim() || null,
      repo: githubRepo(originUrl.trim()),
      defaultBranch: defaultBranchOf(originHead),
      ...(worktreeList !== undefined && {
        worktrees: parseWorktrees(worktreeList)
          .slice(1)
          .filter((w) => !w.prunable)
          .map((w) => ({ path: w.path, branch: w.branch })),
      }),
    });
  }
  return [...byProject.values()];
}

/** Where a checkout's pull request may be: its own branch in its repo, then
 *  each work checkout's branch in its repository (workCheckouts), each once,
 *  the default branches left out (they'd match an unrelated PR from a
 *  fork's `main`).
 *  @param {GitFacts | null | undefined} facts
 *  @returns {{ repo: Repo, branch: string }[]} */
export function prSources(facts) {
  if (!facts) return [];
  const own = facts.repo && facts.branch && !isDefaultBranch(facts) ? [facts] : [];
  const out = [];
  for (const c of [...own, ...workCheckouts(facts)])
    if (!out.some((o) => o.branch === c.branch && sameRepo(o.repo, c.repo)))
      out.push({ repo: c.repo, branch: c.branch });
  return out;
}

/** The checkouts of its nested repositories a space works in, in the order
 *  found: each nested checkout that's on a branch of its own, then each
 *  linked worktree of a nested repository on the space's branch, or on a
 *  branch carrying an issue-key-shaped word the space's branch carries
 *  (`sam/abc-12/login` and `ABC-12-login`). A workspace may link its
 *  nested repositories to their primary checkouts, on their default
 *  branches, and keep the change in a worktree of one: that worktree is
 *  the space's. Nested repositories not on GitHub have none, nor does a
 *  space on its default branch beyond its nested checkouts.
 *  @param {GitFacts | null | undefined} facts @returns {WorkCheckout[]} */
export function workCheckouts(facts) {
  if (!facts) return [];
  const own = facts.branch && !isDefaultBranch(facts) ? facts.branch : null;
  const keys = own ? keyWords(own) : [];
  const matches = (branch) => branch === own || keyWords(branch).some((k) => keys.includes(k));
  const out = [];
  for (const n of facts.nested ?? []) {
    if (!n.repo) continue;
    const add = (path, branch) => {
      if (!branch || isDefaultBranch({ branch, defaultBranch: n.defaultBranch })) return;
      if (out.some((c) => c.path === path)) return;
      out.push({ repo: n.repo, branch, path, nested: n });
    };
    add(n.path, n.branch);
    if (own)
      for (const w of n.worktrees ?? []) if (w.branch && matches(w.branch)) add(w.path, w.branch);
  }
  return out;
}

const sameRepo = (a, b) =>
  `${a.owner}/${a.name}`.toLowerCase() === `${b.owner}/${b.name}`.toLowerCase();

/** The repositories on GitHub a project's facts name: its own, then its
 *  nested ones', each once.
 *  @param {GitFacts | null | undefined} facts @returns {Repo[]} */
export const reposOf = (facts) =>
  uniqueRepos([facts?.repo, ...(facts?.nested ?? []).map((n) => n.repo)].filter(Boolean));

/** Repos, each once, in their order: GitHub's names ignore case.
 *  @param {Repo[]} repos @returns {Repo[]} */
export function uniqueRepos(repos) {
  const seen = new Set();
  return repos.filter((r) => {
    const id = `${r.owner}/${r.name}`.toLowerCase();
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** A checkout whose folder is gone: git can't run there, so keep what git
 *  said before and mark it stale. No facts before means none now.
 *  @param {GitFacts | null | undefined} before
 *  @returns {GitFacts | null} */
export function missingCheckout(before) {
  return before ? { ...before, stale: true } : null;
}

/** The key of the project a space's checkout belongs to: its machine and
 *  git common dir, `project:<machine>:<common dir>`, the machine empty on
 *  this one.
 *  @param {{ machine?: string | null }} space @param {GitFacts} facts */
export const projectKey = (space, facts) => `project:${space.machine ?? ""}:${facts.project}`;

/** Each project's worktrees with no space: the linked worktrees no open space
 *  has as its checkout, most recently committed first, then by path, under
 *  the project's key with `from`, the space and facts whose list they are.
 *  Git lists the same worktrees in every space of a project, so one space's
 *  does: the first in `spaces` that isn't stale, since a stale one keeps what
 *  git said before. A space with no git facts (its git run failed, or hasn't
 *  landed) still sits in its folder: a worktree that folder is, or is in, on
 *  the same machine, has a space. A project gets no entry before its first
 *  read, when no facts have `worktrees`, or with only worktree spaces open:
 *  it has no worktree list to draw them in.
 *  @param {{ id: string, machine?: string | null, folder?: string | null }[]} spaces
 *  @param {{ [spaceId: string]: GitFacts | null | undefined }} git
 *  @returns {Map<string, { from: { sp: object, facts: GitFacts }, worktrees: Worktree[] }>} */
export function worktreesWithoutSpace(spaces, git) {
  const members = new Map();
  for (const sp of spaces) {
    const facts = git[sp.id];
    if (!facts) continue;
    const key = projectKey(sp, facts);
    if (!members.has(key)) members.set(key, []);
    members.get(key).push({ sp, facts });
  }
  const never = Number.NEGATIVE_INFINITY;
  const out = new Map();
  for (const [key, all] of members) {
    if (!all.some((m) => m.facts.root)) continue;
    const read = all.filter((m) => m.facts.worktrees);
    const from = read.find((m) => !m.facts.stale) ?? read[0];
    if (!from) continue;
    const machine = from.sp.machine ?? null;
    const here = spaces.filter((sp) => (sp.machine ?? null) === machine);
    const taken = (path) =>
      here.some((sp) => (git[sp.id] ? git[sp.id].checkout === path : isIn(sp.folder, path)));
    const worktrees = from.facts.worktrees
      .filter((w) => !taken(w.path))
      .sort(
        (a, b) => (b.committedAt ?? never) - (a.committedAt ?? never) || (a.path < b.path ? -1 : 1),
      );
    out.set(key, { from, worktrees });
  }
  return out;
}

// Whether `folder` is the folder `path` or one inside it.
const isIn = (folder, path) => {
  const f = folder?.replace(/\/+$/, "");
  return Boolean(f) && (f === path || f.startsWith(`${path}/`));
};

/** Whether the checkout is on its project's default branch. A clone without
 *  origin/HEAD doesn't know it: guess the usual names.
 *  @param {{ branch: string | null, defaultBranch: string | null }} facts */
export const isDefaultBranch = ({ branch, defaultBranch }) =>
  defaultBranch ? branch === defaultBranch : branch === "main" || branch === "master";

/** `git worktree list --porcelain` as [{ path, head, branch, prunable, unborn }],
 *  the primary checkout first. */
export function parseWorktrees(text) {
  return text
    .split(/\n\s*\n/)
    .map((block) => {
      const entry = { path: null, head: null, branch: null, prunable: false, unborn: false };
      for (const line of block.split("\n")) {
        if (line.startsWith("worktree ")) entry.path = line.slice(9);
        else if (line.startsWith("branch "))
          entry.branch = line.slice(7).replace(/^refs\/heads\//, "");
        else if (line.startsWith("prunable")) entry.prunable = true;
        else if (line.startsWith("HEAD ")) {
          entry.head = line.slice(5);
          // A branch whose ref is gone: git lists its HEAD as all zeros.
          entry.unborn = /^0+$/.test(entry.head);
        }
      }
      return entry;
    })
    .filter((w) => w.path);
}

function githubRepo(url) {
  const m = url.match(/github\.com[:/]([^/]+)\/(.+?)(?:\.git)?\/?$/);
  return m ? { owner: m[1], name: m[2] } : null;
}
