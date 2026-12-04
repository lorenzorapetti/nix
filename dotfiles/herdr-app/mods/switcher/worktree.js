// Making a branch's worktree, for the switcher's tabs that make one. Pure: the
// folder, the script git runs and what its exit means; make-worktree.js runs
// it.
//
//   worktreePath(home, primary, branch)     -> the checkout's folder
//   ADD_WORKTREE                            -> the script, run with sh in the
//                                              primary checkout, the branch
//                                              and the folder as $1 and $2,
//                                              and a local branch to stack a
//                                              new one on as $3, optional
//   worktreeOutcome(branch, folder, result) -> { folder, note } or { error }
//   LINK_NESTED, nestedLinkArgs(links, at, folder)
//                                           -> the script that links a new
//                                              worktree's nested repositories,
//                                              and its arguments
//   firstLine(text)                         -> a failing tool's first line
//   gitFailure(result)                      -> a failed git's first line, else
//                                              its exit code

/** Where herdr's worktree mod makes a checkout, so its spaces sidebar nests
 *  it under the repo: `<home>/.herdr/worktrees/<repo>/<branch, slashes and
 *  other odd characters as dashes>`, the repo named after its primary
 *  checkout's folder. */
export function worktreePath(home, primary, branch) {
  const repo = primary.split("/").pop();
  const dir = branch.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return `${home}/.herdr/worktrees/${repo}/${dir}`;
}

// The latest origin first; then the branch if it's there, locally or on
// origin, else a new one from the local branch to stack on when given, else
// from origin's default branch, not tracking either (a pull would bring the
// base in, a push would aim at it). A local
// branch behind origin's is moved up to it, its upstream left as it was; one
// that has diverged is used as it is, and the script says so on its last
// line.
const DIVERGED = "sheepdog: diverged";

export const ADD_WORKTREE = `set -u
git fetch --quiet origin || exit 1
local="refs/heads/$1" remote="refs/remotes/origin/$1"
if git show-ref --verify --quiet "$local"; then
  diverged=
  if git show-ref --verify --quiet "$remote"; then
    if git merge-base --is-ancestor "$local" "$remote"; then
      git branch --quiet --force --no-track "$1" "$remote" || exit 1
    elif ! git merge-base --is-ancestor "$remote" "$local"; then
      diverged=1
    fi
  fi
  git worktree add --quiet "$2" "$1" || exit 1
  [ -z "$diverged" ] || echo "${DIVERGED}"
  exit 0
elif git show-ref --verify --quiet "$remote"; then
  exec git worktree add --quiet --track -b "$1" "$2" "origin/$1"
fi
if [ -n "\${3:-}" ]; then
  exec git worktree add --quiet --no-track -b "$1" "$2" "refs/heads/$3"
fi
base=$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD) || {
  echo "origin has no default branch: run git remote set-head origin --auto" >&2
  exit 1
}
exec git worktree add --quiet --no-track -b "$1" "$2" "$base"`;

/** What the script's `{ code, stdout, stderr }` means: { folder, note }, the
 *  note saying the branch has diverged from origin's or null, or { error }:
 *  git's first line. */
export function worktreeOutcome(branch, folder, { code, stdout, stderr }) {
  if (code === 0) {
    const diverged = stdout.split("\n").some((l) => l.trim() === DIVERGED);
    const note = diverged
      ? `${branch} has diverged from origin: the worktree has the local branch, not origin's`
      : null;
    return { folder, note };
  }
  return { error: gitFailure({ code, stdout, stderr }) };
}

/** What a failed git's `{ code, stdout, stderr }` says: its first line, else
 *  its exit code. */
export const gitFailure = ({ code, stdout, stderr }) =>
  firstLine(`${stderr}\n${stdout}`) ?? `git exited ${code}`;

/** The first line of a tool's output with something on it, trimmed, or
 *  undefined: what the footer or the branch field says when git or claude
 *  fails. */
export const firstLine = (text) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .find(Boolean);

/** The script that links a new worktree's nested repositories, run with sh:
 *  the worktree as $1, then pairs of where each sits in it (`projects/<name>`)
 *  and the checkout it links to. A link already there is replaced; a folder
 *  already there is left as it is. */
export const LINK_NESTED = `set -eu
dir=$1; shift
while [ $# -ge 2 ]; do
  at=$1 path=$2; shift 2
  mkdir -p "$dir/$(dirname "$at")"
  if [ -L "$dir/$at" ] || [ ! -e "$dir/$at" ]; then ln -sfn "$path" "$dir/$at"; fi
done`;

/** LINK_NESTED's arguments after the worktree: every nested repository's
 *  `at` and checkout, the one at `at` linked to `folder` instead. */
export const nestedLinkArgs = (links, at, folder) =>
  links.flatMap((l) => [l.at, l.at === at ? folder : l.path]);
