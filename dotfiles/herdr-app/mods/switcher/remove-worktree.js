// Removing a worktree with no space, for the switcher's removal field. Pure:
// the script git runs, what its output means and what the field asks; io.js
// runs the script.
//
//   READ_WARNINGS                    -> the script, run with sh in the
//                                       worktree, its branch as $1, empty
//                                       when detached. It only reads.
//   removalWarnings(branch, result)  -> { warnings: [{ level, text }], force }
//   removalQuestion(folder)          -> what the removal field asks
//   removeArgs(folder, force)        -> git's arguments to remove it, run in
//                                       the primary checkout
//   removeOutcome(result)            -> { error }: null, or git's first line

import { gitFailure } from "./worktree.js";

// What the script prints: `unpushed <count>` unless detached or the branch
// ref is gone, `submodules` when it has any, then, after the marker, what
// `git status --porcelain` lists.
const UNPUSHED = "unpushed ";
const SUBMODULES = "submodules";
const STATUS = "sheepdog: status";

// The submodule check is git's own before it removes a worktree: a `modules`
// folder in the worktree's git dir, or a gitlink in its index.
export const READ_WARNINGS = `set -u
status=$(git --no-optional-locks -c core.fsmonitor=false status --porcelain) || exit 1
if [ -n "\${1:-}" ]; then
  count=$(git rev-list --count "refs/heads/$1" --not --remotes=origin 2>/dev/null) &&
    echo "${UNPUSHED}$count"
fi
gitdir=$(git rev-parse --absolute-git-dir) || exit 1
if [ -d "$gitdir/modules" ] ||
  git --no-optional-locks ls-files --stage | grep -q '^160000 '; then
  echo "${SUBMODULES}"
fi
echo "${STATUS}"
printf '%s\\n' "$status"`;

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** What the script's `{ code, stdout, stderr }` means for the worktree on
 *  `branch`, null when detached: what removing it would lose, worst first,
 *  and whether git needs `--force` to remove it. A warning's level is
 *  "error" (uncommitted changes, lost with the folder), "warning" (commits
 *  not on origin, kept on the branch) or "clean", alone, when neither
 *  applies. A worktree git can't read gets one "error" with git's first
 *  line. */
export function removalWarnings(branch, { code, stdout, stderr }) {
  if (code !== 0) {
    const why = gitFailure({ code, stdout, stderr });
    return { warnings: [{ level: "error", text: `not checked: ${why}` }], force: false };
  }
  const lines = stdout.split("\n");
  const at = lines.indexOf(STATUS);
  const facts = lines.slice(0, at);
  const changes = lines.slice(at + 1).filter(Boolean).length;
  const unpushed = Number(facts.find((l) => l.startsWith(UNPUSHED))?.slice(UNPUSHED.length)) || 0;
  const warnings = [
    changes && { level: "error", text: `${plural(changes, "uncommitted change")}, lost` },
    unpushed && {
      level: "warning",
      text: `${plural(unpushed, "commit")} not on origin, kept on ${branch}`,
    },
  ].filter(Boolean);
  return {
    warnings: warnings.length ? warnings : [{ level: "clean", text: "clean" }],
    force: changes > 0 || facts.includes(SUBMODULES),
  };
}

/** What the removal field asks of the worktree in `folder`, its path from
 *  the home folder when it's in one. */
export const removalQuestion = (folder) =>
  `Remove ${folder.replace(/^\/(?:home|Users)\/[^/]+\//, "~/")}?`;

/** What git takes to remove the worktree in `folder`, run in its project's
 *  primary checkout: the folder goes, the branch stays, and nothing else is
 *  pruned. `force`: what removalWarnings read just before, since git refuses
 *  a worktree with uncommitted changes or submodules without it. One
 *  `--force` only, so a locked worktree is still refused. */
export const removeArgs = (folder, force) => [
  "worktree",
  "remove",
  ...(force ? ["--force"] : []),
  folder,
];

/** What git's `{ code, stdout, stderr }` means for the removal: { error },
 *  null when the worktree is removed, else git's first line. */
export const removeOutcome = (result) => ({
  error: result.code === 0 ? null : gitFailure(result),
});
