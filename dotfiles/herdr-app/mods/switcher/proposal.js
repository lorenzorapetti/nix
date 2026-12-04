// Proposing an issue's branch name: the project's recent branches read on
// its machine, then a cheap Claude model asked locally. Untested glue, like
// io.js: the prompt and reading the answer live in branch.js.

import { exec } from "herdr";
import { askModel } from "./ask-model.js";
import { branchPrompt, fallbackProposal, readProposal } from "./branch.js";

// The project's branches, local and on origin, by most recent commit, each
// with its last commit's author; then my git email.
const REFS = `git for-each-ref --sort=-committerdate --format='%(refname:short)%09%(authoremail)' refs/heads refs/remotes/origin
printf '\\n%s' "$(git config user.email)"`;

// In memory while the app runs, kept across the popup's reopenings: a
// proposal per issue, or the call still running for it.
function memory() {
  globalThis.__sheepdogProposals ??= new Map();
  return globalThis.__sheepdogProposals;
}

/** The branch name to propose for `issue` in `project` ({ key, primary,
 *  machine }): { branch, note }, `note` saying why it is the fallback. The
 *  model's proposals are kept per issue, so asking again doesn't call it;
 *  a fallback isn't, so the next ask tries the model again. */
export function proposeBranch(project, issue, login) {
  const mem = memory();
  const id = `${project.key}\n${issue.key}`;
  if (!mem.has(id)) {
    const asked = ask(project, issue, login);
    mem.set(id, asked);
    asked.then((p) => p.note && mem.delete(id));
  }
  return mem.get(id);
}

async function ask(project, issue, login) {
  const fallback = (why) => fallbackProposal({ login, issue }, why);
  try {
    const { branches, email } = await recentBranches(project);
    const prompt = branchPrompt({ branches, login, email, issue });
    const { answer, failure } = await askModel(prompt);
    if (failure) return fallback(failure);
    return readProposal(answer, { login, issue });
  } catch (e) {
    return fallback(`claude failed: ${String(e?.message ?? e)}`);
  }
}

async function recentBranches(project) {
  const r = await exec("sh", ["-c", REFS], { cwd: project.primary, on: project.machine });
  const lines = r.code === 0 ? r.stdout.split("\n") : [""];
  const email = lines.pop().trim() || null;
  const branches = lines.filter(Boolean).map((l) => {
    const [name, author] = l.split("\t");
    return { name, email: author ?? null };
  });
  return { branches, email };
}
