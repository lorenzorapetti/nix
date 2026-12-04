// Makes a branch's worktree, for the switcher's Spaces, Issues and Pull
// requests tabs.
// Untested glue: the folder, the scripts and their outcome live in worktree.js.
//
//   makeWorktree(project, branch, base?) -> Promise<{ folder, note } | { error }>
//   makeNestedWorktree(nested, branch)   -> Promise<{ folder, note } | { error }>
//   linkNested(folder, machine, nested, checkout) -> Promise<{ error } | null>

import { exec } from "herdr";
import { checkoutsOf } from "./io.js";
import {
  ADD_WORKTREE,
  gitFailure,
  LINK_NESTED,
  nestedLinkArgs,
  worktreeOutcome,
  worktreePath,
} from "./worktree.js";

/** Makes `branch`'s worktree for `project` ({ primary, machine }) on its
 *  machine, where herdr's worktree mod makes its own; a new branch stacks on
 *  the local `base` when given, else starts from origin's default branch. The note says when the
 *  local branch has diverged from origin's; the error is git's first line. */
export async function makeWorktree(project, branch, base = null) {
  try {
    const on = project.machine;
    const home = await exec("sh", ["-c", 'printf %s "$HOME"'], { on });
    if (home.code !== 0 || !home.stdout.trim()) return { error: "no home folder found" };
    const folder = worktreePath(home.stdout.trim(), project.primary, branch);
    const r = await exec("sh", ["-c", ADD_WORKTREE, "sh", branch, folder, base ?? ""], {
      cwd: project.primary,
      on,
      timeout: 600_000,
    });
    return worktreeOutcome(branch, folder, r);
  } catch (e) {
    return { error: String(e?.message ?? e) };
  }
}

/** The nested repository's checkout of `branch` (pull-rows.js workspaceOf):
 *  the one it already has, else a new worktree. */
export async function makeNestedWorktree(nested, branch) {
  const there = (await checkoutsOf(nested.project)).find((c) => c.branch === branch);
  if (there) return { folder: there.path, note: null };
  return makeWorktree(nested.project, branch);
}

/** Links the nested repositories into the new worktree `folder`, the one at
 *  `nested.at` to `checkout`. */
export async function linkNested(folder, machine, nested, checkout) {
  const args = nestedLinkArgs(nested.links, nested.at, checkout);
  try {
    const r = await exec("sh", ["-c", LINK_NESTED, "sh", folder, ...args], { on: machine });
    return r.code === 0 ? null : { error: gitFailure(r) };
  } catch (e) {
    return { error: String(e?.message ?? e) };
  }
}
