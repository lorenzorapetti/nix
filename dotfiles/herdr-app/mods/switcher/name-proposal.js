// Proposing a space's name: a cheap Claude model asked locally, from the
// space's issue, pull request or branch. Untested glue, like proposal.js:
// the prompt and reading the answer live in space-name.js.
//
//   proposeSpaceName(id, { issue, pr, branch }) -> Promise<{ name, note }>
//   requestSpaceName(folder, machine, { issue, pr, branch })
//
// `id` names what the name is for: a space's id, or the folder of a
// worktree whose space is about to open. `issue` is { key, title }, `pr`
// { title }, `branch` a branch name, null for the default branch, which
// says nothing about the work; any can be null. `name` is null when
// there is no proposal, `note` then saying why.

import { setShared, shared } from "herdr";
import { askModel } from "./ask-model.js";
import { NAMING_KEY, namingRequest, withRequest } from "./naming-requests.js";
import { namePrompt, nameSubject, readName } from "./space-name.js";

// In memory while the app runs, kept across the switcher's reopenings: a
// proposal per id and subject, or the call still running for it.
function memory() {
  globalThis.__sheepdogSpaceNames ??= new Map();
  return globalThis.__sheepdogSpaceNames;
}

/** The model's proposals are kept, so asking again for the same space and
 *  subject doesn't call it; a failure isn't, so the next ask tries again. */
export function proposeSpaceName(id, links) {
  const subject = nameSubject(links);
  if (!subject) return Promise.resolve({ name: null, note: "nothing to name it after" });
  const mem = memory();
  const at = `${id}\n${subject.text}`;
  if (!mem.has(at)) {
    const asked = ask(subject);
    mem.set(at, asked);
    asked.then((p) => p.note && mem.delete(at));
  }
  return mem.get(at);
}

/** Asks the status bar to name the space about to open on the worktree
 *  just made in `folder` on `machine` with the proposal (naming-requests.js):
 *  the switcher closes as the space opens, and its tasks with it. */
export function requestSpaceName(folder, machine, links) {
  const request = namingRequest(folder, machine, links, Date.now());
  setShared(NAMING_KEY, withRequest(shared(NAMING_KEY), request));
}

async function ask(subject) {
  const { answer, failure } = await askModel(namePrompt(subject));
  if (failure) return { name: null, note: failure };
  return readName(answer, subject);
}
