// Space names proposed by a model, from what a space is about. Pure.
//
//   nameSubject({ issue, pr, branch }) -> { label, text, key } | null
//   namePrompt(subject)                -> the model's prompt
//   readName(answer, subject)          -> { name, note }
//   newSpaceAt(spaces, folder, machine) -> space id | null
//
// A subject is what the name is built from: the issue's title, else the pull
// request's, else the branch; `key` is the issue's key, kept out of the name
// since a space's row shows it already. A name is two to four words, with no
// issue key or branch prefix ("Checkout casing", "Refund fees"). A note says
// why there is no name, and is null when there is one.

const MAX_WORDS = 4;

/** What to name a space after: `issue` { key, title }, `pr` { title } and
 *  `branch` as the switcher knows them; null when there is nothing. */
export function nameSubject({ issue = null, pr = null, branch = null } = {}) {
  const key = issue?.key ?? null;
  if (issue?.title) return { label: "Issue title", text: issue.title, key };
  if (pr?.title) return { label: "Pull request title", text: pr.title, key };
  if (branch) return { label: "Branch", text: branch, key };
  return null;
}

export function namePrompt(subject) {
  return [
    "Name a workspace where someone works on one change to a software project.",
    "",
    `${subject.label}: ${subject.text}`,
    "",
    `Write a short readable name of two to four words, in sentence case, saying what the ${subject.label.toLowerCase()} is about.`,
    'The name has the form of "Checkout casing" or "Refund fees": use only the words above, never these examples.',
    "Leave out any issue key, ticket number, branch prefix or user name.",
    "Answer with one line: the name only, with no quotes, no explanation.",
  ].join("\n");
}

// An issue key anywhere: `ABC-12`, `#12`.
const KEYS = /(?:^|\s)(?:[A-Za-z][A-Za-z0-9]*-\d+|#\d+)(?=\s|$|[:,.)])/g;

/** The model's answer as a name: its first line, without quotes, a final
 *  dot, issue keys or a branch's prefix, a branch's dashes as spaces, at
 *  most four words. Nothing left gives no name, with a note saying why. */
export function readName(answer, subject = null) {
  const line = answer
    .split("\n")
    .map((l) => l.trim())
    .find(Boolean);
  let name = (line ?? "").replace(/^["'`*]+|["'`*]+$/g, "").trim();
  if (subject?.key) name = name.split(subject.key).join(" ");
  name = ` ${name} `.replace(KEYS, " ");
  // A branch-like answer: its last part, words joined by dashes.
  if (!/\s/.test(name.trim()) && /[/_-]/.test(name))
    name = name.split("/").pop().replace(/[_-]+/g, " ");
  name = name
    .replace(/\s+/g, " ")
    .replace(/^[\s:·–—-]+|[\s:·–—.-]+$/g, "")
    .split(" ")
    .slice(0, MAX_WORDS)
    .join(" ");
  if (!name) return { name: null, note: "the model gave no name" };
  return { name: name[0].toUpperCase() + name.slice(1), note: null };
}

const bare = (folder) => (folder ?? "").replace(/\/+$/, "");

/** The space just opened on the worktree in `folder` on `machine` (null:
 *  this computer), to name with the proposal: the first unnamed space there,
 *  or null when it's gone or someone has named it since. */
export function newSpaceAt(spaces, folder, machine) {
  const space = spaces.find(
    (sp) =>
      !sp.named && bare(sp.folder) === bare(folder) && (sp.machine || null) === (machine || null),
  );
  return space?.id ?? null;
}
